/* eslint-disable max-lines-per-function */
import { afterEach, beforeEach, expect } from "vitest";
import { describeDbTests, type DbConnection } from "@/test/base";
import { isJsonSafe } from "@/commands/result";
import { getCurrentUndoGroup } from "@/db-functions/history";
import { resetHistorySteps } from "@/db-functions/historySteps";
import {
    getWorkspaceSettingsParsed,
    updateWorkspaceSettingsParsed,
} from "@/db-functions/workspaceSettings";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import {
    resetAgentRevertEntries,
    RevertBlockedError,
    useAgentRevertStore,
} from "../agentRevertStore";
import { showClosed, showOpened } from "../openShow";
import type { AgentCall } from "../protocol";
import { runAgentCall } from "../runAgentCall";
import { showRevision } from "../showRevision";
import { configureShowSettingsTool } from "../tools/showSettingsTools";

/**
 * `configure_show_settings`: the Show settings dialog's per-show values, outside undo as the
 * dialog saves them, with previous values in the result and a show-scoped Revert entry. Never the
 * mobile production link (owner).
 */

const tools = () =>
    new Map([
        [configureShowSettingsTool().listing.name, configureShowSettingsTool()],
    ]);

let callSeq = 0;
const call = (args: Record<string, unknown>): AgentCall => ({
    callId: `ss_${++callSeq}`,
    tool: "configure_show_settings",
    args,
    client: "Claude Desktop",
});

const run = (args: Record<string, unknown>) =>
    runAgentCall(call(args), tools(), new AbortController().signal);

const settingsNow = (db: DbConnection) => getWorkspaceSettingsParsed({ db });

afterEach(() => {
    showClosed();
    useIsPlayingStore.setState({ isPlaying: false });
    usePreviewModeStore.setState({ isPreview: false });
});

/** The person's own change in the Show settings dialog: it saves the settings outside undo */
async function personSets(
    db: DbConnection,
    patch: (s: Awaited<ReturnType<typeof settingsNow>>) => object,
) {
    const now = await settingsNow(db);
    await updateWorkspaceSettingsParsed({
        db,
        settings: { ...now, ...patch(now) },
    });
}

const entries = () => useAgentRevertStore.getState().entries;
const revert = (id: string) => useAgentRevertStore.getState().revertEntry(id);

describeDbTests("configure_show_settings", (it) => {
    beforeEach(() => {
        resetHistorySteps();
        resetAgentRevertEntries();
    });

    it("changes the show's settings with no undo step, keeps the mobile link, and logs a Revert per change", async ({
        db,
    }) => {
        await updateWorkspaceSettingsParsed({
            db,
            settings: { ...(await settingsNow(db)), otmProductionId: 42 },
        });
        const show = showOpened("Fall 2027");
        const group = await getCurrentUndoGroup(db);
        const answer = await run({
            show: show.id,
            show_name: "Fall 2027: Tides",
            default_tempo: 144,
            page_number_offset: 0,
            performer_defaults: { step_off_foot: "right" },
        });
        expect(isJsonSafe(answer.result)).toBe(true);
        expect(answer.result).toMatchObject({
            ok: true,
            summary: "Changed 3 show settings.",
            previous: {
                show_name: null,
                default_tempo: 120,
                page_number_offset: 0,
                "performer_defaults.step_off_foot": null,
            },
            current: {
                show_name: "Fall 2027: Tides",
                default_tempo: 144,
                "performer_defaults.step_off_foot": "right",
            },
            changed: [
                "show_name",
                "default_tempo",
                "performer_defaults.step_off_foot",
            ],
        });
        expect(await getCurrentUndoGroup(db)).toBe(group);
        const stored = await settingsNow(db);
        expect(stored).toMatchObject({
            projectName: "Fall 2027: Tides",
            defaultTempo: 144,
            otmProductionId: 42,
            performerDefaults: { stepOffFoot: "right" },
        });

        const entries = useAgentRevertStore.getState().entries;
        expect(entries.map((e) => [e.category, e.labelKey])).toEqual([
            ["show", "workspaceSettings.performer.stepOffFoot.label"],
            ["show", "workspaceSettings.defaultTempo"],
            ["show", "workspaceSettings.showInfo.projectName"],
        ]);
        // The person's own text isn't shown as a value in the drawer
        expect(entries[2]).not.toHaveProperty("fromValue");
        expect(entries[1]).toMatchObject({ fromValue: 120, toValue: 144 });

        // Reverting the tempo puts back that setting alone, keeping the rest and the mobile link
        const tempo = entries[1]!.id;
        expect(await useAgentRevertStore.getState().revertEntry(tempo)).toBe(
            true,
        );
        expect(await settingsNow(db)).toMatchObject({
            projectName: "Fall 2027: Tides",
            defaultTempo: 120,
            otmProductionId: 42,
        });
        // Show-scoped: a show closing drops them
        useAgentRevertStore.getState().clearShowEntries();
        expect(useAgentRevertStore.getState().entries).toEqual([]);
    });

    it("refuses the mobile production link, unknown settings and playback, changing nothing", async ({
        db,
    }) => {
        const show = showOpened("Fall 2027");
        const before = JSON.stringify(await settingsNow(db));
        expect(
            (await run({ show: show.id, otmProductionId: 7 })).result,
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "otmProductionId",
        });
        expect(
            (await run({ show: show.id, mobile_production_id: 7 })).result,
        ).toMatchObject({ ok: false, code: "invalid_params" });
        expect(
            (await run({ show: show.id, audio_offset: 1 })).result,
        ).toMatchObject({ ok: false, code: "invalid_params" });
        expect((await run({ show: show.id })).result).toMatchObject({
            ok: false,
            code: "invalid_params",
        });
        useIsPlayingStore.setState({ isPlaying: true });
        expect(
            (await run({ show: show.id, default_tempo: 100 })).result,
        ).toMatchObject({ ok: false, code: "playing" });
        expect(JSON.stringify(await settingsNow(db))).toBe(before);
        expect(useAgentRevertStore.getState().entries).toEqual([]);
    });
    it("a Revert leaves a setting the person changed since, saying so; stacked agent changes revert newest first", async ({
        db,
    }) => {
        const show = showOpened("Fall 2027");
        await run({ show: show.id, default_tempo: 130 });
        await personSets(db, () => ({ defaultTempo: 150 }));
        const [tempo] = entries();
        expect(await revert(tempo!.id)).toBe(false);
        expect(entries()[0]).toMatchObject({
            reverted: false,
            lastError:
                "This setting was changed again after the agent's change, so it stays as it is now.",
        });
        expect((await settingsNow(db)).defaultTempo).toBe(150);
        // Revert all too
        await useAgentRevertStore.getState().revertAll();
        expect((await settingsNow(db)).defaultTempo).toBe(150);

        // Two agent changes to one setting: Revert all goes newest first, back to the start
        resetAgentRevertEntries();
        await run({ show: show.id, default_tempo: 100 });
        await run({ show: show.id, default_tempo: 110 });
        expect(entries().map((e) => [e.fromValue, e.toValue])).toEqual([
            [100, 110],
            [150, 100],
        ]);
        await useAgentRevertStore.getState().revertAll();
        expect(entries().every((e) => e.reverted)).toBe(true);
        expect((await settingsNow(db)).defaultTempo).toBe(150);

        // The older one alone, out of turn: the newer change is still there, so it stays
        resetAgentRevertEntries();
        await run({ show: show.id, default_tempo: 100 });
        await run({ show: show.id, default_tempo: 110 });
        expect(await revert(entries()[1]!.id)).toBe(false);
        expect((await settingsNow(db)).defaultTempo).toBe(110);
    });

    it("a Revert puts back one performer default, keeping one the person set beside it", async ({
        db,
    }) => {
        const show = showOpened("Fall 2027");
        await run({
            show: show.id,
            performer_defaults: { step_off_foot: "right" },
        });
        await personSets(db, (s) => ({
            performerDefaults: { ...s.performerDefaults, dotMode: "body" },
        }));
        expect(await revert(entries()[0]!.id)).toBe(true);
        expect((await settingsNow(db)).performerDefaults).toEqual({
            dotMode: "body",
        });
    });

    it("a Revert waits while playing or in Preview, and never writes into another show", async ({
        db,
    }) => {
        const show = showOpened("Fall 2027");
        await run({ show: show.id, default_tempo: 130 });
        const [entry] = entries();
        useIsPlayingStore.setState({ isPlaying: true });
        expect(await revert(entry!.id)).toBe(false);
        expect(entries()[0]!.lastError).toBe("Stop playback first.");
        useIsPlayingStore.setState({ isPlaying: false });
        usePreviewModeStore.setState({ isPreview: true });
        expect(await revert(entry!.id)).toBe(false);
        expect(entries()[0]!.lastError).toBe(
            "Exit Preview to revert this change.",
        );
        usePreviewModeStore.setState({ isPreview: false });
        expect((await settingsNow(db)).defaultTempo).toBe(130);

        // Another show opened: its entries go, and the change itself refuses to run there
        showOpened("Spring 2028");
        expect(entries()).toEqual([]);
        await expect(entry!.revert()).rejects.toThrow(RevertBlockedError);
        expect((await settingsNow(db)).defaultTempo).toBe(130);
    });

    it("checks Preview and playback before the parameters, then a stale revision first, and names what an empty request lacks", async ({
        db,
    }) => {
        const show = showOpened("Fall 2027");
        const before = JSON.stringify(await settingsNow(db));
        usePreviewModeStore.setState({ isPreview: true });
        expect(
            (await run({ show: show.id, default_tempo: "fast" })).result,
        ).toMatchObject({ ok: false, code: "read_only_view" });
        // A revision that's still current: Preview is the reason
        expect(
            (
                await run({
                    show: show.id,
                    expect_revision: showRevision(),
                    default_tempo: 100,
                })
            ).result,
        ).toMatchObject({ ok: false, code: "read_only_view" });
        // One that isn't: stale first (ADR 0022 §4)
        expect(
            (
                await run({
                    show: show.id,
                    expect_revision: -1,
                    default_tempo: 100,
                })
            ).result,
        ).toMatchObject({ ok: false, code: "stale_revision" });
        usePreviewModeStore.setState({ isPreview: false });

        expect(
            (await run({ show: show.id, performer_defaults: {} })).result,
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "performer_defaults",
            expected: expect.stringContaining("step_off_foot"),
        });
        expect(
            (await run({ show: show.id, otmProductionId: 7 })).result,
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "otmProductionId",
            expected: expect.stringContaining("show_name"),
        });
        expect(JSON.stringify(await settingsNow(db))).toBe(before);
    });
});
