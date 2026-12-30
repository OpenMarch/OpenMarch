import { act, cleanup, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, expect, vi } from "vitest";
import { describeDbTests, type DbConnection } from "@/test/base";
import { harnessQueryClient, setUpFeature } from "@/test/featureHarness";
import tolgee from "@/global/singletons/Tolgee";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import { EditorActionHandlers } from "@/shortcuts/ActionHandlers";
import { getCues } from "@/db-functions/cues";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { useWorkspaceModeStore } from "@/stores/WorkspaceModeStore";
import { isActionEnabled, runAction } from "@/shortcuts/registry";
import type { CueChoice } from "../cueChoice";
import { transitionForTurn } from "../cueEdges";
import { useCueSelectionStore } from "../cueSelectionStore";
import { useCueStepStore } from "../cueStepStore";
import { latestCueCommands } from "../latestCueCommands";

/**
 * Step entry (docs/timeline/ui.md, UI-34) through the real cue commands and a real file: an entry
 * lands on the playhead's count, the cue it makes isn't left picked, and the playhead moves on by
 * the entry's counts. With the switch off, while the show plays, and for an entry that changes
 * the picked cue, everything is as it was.
 */

const app = vi.hoisted(() => ({ client: (): unknown => null }));
vi.mock("@/global/queryClient", () => ({
    get queryClient() {
        return app.client();
    },
}));
app.client = harnessQueryClient;

beforeAll(async () => {
    await tolgee.run();
});

beforeEach(() => {
    useWorkspaceModeStore.setState({ workMode: "animate" });
    useCueStepStore.getState().setOn(true);
});

afterEach(() => {
    cleanup();
    stopTimelineResolver();
    act(() => {
        useCueStepStore.getState().setOn(false);
        useCueSelectionStore.getState().pick(null);
        useIsPlayingStore.getState().setIsPlaying(false);
        useWorkspaceModeStore.setState({ workMode: "write" });
    });
    vi.restoreAllMocks();
});

const PAGE = 2;
const rifle: CueChoice = { kind: "equipment", choice: "rifle" };
const flag: CueChoice = { kind: "equipment", choice: "flag" };
const RIFLE = "builtin:equipment.rifle";
const FLAG = "builtin:equipment.flag";

const playhead = () => useTimelineSelectionStore.getState().playheadBeat;
const commands = () => latestCueCommands()!;
const cuesOf = async (db: DbConnection) =>
    (await getCues({ db })).map(
        ({ type, beatId, value, length, transition }) => ({
            type,
            beatId,
            value,
            length,
            transition,
        }),
    );

describeDbTests("Step entry through the cue commands", (it) => {
    /** Two performers selected on a page, with the cue commands ready to take an entry */
    const setUp = async (marcherIds: readonly number[]) => {
        await setUpFeature(<EditorActionHandlers />, PAGE, marcherIds);
        await waitFor(() =>
            expect(latestCueCommands()?.canChoose("equipment")).toBe(true),
        );
        return { at: playhead(), beatId: commands().beatId! };
    };
    const enter = async (
        db: DbConnection,
        choice: CueChoice,
        expected: number,
    ) => {
        act(() => {
            commands().choose(choice);
        });
        await waitFor(async () =>
            expect(await cuesOf(db)).toHaveLength(expected),
        );
        // The commands have seen what was written
        await waitFor(() =>
            expect(commands().show?.cues).toHaveLength(expected),
        );
    };

    it("an entry lands on the playhead's count, isn't left picked, and the playhead moves on one count", async ({
        db,
        marchersAndPages,
    }) => {
        const ids = marchersAndPages.expectedMarchers
            .slice(0, 2)
            .map((m) => m.id);
        const { at, beatId } = await setUp(ids);
        expect(commands().stepAfter(rifle)).toEqual({ to: at + 1, counts: 1 });

        await enter(db, rifle, 1);
        expect(await cuesOf(db)).toEqual([
            {
                type: "equipment",
                beatId,
                value: RIFLE,
                length: null,
                transition: null,
            },
        ]);
        expect(playhead()).toBe(at + 1);
        expect(useCueSelectionStore.getState().cueId).toBeNull();
        // Nothing is being changed there, so the next entry adds too
        expect(commands().editing).toBeNull();

        // The next entry is a second cue on the next count, not a change to the first
        await enter(db, flag, 2);
        const cues = await cuesOf(db);
        expect(cues.map((c) => c.value)).toEqual([RIFLE, FLAG]);
        expect(cues[1]!.beatId).not.toBe(beatId);
        expect(playhead()).toBe(at + 2);
        expect(useCueSelectionStore.getState().cueId).toBeNull();
    });

    it("an entry with counts steps by them: how long it lasts, or the turn it takes", async ({
        db,
        marchersAndPages,
    }) => {
        const ids = marchersAndPages.expectedMarchers
            .slice(0, 2)
            .map((m) => m.id);
        const { at } = await setUp(ids);
        await enter(db, { ...rifle, length: 4 }, 1);
        expect((await cuesOf(db))[0]).toMatchObject({
            value: RIFLE,
            length: 4,
        });
        expect(playhead()).toBe(at + 4);

        await enter(
            db,
            {
                kind: "facing",
                choice: { kind: "back" },
                transition: transitionForTurn(2),
            },
            2,
        );
        expect((await cuesOf(db))[1]).toMatchObject({
            type: "facing",
            transition: transitionForTurn(2),
        });
        expect(playhead()).toBe(at + 6);
    });

    it("an entry that writes nothing still steps, so a run keeps its counts", async ({
        db,
        marchersAndPages,
    }) => {
        const ids = marchersAndPages.expectedMarchers
            .slice(0, 2)
            .map((m) => m.id);
        const { at } = await setUp(ids);
        await enter(db, rifle, 1);
        expect(playhead()).toBe(at + 1);
        // Back on the count of the cue just made, which isn't picked: the same entry again
        // has nothing to write there
        act(() => {
            useTimelineSelectionStore.getState().seekKeepingStart(at);
        });
        await waitFor(() => expect(commands().chosen(rifle)).toBe(true));
        expect(commands().editing).toBeNull();
        expect(commands().planChoice(rifle)).toBeNull();
        act(() => {
            commands().choose(rifle);
        });
        expect(playhead()).toBe(at + 1);
        await enter(db, flag, 2);
        expect(playhead()).toBe(at + 2);
        expect((await cuesOf(db)).map((c) => c.value)).toEqual([RIFLE, FLAG]);
    });

    it("off, an entry is as it was: the cue it makes is picked and the playhead stays", async ({
        db,
        marchersAndPages,
    }) => {
        act(() => {
            useCueStepStore.getState().setOn(false);
        });
        const ids = marchersAndPages.expectedMarchers
            .slice(0, 2)
            .map((m) => m.id);
        const { at } = await setUp(ids);
        expect(commands().stepAfter(rifle)).toBeNull();
        await enter(db, { ...rifle, length: 4 }, 1);
        await waitFor(() =>
            expect(useCueSelectionStore.getState().cueId).not.toBeNull(),
        );
        expect(playhead()).toBe(at);
    });

    it("an entry that changes the picked cue doesn't step, and the cue stays picked", async ({
        db,
        marchersAndPages,
    }) => {
        // Made with the switch off, so it is picked, with the playhead on its start
        act(() => {
            useCueStepStore.getState().setOn(false);
        });
        const ids = marchersAndPages.expectedMarchers
            .slice(0, 2)
            .map((m) => m.id);
        const { at, beatId } = await setUp(ids);
        await enter(db, rifle, 1);
        await waitFor(() => expect(commands().editing).not.toBeNull());
        const picked = useCueSelectionStore.getState().cueId;

        act(() => {
            useCueStepStore.getState().setOn(true);
        });
        await waitFor(() => expect(commands().stepAfter(flag)).toBeNull());
        act(() => {
            commands().choose(flag);
        });
        await waitFor(async () =>
            expect((await cuesOf(db))[0]!.value).toBe(FLAG),
        );
        expect(await cuesOf(db)).toEqual([
            {
                type: "equipment",
                beatId,
                value: FLAG,
                length: null,
                transition: null,
            },
        ]);
        expect(playhead()).toBe(at);
        expect(useCueSelectionStore.getState().cueId).toBe(picked);
    });

    it("while the show plays, and outside Animate, nothing steps", async ({
        db: _db,
        marchersAndPages,
    }) => {
        const ids = marchersAndPages.expectedMarchers
            .slice(0, 2)
            .map((m) => m.id);
        const { at } = await setUp(ids);
        expect(commands().stepAfter(rifle)).toEqual({ to: at + 1, counts: 1 });
        act(() => {
            useIsPlayingStore.getState().setIsPlaying(true);
        });
        await waitFor(() => expect(commands().stepAfter(rifle)).toBeNull());
        act(() => {
            useIsPlayingStore.getState().setIsPlaying(false);
        });
        await waitFor(() => expect(commands().stepAfter(rifle)).not.toBeNull());
        act(() => {
            useWorkspaceModeStore.setState({ workMode: "write" });
        });
        await waitFor(() => expect(commands().stepAfter(rifle)).toBeNull());
    });

    it("the switch is an action: it toggles in Animate, and is off outside it", async ({
        db: _db,
        marchersAndPages,
    }) => {
        const ids = marchersAndPages.expectedMarchers
            .slice(0, 1)
            .map((m) => m.id);
        await setUp(ids);
        await waitFor(() => expect(isActionEnabled("cueStepEntry")).toBe(true));
        act(() => {
            runAction("cueStepEntry");
        });
        expect(useCueStepStore.getState().on).toBe(false);
        act(() => {
            runAction("cueStepEntry");
        });
        expect(useCueStepStore.getState().on).toBe(true);
        act(() => {
            useWorkspaceModeStore.setState({ workMode: "write" });
        });
        await waitFor(() =>
            expect(isActionEnabled("cueStepEntry")).toBe(false),
        );
    });
});
