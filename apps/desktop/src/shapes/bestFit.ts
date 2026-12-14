import { fitRing } from "./geometry/fit";
import { collisions } from "./geometry/segments";
import { centroid, cross, dist, sub } from "./geometry/vec";
import {
    leastCostMatch,
    leastTravel,
    type LeastTravelSolver,
} from "./leastTravel";
import type { XY } from "./types";

/**
 * Best fit: a rule for who goes where that turns the marchers' form to face the new shape before
 * matching, so a line turning a quarter turn stays in order where Least travel has nothing to
 * choose by (every answer travels the same).
 *
 * 1. Two filled forms: Least travel. No turn fits a block onto a block.
 * 2. A closed form into an open one (a circle into a line): the form turned by one spot either
 *    way, matched, and the turn with the shorter longest walk taken.
 * 3. Anything else: the form turned in {@link TURN_STEP} steps, each turn matched, and the turns
 *    ranked by how closely the turned form lands on the new one.
 * 4. Each answer is held to a limit of collisions ({@link collisionLimit}), a collision being two
 *    marchers passing nearer than {@link collisionDistance}; when none of the first
 *    {@link ANSWERS_TRIED} keeps to it, Least travel.
 *
 * Turns that fit equally go to the shorter longest walk, not to the fewer crossing walks: a line
 * turning a quarter turn about its end follows its leader round the corner (walks cross, nobody
 * collides, nobody walks farther than the line is long) rather than swinging like a gate. Going
 * by crossing walks first changes the owner's pick on three of the twelve moves the rule was
 * settled on (09-who-goes-where.md, the wiring round).
 *
 * The answer doesn't depend on the order the marchers or the spots are listed in: both are read
 * in one fixed order first ({@link readingOrder}). A move to the left is solved as the mirror
 * image of the same move to the right ({@link movesLeft}), so two forms mirrored about the 50
 * get mirror-image answers.
 */

/** Degrees between the turns tried */
const TURN_STEP = 15;

/** Turns that fit within this much of the best (2% of its misfit) count as fitting equally */
const FIT_TIE = 0.02;

/** How many different answers are tried against the collision limit before giving up */
const ANSWERS_TRIED = 4;

/**
 * Above this many marchers Best fit is Least travel. It runs 24 matches where Least travel runs
 * one, and the editor solves again after each edit: at 100 marchers a solve takes up to about
 * 70 ms (35 at 80, 95 at 112, 230 at 150; measured 2026-12-05).
 */
export const BEST_FIT_LIMIT = 100;

/** The most pairs that may collide in an answer: a quarter of the marchers */
export const collisionLimit = (marchers: number): number =>
    Math.floor(marchers / 4);

/** An 8-to-5 step in field units: 22.5 inches at the field's half pixel per inch */
const EIGHT_TO_FIVE_PX = 11.25;

/**
 * Best fit on a field with the given step size. The step is what a collision is measured by
 * ({@link collisionDistance}), and points are in field units, so the solver has to be told.
 */
export const bestFitWith =
    ({ stepPx }: { readonly stepPx: number }): LeastTravelSolver =>
    (from, spots) => {
        const n = from.length;
        if (spots.length !== n)
            throw new Error("Each marcher needs exactly one spot");
        if (n === 0) return [];
        if (n > BEST_FIT_LIMIT) return leastTravel(from, spots);
        const facing = movesLeft(from, spots, stepPx)
            ? { from: from.map(mirrored), spots: spots.map(mirrored) }
            : { from, spots };
        const marcherOrder = readingOrder(facing.from, stepPx);
        const spotOrder = readingOrder(facing.spots, stepPx);
        const picked = solveInOrder(
            marcherOrder.map((i) => facing.from[i]!),
            spotOrder.map((i) => facing.spots[i]!),
            stepPx,
        );
        const result = new Array<number>(n);
        marcherOrder.forEach((marcher, k) => {
            result[marcher] = spotOrder[picked[k]!]!;
        });
        return result;
    };

/**
 * Best fit on a field with 8-to-5 steps. Use {@link bestFitWith} wherever the field is known
 * (`ShapeContext.stepPx`): on another step size this one counts collisions by the wrong distance.
 */
export const bestFit: LeastTravelSolver = bestFitWith({
    stepPx: EIGHT_TO_FIVE_PX,
});

/**
 * How near two marchers may pass before the rule counts it a collision: one step, or half the
 * interval of the tighter of the two forms when that is less. Neighbors in a line making a quarter
 * turn pass at about 0.7 of their interval, so by a flat step every pair in a line under a step
 * and a half apart would collide and no turn would ever be allowed.
 */
export const collisionDistance = (
    from: readonly XY[],
    spots: readonly XY[],
    stepPx: number,
): number =>
    Math.min(stepPx, typicalInterval(from) / 2, typicalInterval(spots) / 2);

/**
 * The interval a form stands at: the middle one of its marchers' distances to their nearest
 * neighbor (points standing on a marcher are not its neighbors). Infinity for a form with none.
 */
function typicalInterval(points: readonly XY[]): number {
    const nearest = points
        .map((p) =>
            points.reduce((least, q) => {
                const far = dist(p, q);
                return far > 0 && far < least ? far : least;
            }, Infinity),
        )
        .sort((a, b) => a - b);
    return nearest[Math.floor(nearest.length / 2)] ?? Infinity;
}

const mirrored = (p: XY): XY => ({ x: -p.x, y: p.y });

/**
 * Whether the move is solved as its mirror image, left for right: when it goes left, or, going
 * neither way, when the form or else the new shape leans down to the left. A move and its mirror
 * image then get mirror-image answers, wherever the rule chooses between answers that are level.
 * Only a move that is its own mirror image has nothing to go by (see the tests).
 */
function movesLeft(
    from: readonly XY[],
    spots: readonly XY[],
    stepPx: number,
): boolean {
    const none = 1e-6 * stepPx;
    const ways = [
        centroid(spots).x - centroid(from).x,
        lean(from) / stepPx,
        lean(spots) / stepPx,
    ];
    return (ways.find((way) => Math.abs(way) > none) ?? 0) < 0;
}

/**
 * Which way a form leans: above zero when it runs down to the right, below when down to the
 * left, zero when it is its own mirror image (how its points' x and y vary together)
 */
function lean(points: readonly XY[]): number {
    if (points.length === 0) return 0;
    const middle = centroid(points);
    return (
        points.reduce(
            (sum, p) => sum + (p.x - middle.x) * (p.y - middle.y),
            0,
        ) / points.length
    );
}

/** The rule itself, on marchers and spots already in reading order */
function solveInOrder(
    from: readonly XY[],
    spots: readonly XY[],
    stepPx: number,
): number[] {
    const n = from.length;
    if (isFilled(from) && isFilled(spots)) return leastTravel(from, spots);
    const within = collisionDistance(from, spots, stepPx);
    const allowed = (answer: Answer) =>
        collisions(walksOf(answer.spotOf, from, spots), within) <=
        collisionLimit(n);
    const twisted =
        isClosed(from) && !isClosed(spots)
            ? twists(from, spots, stepPx).find(allowed)
            : undefined;
    const answer =
        twisted ??
        rankedTurns(from, spots, stepPx).slice(0, ANSWERS_TRIED).find(allowed);
    return answer?.spotOf ?? leastTravel(from, spots);
}

/** One turn's answer: who goes where after turning the form, and what the rule ranks it by */
interface Answer {
    /** The spot for each marcher */
    readonly spotOf: number[];
    /** Degrees the form was turned before matching, from -180 (not included) to 180 */
    readonly turn: number;
    /** How far the turned form is from the new one: its total squared distance once matched */
    readonly misfit: number;
    /** The longest walk, from where the marchers really stand */
    readonly longest: number;
}

/**
 * How little the marchers' real travel weighs beside the turned form's in a turn's match: enough
 * to settle matches the turned form has no preference between, too little to change any other
 */
const REAL_TRAVEL_WEIGHT = 1e-6;

/** The grain a turn's match counts its costs in, in square steps: well under the weight above */
const COST_GRAIN = 1e-8;

/**
 * The marchers turned by `degrees` about their middle and set down on the spots' middle, then
 * matched to the spots by least squared travel from there.
 *
 * A turned form often has no preference between two matches (two marchers of a circle turned to
 * the same distance along a line can take its two spots either way round), and the solver would
 * settle it by the order of its lists. So the travel from where the marchers really stand is
 * added at a tiny weight, and such ties go to the least real travel. Costs are counted in whole
 * grains so that matches still level (two lines closing into one) are level exactly, and go by
 * reading order rather than by rounding.
 */
function answerAt(
    from: readonly XY[],
    spots: readonly XY[],
    degrees: number,
    stepPx: number,
): Answer {
    const turned = turnedOnto(from, spots, degrees);
    const grain = COST_GRAIN * stepPx ** 2;
    const spotOf = leastCostMatch(
        from.map((p, i) =>
            spots.map((s) =>
                Math.round(
                    (squaredDist(turned[i]!, s) +
                        REAL_TRAVEL_WEIGHT * squaredDist(p, s)) /
                        grain,
                ),
            ),
        ),
    );
    let misfit = 0;
    let longest = 0;
    spotOf.forEach((spot, i) => {
        misfit += squaredDist(turned[i]!, spots[spot]!);
        longest = Math.max(longest, dist(from[i]!, spots[spot]!));
    });
    return { spotOf, turn: degrees, misfit, longest };
}

/** The points turned by `degrees` about their middle, with that middle moved onto the spots' */
function turnedOnto(
    points: readonly XY[],
    spots: readonly XY[],
    degrees: number,
): XY[] {
    const middle = centroid(points);
    const onto = centroid(spots);
    const cos = Math.cos((degrees * Math.PI) / 180);
    const sin = Math.sin((degrees * Math.PI) / 180);
    return points.map((p) => {
        const d = sub(p, middle);
        return {
            x: onto.x + d.x * cos - d.y * sin,
            y: onto.y + d.x * sin + d.y * cos,
        };
    });
}

const squaredDist = (a: XY, b: XY): number =>
    (a.x - b.x) ** 2 + (a.y - b.y) ** 2;

/**
 * The different answers the turns give, best first: the turns that fit as well as the best
 * (within {@link FIT_TIE}) by the shorter longest walk, then the rest by how well they fit.
 * Whatever is still level goes to the closer fit, the smaller turn, then the positive turn (as
 * the 15° before the 345° the prototype listed first), so the order never rests on rounding or
 * on which turn was tried first.
 */
function rankedTurns(
    from: readonly XY[],
    spots: readonly XY[],
    stepPx: number,
): Answer[] {
    const answers = turnsTried().map((turn) =>
        answerAt(from, spots, turn, stepPx),
    );
    const best = Math.min(...answers.map((a) => a.misfit));
    // A millionth of a square step, so forms that fit exactly (a misfit of 0) still tie
    const tied = (a: Answer) =>
        a.misfit <= best * (1 + FIT_TIE) + 1e-6 * stepPx ** 2;
    const ranked = answers
        .slice()
        .sort(
            (a, b) =>
                Number(tied(b)) - Number(tied(a)) ||
                (tied(a) ? 0 : compare(a.misfit, b.misfit, stepPx ** 2)) ||
                byWalkThenTurn(a, b, stepPx),
        );
    const seen = new Set<string>();
    return ranked.filter((a) => {
        const key = a.spotOf.join();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}

/**
 * A closed form's answers: turned by one spot (a full turn over the marcher count) each way, the
 * shorter longest walk first. A ring fits the same at every turn, so nothing measured picks one;
 * the twist is the owner's preference over flattening it straight (2026-12-03).
 */
function twists(
    from: readonly XY[],
    spots: readonly XY[],
    stepPx: number,
): Answer[] {
    const oneSpot = 360 / from.length;
    return [oneSpot, -oneSpot]
        .map((turn) => answerAt(from, spots, turn, stepPx))
        .sort((a, b) => byWalkThenTurn(a, b, stepPx));
}

/** Every turn tried, as degrees either way from no turn: 0, 15, -15, ... 165, -165, 180 */
function turnsTried(): number[] {
    const turns = [0];
    for (let turn = TURN_STEP; turn < 180; turn += TURN_STEP)
        turns.push(turn, -turn);
    return [...turns, 180];
}

/**
 * The shorter longest walk first; level, the closer fit; still level, the smaller turn, then the
 * positive one
 */
const byWalkThenTurn = (a: Answer, b: Answer, stepPx: number): number =>
    compare(a.longest, b.longest, stepPx) ||
    compare(a.misfit, b.misfit, stepPx ** 2) ||
    Math.abs(a.turn) - Math.abs(b.turn) ||
    b.turn - a.turn;

/**
 * `a - b`, or 0 when they are the same but for rounding (a billionth of the larger, or of `unit`
 * for numbers near zero)
 */
function compare(a: number, b: number, unit: number): number {
    const same = 1e-9 * Math.max(Math.abs(a), Math.abs(b), unit);
    return Math.abs(a - b) <= same ? 0 : a - b;
}

const walksOf = (
    spotOf: readonly number[],
    from: readonly XY[],
    spots: readonly XY[],
) => spotOf.map((spot, i) => ({ from: from[i]!, to: spots[spot]! }));

/**
 * The points by index in reading order: top to bottom, then left to right, positions read to a
 * millionth of a step so rounding doesn't reorder a row. Solving in this order is what makes the
 * answer the same however the marchers were selected or the spots generated: where a match has
 * ties, the solver breaks them by position in its lists.
 */
function readingOrder(points: readonly XY[], stepPx: number): number[] {
    const grain = stepPx * 1e-6;
    const keys = points.map((p) => ({
        x: Math.round(p.x / grain),
        y: Math.round(p.y / grain),
    }));
    return points
        .map((_, index) => index)
        .sort(
            (a, b) =>
                keys[a]!.y - keys[b]!.y || keys[a]!.x - keys[b]!.x || a - b,
        );
}

/** How far past an even share of the circle a ring's widest opening may be and still be closed */
const CLOSED_GAP = 1.5;

/**
 * Whether the points are a closed form: they stand on one circle ({@link fitRing}) and go all the
 * way round it, with no opening wider than one and a half times an even share. An arc stands on
 * a circle too but leaves most of it open; so does a circle with a marcher missing.
 */
export function isClosed(points: readonly XY[]): boolean {
    const ring = fitRing(points);
    if (!ring) return false;
    const angles = points
        .map((p) => Math.atan2(p.y - ring.center.y, p.x - ring.center.x))
        .sort((a, b) => a - b);
    const widest = Math.max(
        ...angles.map((angle, i) =>
            i === 0
                ? angle - angles[angles.length - 1]! + 2 * Math.PI
                : angle - angles[i - 1]!,
        ),
    );
    return widest < (CLOSED_GAP * 2 * Math.PI) / points.length;
}

/** How far a marcher's neighbors reach, over the distance to its nearest one */
const NEIGHBOR_REACH = 1.5;

/** Two neighbors lie in different directions when the lines to them are at least 50° apart */
const TWO_WAYS = Math.sin((50 * Math.PI) / 180);

/**
 * Whether the points are a filled form (a block): at least half the marchers have neighbors in
 * two different directions, where a line or a curve only has them along itself. Points on one
 * circle are never filled, however few and tightly bent ({@link fitRing}).
 */
export function isFilled(points: readonly XY[]): boolean {
    if (points.length < 4 || fitRing(points)) return false;
    const inside = points.filter((p) => hasNeighborsTwoWays(p, points));
    return inside.length * 2 >= points.length;
}

/**
 * Whether two of the point's neighbors (the others within {@link NEIGHBOR_REACH} of its nearest)
 * lie in different directions from it. Points standing on it are not its neighbors.
 */
function hasNeighborsTwoWays(p: XY, points: readonly XY[]): boolean {
    const others = points
        .map((q) => ({ to: sub(q, p), far: dist(p, q) }))
        .filter((o) => o.far > 0);
    const nearest = Math.min(...others.map((o) => o.far));
    const ways = others
        .filter((o) => o.far <= nearest * NEIGHBOR_REACH)
        .map((o) => ({ x: o.to.x / o.far, y: o.to.y / o.far }));
    return ways.some((a, i) =>
        ways.slice(i + 1).some((b) => Math.abs(cross(a, b)) >= TWO_WAYS),
    );
}
