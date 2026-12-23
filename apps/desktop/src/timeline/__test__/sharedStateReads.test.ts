import { describe, expect, it, vi } from "vitest";
import type { Resolver, SpanInfo } from "@openmarch/core";
import type { HeldMark } from "@/db-functions/timelineHeldMarks";
import { readMarcherStates } from "../marcherState";
import { resolverSpans } from "../timelineStore";
import { sharedStateReads } from "../useHeldMarks";

/**
 * The inspector, the timeline and the hold actions all read the selection's state in one render:
 * it is worked out once, and again as soon as anything it is read from changes.
 */

const span = (
    marcherId: number,
    start: number,
    end: number,
    kind: SpanInfo["kind"],
): SpanInfo => ({
    marcherId,
    start,
    end,
    kind,
    assignmentId: kind === "hold" ? null : marcherId,
    transitionId: null,
    slot: null,
    assignmentEnd: kind === "hold" ? null : end,
});

const makeResolver = (moveEnd = 9) => {
    const spanInfos = vi.fn((id: number) => [
        span(id, 1, moveEnd, "founding"),
        span(id, moveEnd, Infinity, "hold"),
    ]);
    const resolver = {
        marcherIds: () => [1, 2, 3],
        spanInfos,
    } as unknown as Resolver;
    return { resolver, spanInfos };
};
const mark = (marcherId: number): HeldMark =>
    ({ id: marcherId, marcherId, start: 9, end: 17, style: null }) as HeldMark;

describe("sharedStateReads", () => {
    it("works the same selection out once, whoever's array asks", () => {
        const { resolver, spanInfos } = makeResolver();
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
        ["an edit", 2, [1, 2], null],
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

    it("keeps nothing from another show's resolver", () => {
        const marks = [mark(1)];
        const one = sharedStateReads(makeResolver(9).resolver, 1, [1], marks);
        const two = sharedStateReads(makeResolver(12).resolver, 1, [1], marks);
        expect(one.get(1)!.keyframes).toEqual([9]);
        expect(two.get(1)!.keyframes).toEqual([12]);
    });
});
