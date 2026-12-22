// @vitest-environment node
import { describe, expect, it } from "vitest";
import { crossings } from "../assign";
import {
    BEST_FIT_LIMIT,
    bestFit,
    bestFitWith,
    collisionDistance,
    collisionLimit,
    isClosed,
    isFilled,
} from "../bestFit";
import { collisions } from "../geometry/segments";
import { dist, xy } from "../geometry/vec";
import { leastTravel } from "../leastTravel";
import type { XY } from "../types";

/**
 * The forms the rule was designed on, in steps, built the way the prototype built them
 * (.scratch/who-goes-where/prototype/core.js) so the points are the same to the last bit.
 */
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const line = (n: number, x0: number, y0: number, dx: number, dy: number) =>
    range(n).map((i) => xy(x0 + dx * i, y0 + dy * i));
const arc = (
    n: number,
    cx: number,
    cy: number,
    r: number,
    a0: number,
    a1: number,
) =>
    range(n).map((i) => {
        const a = ((a0 + ((a1 - a0) * i) / (n - 1)) * Math.PI) / 180;
        return xy(cx + r * Math.cos(a), cy + r * Math.sin(a));
    });
const circle = (n: number, cx: number, cy: number, r: number) =>
    range(n).map((i) => {
        const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
        return xy(cx + r * Math.cos(a), cy + r * Math.sin(a));
    });
const block = (rows: number, cols: number, x0: number, y0: number, s: number) =>
    range(rows * cols).map((i) =>
        xy(x0 + (i % cols) * s, y0 + Math.floor(i / cols) * s),
    );
const twoLines = (n: number, x0: number, y0: number, gap: number) => [
    ...line(n, x0, y0, 2, 0),
    ...line(n, x0, y0 + gap, 2, 0),
];
const unevenLine = () => [0, 2, 4, 6, 10, 14, 18, 22].map((x) => xy(x, 0));

/** Points with no form to them, the same every run */
const scattered = (n: number, seed = 7) => {
    const next = random(seed);
    return range(n).map(() => xy(next() * 30, next() * 20));
};

/** A small seeded generator, so shuffles and scatters are the same every run */
function random(seed: number): () => number {
    let state = seed;
    return () => {
        state = (state * 1103515245 + 12345) % 2147483648;
        return state / 2147483648;
    };
}

const shuffled = (n: number, seed: number): number[] => {
    const next = random(seed);
    const order = range(n);
    for (let i = n - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [order[i], order[j]] = [order[j]!, order[i]!];
    }
    return order;
};

interface Move {
    readonly name: string;
    readonly from: XY[];
    readonly spots: XY[];
    /** The prototype's answer (rule.js `startRule`), the one the owner picked from pictures */
    readonly picked: number[];
    /** Collisions in that answer, as the prototype counted them */
    readonly collisions: number;
    /**
     * Which mirror images of the move get the mirror image of the answer: left for right and up
     * for down ("both"), left for right only, or neither. A move that is its own mirror image
     * left for right can't, unless its answer is its own mirror image too; these three aren't.
     */
    readonly mirrors: "both" | "leftRight" | "neither";
}

/**
 * The twelve moves the rule was checked on (start-rule.md), with the prototype's answers. To
 * regenerate them, run core.js, rule.js and the CASES2 block of bench2.tpl in node and print
 * `startRule(move).a`.
 */
const MOVES: readonly Move[] = [
    {
        name: "Line, quarter turn",
        from: line(8, 0, 0, 2, 0),
        spots: line(8, 14, 0, 0, 2),
        picked: [0, 1, 2, 3, 4, 5, 6, 7],
        collisions: 0,
        mirrors: "both",
    },
    {
        name: "Arc into a line",
        from: arc(12, 0, 0, 10, 200, 340),
        spots: line(12, 14, -8, 0, 2),
        picked: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
        collisions: 3,
        mirrors: "both",
    },
    {
        name: "Arc into a block",
        from: arc(16, 0, 0, 14, 200, 340),
        spots: block(4, 4, -3, 4, 2),
        picked: [12, 13, 8, 4, 9, 0, 5, 1, 2, 6, 3, 10, 7, 11, 14, 15],
        collisions: 0,
        mirrors: "both",
    },
    {
        name: "Line into a block",
        from: line(16, -15, 0, 2, 0),
        spots: block(4, 4, -3, 6, 2),
        picked: [0, 4, 8, 12, 1, 5, 9, 13, 2, 6, 10, 14, 3, 7, 11, 15],
        collisions: 0,
        mirrors: "neither",
    },
    {
        name: "Block into a block",
        from: block(4, 4, 0, 0, 2),
        spots: block(2, 8, 10, 2, 2),
        picked: [0, 2, 4, 6, 1, 3, 5, 7, 8, 10, 12, 14, 9, 11, 13, 15],
        collisions: 0,
        mirrors: "leftRight",
    },
    {
        name: "Circle into a line",
        from: circle(12, 0, 0, 4),
        spots: line(12, -11, 10, 2, 0),
        picked: [7, 9, 11, 10, 8, 6, 4, 2, 0, 1, 3, 5],
        collisions: 0,
        mirrors: "neither",
    },
    {
        name: "Company front into an arc",
        from: line(16, -15, 10, 2, 0),
        spots: arc(16, 0, 14, 14, 200, 340),
        picked: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15],
        collisions: 0,
        mirrors: "both",
    },
    {
        name: "Arc flips over",
        from: arc(12, 0, 0, 10, 200, 340),
        spots: arc(12, 0, -2, 10, 160, 20),
        picked: [3, 2, 1, 0, 4, 5, 6, 7, 11, 10, 9, 8],
        collisions: 0,
        mirrors: "both",
    },
    {
        name: "Two lines into one",
        from: twoLines(6, -5, 0, 4),
        spots: line(12, -11, 12, 2, 0),
        picked: [1, 2, 5, 7, 9, 10, 0, 3, 4, 6, 8, 11],
        collisions: 0,
        mirrors: "neither",
    },
    {
        name: "Uneven line to a diagonal",
        from: unevenLine(),
        spots: line(8, 4, 6, 1.42, 1.42),
        picked: [0, 1, 2, 3, 4, 5, 6, 7],
        collisions: 0,
        mirrors: "both",
    },
    {
        name: "Block turns a quarter",
        from: block(3, 5, 0, 0, 2),
        spots: block(5, 3, 14, -2, 2),
        picked: [3, 0, 1, 2, 5, 6, 9, 7, 4, 8, 12, 13, 10, 11, 14],
        collisions: 0,
        mirrors: "leftRight",
    },
    {
        name: "Diagonal into a block",
        from: line(16, -14, -6, 1.42, 1.42),
        spots: block(4, 4, 10, -2, 2),
        picked: [0, 4, 8, 12, 1, 5, 9, 13, 2, 6, 10, 14, 3, 7, 11, 15],
        collisions: 0,
        mirrors: "both",
    },
];

/** The moves are in steps */
const inSteps = bestFitWith({ stepPx: 1 });

const walksOf = (move: Pick<Move, "from" | "spots">, spotOf: number[]) =>
    spotOf.map((spot, i) => ({ from: move.from[i]!, to: move.spots[spot]! }));

/** What an answer comes to: an answer other than the prototype's is as good when these agree */
const outcomeOf = (move: Pick<Move, "from" | "spots">, spotOf: number[]) => {
    const walks = walksOf(move, spotOf);
    const lengths = walks.map((w) => dist(w.from, w.to));
    return {
        collisions: collisions(walks, 1),
        longest: Math.max(...lengths),
        total: lengths.reduce((sum, d) => sum + d, 0),
    };
};

const moved = (move: Move, by: (p: XY) => XY) => ({
    from: move.from.map(by),
    spots: move.spots.map(by),
});

const isEveryoneASpot = (spotOf: number[], n: number) =>
    expect([...spotOf].sort((a, b) => a - b)).toEqual(range(n));

describe("isFilled", () => {
    it.each([
        ["a block", block(4, 4, 0, 0, 2)],
        ["a block two deep", block(2, 8, 0, 0, 2)],
        ["a block of four", block(2, 2, 0, 0, 2)],
        ["a block of odd rows", block(3, 5, 0, 0, 2)],
        ["a block on the diagonal", block(4, 4, 0, 0, 2).map(turnedBy(45))],
        // Two lines as close as their own interval are a block two deep
        ["two lines at their own interval", twoLines(6, 0, 0, 2)],
    ])("%s is filled", (_, points) => expect(isFilled(points)).toBe(true));

    it.each([
        ["a line", line(8, 0, 0, 2, 0)],
        ["a diagonal", line(16, -14, -6, 1.42, 1.42)],
        ["an uneven line", unevenLine()],
        ["an arc", arc(16, 0, 0, 14, 200, 340)],
        ["a circle", circle(12, 0, 0, 4)],
        ["a circle of five", circle(5, 0, 0, 4)],
        ["two lines apart", twoLines(6, -5, 0, 4)],
        ["three marchers", [xy(0, 0), xy(2, 0), xy(0, 2)]],
        ["no one", []],
    ])("%s is not filled", (_, points) => expect(isFilled(points)).toBe(false));

    it("reads scattered marchers by how many have neighbors on two sides", () => {
        // Most scattered marchers have one near neighbor and the rest much farther off
        expect(isFilled(scattered(16))).toBe(false);
    });
});

describe("isClosed", () => {
    it.each([
        ["a circle", circle(12, 0, 0, 4)],
        ["a circle of five", circle(5, 0, 0, 4)],
        ["a circle of an odd count", circle(9, 20, -3, 6)],
        [
            "a circle a little out of round",
            circle(12, 0, 0, 4).map((p) => xy(p.x * 1.1, p.y)),
        ],
    ])("%s is closed", (_, points) => expect(isClosed(points)).toBe(true));

    it.each([
        ["an arc", arc(16, 0, 0, 14, 200, 340)],
        ["most of a circle", arc(12, 0, 0, 10, 0, 300)],
        ["a circle with a marcher missing", circle(12, 0, 0, 4).slice(1)],
        ["a line", line(8, 0, 0, 2, 0)],
        ["a diagonal", line(16, -14, -6, 1.42, 1.42)],
        ["a block", block(4, 4, 0, 0, 2)],
        ["two lines", twoLines(6, -5, 0, 4)],
        ["scattered marchers", scattered(16)],
        ["a circle of four", circle(4, 0, 0, 4)],
        ["no one", []],
    ])("%s is not closed", (_, points) => expect(isClosed(points)).toBe(false));
});

describe("collisions", () => {
    const walk = (from: XY, to: XY) => ({ from, to });

    it("counts two marchers swapping spots", () => {
        const pair = [
            walk(xy(0, 0), xy(40, 0)),
            walk(xy(40, 0), xy(0, 0)),
            walk(xy(0, 200), xy(40, 200)),
        ];
        expect(collisions(pair, 10)).toBe(1);
    });

    it("counts a pass within a step, not one a step away", () => {
        const pass = (gap: number) => [
            walk(xy(0, 0), xy(40, 0)),
            walk(xy(40, gap), xy(0, gap)),
        ];
        expect(collisions(pass(9), 10)).toBe(1);
        expect(collisions(pass(10), 10)).toBe(0);
    });

    it("doesn't count walks that cross at different times", () => {
        // The first is long past the crossing point when the second gets there
        const walks = [
            walk(xy(0, 0), xy(100, 0)),
            walk(xy(10, -100), xy(10, 20)),
        ];
        expect(collisions(walks, 10)).toBe(0);
    });

    it("lets a line at a one-step interval move as one", () => {
        const from = line(6, 0, 0, 10, 0);
        const walks = from.map((p) => walk(p, xy(p.x + 33.3, p.y + 71.7)));
        expect(collisions(walks, 10)).toBe(0);
    });
});

describe("bestFit on the twelve checked moves", () => {
    // Where the solver ever breaks a tie another way than the prototype's, an answer is still
    // right when it comes to the same thing (outcomeOf). Today all twelve are the same answer.
    it.each(MOVES)("$name: the prototype's answer", (move) => {
        const answer = inSteps(move.from, move.spots);
        const outcome = outcomeOf(move, answer);
        const wanted = outcomeOf(move, move.picked);
        expect(wanted.collisions).toBe(move.collisions);
        expect(outcome.collisions).toBe(wanted.collisions);
        expect(outcome.longest).toBeCloseTo(wanted.longest, 6);
        expect(outcome.total).toBeCloseTo(wanted.total, 6);
        expect(answer).toEqual(move.picked);
    });

    it.each(MOVES)("$name: within the collision limit", (move) => {
        const answer = inSteps(move.from, move.spots);
        expect(outcomeOf(move, answer).collisions).toBeLessThanOrEqual(
            collisionLimit(move.from.length),
        );
    });

    it.each(MOVES)(
        "$name: the same however marchers and spots are listed",
        (move) => {
            const answer = inSteps(move.from, move.spots);
            for (const seed of [1, 2, 3]) {
                const marcherOrder = shuffled(move.from.length, seed);
                const spotOrder = shuffled(move.spots.length, seed + 10);
                const mixed = inSteps(
                    marcherOrder.map((i) => move.from[i]!),
                    spotOrder.map((i) => move.spots[i]!),
                );
                marcherOrder.forEach((marcher, k) =>
                    expect(spotOrder[mixed[k]!]).toBe(answer[marcher]),
                );
            }
        },
    );

    it.each(MOVES)("$name: the same moved somewhere else", (move) => {
        const there = moved(move, (p) => xy(p.x + 137.3, p.y - 42.7));
        expect(inSteps(there.from, there.spots)).toEqual(move.picked);
    });

    it.each(MOVES)("$name: the same on a field with bigger steps", (move) => {
        const bigger = moved(move, (p) => xy(p.x * 11.25, p.y * 11.25));
        expect(bestFit(bigger.from, bigger.spots)).toEqual(move.picked);
    });

    it.each(MOVES.filter((m) => m.mirrors !== "neither"))(
        "$name: mirrored left for right, the mirror image",
        (move) => {
            const leftRight = moved(move, (p) => xy(-p.x, p.y));
            expect(inSteps(leftRight.from, leftRight.spots)).toEqual(
                move.picked,
            );
        },
    );

    it.each(MOVES.filter((m) => m.mirrors === "both"))(
        "$name: mirrored up for down, the mirror image",
        (move) => {
            const upDown = moved(move, (p) => xy(p.x, -p.y));
            expect(inSteps(upDown.from, upDown.spots)).toEqual(move.picked);
        },
    );

    // Each of these is its own mirror image left for right (the forms sit on one center line), and
    // its answer rests on a choice between answers that are level: two marchers level along the
    // line (two lines, the circle, whose twist has a hand whichever way it goes) or two turns that
    // fit the same (line into a block). The mirror image is the same move, so it gets the same
    // answer, not the answer's mirror image. Up for down, the two blocks rest on least travel's own
    // ties the same way.
    it.each(MOVES.filter((m) => m.mirrors !== "both"))(
        "$name: mirrored, an answer within the limit",
        (move) => {
            for (const flip of [
                (p: XY) => xy(-p.x, p.y),
                (p: XY) => xy(p.x, -p.y),
            ]) {
                const mirror = moved(move, flip);
                const answer = inSteps(mirror.from, mirror.spots);
                isEveryoneASpot(answer, move.from.length);
                expect(
                    outcomeOf(mirror, answer).collisions,
                ).toBeLessThanOrEqual(collisionLimit(move.from.length));
            }
        },
    );
});

describe("bestFit", () => {
    it("has nothing to do for no one, and one way to place one marcher", () => {
        expect(bestFit([], [])).toEqual([]);
        expect(bestFit([xy(3, 4)], [xy(50, 60)])).toEqual([0]);
    });

    it("refuses a different count of marchers and spots", () => {
        expect(() => bestFit([xy(0, 0)], [])).toThrow();
    });

    it("turns two marchers the way with the shorter longest walk", () => {
        const from = [xy(0, 0), xy(4, 0)];
        const spots = [xy(10, 4), xy(10, 0)];
        // Both quarter turns fit exactly: walks of 10 and 7.2 steps, rather than 10.8 and 6
        expect(inSteps(from, spots)).toEqual([1, 0]);
        expect(inSteps([from[1]!, from[0]!], spots)).toEqual([0, 1]);
    });

    it("keeps a line of an odd count in order through a quarter turn", () => {
        const from = line(7, 0, 0, 2, 0);
        const spots = line(7, 12, 0, 0, 2);
        expect(inSteps(from, spots)).toEqual(range(7));
    });

    it("opens a circle of an odd count into a line within the limit", () => {
        const move = {
            from: circle(9, 0, 0, 3),
            spots: line(9, -8, 10, 2, 0),
        };
        const answer = inSteps(move.from, move.spots);
        isEveryoneASpot(answer, 9);
        expect(outcomeOf(move, answer).collisions).toBeLessThanOrEqual(
            collisionLimit(9),
        );
    });

    it("gives marchers standing on one point a spot each", () => {
        const from = [xy(0, 0), xy(0, 0), xy(2, 0), xy(2, 0), xy(4, 0)];
        const spots = line(5, 10, 0, 0, 2);
        isEveryoneASpot(inSteps(from, spots), 5);
        const pile = range(5).map(() => xy(1, 1));
        isEveryoneASpot(inSteps(pile, spots), 5);
        isEveryoneASpot(inSteps(from, pile), 5);
    });

    it("places scattered marchers the same however they are listed", () => {
        const move = { from: scattered(16), spots: line(16, 0, 30, 2, 0) };
        const answer = inSteps(move.from, move.spots);
        isEveryoneASpot(answer, 16);
        const order = shuffled(16, 5);
        const mixed = inSteps(
            order.map((i) => move.from[i]!),
            move.spots,
        );
        order.forEach((marcher, k) => expect(mixed[k]).toBe(answer[marcher]));
    });

    it("is least travel above its marcher limit", () => {
        const n = BEST_FIT_LIMIT + 1;
        // A line turning a quarter turn: under the limit Best fit keeps its order
        const from = line(n, 0, 0, 2, 0);
        const spots = line(n, 0, 10, 0, 2);
        const answer = inSteps(from, spots);
        expect(answer).toEqual(leastTravel(from, spots));
    });
});

/**
 * Lines making a quarter turn, sliding and stepping sideways, from 8 to 32 marchers and from a
 * two-step interval down to three quarters of a step (checked when Best fit was wired into the
 * real shapes, 2026-12-05). The lists run along each line, so an answer keeps the line's order
 * when it only goes up or only goes down.
 */
describe("bestFit on lines", () => {
    const COUNTS = [8, 16, 32];
    const INTERVALS = [2, 1, 0.75];
    const sizes = COUNTS.flatMap((n) => INTERVALS.map((s) => ({ n, s })));

    const keepsOrder = (spotOf: number[]) =>
        spotOf.every((spot, i) => i === 0 || spot > spotOf[i - 1]!) ||
        spotOf.every((spot, i) => i === 0 || spot < spotOf[i - 1]!);

    /** What the rule and the readout go by, for an answer */
    const measured = (move: Pick<Move, "from" | "spots">, spotOf: number[]) => {
        const walks = walksOf(move, spotOf);
        return {
            collisions: collisions(
                walks,
                collisionDistance(move.from, move.spots, 1),
            ),
            crossings: crossings(walks),
            longest: Math.max(...walks.map((w) => dist(w.from, w.to))),
        };
    };

    /** No more collisions than least travel's answer, and no longer a longest walk */
    const isNoWorseThanLeastTravel = (move: Pick<Move, "from" | "spots">) => {
        const ours = measured(move, inSteps(move.from, move.spots));
        const least = measured(move, leastTravel(move.from, move.spots));
        expect(ours.collisions).toBeLessThanOrEqual(least.collisions);
        expect(ours.longest).toBeLessThanOrEqual(least.longest + 1e-9);
    };

    /** A line turning onto a line at a right angle that starts at its right end and runs down */
    const corner = (n: number, s: number) => ({
        from: line(n, 0, 0, s, 0),
        spots: line(n, (n - 1) * s, 0, 0, s),
    });
    const HANDS: [string, (p: XY) => XY][] = [
        ["about its right end, turning down", (p) => p],
        ["about its right end, turning up", (p) => xy(p.x, -p.y)],
        ["about its left end, turning down", (p) => xy(-p.x, p.y)],
        ["about its left end, turning up", (p) => xy(-p.x, -p.y)],
    ];
    const corners = sizes.flatMap(({ n, s }) =>
        HANDS.map(([hand, flip]) => ({ n, s, hand, flip })),
    );

    // The owner's pick for a quarter turn (the first of the twelve moves): the line follows its
    // leader round the corner, the marcher at the corner going to the far end. Every walk but the
    // leader's crosses others, nobody collides, and nobody walks farther than the line is long.
    // The other turn swings the line like a gate: no walks cross, and its far end walks 1.4 times
    // as far. Least travel's own answer here is a third one, with the two end marchers out of order.
    it.each(corners)(
        "$n marchers at $s steps turn a quarter turn $hand, following the leader",
        ({ n, s, flip }) => {
            const move = {
                from: corner(n, s).from.map(flip),
                spots: corner(n, s).spots.map(flip),
            };
            const answer = inSteps(move.from, move.spots);
            // The same for every hand, count and interval: the mirror image, and the same turn
            expect(answer).toEqual(range(n));
            expect(keepsOrder(answer)).toBe(true);
            const outcome = measured(move, answer);
            expect(outcome.collisions).toBe(0);
            expect(outcome.longest).toBeCloseTo((n - 1) * s, 9);
            isNoWorseThanLeastTravel(move);
        },
    );

    it("counts the crossing walks of a quarter turn about an end, where the gate turn has none", () => {
        const move = corner(8, 2);
        const gate = range(8).reverse();
        expect(measured(move, inSteps(move.from, move.spots))).toMatchObject({
            collisions: 0,
            crossings: 15,
        });
        expect(measured(move, gate)).toMatchObject({
            collisions: 0,
            crossings: 0,
        });
        expect(measured(move, gate).longest).toBeCloseTo(14 * Math.SQRT2, 9);
    });

    /** A line turning onto a line at a right angle that stands above or below its middle */
    const tee = (n: number, s: number, side: 1 | -1) => ({
        from: line(n, 0, 0, s, 0),
        spots: line(n, ((n - 1) * s) / 2, side * 4, 0, side * s),
    });
    const tees = sizes.flatMap(({ n, s }) =>
        ([1, -1] as const).map((side) => ({
            n,
            s,
            where: side === 1 ? "below" : "above",
            side,
        })),
    );

    // Least travel folds the line here (each half goes to the nearer half, #1443). Both turns keep
    // the order and are mirror images of each other, so some walks cross whichever is taken.
    it.each(tees)(
        "$n marchers at $s steps turn onto a line $where their middle in order",
        ({ n, s, side }) => {
            const move = tee(n, s, side);
            const answer = inSteps(move.from, move.spots);
            expect(keepsOrder(answer)).toBe(true);
            expect(measured(move, answer).collisions).toBe(0);
            isNoWorseThanLeastTravel(move);
            expect(
                keepsOrder(leastTravel(move.from, move.spots)),
                "least travel folds it",
            ).toBe(false);
        },
    );

    it.each(sizes)(
        "$n marchers at $s steps slide along their line in order",
        ({ n, s }) => {
            const move = {
                from: line(n, 0, 0, s, 0),
                spots: line(n, 3 * s, 0, s, 0),
            };
            const answer = inSteps(move.from, move.spots);
            expect(answer).toEqual(range(n));
            expect(answer).toEqual(leastTravel(move.from, move.spots));
            expect(measured(move, answer)).toMatchObject({
                collisions: 0,
                crossings: 0,
            });
        },
    );

    it.each(sizes)(
        "$n marchers at $s steps step sideways as one",
        ({ n, s }) => {
            const move = {
                from: line(n, 0, 0, s, 0),
                spots: line(n, 0, 6, s, 0),
            };
            const answer = inSteps(move.from, move.spots);
            expect(answer).toEqual(range(n));
            expect(answer).toEqual(leastTravel(move.from, move.spots));
            expect(measured(move, answer)).toMatchObject({
                collisions: 0,
                crossings: 0,
            });
        },
    );
});

describe("collisionDistance", () => {
    it("is one step for forms at intervals of two steps or more", () => {
        expect(
            collisionDistance(line(8, 0, 0, 2, 0), line(8, 14, 0, 0, 2), 1),
        ).toBe(1);
        expect(
            collisionDistance(line(8, 0, 0, 3, 0), circle(8, 0, 20, 6), 1),
        ).toBe(1);
        for (const move of MOVES)
            expect(collisionDistance(move.from, move.spots, 1)).toBe(1);
    });

    it("is half the interval of the tighter form under two steps", () => {
        const wide = line(8, 0, 0, 2, 0);
        const tight = line(8, 0, 10, 0.75, 0);
        expect(collisionDistance(wide, tight, 1)).toBeCloseTo(0.375, 9);
        expect(collisionDistance(tight, wide, 1)).toBeCloseTo(0.375, 9);
        expect(
            collisionDistance(line(8, 0, 0, 1, 0), line(8, 0, 5, 0, 1), 1),
        ).toBeCloseTo(0.5, 9);
    });

    it("goes by the field's step", () => {
        const px = (points: XY[]) => points.map((p) => xy(p.x * 10, p.y * 10));
        expect(
            collisionDistance(
                px(line(8, 0, 0, 2, 0)),
                px(line(8, 0, 9, 3, 0)),
                10,
            ),
        ).toBe(10);
        expect(
            collisionDistance(
                px(line(8, 0, 0, 1, 0)),
                px(line(8, 0, 9, 3, 0)),
                10,
            ),
        ).toBeCloseTo(5, 9);
    });

    it("goes by the interval most marchers stand at, and by no one standing on another", () => {
        // Half the uneven line is two steps apart and half four
        expect(collisionDistance(unevenLine(), unevenLine(), 1)).toBe(1);
        const doubled = [...line(8, 0, 0, 1.5, 0), ...line(8, 0, 0, 1.5, 0)];
        expect(collisionDistance(doubled, doubled, 1)).toBeCloseTo(0.75, 9);
        const pile = range(5).map(() => xy(1, 1));
        expect(collisionDistance(pile, pile, 1)).toBe(1);
        expect(collisionDistance([], [], 1)).toBe(1);
    });
});

describe("bestFit on a move and its mirror image, left for right", () => {
    const mirror = (p: XY) => xy(-p.x, p.y);

    it.each([
        [
            "scattered marchers onto a line off to one side",
            scattered(16),
            line(16, 40, 0, 0, 2),
        ],
        [
            "a block into a block off to one side",
            block(4, 4, 0, 0, 2),
            block(2, 8, 10, 2, 2),
        ],
        [
            "a circle opening into a line off to one side",
            circle(12, 0, 0, 4),
            line(12, 5, 10, 2, 0),
        ],
        [
            "a diagonal going straight back into a line",
            line(8, 0, 0, 2, 2),
            line(8, 0, 30, 2, 0),
        ],
        [
            "a line going straight back into a diagonal block",
            line(16, -15, 0, 2, 0),
            block(4, 4, -3, 12, 2).map((p) => xy(p.x + (p.y - 12) / 2, p.y)),
        ],
    ])("%s", (_, from, spots) => {
        const answer = inSteps(from, spots);
        isEveryoneASpot(answer, from.length);
        expect(inSteps(from.map(mirror), spots.map(mirror))).toEqual(answer);
    });
});

/** Turns a point about the origin */
function turnedBy(degrees: number): (p: XY) => XY {
    const cos = Math.cos((degrees * Math.PI) / 180);
    const sin = Math.sin((degrees * Math.PI) / 180);
    return (p) => xy(p.x * cos - p.y * sin, p.x * sin + p.y * cos);
}
