/**
 * The picked Position cue's commands: planned from the last edit, and not made while the show plays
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
import { useCueSelectionStore } from "../cueSelectionStore";
import { useCueCommands } from "../useCueCommands";
import type { EditorCues } from "../useShowCues";

const COUNTS = 48;
const PEOPLE = 6;
const beats = [
    { id: 1, position: 0, duration: 0 },
    ...Array.from({ length: COUNTS }, (_, c) => ({
        id: 100 + c,
        position: c + 1,
        duration: 0.5,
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
        act(() => useCueSelectionStore.getState().pick(show.cues[0]!));
        await act(async () => commands.current.setChangeCounts(4));
        expect(written).toEqual([]);
    });
});
