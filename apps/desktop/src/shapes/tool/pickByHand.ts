import { create } from "zustand";
import type { FieldModeDrawing } from "@/field/editor/fieldEditor";
import { currentShapeField, shapeContextFor } from "../field/shapeFieldContext";
import { drillNumbers } from "../field/fieldModeBase";
import type { OrderChoice } from "../assign";
import type { XY } from "../types";
import { updateTool, useShapeToolStore } from "./shapeToolStore";
import type { PointerKind } from "@/field/editor/pointerThresholds";
import { toolEnvFor } from "./toolEnv";
import {
    layOutByHand,
    pinPairs,
    slotsOf,
    startsOf,
    redo,
    undo,
    type ToolState,
} from "./toolMachine";

/**
 * Picking who goes where by hand on the open shape (09-who-goes-where.md). Outside
 * React, like the shape tool's store; the open shape's field mode hands presses here while a
 * session is on.
 *
 * Picking: click or drag through marchers (their start ghosts) and spots in any back-and-forth
 * order; the 1st marcher picked takes the 1st spot picked, and each pair is laid on the shape as
 * soon as it's made (`pinPairs`, one undo step a press). A press picks whatever is under it; where a
 * marcher's start and a spot are both in reach, the one needed next wins (`front`): a spot once
 * marchers wait, a marcher once spots wait, else a marcher. That one is drawn in front, the other
 * faint (owner, 2026-11-30: the Source / Destination switch it replaced made no difference
 * elsewhere). A drag picks from one shape: the one it touches first. Two marchers trade spots by
 * picking one and then the other's spot: the one bumped takes the first one's old spot (Swap two,
 * which did that in its own mode, was removed by the owner on 2026-12-01).
 *
 * Around the picking (2026-12-06): every marcher's walk is drawn thin, so the ones to fix show;
 * the one pointed at stands out. Undo is on the bar, and so is the Who goes where menu, where an
 * option chosen lays everyone out by it again and picking goes on. A press on a marcher's start
 * with a shape open or selected begins picking with that press.
 */

export type PickSide = "marchers" | "spots";

/**
 * What a pair moved: the marcher's spot before it, who stood on the spot it took, and whether it
 * made an undo step (a pair already standing that way saves nothing)
 */
interface Trade {
    readonly from: number;
    readonly bumped: number | null;
    readonly saved: boolean;
    /**
     * Picking begun by a press on a marcher (`pressToPick`): this first pair set By hand too, as
     * a step of its own before the pair's, which undo takes back with it
     */
    readonly hand?: boolean;
}

/** An option chosen from the menu while picking: the session as it was, for undo */
interface LayOut {
    readonly pairs: PickSession["pairs"];
    readonly trades: PickSession["trades"];
    readonly placed: PickSession["placed"];
    readonly takenBack: PickSession["takenBack"];
    readonly steps: PickSession["steps"];
    readonly saved: boolean;
}

export interface PickSession {
    /**
     * The shape needed next, drawn in front, and picked where both are under a press: a spot once
     * marchers wait, a marcher once spots wait, else a marcher. Kept in step by `set`
     */
    readonly front: PickSide;
    /** Marchers (by index into the tool's marchers) picked and waiting for a spot, in order */
    readonly marchers: readonly number[];
    /** Spots (slots) picked and waiting for a marcher, in order */
    readonly spots: readonly number[];
    /** Which was picked when, for Backspace: the waiting picks, last last */
    readonly log: readonly PickSide[];
    /** Marchers placed by hand in this session, whose walks are drawn heavier */
    readonly placed: readonly number[];
    /**
     * Picking: the pairs made in this session, marcher and spot, in the order made. Each keeps its
     * number at both ends while picking, so the order picked stays readable (owner)
     */
    readonly pairs: readonly (readonly [number, number])[];
    /**
     * For each of `pairs`, what it moved: the marcher's spot before, and who stood on the spot
     * picked (they took the marcher's old one), so taking the pair back can trade them back
     */
    readonly trades: readonly Trade[];
    /**
     * Pairs taken back this session (right-click or a long press on one), last last, each with
     * where it was in `pairs` and whether the shape changed with it: undo puts it back
     */
    readonly takenBack: readonly {
        readonly pair: readonly [number, number];
        readonly trade: Trade;
        readonly at: number;
        readonly changed: boolean;
    }[];
    /** Undo's order in this session: each pair made, each taken back, each option chosen */
    readonly steps: readonly ("pair" | "takeBack" | "layOut")[];
    /** For each option chosen from the menu while picking, the session before it, last last */
    readonly layOuts: readonly LayOut[];
    /**
     * A press on a marcher or spot already paired (owner, 2026-11-30: most likely by accident): it
     * isn't picked again, and that pair flashes at both ends for a moment instead (no words: the
     * owner found the running instructions unhelpful). Marcher and spot, or null
     */
    readonly refused: readonly [number, number] | null;
    /** What a press at the pointer would pick */
    readonly hover: { side: PickSide; index: number } | null;
    /**
     * The marcher or spot the pointer is on, paired or not: its marcher's walk stands out. A paired
     * one isn't `hover` (a press there doesn't pick it), but its walk still shows
     */
    readonly pointed: { side: PickSide; index: number } | null;
    /**
     * A drag under way: the shape it picks from (once it touched one), its trail, and what it has
     * picked, which it never picks again (a spot just paired isn't waiting any more, and the next
     * stretch of the drag would pick it a second time, for the next marcher)
     */
    readonly drag: {
        readonly side: PickSide | null;
        readonly last: XY;
        readonly trail: readonly XY[];
        readonly picked: readonly number[];
    } | null;
}

export const usePickStore = create<{ session: PickSession | null }>(() => ({
    session: null,
}));

/** The shape needed next: a spot once marchers wait, a marcher once spots wait, else a marcher */
const frontFor = (s: PickSession): PickSide =>
    s.marchers.length > 0 ? "spots" : "marchers";

const set = (session: PickSession | null) =>
    usePickStore.setState({
        session:
            session && session.front !== frontFor(session)
                ? { ...session, front: frontFor(session) }
                : session,
    });

/**
 * What a session is about: the open shape, or a selected placed one (09-who-goes-where.md). Its
 * marchers and spots by index, who stands where, and how pairs and undo reach the shape.
 */
export interface PickSubject {
    readonly about: "open" | "placed";
    /** Where the marchers start (their ghosts) and the shape's spots, on the field */
    points(): { marchers: XY[]; spots: XY[] } | null;
    /** Each marcher's spot (slot), by index */
    assignment(): readonly number[];
    /** Each marcher's id, by index */
    ids(): readonly number[];
    /**
     * Marcher and spot pairs laid on the shape, in order, as one undo step. Whether it made one
     * (pairs already standing that way change nothing)
     */
    pair(pairs: readonly (readonly [number, number])[]): boolean;
    /** The shape's last undo step taken back */
    undo(): void;
    /** The shape's last undo step put back */
    redo(): void;
    /**
     * Who goes where set By hand, everyone held where they stand (owner, 2026-12-01: By hand is an
     * option of its own, chosen like the others), as one undo step. Nothing when it already is.
     * Whether it made a step
     */
    hand(): boolean;
    /**
     * Everyone laid out again by `choice`, the shape staying By hand, as one undo step. Whether it
     * made one
     */
    layOut(choice: OrderChoice): boolean;
}

/** The open shape in the shape tool */
const openSubject: PickSubject = {
    about: "open",
    points() {
        const tool = useShapeToolStore.getState().tool;
        return tool ? pointsOf(tool) : null;
    },
    assignment: () => useShapeToolStore.getState().tool?.assignment ?? [],
    ids: () =>
        useShapeToolStore.getState().tool?.marchers.map((m) => m.id) ?? [],
    pair(pairs) {
        return changesTool((t, ctx) =>
            pinPairs(t, pairs as [number, number][], ctx),
        );
    },
    undo: () => updateTool(undo),
    redo: () => updateTool(redo),
    hand() {
        return changesTool((t, ctx) =>
            t.order === "hand" || !t.assignment
                ? t
                : pinPairs(
                      t,
                      t.assignment.map((slot, m) => [m, slot] as const),
                      ctx,
                  ),
        );
    },
    layOut: (choice) => changesTool((t, ctx) => layOutByHand(t, choice, ctx)),
};

/** The open shape changed by `change`; whether it did */
function changesTool(
    change: (
        tool: ToolState,
        ctx: ReturnType<typeof shapeContextFor>,
    ) => ToolState,
): boolean {
    const field = currentShapeField();
    if (!field) return false;
    const before = useShapeToolStore.getState().tool;
    updateTool((t) => change(t, shapeContextFor(field)));
    return useShapeToolStore.getState().tool !== before;
}

/** The session's subject while one is on */
let subject: PickSubject | null = null;

/** The selected placed shape's subject, when one is selected and can be picked on */
let placedSubject: (() => PickSubject | null) | null = null;

/**
 * Picking began with a press on a marcher's start (`pressToPick`) and nothing has set By hand
 * yet: the first pair made sets it, so a session that pairs nobody leaves the shape as it was
 */
let handPending = false;

/**
 * The selected placed shape's subject maker (`liveBoxMode`), or null with none selected. A session
 * on a placed shape that's no longer the one selected ends.
 */
export function setPlacedPickSubject(
    make: (() => PickSubject | null) | null,
): void {
    placedSubject = make;
}

/** The subject of the session on, if any */
export const pickSubject = (): PickSubject | null =>
    usePickStore.getState().session ? subject : null;

const fresh = (): PickSession => ({
    front: "marchers",
    marchers: [],
    spots: [],
    log: [],
    placed: [],
    pairs: [],
    trades: [],
    takenBack: [],
    steps: [],
    layOuts: [],
    refused: null,
    hover: null,
    pointed: null,
    drag: null,
});

// A session about the open shape ends when the shape closes, or is drawn again from nothing
useShapeToolStore.subscribe((state) => {
    if (
        subject?.about === "open" &&
        (!state.tool || state.tool.params === null)
    )
        stopPicking();
});

/**
 * A long press while picking gives way to taking a pair back (as a right-click does) only when it
 * started on one already paired: one that picked something keeps it
 */
export const pickLongPress = (): boolean =>
    (usePickStore.getState().session?.refused ?? null) !== null;

/** Whether picking by hand is on */
export const isPicking = (): boolean =>
    usePickStore.getState().session !== null;

/**
 * Picking by hand turned on, or off when it's on. On the open shape once drawn, with nothing under
 * way, else on the selected placed shape when it has a move to pick for.
 */
export function togglePicking(): void {
    if (usePickStore.getState().session) {
        stopPicking();
        return;
    }
    const on = subjectToPickOn();
    if (!on) return;
    subject = on;
    set(fresh());
    // Picking by hand is choosing By hand: it's the setting from the start, picks or not
    on.hand();
}

/** The shape picking could start on now: the open one once drawn, else the selected placed one */
function subjectToPickOn(): PickSubject | null {
    const tool = useShapeToolStore.getState().tool;
    if (tool) return tool.params === null || tool.gesture ? null : openSubject;
    return placedSubject?.() ?? null;
}

/**
 * A press on a marcher's start with a shape open or selected and not picked on yet
 * (09-who-goes-where.md, 2026-12-06): picking starts with that press, which picks the marcher.
 * By hand is set by the first pair made, not before. False, starting nothing, where no start is
 * in reach or there's nothing to pick on. The shape's mode asks only where none of the shape's
 * own gestures takes the press.
 */
export function pressToPick(at: XY, kind: PointerKind = "mouse"): boolean {
    if (usePickStore.getState().session) return false;
    const on = subjectToPickOn();
    const points = on?.points();
    if (!on || !points) return false;
    pointerKind = kind;
    const r = reach();
    if (!points.marchers.some((p) => Math.hypot(p.x - at.x, p.y - at.y) <= r))
        return false;
    subject = on;
    handPending = true;
    set(fresh());
    pressPick(at, kind);
    return true;
}

/** Done: picks still waiting for a partner are dropped; the pairs made stay */
export function stopPicking(): void {
    handPending = false;
    toRedo = [];
    if (usePickStore.getState().session) set(null);
    subject = null;
}

/** Whether Undo has anything to take back: a pick waiting, or a change made in this session */
export const canUndoPick = (s: PickSession | null): boolean =>
    s !== null && (s.log.length > 0 || s.steps.length > 0);

/**
 * An option chosen in the Who goes where menu while picking (2026-12-06): everyone laid out by it
 * again, the pairs made and the picks waiting cleared, and picking goes on. The shape stays By
 * hand. One step, which Undo takes back
 */
export function layOutPicks(choice: OrderChoice): void {
    const s = usePickStore.getState().session;
    const on = subject;
    if (!s || !on || choice === "hand") return;
    toRedo = [];
    const saved = on.layOut(choice);
    if (saved) handPending = false;
    set({
        ...fresh(),
        steps: [...s.steps, "layOut"],
        layOuts: [
            ...s.layOuts,
            {
                pairs: s.pairs,
                trades: s.trades,
                placed: s.placed,
                takenBack: s.takenBack,
                steps: s.steps,
                saved,
            },
        ],
    });
}

/**
 * Backspace: the last pick waiting for a partner taken back, or, with none waiting, the last pair
 * (the shape's undo). With nothing picked or paired this session, nothing: Backspace never undoes
 * an earlier edit
 */
export function undoPick(): void {
    const s = usePickStore.getState().session;
    if (!s) return;
    if (s.log.length === 0 && s.steps.length === 0) return;
    undoPickOrShape();
}

/**
 * What undo took back while picking, last last, so redo can put it back: the session before it,
 * how many of the shape's undo steps went with it, and whether a press-begun By hand was pending.
 * A new pick, pair, option or take-back clears it, as the shape's own redo is cleared
 */
let toRedo: {
    session: PickSession;
    undoSteps: number;
    handPending: boolean;
}[] = [];

/** Undo while picking: as Backspace, and with nothing picked this session, the shape's undo */
export function undoPickOrShape(): void {
    const s = usePickStore.getState().session;
    const on = subject;
    if (!s || !on) return;
    const before = { session: s, handPending };
    let undoSteps = 0;
    undoSession(s, () => {
        undoSteps++;
        on.undo();
    });
    // A pick waiting for a partner taken back changes nothing on the shape: redo doesn't need it
    if (undoSteps > 0) toRedo.push({ ...before, undoSteps });
}

/**
 * Redo while picking: what undo last took back while picking comes back, the session with the
 * shape, so the two stay in step. With nothing taken back this session, the shape's redo
 */
export function redoPick(): void {
    const s = usePickStore.getState().session;
    const on = subject;
    if (!s || !on) return;
    const last = toRedo.pop();
    if (!last) {
        on.redo();
        return;
    }
    set({ ...last.session, hover: null, pointed: null, drag: null });
    handPending = last.handPending;
    for (let i = 0; i < last.undoSteps; i++) on.redo();
}

/** Whether redo while picking has something of this session's to put back */
export const canRedoPick = (): boolean => toRedo.length > 0;

function undoSession(s: PickSession, undoShape: () => void): void {
    const side = s.log.at(-1);
    if (side) {
        set({
            ...s,
            log: s.log.slice(0, -1),
            ...(side === "marchers"
                ? { marchers: s.marchers.slice(0, -1) }
                : { spots: s.spots.slice(0, -1) }),
        });
        return;
    }
    // An option chosen from the menu: the session as it was before, and the shape with it
    if (s.steps.at(-1) === "layOut") {
        const last = s.layOuts.at(-1)!;
        set({
            ...s,
            pairs: last.pairs,
            trades: last.trades,
            placed: last.placed,
            takenBack: last.takenBack,
            steps: last.steps,
            layOuts: s.layOuts.slice(0, -1),
            refused: null,
        });
        if (last.saved) undoShape();
        return;
    }
    // A pair taken back comes back, and the shape with it when it changed
    if (s.steps.at(-1) === "takeBack") {
        const last = s.takenBack.at(-1)!;
        const pairs = [...s.pairs];
        pairs.splice(last.at, 0, last.pair);
        const trades = [...s.trades];
        trades.splice(last.at, 0, last.trade);
        set({
            ...s,
            pairs,
            trades,
            placed: [...s.placed, last.pair[0]],
            takenBack: s.takenBack.slice(0, -1),
            steps: s.steps.slice(0, -1),
            refused: null,
        });
        if (last.changed) undoShape();
        return;
    }
    // The last pair made goes with the shape's undo (its own step), and its numbers with it
    if (s.pairs.length === 0) {
        undoShape();
        return;
    }
    const trade = s.trades.at(-1);
    set({
        ...s,
        pairs: s.pairs.slice(0, -1),
        trades: s.trades.slice(0, -1),
        placed: s.placed.slice(0, -1),
        steps: s.steps.slice(0, -1),
        refused: null,
    });
    if (trade?.saved !== false) undoShape();
    // The first pair of a session begun by a press set By hand too: that goes back with it
    if (trade?.hand) {
        undoShape();
        handPending = true;
    }
}

/** Where the marchers start (their ghosts) and the shape's spots, on the field */
function pointsOf(tool: ToolState): { marchers: XY[]; spots: XY[] } | null {
    const field = currentShapeField();
    if (!field || tool.params === null) return null;
    return {
        marchers: startsOf(tool),
        spots: slotsOf(tool, shapeContextFor(field)),
    };
}

/** What the last press or hover came from: a finger reaches further than the mouse */
let pointerKind: PointerKind = "mouse";

/** How far from a ghost or spot a press still picks it, in field units, for the pointer in use */
function reach(): number {
    const field = currentShapeField();
    return field
        ? toolEnvFor(field, undefined, { kind: pointerKind }).hitRadius
        : 0;
}

interface Candidate {
    side: PickSide;
    index: number;
    at: XY;
}

/** What can be picked now on `side`: not already waiting */
function candidates(
    s: PickSession,
    points: { marchers: XY[]; spots: XY[] },
    side: PickSide,
): Candidate[] {
    const waiting = new Set(side === "marchers" ? s.marchers : s.spots);
    const paired = pairedOn(s, side);
    return points[side].flatMap((at, index) =>
        waiting.has(index) || paired.has(index) ? [] : [{ side, index, at }],
    );
}

/** The marchers, or the spots, in a pair made this session that still holds */
function pairedOn(s: PickSession, side: PickSide): Set<number> {
    if (!subject) return new Set();
    const made = madePairs(s.pairs, subject.assignment());
    return new Set(made.map(([m, slot]) => (side === "marchers" ? m : slot)));
}

/**
 * The pair made this session whose marcher or spot is nearest `at` in reach, on the shape in front
 * first, as a press picks
 */
function pairAt(
    s: PickSession,
    points: { marchers: XY[]; spots: XY[] },
    at: XY,
): readonly [number, number] | null {
    if (!subject) return null;
    const r = reach();
    const made = madePairs(s.pairs, subject.assignment());
    const near = (side: PickSide) =>
        made
            .map((pair) => {
                const p =
                    side === "marchers"
                        ? points.marchers[pair[0]]!
                        : points.spots[pair[1]]!;
                return { pair, d: Math.hypot(p.x - at.x, p.y - at.y) };
            })
            .filter((h) => h.d <= r)
            .sort((a, b) => a.d - b.d)[0]?.pair;
    const other = s.front === "marchers" ? "spots" : "marchers";
    return near(s.front) ?? near(other) ?? null;
}

/** Distance from `p` to the segment a–b, and how far along it (0 to 1) the nearest point is */
function segment(p: XY, a: XY, b: XY): { d: number; t: number } {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = dx * dx + dy * dy;
    const t =
        len > 0
            ? Math.max(
                  0,
                  Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len),
              )
            : 0;
    return { d: Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t)), t };
}

/**
 * What a press at `at` picks: the nearest in reach on the shape in front, else the nearest in reach
 * on the other shape.
 */
function pickAt(
    s: PickSession,
    on: PickSubject,
    at: XY,
): { side: PickSide; index: number } | null {
    const points = on.points();
    if (!points) return null;
    const r = reach();
    const near = (side: PickSide) =>
        candidates(s, points, side)
            .map((c) => ({ c, d: Math.hypot(c.at.x - at.x, c.at.y - at.y) }))
            .filter((h) => h.d <= r)
            .sort((a, b) => a.d - b.d)[0]?.c;
    const other = s.front === "marchers" ? "spots" : "marchers";
    const hit = near(s.front) ?? near(other);
    return hit ? { side: hit.side, index: hit.index } : null;
}

/** The marcher or spot nearest `at` in reach, paired or not, on the shape in front first */
function nearestPoint(
    s: PickSession,
    on: PickSubject,
    at: XY,
): { side: PickSide; index: number } | null {
    const points = on.points();
    if (!points) return null;
    const r = reach();
    const near = (side: PickSide) =>
        points[side]
            .map((p, index) => ({
                side,
                index,
                d: Math.hypot(p.x - at.x, p.y - at.y),
            }))
            .filter((h) => h.d <= r)
            .sort((a, b) => a.d - b.d)[0];
    const other = s.front === "marchers" ? "spots" : "marchers";
    const hit = near(s.front) ?? near(other);
    return hit ? { side: hit.side, index: hit.index } : null;
}

/**
 * Whether a press at `at` lands on a marcher or spot already paired rather than on one to pick:
 * the nearest in reach, on the shape in front first, is paired
 */
function onPaired(s: PickSession, on: PickSubject, at: XY): boolean {
    const points = on.points();
    if (!points) return false;
    const r = reach();
    const nearest = (side: PickSide) => {
        const waiting = new Set(side === "marchers" ? s.marchers : s.spots);
        const paired = pairedOn(s, side);
        return points[side]
            .map((p, index) => ({
                index,
                d: Math.hypot(p.x - at.x, p.y - at.y),
            }))
            .filter((h) => h.d <= r && !waiting.has(h.index))
            .sort((a, b) => a.d - b.d)
            .map((h) => paired.has(h.index))[0];
    };
    const other = s.front === "marchers" ? "spots" : "marchers";
    return nearest(s.front) ?? nearest(other) ?? false;
}

/**
 * A right-click, or a long press, while picking: the pair made this session nearest the pointer
 * is taken back, its marcher and spot free to pick again (owner, 2026-11-30). The marcher goes
 * back to the spot it had, and whoever it bumped back to the spot picked, when they're still
 * there (By hand: there's no option's spot to give back). As one step; Backspace or undo puts it
 * back. Whether one was taken back.
 */
export function takeBackPairAt(at: XY, kind: PointerKind = "mouse"): boolean {
    pointerKind = kind;
    const s = usePickStore.getState().session;
    const on = subject;
    if (!s || !on) return false;
    const points = on.points();
    if (!points) return false;
    const pair = pairAt(s, points, at);
    if (!pair) return false;
    const [m, slot] = pair;
    const at_ = s.pairs.findLastIndex((p) => p[0] === m && p[1] === slot);
    const trade = s.trades[at_] ?? { from: slot, bumped: null, saved: false };
    const now = on.assignment();
    const changed =
        trade.from !== slot &&
        now[m] === slot &&
        on.pair(
            trade.bumped !== null && now[trade.bumped] === trade.from
                ? [
                      [m, trade.from],
                      [trade.bumped, slot],
                  ]
                : [[m, trade.from]],
        );
    const placedAt = s.placed.lastIndexOf(m);
    toRedo = [];
    set({
        ...s,
        pairs: s.pairs.filter((_, i) => i !== at_),
        trades: s.trades.filter((_, i) => i !== at_),
        placed: s.placed.filter((_, i) => i !== placedAt),
        takenBack: [...s.takenBack, { pair, trade, at: at_, changed }],
        steps: [...s.steps, "takeBack"],
        refused: null,
        hover: null,
    });
    return true;
}

/** Picks taken in order: each waits for a partner, and pairs are laid on the shape as made */
function take(
    s: PickSession,
    picks: readonly { side: PickSide; index: number }[],
): PickSession {
    if (picks.length === 0) return s;
    toRedo = [];
    let marchers = [...s.marchers];
    let spots = [...s.spots];
    let log = [...s.log];
    for (const p of picks) {
        if (p.side === "marchers") {
            if (marchers.includes(p.index)) continue;
            marchers.push(p.index);
        } else {
            if (spots.includes(p.index)) continue;
            spots.push(p.index);
        }
        log.push(p.side);
    }
    const pairs: [number, number][] = [];
    while (marchers.length > 0 && spots.length > 0)
        pairs.push([marchers.shift()!, spots.shift()!]);
    // Each pair laid on the shape as its own undo step, so Backspace and undo take back one pair
    // however many a drag made at once; and what it moved, for taking it back
    const trades: Trade[] = pairs.map(([m, slot]) => {
        const before = subject?.assignment() ?? [];
        const bumped = before.findIndex((at, i) => at === slot && i !== m);
        // Begun by a press: the first pair sets By hand, a step of its own before the pair's
        const hand = handPending && (subject?.hand() ?? false);
        handPending = false;
        return {
            from: before[m] ?? slot,
            bumped: bumped < 0 ? null : bumped,
            saved: subject?.pair([[m, slot]]) ?? false,
            ...(hand && { hand }),
        };
    });
    // The pairs made leave the log: Backspace then takes back the pair through undo
    if (pairs.length > 0) log = rebuildLog(marchers.length, spots.length);
    return {
        ...s,
        marchers,
        spots,
        log,
        placed: [...s.placed, ...pairs.map(([m]) => m)],
        pairs: [...s.pairs, ...pairs],
        trades: [...s.trades, ...trades],
        steps: [...s.steps, ...pairs.map(() => "pair" as const)],
        refused: null,
    };
}

/** The log of what's still waiting: once pairs are made, only one side waits */
const rebuildLog = (marchers: number, spots: number): PickSide[] => [
    ...Array.from({ length: marchers }, () => "marchers" as const),
    ...Array.from({ length: spots }, () => "spots" as const),
];

/** How long a pair flashes when a press lands on it, in ms */
const FLASH_MS = 900;
let flashTimer: ReturnType<typeof setTimeout> | null = null;

/** A press on the field while a session is on */
export function pressPick(at: XY, kind: PointerKind = "mouse"): void {
    pointerKind = kind;
    const s = usePickStore.getState().session;
    const on = subject;
    if (!s || !on) return;
    const hit = pickAt(s, on, at);
    // Already paired: not picked again; that pair flashes for a moment
    if (onPaired(s, on, at)) {
        const points = on.points();
        const pair = points ? pairAt(s, points, at) : null;
        const next = { ...s, hover: null, refused: pair };
        set(next);
        if (flashTimer !== null) clearTimeout(flashTimer);
        flashTimer = setTimeout(() => {
            flashTimer = null;
            const now = usePickStore.getState().session;
            if (now && now.refused !== null && now.refused === pair)
                set({ ...now, refused: null });
        }, FLASH_MS);
        return;
    }
    const started: PickSession = {
        ...s,
        hover: null,
        refused: null,
        drag: {
            side: hit?.side ?? null,
            last: at,
            trail: [at],
            picked: hit ? [hit.index] : [],
        },
    };
    set(hit ? take(started, [hit]) : started);
}

/** The pointer moved with the button down: a drag picks everything it passes on its shape */
export function movePick(at: XY): void {
    const s = usePickStore.getState().session;
    if (!s?.drag || !subject) return;
    const points = subject.points();
    if (!points) return;
    const { last } = s.drag;
    if (Math.hypot(at.x - last.x, at.y - last.y) < 1e-6) return;
    const r = reach();
    const sides: PickSide[] = s.drag.side
        ? [s.drag.side]
        : [s.front, s.front === "marchers" ? "spots" : "marchers"];
    // Once it has a shape, what it picked on it stays picked: never twice in one drag
    const picked = new Set(s.drag.picked);
    let hits = sides.flatMap((side) =>
        candidates(s, points, side)
            .filter((c) => !(side === s.drag!.side && picked.has(c.index)))
            .map((c) => ({ c, ...segment(c.at, last, at) }))
            .filter((h) => h.d <= r),
    );
    let side = s.drag.side;
    if (!side && hits.length > 0) {
        // The first shape touched, the one in front when both are
        const first = [...hits].sort((a, b) => a.t - b.t)[0]!;
        side =
            hits.find((h) => h.c.side === s.front && h.t === first.t)?.c.side ??
            first.c.side;
    }
    hits = hits.filter((h) => h.c.side === side).sort((a, b) => a.t - b.t);
    const dragged: PickSession = {
        ...s,
        drag: {
            side,
            last: at,
            trail: [...s.drag.trail, at],
            picked: [...s.drag.picked, ...hits.map((h) => h.c.index)],
        },
    };
    set(
        take(
            dragged,
            hits.map((h) => ({ side: h.c.side, index: h.c.index })),
        ),
    );
}

/** The press ended */
export function releasePick(): void {
    const s = usePickStore.getState().session;
    if (s?.drag) set({ ...s, drag: null });
}

/** The pointer moved with no button down: what a press would pick */
export function hoverPick(at: XY | null, kind: PointerKind = "mouse"): void {
    if (at) pointerKind = kind;
    const s = usePickStore.getState().session;
    if (!s || !subject) return;
    // A paired one isn't picked again: no hover there, not even on what's near it
    const hover =
        at && !onPaired(s, subject, at) ? pickAt(s, subject, at) : null;
    const pointed = at ? (hover ?? nearestPoint(s, subject, at)) : null;
    if (
        hover?.side !== s.hover?.side ||
        hover?.index !== s.hover?.index ||
        pointed?.side !== s.pointed?.side ||
        pointed?.index !== s.pointed?.index
    )
        set({ ...s, hover, pointed });
}

/** What the session adds to the drawing of the shape it's about */
export function pickDrawing(): FieldModeDrawing["pick"] | undefined {
    const s = usePickStore.getState().session;
    const field = currentShapeField();
    if (!s || !field || !subject) return undefined;
    const points = subject.points();
    if (!points) return undefined;
    const names = drillNumbers(field);
    const ids = subject.ids();
    const nameOf = (index: number) => names.get(ids[index] ?? -1) ?? "";
    const assignment = subject.assignment();
    const made = madePairs(s.pairs, assignment);
    const placed = new Set(s.placed);
    // The marcher whose walk stands out: the one pointed at, or the one on the spot pointed at
    const on = s.pointed ?? s.hover;
    const pointed =
        on?.side === "marchers"
            ? on.index
            : on?.side === "spots"
              ? assignment.indexOf(on.index)
              : -1;
    const focus = pointed >= 0 ? pointed : null;
    const marks = [
        // Each pair made, its number at the marcher and at its spot
        ...made.flatMap(([m, slot], i) => [
            { at: points.marchers[m]!, text: String(i + 1) },
            { at: points.spots[slot]!, text: String(i + 1) },
        ]),
        // Then the picks waiting for a partner, numbered on from them
        ...s.marchers.map((m, i) => ({
            at: points.marchers[m]!,
            text: String(made.length + i + 1),
        })),
        ...s.spots.map((slot, i) => ({
            at: points.spots[slot]!,
            text: String(made.length + i + 1),
        })),
    ];
    const hover = s.hover
        ? {
              at:
                  s.hover.side === "marchers"
                      ? points.marchers[s.hover.index]!
                      : points.spots[s.hover.index]!,
              // The names already show where the marchers start
              text: "",
          }
        : null;
    return {
        front: s.front,
        // Who's who is read where they start: the spots stay bare (09-who-goes-where.md)
        names: points.marchers.map((at, i) => ({
            at,
            text: nameOf(i),
            done: made.some(([m]) => m === i),
        })),
        marks,
        // A press on a pair already made: both its ends, flashing
        flash: s.refused
            ? [points.marchers[s.refused[0]]!, points.spots[s.refused[1]]!]
            : [],
        paired: made.flatMap(([m, slot]) => {
            const id = ids[m];
            return id === undefined ? [] : [{ at: points.spots[slot]!, id }];
        }),
        hover,
        // Everyone's walk, thin, so the ones to fix show; heavier once placed by hand here. The
        // marcher pointed at (or the one on the spot pointed at) stands out, the others fade
        lines: points.marchers.flatMap((from, m) => {
            const to = points.spots[assignment[m] ?? -1];
            if (!to) return [];
            return [
                {
                    from,
                    to,
                    hand: placed.has(m),
                    ...(focus === m && { strong: true }),
                    ...(focus !== null && focus !== m && { faded: true }),
                },
            ];
        }),
        trail: s.drag && s.drag.trail.length > 1 ? s.drag.trail : null,
    };
}

/** How many pairs made this session still hold: the numbers on the field */
export const pairsMade = (s: PickSession | null): number =>
    s && subject ? madePairs(s.pairs, subject.assignment()).length : 0;

/**
 * The pairs made this session that still hold, in the order made: a marcher or spot picked again
 * keeps only its latest pair, and a pair the shape no longer has (undone, or traded away) is dropped
 */
function madePairs(
    pairs: readonly (readonly [number, number])[],
    assignment: readonly number[],
): (readonly [number, number])[] {
    const marchers = new Set<number>();
    const spots = new Set<number>();
    const kept: (readonly [number, number])[] = [];
    for (let i = pairs.length - 1; i >= 0; i--) {
        const [m, slot] = pairs[i]!;
        if (marchers.has(m) || spots.has(slot)) continue;
        marchers.add(m);
        spots.add(slot);
        if (assignment[m] === slot) kept.push([m, slot]);
    }
    return kept.reverse();
}

/**
 * `drawing` with the session's picks over it, while one is on: its handles and pivot step aside,
 * as presses pick. `named`: few enough marchers to name each where it starts. Picking, the spots
 * are bare (who the option put there doesn't matter yet).
 */
export function pickOverlay<D extends FieldModeDrawing>(
    drawing: D,
    named: boolean,
): D {
    const session = usePickStore.getState().session;
    const found = pickDrawing();
    if (!session || !found) return drawing;
    return {
        ...drawing,
        pick: named ? found : { ...found, names: [] },
        // The picking draws everyone's walk itself
        walks: [],
        handles: [],
        addHandles: [],
        selectedHandles: [],
        barHandles: [],
        knob: undefined,
        centerDot: undefined,
        labels: [],
        pivotMark: undefined,
        pivotPreview: undefined,
    };
}
