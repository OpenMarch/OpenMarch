import { afterEach, beforeEach, expect, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describeDbTests, type DbConnection } from "@/test/base";
import {
    callAgentTool,
    expectSameRefusal,
    openShowForTools,
    type ToolResult,
} from "@/test/agentHarness";
import {
    getCurrentUndoGroup,
    performRedo,
    performUndo,
} from "@/db-functions/history";
import { addShowAssetInTransaction } from "@/db-functions/showAssets";
import { getStoredVenueSettings } from "@/db-functions/view3dVenue";
import { uniformPackModes } from "@/hooks/queries/useUniformPack";
import { venuePickMutationOptions } from "@/hooks/queries/useVenueSettings";
import { showAssetRefValue } from "@/showAssets/ref";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import type { VenueChange } from "@/view3d/core/venueChange";
import { venueSettingsSchema } from "@/view3d/core/venueSettings";
import { UNIFORM_PACK_PART } from "@/view3d/core/uniformPack/format";
import { parseVenuePickBase } from "@/view3d/sync/venuePick";
import { useVenueRequest } from "@/view3d/window/overlay/VenueControls";
import { useCustomUniformsStore } from "@/view3d/window/uniformArtworkPreview";
import { runCommand } from "../runCommand";
import { setVenueCommand } from "../setVenue";

/**
 * set_venue and get_3d_setup against the person's own path: the 3D View's controls build the
 * venue with `useVenueRequest`, and the editor saves it as its venue-change handler does
 * (`useView3dPublisher` → `venuePickMutationOptions`). The show is `marchersAndPages`, on a
 * football field with nothing stored for its venue.
 */

// Imported uniforms' modes are read in a worker, which tests don't have
vi.mock("@/hooks/queries/useUniformPack", async (importOriginal) => ({
    ...(await importOriginal<object>()),
    uniformPackModes: vi.fn(async () => ["on", "off"]),
}));

let saved: Promise<unknown> | undefined;

beforeEach(() => {
    Object.defineProperty(window, "view3d", {
        configurable: true,
        writable: true,
        value: {
            // what the editor does with the window's request
            requestVenueChange: (settings: unknown, base?: unknown) => {
                saved = venuePickMutationOptions(new QueryClient()).mutationFn!(
                    {
                        settings: venueSettingsSchema.parse(settings),
                        base: parseVenuePickBase(base),
                    },
                    undefined as never,
                );
            },
        },
    });
});

afterEach(() => {
    stopTimelineResolver();
    useCustomUniformsStore.setState({ enabled: true });
    useIsPlayingStore.setState({ isPlaying: false });
    usePreviewModeStore.setState({ isPreview: false });
});

/** The person's picks in the 3D View's settings, each its own undo step */
async function personPicks(changes: VenueChange[]) {
    for (const change of changes) {
        const qc = new QueryClient({
            defaultOptions: { queries: { retry: false } },
        });
        const { result, unmount } = renderHook(() => useVenueRequest(), {
            wrapper: ({ children }) => (
                <QueryClientProvider client={qc}>
                    {children}
                </QueryClientProvider>
            ),
        });
        await waitFor(() => expect(result.current.settings).toBeDefined());
        saved = undefined;
        await act(async () => result.current.request(change));
        expect(saved).toBeDefined();
        await saved;
        unmount();
    }
}

const look = async (db: DbConnection) =>
    (await getStoredVenueSettings({ db })) ?? null;

/**
 * The person's picks and the agent's one call make the same venue; the agent's is one undo step
 * that undoes, redoes and undoes cleanly
 */
async function expectSameLook(
    db: DbConnection,
    picks: VenueChange[],
    args: Record<string, unknown>,
) {
    const { call } = await openShowForTools(db);
    const initial = await look(db);
    await personPicks(picks);
    const personLook = await look(db);
    expect(personLook).not.toEqual(initial);
    for (let i = 0; i < picks.length; i++) await performUndo(db);
    expect(await look(db)).toEqual(initial);

    const group = await getCurrentUndoGroup(db);
    const dry = await runCommand(setVenueCommand, args, {
        surface: "agent",
        db,
        dryRun: true,
    });
    expect(dry.result).toMatchObject({
        ok: true,
        summary: "Would set the show's 3D look.",
        dryRun: true,
    });
    expect(await look(db)).toEqual(initial);
    const res = await call("set_venue", args);
    expect(res, JSON.stringify(res)).toMatchObject({
        ok: true,
        summary: "Set the show's 3D look.",
    });
    expect(await getCurrentUndoGroup(db)).toBe(group + 1);
    expect(await look(db)).toEqual(personLook);
    for (const [step, state] of [
        [performUndo, initial],
        [performRedo, personLook],
        [performUndo, initial],
    ] as const) {
        await step(db);
        expect(await look(db)).toEqual(state);
    }
    // Again: nothing changes, and no step
    await performRedo(db);
    expect(await call("set_venue", args)).toMatchObject({
        ok: true,
        summary: "Nothing changed: it was already that way.",
    });
    expect(await getCurrentUndoGroup(db)).toBe(group + 1);
    return call;
}

/** An imported uniform in the show, each a new file; its modes come from the mock above */
let packs = 0;
async function importUniform(db: DbConnection, name: string) {
    const { ref } = await db.transaction(
        async (tx) =>
            await addShowAssetInTransaction({
                tx,
                asset: {
                    kind: "uniform",
                    name,
                    parts: { [UNIFORM_PACK_PART]: new Uint8Array([++packs]) },
                },
            }),
    );
    return showAssetRefValue(ref);
}

describeDbTests("set_venue", (it) => {
    it("makes the 3D View settings' picks, as one undo step", async ({
        db,
        marchersAndPages: _,
    }) => {
        await expectSameLook(
            db,
            [
                { kind: "kit", kit: "markDiesel" },
                { kind: "lighting", lighting: "night" },
                { kind: "fieldLines", fieldLines: "stadium" },
                { kind: "params", params: { homeColor: "#11aa33" } },
                { kind: "params", params: { endZoneText: "TIGERS" } },
                { kind: "uniforms", uniforms: "fade" },
                { kind: "guardUniforms", guardUniforms: "prism" },
                { kind: "brassFinish", brassFinish: "silver" },
                { kind: "tuba", tuba: "sousaphone" },
            ],
            {
                venue: "markDiesel",
                lighting: "night",
                field_lines: "stadium",
                // lowercased, as the color field commits it
                crowd_colors: { home: "#11AA33" },
                end_zones: { text: " TIGERS " },
                band_uniform: "fade",
                guard_uniform: "prism",
                brass: "silver",
                tuba: "sousaphone",
            },
        );
    });

    it("dresses the band in an imported uniform and its mode, and reads it back", async ({
        db,
        marchersAndPages: _,
    }) => {
        const value = await importUniform(db, "Home uniform");
        const call = await expectSameLook(
            db,
            [
                { kind: "uniformArtwork", uniformArtwork: value as never },
                { kind: "uniformMode", uniformMode: "off" },
            ],
            { band_uniform: "Home uniform", uniform_mode: "off" },
        );
        expect(await callAgentTool("get_3d_setup", {})).toMatchObject({
            ok: true,
            look: {
                band_uniform: value,
                uniform_mode: "off",
                field_lines: "show",
                crowd: true,
            },
            choices: {
                uniforms: [{ name: "Home uniform", value }],
                uniform_modes: ["on", "off"],
                lighting: ["day", "dusk", "night"],
            },
        });
        // A mode the uniform doesn't have names the ones it does
        expect(
            await call("set_venue", { uniform_mode: "jackets" }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "uniform_mode",
            expected: "on, off",
        });
        // Asking for the mode it wears, or a new uniform's first, adds no step
        await call("set_venue", { band_uniform: "fade" });
        const group = await getCurrentUndoGroup(db);
        const back = { band_uniform: value, uniform_mode: "on" };
        expect(await call("set_venue", back)).toMatchObject({ ok: true });
        expect((await look(db))!.uniformMode).toBeUndefined();
        expect(await call("set_venue", { uniform_mode: "on" })).toMatchObject({
            summary: "Nothing changed: it was already that way.",
        });
        expect(await getCurrentUndoGroup(db)).toBe(group + 1);
        // Two uniforms by one name: the agent gives a value instead
        const twin = await importUniform(db, "Home uniform");
        expect(
            await call("set_venue", { band_uniform: "Home uniform" }),
        ).toMatchObject({ ok: false, expected: `${value}, ${twin}` });
        // "Band wears" shows only for two modes or more
        vi.mocked(uniformPackModes).mockResolvedValueOnce(["only"]);
        expect(await call("set_venue", { uniform_mode: "only" })).toMatchObject(
            { ok: false, param: "uniform_mode" },
        );
    });

    it("dresses the band in the sample uniform", async ({
        db,
        marchersAndPages: _,
    }) => {
        await expectSameLook(
            db,
            [{ kind: "uniformArtwork", uniformArtwork: "sample" }],
            { band_uniform: "sample" },
        );
    });

    it("refuses what the 3D View doesn't offer here, naming what it does, dry run or not", async ({
        db,
        marchersAndPages: _,
    }) => {
        const { call } = await openShowForTools(db);
        const before = await look(db);
        const cases: [Record<string, unknown>, Record<string, unknown>][] = [
            // gym's lighting is house or show
            [
                { venue: "gym", lighting: "night" },
                { param: "lighting", expected: "house, show" },
            ],
            // only a venue with its own field paints the stadium's lines
            [
                { venue: "hs", field_lines: "stadium" },
                { param: "field_lines", expected: "markDiesel" },
            ],
            // indoor floors have no end zones
            [
                { venue: "arena", end_zones: { color: "#ffffff" } },
                { param: "end_zones" },
            ],
            // a football field doesn't fit Nightpound's floor
            [{ venue: "nightpound" }, { param: "venue" }],
            // agents can't import uniforms
            [
                { band_uniform: "Away uniform" },
                {
                    param: "band_uniform",
                    reason: expect.stringContaining("can't import"),
                },
            ],
            [{ uniform_mode: "off" }, { param: "uniform_mode" }],
            // blank has no stands, and the colors show only with the crowd on
            // ...and names only venues the field fits, so not Nightpound
            [
                { venue: "blank", crowd: true },
                {
                    param: "crowd",
                    expected: expect.not.stringContaining("nightpound"),
                },
            ],
            [
                { crowd: false, crowd_colors: { home: "#ffffff" } },
                { param: "crowd_colors" },
            ],
            [{ end_zones: {} }, { param: "end_zones" }],
        ];
        for (const [args, expected] of cases)
            await expectSameRefusal(
                db,
                setVenueCommand,
                args,
                () => call("set_venue", args),
                { code: "invalid_params", ...expected },
            );
        const tooBig = (await call("set_venue", {
            venue: "nightpound",
        })) as ToolResult & { expected: string };
        expect(tooBig.expected.split(", ")).toContain("college");
        expect(tooBig.expected.split(", ")).not.toContain("nightpound");

        // Custom uniforms off: the picker offers the built-in ones only
        await importUniform(db, "Home uniform");
        useCustomUniformsStore.setState({ enabled: false });
        for (const args of [
            { band_uniform: "sample" },
            { band_uniform: "Home uniform" },
            { uniform_mode: "on" },
        ])
            await expectSameRefusal(
                db,
                setVenueCommand,
                args,
                () => call("set_venue", args),
                { reason: expect.stringContaining("Custom uniforms") },
            );
        expect(await callAgentTool("get_3d_setup", {})).toMatchObject({
            choices: { uniforms: [], uniform_modes: [] },
        });

        // As every write: not while playing or in Preview, nor on a stale revision
        const write = { crowd: false };
        expect(
            await call("set_venue", { ...write, expect_revision: -1 }),
        ).toMatchObject({ code: "stale_revision" });
        useIsPlayingStore.setState({ isPlaying: true });
        expect(await call("set_venue", write)).toMatchObject({
            code: "playing",
        });
        useIsPlayingStore.setState({ isPlaying: false });
        usePreviewModeStore.setState({ isPreview: true });
        expect(await call("set_venue", write)).toMatchObject({
            code: "read_only_view",
        });
        expect(await look(db)).toEqual(before);
    });
});
