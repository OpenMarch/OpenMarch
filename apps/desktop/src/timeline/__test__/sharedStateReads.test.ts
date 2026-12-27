import { describe, expect, it, vi } from "vitest";
import { createResolver } from "@openmarch/core";
import type { HeldMark } from "@/db-functions/timelineHeldMarks";
import { readMarcherStates } from "../marcherState";
import { resolverSpans } from "../timelineStore";
import { sharedStateReads } from "../useHeldMarks";

/**
 * The inspector, the timeline and the hold actions all read the selection's state in one render:
 * it is worked out once, and again as soon as anything it is read from changes.
 */

/** Three marchers from home, each with one direct move of its own over beats 1 to `moveEnd`. */
const makeResolver = (moveEnd = 9) => {
    const ids = [1, 2, 3];
    const assignment = (id: number, end: number) => ({
        id,
        marcher: id,
        transition: id,
        slot: 0,
        start: 1,
        end,
        layer: 0,
    });
    const transition = (id: number, end: number) => ({
        id,
        start: 1,
        end,
        dest: null,
        points: [[id, 8] as [number, number]],
        slots: 1,
        style: "direct" as const,
        order: "inherit" as const,
        params: null,
    });
    const resolver = createResolver({
        marchers: ids.map((id) => ({ id, home: [id, 0] })),
        shapes: {},
        transitions: Object.fromEntries(
            ids.map((id) => [id, transition(id, moveEnd)]),
        ),
        assignments: ids.map((id) => assignment(id, moveEnd)),
    });
    /** An edit: marcher `id`'s move ends on `end` instead. */
    const endMoveOn = (id: number, end: number) =>
        resolver.notify({
            changes: [
                {
                    table: "transitions",
                    rowId: id,
                    before: transition(id, moveEnd),
                    after: transition(id, end),
                },
                {
                    table: "assignments",
                    rowId: id,
                    before: assignment(id, moveEnd),
                    after: assignment(id, end),
                },
            ],
        });
    return { resolver, endMoveOn };
};
const mark = (marcherId: number): HeldMark =>
    ({ id: marcherId, marcherId, start: 9, end: 17, style: null }) as HeldMark;

describe("sharedStateReads", () => {
    it("works the same selection out once, whoever's array asks", () => {
        const { resolver } = makeResolver();
        const spanInfos = vi.spyOn(resolver, "spanInfos");
        const marks = [mark(1)];
        const first = sharedStateReads(resolver, 1, [1, 2], marks);
        expect(sharedStateReads(resolver, 1, [1, 2], marks)).toBe(first);
        expect(spanInfos).toHaveBeenCalledTimes(2);
        expect(first).toEqual(
            readMarcherStates(
                [1, 2],
                (id) => resolverSpans(resolver, id),
                marks,
            ),
        );
    });

    it.each<[string, number, number[], HeldMark[] | null]>([
        ["another selection", 1, [1, 3], null],
        ["one more marcher", 1, [1, 2, 3], null],
        ["one fewer", 1, [1], null],
        ["nobody", 1, [], null],
        ["another order", 1, [2, 1], null],
        ["a new version", 2, [1, 2], null],
        ["new marks", 1, [1, 2], [mark(2)]],
    ])("works it out again for %s", (_, version, ids, newMarks) => {
        const { resolver } = makeResolver();
        const marks = [mark(1)];
        const first = sharedStateReads(resolver, 1, [1, 2], marks);
        const next = sharedStateReads(
            resolver,
            version,
            ids,
            newMarks ?? marks,
        );
        expect(next).not.toBe(first);
        expect(next).toEqual(
            readMarcherStates(
                ids,
                (id) => resolverSpans(resolver, id),
                newMarks ?? marks,
            ),
        );
        expect([...next.keys()]).toEqual(ids);
    });

    it("reads the new state after an edit", () => {
        const { resolver, endMoveOn } = makeResolver();
        const marks: HeldMark[] = [];
        const before = sharedStateReads(resolver, 1, [1, 2], marks);
        expect(before.get(1)!.keyframes).toEqual([9]);
        endMoveOn(1, 12);
        const after = sharedStateReads(resolver, 2, [1, 2], marks);
        expect(after.get(1)!.keyframes).toEqual([12]);
        expect(after.get(2)!.keyframes).toEqual([9]);
    });

    it("keeps nothing from another show's resolver", () => {
        const marks = [mark(1)];
        const one = sharedStateReads(makeResolver(9).resolver, 1, [1], marks);
        const two = sharedStateReads(makeResolver(12).resolver, 1, [1], marks);
        expect(one.get(1)!.keyframes).toEqual([9]);
        expect(two.get(1)!.keyframes).toEqual([12]);
    });
});
