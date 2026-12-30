/**
 * The picked Position cue's commands: planned from the last edit, not made while the show plays,
 * and no slower with every render that reads them.
 */
import { act, cleanup, renderHook } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TolgeeProvider } from "@tolgee/react";
import type { ReactNode } from "react";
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
import type { DatabaseCue } from "@/db-functions/cues";
import type { CueEdit } from "@/hooks/queries/useCues";
import type Marcher from "@/global/classes/Marcher";
import { compileShowCues } from "../showCues";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { useCueSelectionStore } from "../cueSelectionStore";
import { useCueCommands } from "../useCueCommands";
import type { EditorCues } from "../useShowCues";
import { cueLeastLength } from "../position";

const COUNTS = 48;
const PEOPLE = 6;
const FASTER = 28;
const beats = [
    { id: 1, position: 0, duration: 0 },
    ...Array.from({ length: COUNTS }, (_, c) => ({
        id: 100 + c,
        position: c + 1,
        // twice as fast from count 28 on
        duration: c < FASTER ? 0.5 : 0.25,
    })),
];
const marchers = Array.from(
    { length: PEOPLE },
    (_, i) =>
        ({
            id: i + 1,
            section: "Rifle",
            drill_prefix: "R",
            drill_order: i + 1,
            name: "",
            type: "marcher",
        }) as unknown as Marcher,
);

let show: EditorCues;
let playing = false;
const written: CueEdit[] = [];
let plans = 0;

vi.mock("@/hooks/queries/useCues", async (original) => ({
    ...(await original<typeof import("@/hooks/queries/useCues")>()),
    // Written, and never read back: the time between an edit and the show having it
    editCuesMutationOptions: () => ({
        mutationFn: async (edit: CueEdit) => {
            written.push(edit);
        },
    }),
}));
vi.mock("../useShowCues", async (original) => ({
    ...(await original<typeof import("../useShowCues")>()),
    useShowCues: () => show,
}));
vi.mock("@/hooks/useTimingObjects", () => ({
    useTimingObjects: () => ({ beats }),
}));
vi.mock("@/context/SelectedMarchersContext", () => ({
    useSelectedMarchers: () => ({ selectedMarchers: marchers }),
}));
vi.mock("@/items/lockedItems", async (original) => {
    const none = new Set<number>();
    return {
        ...(await original<typeof import("@/items/lockedItems")>()),
        useLockedIds: () => none,
    };
});
vi.mock("@/context/IsPlayingContext", () => ({
    useIsPlaying: () => ({ isPlaying: playing }),
}));
vi.mock("@/view3d/core/marchers/hornChannel", async (original) => {
    const actual =
        await original<typeof import("@/view3d/core/marchers/hornChannel")>();
    return {
        ...actual,
        planHornChannel: (
            ...args: Parameters<typeof actual.planHornChannel>
        ) => {
            plans += 1;
            return actual.planHornChannel(...args);
        },
    };
});

const cue = (
    id: number,
    count: number,
    value: string,
    extra: Partial<DatabaseCue> = {},
): DatabaseCue => ({
    id,
    type: "position",
    beatId: 100 + count,
    value: `builtin:rifle.${value}`,
    settings: {},
    length: null,
    transition: null,
    marcherIds: marchers.map((m) => m.id),
    label: null,
    notes: null,
    createdAt: `2026-12-12 10:00:0${id}`,
    updatedAt: "",
    ...extra,
});
const showOf = (cues: DatabaseCue[]): EditorCues =>
    ({
        ...compileShowCues(marchers, beats, cues),
        cues,
        marchers,
        flags: [],
        values: [],
        propIds: new Set<number>(),
    }) as EditorCues;

const wrapper = ({ children }: { children: ReactNode }) => (
    <TolgeeProvider tolgee={tolgee}>
        <QueryClientProvider client={new QueryClient()}>
            {children}
        </QueryClientProvider>
    </TolgeeProvider>
);
const commandsOn = (cues: DatabaseCue[], picked: number) => {
    show = showOf(cues);
    useCueSelectionStore.getState().pick(cues.find((c) => c.id === picked)!);
    return renderHook(() => useCueCommands(), { wrapper }).result;
};

beforeAll(async () => {
    await tolgee.run();
});
beforeEach(() => {
    written.length = 0;
    playing = false;
    useTimelineSelectionStore.setState({ playheadBeat: 1 });
    plans = 0;
});
afterEach(cleanup);

describe("the picked Position cue's commands", () => {
    // a 6 at 120 beats a minute is 3 counts
    const six = cue(2, 12, "toss", { length: 3, settings: { turns: 6 } });

    it("a value chosen right after a toss's number was typed keeps that number", async () => {
        const commands = commandsOn([six], 2);
        await act(async () => {
            commands.current.setTossNumber(2);
            commands.current.setCueValue("builtin:rifle.parallelToss");
        });
        expect(written).toHaveLength(2);
        expect(written[0]!.modifiedCues[0]).toMatchObject({
            settings: { turns: 2 },
        });
        expect(written[1]!.modifiedCues[0]).toMatchObject({
            value: "builtin:rifle.parallelToss",
            // from the six it would be a parallel toss's most, 3
            settings: { turns: 2 },
        });
    });

    it("natural length right after a number was typed is the new number's", async () => {
        const commands = commandsOn(
            [cue(2, 12, "toss", { length: 8, settings: { turns: 6 } })],
            2,
        );
        await act(async () => {
            commands.current.setTossNumber(10);
            commands.current.setNaturalLength();
        });
        expect(written.at(-1)!.modifiedCues).toEqual([{ id: 2, length: 5 }]);
    });

    it("an edit read back is planned from what was read", async () => {
        show = showOf([six]);
        useCueSelectionStore.getState().pick(six);
        const { result, rerender } = renderHook(() => useCueCommands(), {
            wrapper,
        });
        await act(async () => result.current.setTossNumber(2));
        // undone since: the show has its six again
        show = showOf([{ ...six }]);
        rerender();
        await act(async () =>
            result.current.setCueValue("builtin:rifle.parallelToss"),
        );
        expect(written.at(-1)!.modifiedCues[0]!.settings).toEqual({ turns: 3 });
    });

    it("a toss moved right after its number was typed takes the new number's length where it lands", async () => {
        const commands = commandsOn([six], 2);
        await act(async () => {
            commands.current.setTossNumber(10);
            commands.current.moveTo(100 + FASTER);
        });
        expect(written.at(-1)!.modifiedCues).toEqual([
            { id: 2, beatId: 100 + FASTER, length: 10 },
        ]);
    });

    it("a length set right after a value is held to what that value needs", async () => {
        const commands = commandsOn([six], 2);
        await act(async () => {
            commands.current.setCueValue("builtin:rifle.flourish");
            commands.current.setLength(2);
        });
        // a flourish needs 3
        expect(written).toHaveLength(1);
    });

    it("a cue ended at the playhead right after it moved ends there", async () => {
        useTimelineSelectionStore.setState({ playheadBeat: 21 });
        const commands = commandsOn([six], 2);
        const count = commands.current.count!;
        await act(async () => {
            commands.current.moveTo(100 + count - 4);
            commands.current.endAtPlayhead();
        });
        expect(written.at(-1)!.modifiedCues).toEqual([{ id: 2, length: 4 }]);
    });

    it("performers added right after a move leave the cue they have on the new count", async () => {
        const few = { ...six, marcherIds: [1, 2] };
        const there = cue(3, 20, "toss", {
            length: 3,
            settings: { turns: 6 },
            marcherIds: [3, 4, 5, 6],
        });
        const commands = commandsOn([few, there], 2);
        await act(async () => {
            commands.current.moveTo(there.beatId);
            commands.current.editPerformers("add");
        });
        const added = written.at(-1)!;
        expect(added.modifiedCues).toContainEqual(
            expect.objectContaining({ id: 2, marcherIds: [1, 2, 3, 4, 5, 6] }),
        );
        expect(added.deletedCueIds).toEqual([3]);
    });

    it("nothing edits a cue just deleted, or one just emptied of its performers", async () => {
        for (const remove of ["deleteCue", "editPerformers"] as const) {
            written.length = 0;
            const commands = commandsOn([{ ...six }], 2);
            const at = commands.current;
            await act(async () => {
                if (remove === "deleteCue") at.deleteCue();
                else at.editPerformers("remove");
                at.setTossNumber(2);
                at.moveTo(100 + 20);
                at.setLength(8);
                at.deleteCue();
            });
            expect(written).toEqual([
                { deletedCueIds: [2], modifiedCues: [], newCues: [] },
            ]);
            cleanup();
        }
    });

    it("an edit that was undone before the cues were read again isn't planned from", async () => {
        const commands = commandsOn([six], 2);
        await act(async () => commands.current.setTossNumber(2));
        // written and settled, and the cues are the ones they were: undone since
        await act(async () =>
            commands.current.setCueValue("builtin:rifle.parallelToss"),
        );
        expect(written.at(-1)!.modifiedCues[0]!.settings).toEqual({ turns: 3 });
    });

    it("a position set right after a cue moved starts from where they are now", async () => {
        useTimelineSelectionStore.setState({ playheadBeat: 21 });
        const spin = cue(2, 30, "dropSpin", { length: 4 });
        const commands = commandsOn([spin], 2);
        const count = commands.current.count!;
        await act(async () => {
            // two counts after the playhead: room for a toss of two counts, not three
            commands.current.moveTo(100 + count + 2);
            commands.current.setPosition("builtin:rifle.toss", 6);
        });
        expect(written.at(-1)!.newCues).toEqual([
            expect.objectContaining({ length: 2 }),
        ]);
    });

    it("change nothing while the show plays", async () => {
        playing = true;
        const commands = commandsOn(
            [cue(1, 4, "vertical"), { ...six, length: 8 }],
            2,
        );
        await act(async () => {
            commands.current.setTossNumber(2);
            commands.current.setCueValue("builtin:rifle.vertical");
            commands.current.setNaturalLength();
        });
        await act(async () => {
            commands.current.moveTo(120);
            commands.current.setLength(4);
            commands.current.editPerformers("remove");
            commands.current.deleteCue();
        });
        act(() => useCueSelectionStore.getState().pick(show.cues[0]!));
        await act(async () => commands.current.setChangeCounts(4));
        expect(written).toEqual([]);
    });

    it("plan each performer once for a figure's least length, however often it is asked", () => {
        const flourish = cue(2, 12, "flourish", { length: 5 });
        const cone = {
            ...cue(3, 20, "x", { length: 5 }),
            value: "builtin:flag.cone",
        };
        const flags = {
            ...cue(9, 0, "x"),
            type: "equipment",
            value: "builtin:equipment.flag",
        } as DatabaseCue;
        for (const [cues, picked] of [
            [[flourish], 2],
            [[flags, cone], 3],
        ] as const) {
            plans = 0;
            const commands = commandsOn([...cues], picked);
            // as the action handlers read them, on every render
            for (let render = 0; render < 3; render += 1) {
                commands.current.leastLength();
                commands.current.edited("add");
                commands.current.addSkipped();
                commands.current.endToPlayhead();
                commands.current.naturalLength();
            }
            // and as a drag of its start edge does, count by count
            const at = show.cues.find((c) => c.id === picked)!;
            for (const beat of [111, 112, 113, 114])
                cueLeastLength(show, at, beat);
            expect(plans).toBeLessThanOrEqual(PEOPLE);
        }
    });
});
