/**
 * One consolidated row's blocks (docs/timeline/ui.md, UI-39): the shortest true description of
 * what the row's people do, drawn in two layers. What they **hold** is underneath and pale; what
 * they **do** (a toss, a spin) is on top, solid and inset. The home value draws nothing.
 *
 * - Everyone together: one block with the value's name.
 * - All but a few: the block, with the few as a thin strip along its bottom.
 * - Two or three groups: stacked bands, each saying who.
 * - A ripple: a slanted block with a mark at each step. A phrase ripple: slanted, showing the
 *   phrase's moves in their colors.
 * - A repeat: what repeats, once, on a tint as long as the repeats, with a mark at each start.
 * - Parts: up to three stacked, each its own description in miniature. More: stripes.
 *
 * A move backed by cues is picked by a click, as a cue's bar is, and drags when it is one cue.
 * What they hold covers the row, so its body is the row's own space (UI-41): a click there adds
 * on that count and a drag marks counts, while its name and its start pick it. A block that
 * stands for more than a click can pick opens the exact-moves list. A label is drawn whole or
 * not at all. Only what is in view is drawn (`span`), and blocks too close to
 * tell apart at this zoom are one striped block that says how many.
 *
 * Nothing here reads the playhead: a row draws again only when its own consolidation, the view
 * or the pick changes.
 */
import { Fragment, memo, type CSSProperties, type ReactNode } from "react";
import clsx from "clsx";
import type { Icon } from "@phosphor-icons/react";
import {
    descriptionsIn,
    type Description,
    type HeldDescription,
    type HeldGroup,
    type HeldSpan,
    type MoveDescription,
    type MoveGroup,
    type RowConsolidation,
    type What,
} from "@/cues/consolidate";
import { LANE_PALE, LANE_SOLID, LANE_STRIPES } from "@/cues/laneTones";
import type { LaneTone } from "@/cues/kindRows";
import {
    blockSentence,
    describe,
    groupWords,
    MAX_PART_BANDS,
    partWords,
    type RowWords,
} from "@/cues/rows/words";
import { clipHandleWidth } from "@/components/timeline/TimelineClipResize";
import { TouchHitArea } from "@/components/timeline/TouchHitArea";
import {
    clipEdgeHitInside,
    TOUCH_HIT_SIZE,
} from "@/components/timeline/touchTargets";
import { FlagPicture } from "@/components/assets/FlagPicture";
import { Tip } from "@/components/ui/Tip";
import { useLongPressMenu } from "../cueLaneParts";
import { fittingLabel } from "./labelFit";
import type { CueDragMode } from "./useCueDrag";

/** A row's height, and the room its blocks take inside it, in px */
export const ROW = 26;
export const BLOCK = 22;
const BLOCK_TOP = (ROW - BLOCK) / 2;
/** How far a move's block is set in from the held layer's top and bottom */
const MOVE_INSET = 3;
/** A label's padding inside its block, each side */
const LABEL_PAD = 4;
/** The room a value's picture takes before its label */
const PICTURE = 18;
/** A value's icon where its name has no room, and the least room it is drawn in */
const MARK = 12;
const MARK_ROOM = MARK + 4;
/** A band shorter than this has no label */
const LABELED_BAND = 10;
/** Blocks narrower than this, side by side, are drawn as one (`crowded`) */
const TINY = 5;
const CROWD_MIN = 3;
/** The most step marks a ripple draws, and how close they may be */
const MAX_MARKS = 32;
const MARK_GAP = 3;

/** What a row needs of its lane to draw. The same object while none of it changes */
export interface LaneDraw {
    readonly testId: string;
    /** Each count's place on the view axis, in beats; one more entry than there are counts */
    readonly views: Float64Array;
    readonly pixelsPerBeat: number;
    /** A value's color; `person` is one of the people holding it (their own, for Equipment) */
    readonly tone: (what: What, person: number | undefined) => LaneTone;
    readonly words: RowWords;
    /** "Page 12, counts 1–16" */
    readonly where: (from: number, to: number) => string;
    readonly touch: boolean;
    /** Why the compile flagged a cue, in words */
    readonly flagged: ReadonlyMap<number, string>;
    /** No dragging now (the show plays) */
    readonly locked: boolean;
    /** Whether a lasting cue's end can be dragged (Equipment's only: it makes it momentary) */
    readonly lastingEnds: boolean;
    /** Whether a lasting cue's change has a lead-in to drag (Position and Posture) */
    readonly leads: boolean;
    /** Where labels pin while their block's start is scrolled away, in px from the view's left */
    readonly labelInset: number;
    /** What `person` holds on `count`, from their own history: whose cue it is, and how long */
    readonly heldBy: (person: number, count: number) => HeldSpan | undefined;
    /** The count a cue starts on */
    readonly cueAt: (cueId: number) => number | undefined;
    /**
     * The picture that goes before a value's name: a show flag's thumbnail (the Flag icon for
     * one stored without a picture). Undefined for a value with none
     */
    readonly picture?: (what: What) => { hash: string | undefined } | undefined;
    /**
     * A value's own icon, drawn alone in a block too short for any of its labels (UI-43): the
     * icon the field draws for that item. Undefined for a value without one; only Equipment's
     * items have them
     */
    readonly mark?: (what: What) => Icon | undefined;
}

/** What a block was pressed for */
export interface BlockRef {
    readonly rowKey: string;
    readonly from: number;
    readonly to: number;
    readonly cueIds: readonly number[];
    /** Every cue behind it, a click's or not: what the list's "Pick all" picks */
    readonly behind: readonly number[];
    /** Whose it is, for the list */
    readonly people: readonly number[];
    readonly text: string;
    /** What they hold (pale, under the moves) or a move (solid) */
    readonly layer: "held" | "moves";
    /** Whether one of its cues is picked */
    readonly picked: boolean;
}

/** What a row's blocks do when pressed. The same object for the lane's life */
export interface LaneActs {
    /**
     * A press on a block backed by cues. A move, an edge, or the name or start of what they
     * hold (`name`) picks them, and drags when it is one cue; the body of what they hold marks
     * counts to add on (`pressMarks`)
     */
    press(
        e: React.PointerEvent<HTMLElement>,
        block: BlockRef,
        mode: CueDragMode | "name",
    ): void;
    menu(block: BlockRef, clientX: number, clientY: number): void;
    /** Picks the block's cues with no press: the keyboard's click */
    pick(block: BlockRef): void;
    /** Opens the exact-moves list about the block */
    list(block: BlockRef): void;
}

/** A count's place along the row, in px */
const xAt = (lane: LaneDraw, count: number) =>
    lane.views[Math.min(Math.max(count, 0), lane.views.length - 1)]! *
    lane.pixelsPerBeat;

interface Box {
    readonly from: number;
    readonly to: number;
    readonly top: number;
    readonly height: number;
}

const boxStyle = (lane: LaneDraw, box: Box, origin: number): CSSProperties => {
    const left = xAt(lane, box.from);
    return {
        left: left - origin,
        width: Math.max(xAt(lane, box.to) - left - 1, 2),
        top: box.top,
        height: box.height,
    };
};

/** A value's fill: pale when held, solid when done; the home value has none */
const fillOf = (
    lane: LaneDraw,
    what: What,
    person: number | undefined,
    pale: boolean,
) =>
    what.isDefault
        ? undefined
        : (pale ? LANE_PALE : LANE_SOLID)[lane.tone(what, person)];

/** Marks along a block's bottom edge, at counts: a ripple's steps, a repeat's starts */
function Marks({
    lane,
    at,
    origin,
}: {
    lane: LaneDraw;
    at: readonly number[];
    origin: number;
}) {
    if (at.length < 2 || at.length > MAX_MARKS) return null;
    const first = xAt(lane, at[0]!);
    const last = xAt(lane, at[at.length - 1]!);
    if ((last - first) / (at.length - 1) < MARK_GAP) return null;
    return (
        <>
            {at.map((count, i) => (
                <span
                    key={i}
                    aria-hidden
                    data-mark=""
                    className="bg-text/70 pointer-events-none absolute bottom-0 h-[4px] w-[1px]"
                    style={{ left: xAt(lane, count) - origin }}
                />
            ))}
        </>
    );
}

/**
 * A slanted block: something passed along, each start a little after the one before. Its top
 * edge is the first to go and its bottom edge the last, so it leans the way the ripple runs in
 * time. `steps` are what each one does, from where they start (one for a ripple, a phrase's
 * moves for a phrase ripple).
 */
function Slant({
    lane,
    box,
    origin,
    lastStart,
    steps,
    person,
    pale = false,
}: {
    lane: LaneDraw;
    box: Box;
    origin: number;
    /** The count the last of them starts on */
    lastStart: number;
    steps: readonly {
        readonly offset: number;
        readonly length: number;
        readonly what: What;
    }[];
    person: number | undefined;
    pale?: boolean;
}) {
    const left = xAt(lane, box.from);
    const lean = Math.max(0, xAt(lane, lastStart) - left);
    const length = Math.max(xAt(lane, box.to) - left - lean - 1, 2);
    return (
        <span
            aria-hidden
            data-slant=""
            className="pointer-events-none absolute origin-top-left"
            style={{
                left: left - origin,
                top: box.top,
                height: box.height,
                width: length,
                transform: `skewX(${Math.atan2(lean, box.height)}rad)`,
            }}
        >
            {steps.map((step, i) => {
                const start = xAt(lane, box.from + step.offset) - left;
                const end =
                    xAt(lane, box.from + step.offset + step.length) - left;
                return (
                    <span
                        key={i}
                        data-step=""
                        className={clsx(
                            "absolute inset-y-0",
                            fillOf(lane, step.what, person, pale) ??
                                "border-text/30 border",
                        )}
                        style={{
                            left: start,
                            width: Math.max(end - start, 1),
                        }}
                    />
                );
            })}
        </span>
    );
}

/**
 * A move description painted with nothing to press: the inside of a repeat, and each part of a
 * row in parts, in miniature.
 */
function paintMove(
    lane: LaneDraw,
    d: MoveDescription,
    box: Pick<Box, "top" | "height">,
    origin: number,
    key: string,
): ReactNode {
    const person = d.people[0];
    const solid = (from: number, to: number, what: What, name: string) => (
        <span
            key={name}
            aria-hidden
            className={clsx(
                "rounded-4 pointer-events-none absolute",
                fillOf(lane, what, person, false) ?? "border-text/30 border",
            )}
            style={boxStyle(lane, { from, to, ...box }, origin)}
        />
    );
    switch (d.kind) {
        case "all":
        case "allBut":
            return solid(d.move.from, d.move.to, d.move.what, key);
        case "groups": {
            const height = box.height / d.groups.length;
            return d.groups.flatMap((group, g) =>
                group.moves.map((move, m) => (
                    <span
                        key={`${key}:${g}:${m}`}
                        aria-hidden
                        className={clsx(
                            "rounded-4 pointer-events-none absolute",
                            fillOf(lane, move.what, group.people[0], false) ??
                                "border-text/30 border",
                        )}
                        style={boxStyle(
                            lane,
                            {
                                from: move.from,
                                to: move.to,
                                top: box.top + g * height,
                                height: Math.max(height - 1, 2),
                            },
                            origin,
                        )}
                    />
                )),
            );
        }
        case "ripple":
            return (
                <Slant
                    key={key}
                    lane={lane}
                    box={{ from: d.from, to: d.to, ...box }}
                    origin={origin}
                    lastStart={d.steps[d.steps.length - 1]!.at}
                    steps={[{ offset: 0, length: d.length, what: d.what }]}
                    person={person}
                />
            );
        case "canon":
            return (
                <Slant
                    key={key}
                    lane={lane}
                    box={{ from: d.from, to: d.to, ...box }}
                    origin={origin}
                    lastStart={d.voices[d.voices.length - 1]!.at}
                    steps={d.phrase}
                    person={person}
                />
            );
        case "repeat":
            return paintMove(lane, d.each[0]!, box, origin, key);
        case "parts": {
            const height = box.height / d.parts.length;
            return d.parts.flatMap((part, p) =>
                part.moves.map((move, m) =>
                    paintMove(
                        lane,
                        move,
                        {
                            top: box.top + p * height,
                            height: Math.max(height - 1, 2),
                        },
                        origin,
                        `${key}:${p}:${m}`,
                    ),
                ),
            );
        }
        case "many":
            return (
                <span
                    key={key}
                    aria-hidden
                    className={clsx(
                        "rounded-4 pointer-events-none absolute",
                        LANE_STRIPES,
                    )}
                    style={boxStyle(
                        lane,
                        { from: d.from, to: d.to, ...box },
                        origin,
                    )}
                />
            );
    }
}

/** One edge of a block backed by one cue: dragged, it changes where the cue starts or ends */
function Edge({
    lane,
    side,
    width,
    handle,
    picked,
    onPress,
}: {
    lane: LaneDraw;
    side: "start" | "end";
    width: number;
    handle: number;
    picked: boolean;
    onPress: (e: React.PointerEvent<HTMLElement>) => void;
}) {
    const label = lane.words.t(
        side === "start" ? "cues.lane.dragStart" : "cues.lane.dragEnd",
    );
    return (
        <span
            data-testid={`${lane.testId}-cue-${side}`}
            data-timeline-interactive=""
            title={label}
            aria-label={label}
            className="group/resize absolute top-0 z-[1] h-full cursor-ew-resize touch-none"
            style={{
                width: handle,
                ...(side === "start" ? { left: 0 } : { right: 0 }),
            }}
            onPointerDown={(e) => {
                e.stopPropagation();
                onPress(e);
            }}
        >
            <span
                data-touch-drawn=""
                className={clsx(
                    "bg-text/60 pointer-events-none absolute inset-y-[2px] hidden w-[2px] rounded-full group-hover/resize:block",
                    side === "start" ? "left-0" : "right-0",
                    picked && "touch:block",
                )}
            />
            {picked && (
                <TouchHitArea
                    selected
                    className="touch:block pointer-events-auto absolute top-1/2 hidden h-full min-h-44 -translate-y-1/2"
                    style={{
                        width: TOUCH_HIT_SIZE,
                        left:
                            side === "start"
                                ? clipEdgeHitInside(width, handle) -
                                  TOUCH_HIT_SIZE
                                : handle - clipEdgeHitInside(width, handle),
                    }}
                />
            )}
        </span>
    );
}

/** How wide the mark of a cue that sends its people home is, in px */
const MARKER = 7;
/** The least room a held block's label is given between the moves drawn over it */
const LABEL_ROOM = 28;
/**
 * How far apart a held block's labels are, at least, in px: a block with moves all along it
 * says its name once in each stretch this long, not in every gap between the moves
 */
const LABEL_EVERY = 240;

/** A stretch of a block a label may be drawn in, in px from the block's start */
interface LabelRoom {
    readonly offset: number;
    readonly width: number;
}

/** A stretch of a lane, in px from its start */
export interface PxSpan {
    readonly from: number;
    readonly to: number;
}

/** The parts of `[left, right)` that are clear of `taken`, left to right: all of it, or each side */
export function clearOf(
    left: number,
    right: number,
    taken: PxSpan | undefined,
): [number, number][] {
    if (!taken || taken.to <= left || taken.from >= right)
        return [[left, right]];
    const sides: [number, number][] = [];
    if (taken.from > left) sides.push([left, taken.from]);
    if (taken.to < right) sides.push([taken.to, right]);
    return sides;
}

/**
 * Where a block's label has room beside the + that stands on it (UI-43): the side it fits on,
 * the first one first. Undefined where the + stands elsewhere: the label has the whole block.
 */
export function roomsBeside(
    origin: number,
    width: number,
    taken: PxSpan | undefined,
): LabelRoom[] | undefined {
    if (!taken || taken.to <= origin || taken.from >= origin + width)
        return undefined;
    return clearOf(origin, origin + width, taken)
        .filter(([left, right]) => right - left >= LABEL_ROOM)
        .map(([left, right]) => ({
            offset: left - origin,
            width: right - left,
        }));
}

/**
 * Where a held block's label has room: each stretch of it, among the counts drawn, that no
 * move is drawn over. A label under a move would read as struck through, and one that follows
 * the view (it pins to the view's left while its block's start is scrolled away) would slide
 * under the next move; so each clear stretch has a label of its own, which stays inside it.
 */
function clearRooms(
    lane: LaneDraw,
    d: { readonly from: number; readonly to: number },
    moves: readonly MoveDescription[],
    drawn: { readonly from: number; readonly to: number },
    keepClear?: PxSpan,
): LabelRoom[] {
    const start = xAt(lane, d.from);
    const first = Math.max(d.from, drawn.from);
    const last = Math.min(d.to, drawn.to);
    const rooms: LabelRoom[] = [];
    let from = first;
    for (const move of [...descriptionsIn(moves, first, last), null]) {
        const until = move ? Math.max(Math.min(move.from, last), from) : last;
        // The + after the picked run stands on the row: the name is drawn clear of it (UI-43)
        for (const [left, right] of clearOf(
            xAt(lane, from),
            xAt(lane, until),
            keepClear,
        ))
            if (right - left >= LABEL_ROOM)
                rooms.push({ offset: left - start, width: right - left });
        if (!move) break;
        from = Math.max(from, Math.min(move.to, last));
    }
    return rooms;
}

/** How wide the handle at the start of a lead-in is, in px */
const LEAD_GRIP = 6;
/**
 * How much of the start of what they hold picks it, in px: with a mouse, and under a finger.
 * Never more than half the bar, so there is always some of it left to add on
 */
const HELD_START = 8;

interface HitProps {
    lane: LaneDraw;
    acts: LaneActs;
    rowKey: string;
    rowName: string;
    /** What the block is, for tests and the list: a description's kind, or "crowd" */
    kind: string;
    layer: "held" | "moves";
    box: Box;
    /** What it says of itself, fullest first; drawn whole or not at all */
    labels: readonly string[];
    /** What happens and how, for the tooltip and accessible name */
    text: string;
    /** The cues a click picks; null for a block that opens the list */
    pick: readonly number[] | null;
    /** Every cue behind a block that opens the list */
    behind?: readonly number[];
    people: readonly number[];
    picked: ReadonlySet<number>;
    className?: string;
    /** Whether its end is the end of the one cue behind it, which can be dragged */
    endEdge?: boolean;
    /** The counts its change takes before it (a lead-in), when that can be dragged */
    lead?: number;
    /** The lead-in's fill */
    leadFill?: string;
    /**
     * Drawn as a small mark at its start, not over its counts: a cue that sends its people back
     * to their home value, which is quiet but still there to pick
     */
    marker?: boolean;
    /**
     * Where its label has room clear of the moves drawn over it: one label in each stretch.
     * Without it the label has the whole block
     */
    labelAt?: readonly LabelRoom[];
    /** Where the + after the picked run stands on its row: no name is drawn under it */
    keepClear?: PxSpan;
    /** The one value it is about, whose picture goes before its label */
    what?: What;
    /**
     * It goes on from before: its cue started earlier, so it is picked and moved here but has
     * no start or lead-in to drag
     */
    goesOn?: boolean;
    children?: (origin: number) => ReactNode;
}

/** One thing on a row that can be pressed: a block, or one band of one */
function Hit({
    lane,
    acts,
    rowKey,
    rowName,
    kind,
    layer,
    box,
    labels,
    text,
    pick,
    behind,
    people,
    picked,
    className,
    endEdge = false,
    lead,
    leadFill,
    marker = false,
    labelAt: laneRooms,
    keepClear,
    what,
    goesOn = false,
    children,
}: HitProps) {
    const { t } = lane.words;
    const style = boxStyle(lane, box, 0);
    if (marker) style.width = Math.min(style.width as number, MARKER);
    const width = style.width as number;
    const origin = style.left as number;
    // A move under the + has its name beside it, as what is held does (`clearRooms`)
    const labelAt =
        laneRooms ??
        (marker ? undefined : roomsBeside(origin, width, keepClear));
    const isPicked = pick?.some((id) => picked.has(id)) ?? false;
    // A block that stands for many cues says when the picked one is among them
    const holdsPicked =
        !pick && (behind?.some((id) => picked.has(id)) ?? false);
    const flag = pick
        ?.map((id) => lane.flagged.get(id))
        .find((why) => why !== undefined);
    const block: BlockRef = {
        rowKey,
        from: box.from,
        to: box.to,
        cueIds: pick ?? [],
        behind: behind ?? pick ?? [],
        people,
        text,
        layer,
        picked: isPicked,
    };
    const longPress = useLongPressMenu((x, y) => {
        if (pick) acts.menu(block, x, y);
    });
    const sentence = blockSentence(
        rowName,
        text,
        lane.where(box.from, box.to),
        lane.words,
    );
    const said = flag
        ? t("cues.lane.flagged", { name: sentence, why: flag })
        : sentence;
    const title = pick
        ? said
        : t(lane.touch ? "cues.rows.listHintTouch" : "cues.rows.listHint", {
              text: said,
          });
    const picture = what && lane.picture?.(what);
    const labelFor = (room: number) =>
        marker
            ? undefined
            : fittingLabel(
                  labels,
                  room - 2 * LABEL_PAD - (picture ? PICTURE : 0),
              );
    // The name of what they hold picks it: its body is the row's own space (UI-41). Its
    // first name only: the ones repeated further along it, after each move over it, are
    // reminders, and the counts they sit on (the count after a toss) stay the row's to add on
    const namePicks = layer === "held" && pick !== null && !marker;
    const labelIn = (text: string, first = true) => (
        <span
            data-testid={`${lane.testId}-block-label`}
            data-picks={namePicks && first ? "" : undefined}
            className={clsx(
                "sticky z-[1] flex shrink-0 items-center",
                namePicks && first
                    ? "touch:before:absolute touch:before:-inset-y-12 touch:before:-inset-x-4 touch:before:content-[''] pointer-events-auto relative h-full cursor-pointer"
                    : "pointer-events-none",
            )}
            style={{
                left: lane.labelInset + LABEL_PAD,
                paddingInline: LABEL_PAD,
            }}
            onPointerDown={
                namePicks && first
                    ? (e) => {
                          e.stopPropagation();
                          acts.press(e, block, "name");
                          longPress.start(e);
                      }
                    : undefined
            }
        >
            {picture && (
                <FlagPicture
                    hash={picture.hash}
                    className="mr-4 size-14 shrink-0"
                />
            )}
            {text}
        </span>
    );
    const label = labelAt ? undefined : labelFor(width);
    // One label to a stretch of the lane `LABEL_EVERY` long: the first clear room that starts
    // in it. By where it is on the lane, so the labels stay put as the view moves
    const stretches: { room: LabelRoom; text: string }[] = [];
    let labeled = -1;
    for (const room of labelAt ?? []) {
        const stretch = Math.floor((origin + room.offset) / LABEL_EVERY);
        if (stretch === labeled) continue;
        const text = labelFor(room.width);
        if (text === undefined) continue;
        labeled = stretch;
        stretches.push({ room, text });
    }
    // No label fits: the value's own icon says what it is, where it has one and room (UI-43)
    const unnamedTip = label === undefined && stretches.length === 0;
    const unnamed = unnamedTip && !marker;
    const Mark = unnamed && what ? lane.mark?.(what) : undefined;
    const flagMark = unnamed && !Mark ? picture : undefined;
    const markRoom = labelAt
        ? labelAt.find((room) => room.width >= MARK_ROOM)
        : width >= MARK_ROOM
          ? { offset: 0, width }
          : undefined;
    const single = pick?.length === 1;
    // Its edges drag once it is picked: nothing on a block that isn't picked changes its cue
    // (UI-43), so a drag that starts on one marks counts, as anywhere on the row
    const handle =
        single && isPicked && !lane.locked && !marker && !goesOn
            ? clipHandleWidth(width)
            : 0;
    const leadWidth =
        lead !== undefined && lead > 0
            ? origin - xAt(lane, box.from - lead)
            : 0;
    const blockElement = (
        <div
            role="button"
            tabIndex={-1}
            data-testid={`${lane.testId}-block`}
            data-row={rowKey}
            data-kind={kind}
            data-layer={layer}
            data-from={box.from}
            data-to={box.to}
            data-cue-ids={pick?.join(",")}
            data-picked={isPicked || (holdsPicked ? "within" : undefined)}
            data-flagged={flag ? "" : undefined}
            data-timeline-interactive=""
            title={unnamedTip ? undefined : title}
            aria-label={title}
            className={clsx(
                "text-micro text-text absolute flex touch-none items-center leading-none font-medium whitespace-nowrap",
                // A mark is too thin for a finger: on a touch screen its press reaches
                // a finger's width around it
                marker
                    ? "touch:before:absolute touch:before:inset-y-0 touch:before:-inset-x-18 touch:before:content-['']"
                    : "overflow-x-clip",
                layer === "moves" ? "z-[2]" : "z-[1]",
                namePicks && !lane.locked
                    ? "cursor-cell"
                    : pick && !lane.locked && single && isPicked
                      ? "cursor-grab"
                      : "cursor-pointer",
                flag && "opacity-60",
                isPicked && "ring-accent z-[3] ring-2",
                holdsPicked && "ring-accent/70 z-[3] ring-1",
                className,
            )}
            style={style}
            {...longPress.handlers}
            onPointerDown={(e) => {
                e.stopPropagation();
                if (!pick) return;
                // A mark is all start: it picks, as the start of a bar does
                acts.press(e, block, marker ? "name" : "move");
                longPress.start(e);
            }}
            onClick={() => {
                if (!pick) acts.list(block);
            }}
            onDoubleClick={(e) => {
                e.stopPropagation();
                acts.list(block);
            }}
            onKeyDown={(e) => {
                if (e.key !== "Enter" && e.key !== " ") return;
                e.preventDefault();
                if (pick) acts.pick(block);
                else acts.list(block);
            }}
        >
            {children?.(origin)}
            {namePicks && (
                // Its start picks it, wider under a finger
                <span
                    data-testid={`${lane.testId}-block-start`}
                    className="touch:w-(--start-touch) absolute inset-y-0 left-0 z-[1] w-(--start) cursor-pointer"
                    style={
                        {
                            "--start": `${Math.min(HELD_START, width / 2)}px`,
                            "--start-touch": `${Math.min(TOUCH_HIT_SIZE, width / 2)}px`,
                        } as CSSProperties
                    }
                    onPointerDown={(e) => {
                        e.stopPropagation();
                        acts.press(e, block, "name");
                        longPress.start(e);
                    }}
                />
            )}
            {label !== undefined && labelIn(label)}
            {markRoom && (Mark || flagMark) && (
                <span
                    aria-hidden
                    data-testid={`${lane.testId}-block-mark`}
                    className="pointer-events-none absolute inset-y-0 flex items-center justify-center"
                    style={{ left: markRoom.offset, width: markRoom.width }}
                >
                    {Mark ? (
                        <Mark size={MARK} weight="bold" />
                    ) : (
                        <FlagPicture
                            hash={flagMark!.hash}
                            className="size-12 shrink-0"
                        />
                    )}
                </span>
            )}
            {stretches.map(({ room, text }, index) => (
                // The label's own stretch: it pins to the view's left inside it
                <span
                    key={room.offset}
                    className="pointer-events-none absolute inset-y-0 flex items-center"
                    style={{ left: room.offset, width: room.width }}
                >
                    {labelIn(text, index === 0)}
                </span>
            ))}
            {handle > 0 && (
                <Edge
                    lane={lane}
                    side="start"
                    width={width}
                    handle={handle}
                    picked={isPicked}
                    onPress={(e) => acts.press(e, block, "start")}
                />
            )}
            {handle > 0 && endEdge && (
                <Edge
                    lane={lane}
                    side="end"
                    width={width}
                    handle={handle}
                    picked={isPicked}
                    onPress={(e) => acts.press(e, block, "end")}
                />
            )}
        </div>
    );
    return (
        <>
            {leadWidth > 0 && (
                // The change under way: pale and dashed, in front of what it lands in
                <span
                    aria-hidden
                    data-testid={`${lane.testId}-cue-lead`}
                    data-cue-id={pick?.[0]}
                    data-counts={lead}
                    className={clsx(
                        "rounded-l-4 border-text/40 pointer-events-none absolute border border-r-0 border-dashed opacity-70",
                        leadFill,
                    )}
                    style={{
                        left: origin - leadWidth,
                        width: leadWidth,
                        top: box.top,
                        height: box.height,
                    }}
                />
            )}
            {lead !== undefined &&
                single &&
                isPicked &&
                !lane.locked &&
                !goesOn && (
                    <span
                        data-testid={`${lane.testId}-cue-lead-start`}
                        data-timeline-interactive=""
                        title={t("cues.lane.dragLead")}
                        aria-label={t("cues.lane.dragLead")}
                        className="group/lead absolute z-[2] cursor-ew-resize touch-none"
                        style={{
                            left: origin - leadWidth - LEAD_GRIP,
                            width: LEAD_GRIP,
                            top: box.top,
                            height: box.height,
                        }}
                        onPointerDown={(e) => {
                            e.stopPropagation();
                            acts.press(e, block, "lead");
                        }}
                    >
                        <span
                            data-touch-drawn=""
                            className={clsx(
                                "bg-text/60 pointer-events-none absolute inset-y-[2px] right-0 w-[2px] rounded-full",
                                !isPicked && "hidden group-hover/lead:block",
                            )}
                        />
                        {isPicked && (
                            <TouchHitArea
                                selected
                                className="touch:block pointer-events-auto absolute top-1/2 hidden h-full min-h-44 -translate-y-1/2"
                                style={{ width: TOUCH_HIT_SIZE, right: 0 }}
                            />
                        )}
                    </span>
                )}
            {/* Nothing drawn in it names it: the app's own tip does, at once (UI-43). A finger
                picks it, and the toolbar's line names it */}
            {unnamedTip ? (
                <Tip label={title} disabled={lane.touch}>
                    {blockElement}
                </Tip>
            ) : (
                blockElement
            )}
        </>
    );
}

type Shared = Pick<
    HitProps,
    "lane" | "acts" | "rowKey" | "rowName" | "picked"
> & {
    section: string | undefined;
    /** Everyone in the row */
    everyone: readonly number[];
    /** The row's moves, which are drawn over what it holds */
    moves: readonly MoveDescription[];
    /** The counts drawn */
    drawn: { readonly from: number; readonly to: number };
    /** Where the + after the picked run stands on this row: no name is drawn under it */
    keepClear?: PxSpan;
};

const cuesOf = (group: HeldGroup) => [
    ...new Set(group.joins.flatMap((join) => join.cueIds)),
];

/** The cues among `ids` that have started by `count` */
const startedBy = (lane: LaneDraw, ids: readonly number[], count: number) =>
    ids.filter((id) => (lane.cueAt(id) ?? count) <= count);

/**
 * The cues behind what a group holds over a block: the cue that lands where the block starts,
 * or, for people who held it already, the cue that gave it to them (`goesOn`). A span also
 * lists the later cues that set the same thing again, which change nothing: those are not the
 * block's (`quietCues`).
 */
function heldCues(
    lane: LaneDraw,
    group: HeldGroup,
    from: number,
): { cues: number[]; goesOn: boolean } {
    const landing = startedBy(lane, cuesOf(group), from);
    if (landing.length > 0) return { cues: landing, goesOn: false };
    const cues = new Set<number>();
    for (const person of group.people) {
        // The one in force here is the last that has started
        const last = startedBy(
            lane,
            lane.heldBy(person, from)?.cueIds ?? [],
            from,
        ).at(-1);
        if (last !== undefined) cues.add(last);
    }
    return { cues: [...cues], goesOn: true };
}

/**
 * The cues that set again what a group already holds over a block, each with its count: they
 * change nothing, so each is a small mark on its own count, there to be picked. `taken` are
 * the cues the block itself picks.
 */
function quietCues(
    lane: LaneDraw,
    group: HeldGroup,
    d: { readonly from: number; readonly to: number },
    taken: readonly number[] = [],
): { id: number; at: number }[] {
    const at = new Map<number, number>();
    for (const person of group.people)
        for (const id of lane.heldBy(person, d.from)?.cueIds ?? []) {
            const count = lane.cueAt(id);
            if (
                count !== undefined &&
                count >= d.from &&
                count < d.to &&
                !taken.includes(id)
            )
                at.set(id, count);
        }
    return [...at]
        .map(([id, count]) => ({ id, at: count }))
        .sort((a, b) => a.at - b.at || a.id - b.id);
}

/** Whether everyone in the group stops holding it where the block ends: an end to drag */
const endsTogether = (lane: LaneDraw, group: HeldGroup, d: HeldDescription) =>
    lane.lastingEnds &&
    group.people.every((person) => lane.heldBy(person, d.from)?.to === d.to);

/** The one lead-in a group's change has, when everyone who joins it takes the same counts */
const leadOf = (group: HeldGroup, lane: LaneDraw) =>
    lane.leads && group.joins.length === 1 ? group.joins[0]!.lead : undefined;

function heldBlock(d: HeldDescription, key: string, s: Shared): ReactNode {
    const { lane } = s;
    const box: Box = { from: d.from, to: d.to, top: BLOCK_TOP, height: BLOCK };
    const said = describe(d, lane.words, s.section);
    const rooms = clearRooms(lane, d, s.moves, s.drawn, s.keepClear);
    const base = {
        ...s,
        layer: "held" as const,
        kind: d.kind,
        box,
        labelAt: rooms,
    };
    /**
     * The marks of the cues that set a group's value again inside the block. None under a
     * move: the move is drawn over it and takes its clicks, and the mark's outline would run
     * through the move's first letters. The list has that cue all the same.
     */
    const marks = (
        group: HeldGroup,
        at: Box,
        text: string,
        taken: readonly number[],
        rounded: string,
    ) =>
        quietCues(lane, group, d, taken)
            .filter(
                (cue) =>
                    descriptionsIn(s.moves, cue.at, cue.at + 1).length === 0,
            )
            .map((cue) => (
                <Hit
                    key={`${key}:${at.top}:${cue.id}`}
                    {...base}
                    box={{ ...at, from: cue.at }}
                    people={group.people}
                    labels={[]}
                    text={text}
                    what={group.what}
                    pick={[cue.id]}
                    marker
                    className={clsx(rounded, HOME_CLASS)}
                />
            ));
    switch (d.kind) {
        case "all": {
            const { what } = d.group;
            // The home value is quiet: nothing to see but a mark where a cue set it
            if (what.isDefault)
                return marks(d.group, box, said.text, [], "rounded-4");
            const fill = fillOf(lane, what, d.group.people[0], true);
            const { cues, goesOn } = heldCues(lane, d.group, d.from);
            return (
                <Fragment key={key}>
                    <Hit
                        {...base}
                        people={d.group.people}
                        labels={said.labels}
                        text={said.text}
                        what={what}
                        pick={cues.length > 0 ? cues : null}
                        goesOn={goesOn}
                        endEdge={endsTogether(lane, d.group, d)}
                        lead={leadOf(d.group, lane)}
                        leadFill={fill}
                        className={clsx("rounded-4", fill ?? HOME_CLASS)}
                    />
                    {marks(d.group, box, said.text, cues, "rounded-4")}
                </Fragment>
            );
        }
        case "allBut": {
            const fill = fillOf(lane, d.group.what, d.group.people[0], true);
            const few =
                fillOf(lane, d.except.what, d.except.people[0], false) ??
                "bg-bg-1";
            // The cue it is about: the one the block's words are about. Most of them at home,
            // that is the few's; else the cue most of them took
            const fewFirst = d.group.what.isDefault && !d.except.what.isDefault;
            const first = heldCues(lane, fewFirst ? d.except : d.group, d.from);
            const about =
                first.cues.length > 0
                    ? first
                    : heldCues(lane, fewFirst ? d.group : d.except, d.from);
            return (
                <Fragment key={key}>
                    <Hit
                        {...base}
                        people={[...d.group.people, ...d.except.people]}
                        labels={said.labels}
                        text={said.text}
                        pick={about.cues.length > 0 ? about.cues : null}
                        goesOn={about.goesOn}
                        className={clsx("rounded-4", fill)}
                    >
                        {() => (
                            // The few, as a strip: they are doing something else
                            <span
                                aria-hidden
                                data-strip=""
                                className={clsx(
                                    "pointer-events-none absolute inset-x-0 bottom-0 h-[4px]",
                                    few,
                                )}
                            />
                        )}
                    </Hit>
                    {[d.group, d.except].map((group) =>
                        marks(
                            group,
                            box,
                            groupWords(group, lane.words, s.section).text,
                            about.cues,
                            "rounded-4",
                        ),
                    )}
                </Fragment>
            );
        }
        case "groups": {
            const height = BLOCK / d.groups.length;
            return d.groups.map((group, i) => {
                const words = groupWords(group, lane.words, s.section);
                const band = {
                    ...box,
                    top: BLOCK_TOP + i * height,
                    height: height - 1,
                };
                // A group on the home value draws nothing but a mark where a cue set it
                if (group.what.isDefault)
                    return marks(group, band, words.text, [], "rounded-4");
                const { cues, goesOn } = heldCues(lane, group, d.from);
                const fill = fillOf(lane, group.what, group.people[0], true);
                return (
                    <Fragment key={`${key}:${i}`}>
                        <Hit
                            {...base}
                            box={band}
                            people={group.people}
                            labels={height >= LABELED_BAND ? words.labels : []}
                            text={words.text}
                            what={group.what}
                            pick={cues.length > 0 ? cues : null}
                            goesOn={goesOn}
                            endEdge={endsTogether(lane, group, d)}
                            lead={leadOf(group, lane)}
                            leadFill={fill}
                            className={clsx("rounded-4", fill ?? HOME_CLASS)}
                        />
                        {marks(group, band, words.text, cues, "rounded-4")}
                    </Fragment>
                );
            });
        }
        case "ripple": {
            // The step that ends it is the next block's change, and one of the ripple's cues
            // all the same: "Pick all" takes it too
            const cues = new Set(d.cueIds);
            for (const person of d.closing.people)
                for (const id of lane.heldBy(person, d.closing.at)?.cueIds ??
                    [])
                    if (lane.cueAt(id) === d.closing.at) cues.add(id);
            return (
                <Hit
                    key={key}
                    {...base}
                    people={d.people}
                    labels={said.labels}
                    text={said.text}
                    pick={null}
                    behind={[...cues]}
                    className={clsx(
                        "rounded-4",
                        fillOf(
                            lane,
                            d.source,
                            d.still[0]?.people[0] ?? d.people[0],
                            true,
                        ),
                    )}
                >
                    {(origin) => (
                        <>
                            <Slant
                                lane={lane}
                                box={{ ...box, top: 0 }}
                                origin={origin}
                                lastStart={d.closing.at}
                                steps={[
                                    {
                                        offset: 0,
                                        // As far as the block goes: they all end up holding it
                                        length: 2 * (d.to - d.from),
                                        what: d.target,
                                    },
                                ]}
                                person={d.people[0]}
                                pale
                            />
                            <Marks
                                lane={lane}
                                at={[
                                    ...d.steps.map((step) => step.at),
                                    d.closing.at,
                                ]}
                                origin={origin}
                            />
                        </>
                    )}
                </Hit>
            );
        }
        case "many":
            return (
                <Hit
                    key={key}
                    {...base}
                    people={s.everyone}
                    labels={said.labels}
                    text={said.text}
                    pick={null}
                    behind={d.cueIds}
                    className={clsx("rounded-4", LANE_STRIPES)}
                />
            );
    }
}

function moveBlock(d: MoveDescription, key: string, s: Shared): ReactNode {
    const { lane } = s;
    const inset: Box = {
        from: d.from,
        to: d.to,
        top: BLOCK_TOP + MOVE_INSET,
        height: BLOCK - 2 * MOVE_INSET,
    };
    const full: Box = { ...inset, top: BLOCK_TOP, height: BLOCK };
    const said = describe(d, lane.words, s.section);
    const base = { ...s, layer: "moves" as const, kind: d.kind };
    const solid = (what: What, person: number | undefined) =>
        fillOf(lane, what, person, false) ?? "border-text/40 border";
    switch (d.kind) {
        case "all":
        case "allBut":
            return (
                <Hit
                    key={key}
                    {...base}
                    box={{ ...inset, from: d.move.from, to: d.move.to }}
                    people={d.people}
                    labels={said.labels}
                    text={said.text}
                    what={d.move.what}
                    pick={d.cueIds}
                    endEdge
                    className={clsx(
                        "rounded-4",
                        solid(d.move.what, d.people[0]),
                    )}
                >
                    {d.kind === "allBut"
                        ? () => (
                              // The few who sit it out: a notch along the bottom
                              <span
                                  aria-hidden
                                  data-strip=""
                                  className="bg-bg-1 pointer-events-none absolute inset-x-0 bottom-0 h-[3px]"
                              />
                          )
                        : undefined}
                </Hit>
            );
        case "groups": {
            const one = d.groups.length === 1;
            const height = BLOCK / d.groups.length;
            return d.groups.flatMap((group: MoveGroup, g) => {
                const words = groupWords(group, lane.words, s.section);
                return group.moves.map((move, m) => (
                    <Hit
                        key={`${key}:${g}:${m}`}
                        {...base}
                        box={
                            one
                                ? { ...inset, from: move.from, to: move.to }
                                : {
                                      from: move.from,
                                      to: move.to,
                                      top: BLOCK_TOP + g * height,
                                      height: height - 1,
                                  }
                        }
                        people={group.people}
                        labels={
                            one || height >= LABELED_BAND ? words.labels : []
                        }
                        text={words.text}
                        what={move.what}
                        pick={[...new Set(move.cues)]}
                        endEdge
                        className={clsx(
                            one ? "rounded-4" : "rounded-4",
                            solid(move.what, group.people[0]),
                        )}
                    />
                ));
            });
        }
        case "ripple":
        case "canon":
            return (
                <Hit
                    key={key}
                    {...base}
                    box={inset}
                    people={d.people}
                    labels={said.labels}
                    text={said.text}
                    pick={null}
                    behind={d.cueIds}
                    // A quiet tint over all its counts: the streak across it is one thing
                    className="rounded-4 bg-text/5"
                >
                    {(origin) => (
                        <>
                            {paintMove(
                                lane,
                                d,
                                { top: 0, height: inset.height },
                                origin,
                                "paint",
                            )}
                            <Marks
                                lane={lane}
                                at={(d.kind === "ripple"
                                    ? d.steps
                                    : d.voices
                                ).map((voice) => voice.at)}
                                origin={origin}
                            />
                        </>
                    )}
                </Hit>
            );
        case "repeat":
            return (
                <Hit
                    key={key}
                    {...base}
                    box={inset}
                    people={d.people}
                    labels={said.labels}
                    text={said.text}
                    pick={null}
                    behind={d.cueIds}
                    className="rounded-4 bg-text/8 border-text/25 border"
                >
                    {(origin) => (
                        <>
                            {paintMove(
                                lane,
                                d.each[0]!,
                                { top: 0, height: inset.height - 2 },
                                origin + 1,
                                "paint",
                            )}
                            <Marks
                                lane={lane}
                                at={d.each.map((each) => each.from)}
                                origin={origin}
                            />
                        </>
                    )}
                </Hit>
            );
        case "parts": {
            if (d.parts.length > MAX_PART_BANDS)
                return (
                    <Hit
                        key={key}
                        {...base}
                        box={inset}
                        people={d.people}
                        labels={said.labels}
                        text={said.text}
                        pick={null}
                        behind={d.cueIds}
                        className={clsx("rounded-4", LANE_STRIPES)}
                    />
                );
            const height = BLOCK / d.parts.length;
            const width = xAt(lane, d.to) - xAt(lane, d.from);
            return (
                <Hit
                    key={key}
                    {...base}
                    box={full}
                    people={d.people}
                    labels={[]}
                    text={said.text}
                    pick={null}
                    behind={d.cueIds}
                >
                    {(origin) =>
                        d.parts.map((part, p) => {
                            const label =
                                height >= LABELED_BAND
                                    ? fittingLabel(
                                          partWords(part, lane.words, s.section)
                                              .labels,
                                          width - 2 * LABEL_PAD,
                                      )
                                    : undefined;
                            return (
                                <span
                                    key={p}
                                    data-part=""
                                    className="pointer-events-none absolute inset-x-0 flex items-center"
                                    style={{
                                        top: p * height,
                                        height: height - 1,
                                    }}
                                >
                                    {part.moves.map((move, m) =>
                                        paintMove(
                                            lane,
                                            move,
                                            { top: 0, height: height - 1 },
                                            origin,
                                            String(m),
                                        ),
                                    )}
                                    {label !== undefined && (
                                        <span
                                            data-testid={`${lane.testId}-block-label`}
                                            // On the lane's own color: a part's moves
                                            // start and stop under its words
                                            className="bg-bg-1/75 rounded-4 sticky z-[1] shrink-0"
                                            style={{
                                                left:
                                                    lane.labelInset + LABEL_PAD,
                                                paddingInline: LABEL_PAD,
                                            }}
                                        >
                                            {label}
                                        </span>
                                    )}
                                </span>
                            );
                        })
                    }
                </Hit>
            );
        }
        case "many":
            return (
                <Hit
                    key={key}
                    {...base}
                    box={inset}
                    people={d.people}
                    labels={said.labels}
                    text={said.text}
                    pick={null}
                    behind={d.cueIds}
                    className={clsx("rounded-4", LANE_STRIPES)}
                />
            );
    }
}

/** A cue that sends people back to their home value: an outline, no fill */
const HOME_CLASS = "border-text/45 border";

/** Whether a held description draws anything */
const drawsHeld = (d: HeldDescription) =>
    !(d.kind === "all" && d.group.what.isDefault && d.cueIds.length === 0);

/**
 * A layer's descriptions as the row draws them: each on its own, but a run of three or more too
 * narrow to tell apart at this zoom is one item, which says how many they are.
 */
export function crowded<D extends Description>(
    layer: readonly D[],
    xOf: (count: number) => number,
): (D | { readonly crowd: readonly D[] })[] {
    const out: (D | { readonly crowd: readonly D[] })[] = [];
    let run: D[] = [];
    const flush = () => {
        if (run.length >= CROWD_MIN) out.push({ crowd: run });
        else out.push(...run);
        run = [];
    };
    for (const d of layer) {
        const tiny = xOf(d.to) - xOf(d.from) < TINY;
        const last = run[run.length - 1];
        if (tiny && (!last || xOf(d.from) - xOf(last.to) < TINY)) {
            run.push(d);
            continue;
        }
        flush();
        if (tiny) run.push(d);
        else out.push(d);
    }
    flush();
    return out;
}

export interface RowBlocksProps {
    lane: LaneDraw;
    acts: LaneActs;
    row: RowConsolidation;
    rowKey: string;
    /** The row's name with its head count ("Flags 28"), for its blocks' tooltips */
    rowName: string;
    /** The row's own section, when it is one section's row */
    section?: string;
    /** The counts in view: only what touches them is drawn */
    from: number;
    to: number;
    picked: ReadonlySet<number>;
    /** Where the + after the picked run stands on this row, in px from the lane's start */
    keepClear?: PxSpan;
}

/** A row's blocks, both layers, for the counts in view */
export const RowBlocks = memo(function RowBlocks({
    lane,
    acts,
    row,
    rowKey,
    rowName,
    section,
    from,
    to,
    picked,
    keepClear,
}: RowBlocksProps) {
    const shared: Shared = {
        lane,
        acts,
        rowKey,
        rowName,
        picked,
        section,
        everyone: row.people,
        moves: row.moves,
        drawn: { from, to },
        keepClear,
    };
    const xOf = (count: number) => xAt(lane, count);
    const crowd = (
        layer: "held" | "moves",
        ds: readonly Description[],
        key: string,
    ) => {
        const first = ds[0]!;
        const last = ds[ds.length - 1]!;
        const count = ds.length;
        return (
            <Hit
                key={key}
                {...shared}
                kind="crowd"
                layer={layer}
                box={{
                    from: first.from,
                    to: last.to,
                    top: layer === "held" ? BLOCK_TOP : BLOCK_TOP + MOVE_INSET,
                    height: layer === "held" ? BLOCK : BLOCK - 2 * MOVE_INSET,
                }}
                people={row.people}
                labels={[lane.words.t("cues.rows.crowdShort", { count })]}
                text={lane.words.t("cues.rows.crowd", { count })}
                pick={null}
                behind={[...new Set(ds.flatMap((d) => d.cueIds))]}
                className={clsx("rounded-4", LANE_STRIPES)}
            />
        );
    };
    return (
        <>
            {crowded(
                descriptionsIn(row.held, from, to).filter(drawsHeld),
                xOf,
            ).map((item) =>
                "crowd" in item
                    ? crowd("held", item.crowd, `hc${item.crowd[0]!.from}`)
                    : heldBlock(item, `h${item.from}`, shared),
            )}
            {crowded(descriptionsIn(row.moves, from, to), xOf).map((item) =>
                "crowd" in item
                    ? crowd("moves", item.crowd, `mc${item.crowd[0]!.from}`)
                    : moveBlock(item, `m${item.from}`, shared),
            )}
        </>
    );
});
