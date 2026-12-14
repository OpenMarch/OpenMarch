/* eslint-disable max-lines-per-function */
import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import { isJsonSafe } from "@/commands/result";
import {
    listHistorySteps,
    resetHistorySteps,
} from "@/db-functions/historySteps";
import {
    AGENT_MAIN_SETTING_KEYS,
    PROTECTED_MAIN_SETTINGS,
    SETTINGS_SET_FROM_AGENT_CHANNEL,
} from "@/settings/settingsChannels";
import {
    AGENT_SETTINGS,
    PROTECTED_SETTING_NAMES,
    getAgentSetting,
} from "@/settings/agentSettingsRegistry";
import { useInputModeStore } from "@/stores/InputModeStore";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { useMetronomeStore } from "@/stores/MetronomeStore";
import { usePlaybackSpeedStore } from "@/stores/PlaybackSpeedStore";
import { defaultSettings, useUiSettingsStore } from "@/stores/UiSettingsStore";
import {
    resetAgentRevertEntries,
    useAgentRevertStore,
} from "../agentRevertStore";
import { showClosed, showOpened } from "../openShow";
import type { AgentCall } from "../protocol";
import { runAgentCall } from "../runAgentCall";
import { settingsTools } from "../tools/settingsTools";

/**
 * Tests for `AGENT_SETTINGS`, `list_settings`, and `set_settings`:
 * - Closed registry invariants (no off-limits settings, valid schemas, Tolgee label keys)
 * - `list_settings` filtering, JSON safety, and working with or without an open show
 * - `set_settings` multi-store updates, `previous` reporting, no undo step, playback refusal,
 *   protected-key refusal, main-refusal atomicity, and Revert drawer integration.
 */

const tools = () =>
    new Map(settingsTools().map((tool) => [tool.listing.name, tool]));

const signal = () => new AbortController().signal;
let callSeq = 0;
const call = (
    tool: string,
    args: unknown,
    client = "Claude Desktop",
): AgentCall => ({
    callId: `sc_${++callSeq}`,
    tool,
    args,
    client,
});

function stubElectronMain(initial: Record<string, unknown> = {}) {
    const mainStore = new Map<string, unknown>(
        Object.entries({
            theme: "light",
            language: "en",
            view3dAutoOpen: true,
            ...initial,
        }),
    );
    const invoke = vi.fn(async (channel: string, arg: unknown) => {
        if (channel === "settings:get" && typeof arg === "string")
            return mainStore.get(arg);
        if (
            channel === SETTINGS_SET_FROM_AGENT_CHANNEL &&
            arg &&
            typeof arg === "object"
        ) {
            for (const [k, v] of Object.entries(
                arg as Record<string, unknown>,
            )) {
                if (!AGENT_MAIN_SETTING_KEYS.has(k)) {
                    return {
                        ok: false,
                        code: "setting_protected",
                        rejectedKeys: [k],
                    };
                }
                mainStore.set(k, v);
            }
            return { ok: true };
        }
        return undefined;
    });
    const electron = {
        invoke,
        send: vi.fn(),
        getTheme: vi.fn(async () => mainStore.get("theme") ?? "light"),
        getLanguage: vi.fn(async () => mainStore.get("language") ?? "en"),
    };
    Object.assign(window, { electron });
    return { mainStore, invoke, electron };
}

beforeAll(async () => {
    await tolgee.run();
});

beforeEach(() => {
    useUiSettingsStore.setState({
        uiSettings: structuredClone(defaultSettings),
    });
    useInputModeStore.setState({ preference: "auto" });
    usePlaybackSpeedStore.setState({ speed: 1, held: [] });
    useMetronomeStore.setState({
        isMetronomeOn: false,
        accentFirstBeat: true,
        firstBeatOnly: false,
        volume: 50,
        beatStyle: "default",
    });
    useIsPlayingStore.setState({ isPlaying: false });
    resetHistorySteps();
    resetAgentRevertEntries();
    showClosed();
    stubElectronMain();
});

afterEach(() => {
    useIsPlayingStore.setState({ isPlaying: false });
    showClosed();
    vi.restoreAllMocks();
});

describe("AGENT_SETTINGS registry", () => {
    it("has unique snake_case ids, translated label keys, and zero off-limits settings", () => {
        const ids = AGENT_SETTINGS.map((def) => def.id);
        expect(new Set(ids).size).toBe(ids.length);

        for (const def of AGENT_SETTINGS) {
            expect(def.id).toMatch(/^[a-z][a-z0-9_]*$/);
            expect(def.description.length).toBeGreaterThan(10);
            expect(PROTECTED_SETTING_NAMES.has(def.id)).toBe(false);
            expect(PROTECTED_MAIN_SETTINGS.has(def.id)).toBe(false);
            if (def.storage === "main") {
                expect(def.mainKey).toBeDefined();
                expect(AGENT_MAIN_SETTING_KEYS.has(def.mainKey!)).toBe(true);
                expect(PROTECTED_MAIN_SETTINGS.has(def.mainKey!)).toBe(false);
            }
            const label = tolgee.t(def.labelKey);
            expect(label).toBeTruthy();
            expect(label).not.toBe(def.labelKey);
        }

        // Off-limits settings and prototype keys cannot be looked up
        for (const forbidden of [
            ...PROTECTED_SETTING_NAMES,
            ...PROTECTED_MAIN_SETTINGS,
            "__proto__",
            "constructor",
            "toString",
        ]) {
            expect(getAgentSetting(forbidden)).toBeUndefined();
        }
    });
});

describe("list_settings", () => {
    it("lists every setting with current values and allowed values even when no show is open", async () => {
        const answer = await runAgentCall(
            call("list_settings", {}),
            tools(),
            signal(),
        );
        expect(answer.result.ok).toBe(true);
        expect(isJsonSafe(answer.result)).toBe(true);
        const list = (
            answer.result as {
                settings: {
                    id: string;
                    section: string;
                    value: unknown;
                    allowed_values: unknown;
                    description: string;
                    affects_playback: boolean;
                }[];
            }
        ).settings;
        expect(list.length).toBe(AGENT_SETTINGS.length);
        const venue = list.find((s) => s.id === "field_venue");
        expect(venue).toMatchObject({
            id: "field_venue",
            section: "field_display",
            value: "off",
            affects_playback: false,
        });
        expect(listHistorySteps().undo).toEqual([]);
    });

    it("filters by section and rejects unknown sections", async () => {
        showOpened("Fall 2027");
        const filtered = await runAgentCall(
            call("list_settings", { section: "playback" }),
            tools(),
            signal(),
        );
        expect(filtered.result.ok).toBe(true);
        const settings = (
            filtered.result as {
                settings: {
                    id: string;
                    section: string;
                    affects_playback: boolean;
                }[];
            }
        ).settings;
        expect(settings.length).toBeGreaterThan(0);
        expect(settings.every((s) => s.section === "playback")).toBe(true);
        expect(settings.every((s) => s.affects_playback)).toBe(true);

        const bad = await runAgentCall(
            call("list_settings", { section: "privacy" }),
            tools(),
            signal(),
        );
        expect(bad.result).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "section",
            expected: expect.stringContaining('"field_display"'),
        });
    });
});

describe("set_settings", () => {
    it("updates settings across stores in one call, returns previous values, makes no undo step, and logs Revert entries", async () => {
        const { mainStore, invoke } = stubElectronMain();
        showOpened("Fall 2027");

        const answer = await runAgentCall(
            call("set_settings", {
                settings: {
                    facing_arrows: true,
                    field_venue: "faint",
                    round_x_steps: "lines",
                    trackpad_mode: false,
                    input_mode: "touch",
                    playback_speed: 1.5,
                    metronome_enabled: true,
                    theme: "dark",
                    view3d_auto_open: false,
                },
            }),
            tools(),
            signal(),
        );

        expect(answer.result).toMatchObject({
            ok: true,
            summary: "Updated 9 settings.",
            previous: {
                facing_arrows: false,
                field_venue: "off",
                round_x_steps: 0,
                trackpad_mode: true,
                input_mode: "auto",
                playback_speed: 1,
                metronome_enabled: false,
                theme: "light",
                view3d_auto_open: true,
            },
            current: {
                facing_arrows: true,
                field_venue: "faint",
                round_x_steps: "lines",
                trackpad_mode: false,
                input_mode: "touch",
                playback_speed: 1.5,
                metronome_enabled: true,
                theme: "dark",
                view3d_auto_open: false,
            },
        });
        expect(isJsonSafe(answer.result)).toBe(true);

        // Main settings went through the single awaited agent channel
        expect(invoke).toHaveBeenCalledWith(SETTINGS_SET_FROM_AGENT_CHANNEL, {
            theme: "dark",
            view3dAutoOpen: false,
        });
        expect(mainStore.get("theme")).toBe("dark");
        expect(mainStore.get("view3dAutoOpen")).toBe(false);

        // Local stores reflect every change
        const ui = useUiSettingsStore.getState().uiSettings;
        expect(ui.facingArrows).toBe(true);
        expect(ui.fieldVenue).toBe("faint");
        expect(ui.fieldVenueLast).toBe("faint");
        expect(ui.coordinateRounding?.toLinesX).toBe(true);
        expect(ui.mouseSettings.trackpadMode).toBe(false);
        expect(useInputModeStore.getState().preference).toBe("touch");
        expect(usePlaybackSpeedStore.getState().speed).toBe(1.5);
        expect(useMetronomeStore.getState().isMetronomeOn).toBe(true);

        // No undo step was opened
        expect(listHistorySteps().undo).toEqual([]);

        // Revert drawer logged all 9 changes and reverts them back cleanly
        const entries = useAgentRevertStore.getState().entries;
        expect(entries).toHaveLength(9);
        await useAgentRevertStore.getState().revertAll();

        const revertedUi = useUiSettingsStore.getState().uiSettings;
        expect(revertedUi.facingArrows).toBe(false);
        expect(revertedUi.fieldVenue).toBe("off");
        expect(revertedUi.coordinateRounding?.toLinesX).toBeUndefined();
        expect(revertedUi.coordinateRounding?.nearestXSteps).toBe(0);
        expect(revertedUi.mouseSettings.trackpadMode).toBe(true);
        expect(useInputModeStore.getState().preference).toBe("auto");
        expect(usePlaybackSpeedStore.getState().speed).toBe(1);
        expect(useMetronomeStore.getState().isMetronomeOn).toBe(false);
        expect(mainStore.get("theme")).toBe("light");
        expect(mainStore.get("view3dAutoOpen")).toBe(true);
    });

    it("refuses playback-affecting settings while playing, while allowing display settings", async () => {
        useIsPlayingStore.setState({ isPlaying: true });

        // Mixed call containing one playback setting is refused atomically
        const refused = await runAgentCall(
            call("set_settings", {
                settings: {
                    facing_arrows: true,
                    playback_speed: 2,
                },
            }),
            tools(),
            signal(),
        );
        expect(refused.result).toMatchObject({
            ok: false,
            code: "playing",
        });
        expect(useUiSettingsStore.getState().uiSettings.facingArrows).toBe(
            false,
        );
        expect(usePlaybackSpeedStore.getState().speed).toBe(1);

        // Pure display setting succeeds while playing
        const allowed = await runAgentCall(
            call("set_settings", {
                settings: { facing_arrows: true },
            }),
            tools(),
            signal(),
        );
        expect(allowed.result).toMatchObject({
            ok: true,
            changed: ["facing_arrows"],
        });
        expect(useUiSettingsStore.getState().uiSettings.facingArrows).toBe(
            true,
        );
    });

    it("refuses every protected setting, unknown keys, empty patches, invalid values and conflicting axis locks", async () => {
        const protectedAttempts = [
            { agentsEnabled: false },
            { agents_enabled: false },
            { agentsAllowedFolders: ["/tmp"] },
            { optOutAnalytics: false },
            { opt_out_analytics: false },
            { discordPresenceShowName: true },
            { discord_presence_show_name: true },
            { tolgeeApiKey: "abc" },
            { otmProductionId: "prod_1" },
            { editorMode: "expert" },
            { editor_mode: "expert" },
            { workingCopySaves: false },
            { working_copy_saves: false },
            { automaticUpdates: false },
            { automatic_updates: false },
        ];
        for (const attempt of protectedAttempts) {
            const answer = await runAgentCall(
                call("set_settings", { settings: attempt }),
                tools(),
                signal(),
            );
            expect(answer.result).toMatchObject({
                ok: false,
                code: "invalid_params",
                expected: "an allowed setting id from list_settings",
            });
            expect((answer.result as { reason: string }).reason).toContain(
                "Settings",
            );
        }

        expect(
            (
                await runAgentCall(
                    call("set_settings", { settings: {} }),
                    tools(),
                    signal(),
                )
            ).result,
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "settings",
            expected: "at least one setting id from list_settings",
        });

        expect(
            (
                await runAgentCall(
                    call("set_settings", { settings: { nonexistent: true } }),
                    tools(),
                    signal(),
                )
            ).result,
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "settings.nonexistent",
            expected: "a setting id from list_settings",
        });

        expect(
            (
                await runAgentCall(
                    call("set_settings", { settings: { audio_volume: 999 } }),
                    tools(),
                    signal(),
                )
            ).result,
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "settings.audio_volume",
            expected: "a number from 0 to 100",
        });

        expect(
            (
                await runAgentCall(
                    call("set_settings", { settings: { theme: "purple" } }),
                    tools(),
                    signal(),
                )
            ).result,
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "settings.theme",
            expected: 'one of "light", "dark"',
        });

        expect(
            (
                await runAgentCall(
                    call("set_settings", {
                        settings: { round_x_steps: "bogus" },
                    }),
                    tools(),
                    signal(),
                )
            ).result,
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "settings.round_x_steps",
            expected: 'a number from 0 to 64 or one of "lines"',
        });

        expect(
            (
                await runAgentCall(
                    call("set_settings", {
                        settings: { lock_x: true, lock_y: true },
                    }),
                    tools(),
                    signal(),
                )
            ).result,
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "settings",
            expected: "at most one of lock_x and lock_y set to true",
        });

        expect(useAgentRevertStore.getState().entries).toHaveLength(0);
    });

    it("leaves local stores untouched if main refuses settings:setFromAgent", async () => {
        Object.assign(window, {
            electron: {
                invoke: vi.fn(async (channel: string) =>
                    channel === SETTINGS_SET_FROM_AGENT_CHANNEL
                        ? {
                              ok: false,
                              code: "setting_protected",
                              rejectedKeys: ["theme"],
                          }
                        : undefined,
                ),
                send: vi.fn(),
                getTheme: vi.fn(async () => "light"),
                getLanguage: vi.fn(async () => "en"),
            },
        });

        const answer = await runAgentCall(
            call("set_settings", {
                settings: { theme: "dark", facing_arrows: true },
            }),
            tools(),
            signal(),
        );
        expect(answer.result).toMatchObject({
            ok: false,
            code: "invalid_params",
        });
        expect(useUiSettingsStore.getState().uiSettings.facingArrows).toBe(
            false,
        );
        expect(useAgentRevertStore.getState().entries).toHaveLength(0);
    });

    it("restores mutually exclusive lock_y when reverting lock_x", async () => {
        useUiSettingsStore.setState({
            uiSettings: { ...structuredClone(defaultSettings), lockY: true },
        });
        const answer = await runAgentCall(
            call("set_settings", { settings: { lock_x: true } }),
            tools(),
            signal(),
        );
        expect(answer.result.ok).toBe(true);
        expect(useUiSettingsStore.getState().uiSettings.lockX).toBe(true);
        expect(useUiSettingsStore.getState().uiSettings.lockY).toBe(false);

        await useAgentRevertStore.getState().revertAll();
        expect(useUiSettingsStore.getState().uiSettings.lockX).toBe(false);
        expect(useUiSettingsStore.getState().uiSettings.lockY).toBe(true);
    });
});
