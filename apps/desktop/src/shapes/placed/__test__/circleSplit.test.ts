// @vitest-environment node
import { describe, expect, it } from "vitest";
import { isArcParams } from "../../arc/arcGeometry";
import { arcShape } from "../../arc/arcShape";
import { circleShape } from "../../circle/circleShape";
import type { CircleParams } from "../../circle/circleGeometry";
import {
    DEFAULT_ODD_GAP,
    spreadDistribution,
} from "../../distribute/distribution";
import { lineSpots, type LineParams } from "../../line/lineGeometry";
import type { XY } from "../../types";
import {
    ringCutAt,
    ringCutEnds,
    ringCutKey,
    ringCutToward,
    type RingCut,
} from "../ringSplit";
import {
    boxesAt,
    UNGROUPED_KIND,
    type PlacedBox,
    type PlacedRecipe,
} from "../placedBox";
import {
    draggedScissors,
    markNear,
    scissorsAt,
    splitCheck,
    splitMarks,
    splitPlacement,
} from "../splitShape";

/**
 * Split here on a circle (#1337, owner 2026-12-01: "cut across in halves"): a cut straight across
 * from a gap to the gap opposite makes two Arcs, nobody moving; a piece of one marcher goes loose.
 */

const CTX = { stepPx: 10, snapPoint: (p: XY) => p };

const outline = (over: Partial<CircleParams> = {}): CircleParams => ({
    center: { x: 103.3, y: 97.1 },
    interval: 20,
    rotation: 0,
    distribution: { mode: "outline", oddGap: DEFAULT_ODD_GAP },
    ...over,
});

function placed(params: CircleParams, n: number): PlacedBox<CircleParams> {
    const spots = circleShape.generate(params, n, CTX);
    const recipe: PlacedRecipe = {
        id: 1,
        timelineId: 3,
        kind: circleShape.id,
        kindVersion: circleShape.version,
        params: { ...params, spots: n },
        orderMode: "nearest",
        reverse: false,
        members: spots.map((s, slot) => ({
            marcherId: slot + 1,
            slot,
            x: s.x,
            y: s.y,
        })),
    };
    const at = new Map(recipe.members.map((m) => [m.marcherId, m]));
    const [box] = boxesAt({
        recipes: [recipe],
        endBeatOf: () => 0,
        beat: 0,
        positionOf: (id) => at.get(id),
    });
    return box as PlacedBox<CircleParams>;
}

const close = (a: XY, b: XY) =>
    Math.abs(a.x - b.x) <= 0.01 && Math.abs(a.y - b.y) <= 0.01;

/** The pieces `cut` saves, after checking every marcher stays on its own spot of its piece */
function expectNobodyMoved(box: PlacedBox<CircleParams>, cut: RingCut) {
    const split = splitPlacement(box, cut);
    expect(split).not.toBeNull();
    const pieces = [split!.first, ...split!.alongside];
    const was = new Map(box.recipe.members.map((m) => [m.marcherId, m]));
    const seen = new Set<number>();
    for (const piece of pieces) {
        if (piece.recipe.kind === UNGROUPED_KIND) {
            // Only a single marcher goes loose: every bigger piece is an Arc
            expect(piece.members.length).toBeLessThanOrEqual(1);
            for (const m of piece.members) {
                expect(close(m, was.get(m.marcherId)!)).toBe(true);
                seen.add(m.marcherId);
            }
            continue;
        }
        expect(piece.recipe.kind).toBe(arcShape.id);
        expect(piece.recipe.kindVersion).toBe(arcShape.version);
        const { spots, ...params } = piece.recipe.params as LineParams & {
            spots: number;
        };
        expect(isArcParams(params)).toBe(true);
        const laid = lineSpots(params, spots);
        expect(piece.members).toHaveLength(spots);
        for (const m of piece.members) {
            expect(close(laid[m.slot]!, was.get(m.marcherId)!)).toBe(true);
            seen.add(m.marcherId);
        }
    }
    expect(seen.size).toBe(box.spots);
    return pieces;
}

describe("splitting a circle straight across", () => {
    it("cuts twelve into two Arcs of six, nobody moving", () => {
        const box = placed(outline(), 12);
        const ends = ringCutEnds(box);
        expect(ends).toHaveLength(12);
        // An even circle's cut is the same from either end
        expect(new Set(ends.map((e) => ringCutKey(e.cut))).size).toBe(6);
        const pieces = expectNobodyMoved(box, ends[0]!.cut);
        expect(pieces.map((p) => p.members.length)).toEqual([6, 6]);
    });

    it("gives an odd count one fewer after the cut", () => {
        const box = placed(outline(), 11);
        const ends = ringCutEnds(box);
        expect(new Set(ends.map((e) => ringCutKey(e.cut))).size).toBe(11);
        const pieces = expectNobodyMoved(box, ends[3]!.cut);
        expect(pieces.map((p) => p.members.length)).toEqual([5, 6]);
    });

    it("lets a single marcher go loose", () => {
        const box = placed(outline(), 3);
        const pieces = expectNobodyMoved(box, ringCutEnds(box)[0]!.cut);
        expect(pieces.map((p) => p.recipe.kind)).toEqual([
            UNGROUPED_KIND,
            arcShape.id,
        ]);
    });

    it("splits every circle at every gap, turned and flipped, nobody moving", () => {
        let cuts = 0;
        for (let n = 2; n <= 33; n++)
            for (const rotation of [0, 0.3, Math.PI / 2, 2.9])
                for (const flipX of [false, true])
                    for (const flipY of [false, true]) {
                        const box = placed(
                            outline({ rotation, flipX, flipY, interval: 15 }),
                            n,
                        );
                        const ends = ringCutEnds(box);
                        expect(ends).toHaveLength(n);
                        for (const end of ends) {
                            expectNobodyMoved(box, end.cut);
                            cuts++;
                        }
                    }
        expect(cuts).toBeGreaterThan(8000);
    });

    it("cuts between any two gaps, nobody moving", () => {
        let cuts = 0;
        for (let n = 3; n <= 16; n++)
            for (const flipX of [false, true]) {
                const box = placed(outline({ rotation: 0.7, flipX }), n);
                for (let from = 0; from < n; from++)
                    for (let to = 0; to < n; to++) {
                        if (to === from) continue;
                        const pieces = expectNobodyMoved(box, {
                            kind: "ring",
                            from,
                            to,
                        });
                        const first = (to - from + n) % n;
                        expect(
                            pieces.map((p) => p.members.length).sort(),
                        ).toEqual([first, n - first].sort());
                        cuts++;
                    }
            }
        expect(cuts).toBeGreaterThan(2000);
    });

    it("takes the far end to the gap nearest the pointer as the scissors are dragged", () => {
        const box = placed(outline(), 12);
        const reach = 3;
        const env = { stepPx: 10, hitRadius: reach, stemUnit: 10 };
        const mark = splitMarks(box, env)[0]!;
        const cut = mark.check.cut as RingCut;
        const c = box.params.center;
        const r = Math.hypot(mark.base.x - c.x, mark.base.y - c.y);
        const start = Math.atan2(mark.out.y, mark.out.x);
        /** `d` from the middle, `gaps` gaps round from where the scissors are */
        const round = (gaps: number, d = r + 2 * reach): XY => ({
            x: c.x + d * Math.cos(start + (gaps * 2 * Math.PI) / 12),
            y: c.y + d * Math.sin(start + (gaps * 2 * Math.PI) / 12),
        });
        const fourth = ringCutToward(box, cut, round(4), reach)!;
        expect(fourth.cut.from).toBe(cut.from);
        expect((fourth.cut.to - cut.from + 12) % 12).toBe(4);
        const dragged = draggedScissors(mark, round(4), false, reach);
        expect(dragged).not.toBe("none");
        const aimed = dragged as Exclude<typeof dragged, "none" | null>;
        expect(aimed.check.cut).toEqual(fourth.cut);
        expect(aimed.sides?.map((s) => s.count)).toEqual([4, 8]);
        expect(aimed.at).toEqual(mark.at);
        expectNobodyMoved(box, fourth.cut);
        // Back on the scissors, the halves they were pressed with
        expect(draggedScissors(mark, mark.at, true, reach)).toBe(mark);
    });

    it("cuts nothing for a slip off the scissors, a drag far away or into the middle", () => {
        const box = placed(outline(), 12);
        const reach = 3;
        const mark = splitMarks(box, {
            stepPx: 10,
            hitRadius: reach,
            stemUnit: 10,
        })[0]!;
        const c = box.params.center;
        const r = Math.hypot(mark.base.x - c.x, mark.base.y - c.y);
        const start = Math.atan2(mark.out.y, mark.out.x);
        const at = (gaps: number, d: number): XY => ({
            x: c.x + d * Math.cos(start + (gaps * 2 * Math.PI) / 12),
            y: c.y + d * Math.sin(start + (gaps * 2 * Math.PI) / 12),
        });
        // Straight out from the scissors, or a little round: still nearest its own gap
        for (const slip of [
            at(0, r + 3 * reach),
            at(0.3, r + 2 * reach),
            at(-0.4, r + reach),
        ])
            expect(draggedScissors(mark, slip, false, reach)).toBe("none");
        // Past half a gap round, the next gap
        expect(
            draggedScissors(mark, at(0.6, r + 2 * reach), false, reach),
        ).not.toBe("none");
        // Dragged far away, or into the middle of the circle
        expect(draggedScissors(mark, at(4, r + 20 * reach), false, reach)).toBe(
            "none",
        );
        expect(draggedScissors(mark, at(4, r / 4), false, reach)).toBe("none");
    });

    it("marks every gap a little way off the ring, with what each piece gets", () => {
        const box = placed(outline(), 8);
        const env = { stepPx: 10, hitRadius: 3, stemUnit: 10 };
        const marks = splitMarks(box, env);
        expect(marks).toHaveLength(8);
        for (const mark of marks) {
            const d = Math.hypot(
                mark.at.x - box.params.center.x,
                mark.at.y - box.params.center.y,
            );
            const r = Math.hypot(
                mark.base.x - box.params.center.x,
                mark.base.y - box.params.center.y,
            );
            expect(d).toBeGreaterThan(r);
            expect(mark.sides?.map((s) => s.count)).toEqual([4, 4]);
        }
        // On the mark is its button; inside the ring, no mark
        expect(markNear(marks, marks[2]!.at, 3)?.mark).toBe(marks[2]);
        expect(markNear(marks, box.params.center, 3)).toBeNull();
    });

    it("splits where right-clicked between two marchers, and shows the scissors there", () => {
        const box = placed(outline(), 8);
        const [a, b] = [box.recipe.members[0]!, box.recipe.members[1]!];
        const between = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const check = splitCheck(box, between, 3);
        expect(check?.ok).toBe(true);
        const found = ringCutAt(box, between, 3)!;
        expect(close(found.gap.from, a) || close(found.gap.to, a)).toBe(true);
        const scissors = scissorsAt(box, between, {
            stepPx: 10,
            hitRadius: 3,
            stemUnit: 10,
        });
        expect(scissors?.sides?.map((s) => s.count)).toEqual([4, 4]);
        // On a marcher there are no scissors; at the middle there's no gap
        expect(
            scissorsAt(box, a, { stepPx: 10, hitRadius: 3, stemUnit: 10 }),
        ).toBeNull();
        expect(splitCheck(box, box.params.center, 3)?.ok).toBe(false);
    });

    it("shows the scissors for a tap only within a reach of the ring, however few marchers", () => {
        const box = placed(outline(), 3);
        const env = { stepPx: 10, hitRadius: 3, stemUnit: 10 };
        const c = box.params.center;
        const r = Math.hypot(
            box.recipe.members[0]!.x - c.x,
            box.recipe.members[0]!.y - c.y,
        );
        // Halfway between the first two marchers, on the ring, then in and out of it
        const [a, b] = [box.recipe.members[0]!, box.recipe.members[1]!];
        const mid = Math.atan2((a.y + b.y) / 2 - c.y, (a.x + b.x) / 2 - c.x);
        const at = (d: number): XY => ({
            x: c.x + d * Math.cos(mid),
            y: c.y + d * Math.sin(mid),
        });
        expect(scissorsAt(box, at(r), env)).not.toBeNull();
        expect(scissorsAt(box, at(r - 2), env)).not.toBeNull();
        expect(scissorsAt(box, at(r - 6), env)).toBeNull();
        expect(scissorsAt(box, at(0.6 * r), env)).toBeNull();
    });

    it("says a circle in Spread can't be split", () => {
        const box = placed(
            outline({ distribution: spreadDistribution(1, 12) }),
            12,
        );
        expect(ringCutEnds(box)).toEqual([]);
        const check = splitCheck(box, { x: 0, y: 0 }, 3);
        expect(check?.ok).toBe(false);
    });
});
