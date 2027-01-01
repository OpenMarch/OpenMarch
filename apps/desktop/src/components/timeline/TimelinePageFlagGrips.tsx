import { flagFitsAt, pagesWithFlagAt } from "@/db-functions/pageFlagPlaces";
import { fingerDragSlop } from "./timelineGestures";
import { centerClientX, touchGrabOffset } from "./touchTargets";
import { TouchHitArea } from "./TouchHitArea";
import { snapEdgeBeat, stepOffForbidden } from "./timelineEdgeSnap";
import clsx from "clsx";
import tolgee from "@/global/singletons/Tolgee";
import { useTranslate } from "@tolgee/react";
import {
    type KeyboardEvent as ReactKeyboardEvent,
    type PointerEvent as ReactPointerEvent,
    memo,
    useEffect,
    useRef,
} from "react";
import {
    beatToX,
    clamp,
    isPageSnapDisabled,
    TIMELINE_PAGE_ROW_BOTTOM,
    TIMELINE_PAGE_ROW_HEIGHT,
    TIMELINE_PAGE_ROW_TOP,
} from "./TimelineGeometry";
import { PARKED_CLASS, parkedSpan, useIsOffScreen } from "./timelineNearBeats";
import { useLatestCallback } from "./useLatestCallback";
import type {
    BeatPosition,
    TimelineBeatRange,
    TimelinePageFlagLimits,
    TimelinePageFlagMove,
    TimelinePageMarker,
} from "./TimelineViewModel";

/**
 * Page flag grips (docs/timeline/research/move-page-flag): dragging one moves that page's flag, a
 * roll edit where the page gains what the next one loses. Beats here are view beats.
 *
 * - **Where it's grabbed** (case 13): the page line through the whole page-box row, 12px wide
 *   (less on a narrow box, `gripWidth`). Below the row the line isn't a grip.
 * - **Click or drag:** a press that moves less than `FLAG_DRAG_PX` is a click and selects the page
 *   box on that side of the flag, as a click on the box does. A drag shows the flag, the two boxes
 *   and their counts where it would land, and writes once, on release.
 * - **Limits** (cases 1, 4, 6, 9, 10): the flag stops at the beats `pageFlagMove.limits` allows,
 *   asked when the drag starts; until they arrive, at the neighboring flags. It passes over a hole
 *   (a beat it can't land on) and lands just before it. The readout names what stops it.
 * - **Snapping** (case 12; UI-15's edge rule, without page lines, `flagSnapBeat`): the playhead
 *   within 12px, the measures' downbeats within 6px, else whole beats. Alt turns that off.
 * - **Cancel** (cases 19, 20): Esc, a cancelled pointer or a lost capture put it back and write
 *   nothing; so does a drag released where it started.
 * - **Keys** (case 18): ← and → move a focused grip one beat, as one edit each.
 * - **Touch** (tablet plan 3.3): in the touch layout each grip has a 44px hit area straddling its
 *   page line, from the page row's top down (the headroom stays the flags' tops'), and the
 *   selected page's two grips are drawn (a finger can't hover) and win where hit areas overlap.
 *   A finger's drag keeps the offset it grabbed the line at.
 * - **Under a line** (UI-21, #1468): selecting a page parks the playhead on its flag, so the selected
 *   page's own flag takes the press from the line, for a mouse (`data-selected-edge`) and a finger
 *   (`overLines`), in the page row only. A click there changes nothing, focus included. On any other flag the line wins, and the grip has no finger hit area.
 */

/**
 * Where a dragged flag lands for a pointer at `beat`: UI-15's edge rule without page lines. A flag
 * stops a count short of every other flag (case 1), so a page line would only pull it toward a
 * beat it can't take, and zoomed out the clamp would then leave counts next to a neighbor
 * unreachable. Its own line would snap it back. So the playhead within 12px, the measures'
 * downbeats within 6px, else a whole beat; Alt keeps only the whole beat.
 */
export function flagSnapBeat({
    beat,
    downbeats,
    playheadBeat,
    pixelsPerBeat,
    snapDisabled,
    from,
}: {
    beat: number;
    /** The flag's beat before the drag: never a snap target */
    from?: number;
    /** The measures' downbeats only, not the page lines */
    downbeats: readonly number[];
    playheadBeat: number | null;
    pixelsPerBeat: number;
    snapDisabled: boolean;
}): number {
    return snapEdgeBeat({
        beat,
        pageBeats: [],
        downbeats,
        playheadBeat,
        pixelsPerBeat,
        snapDisabled,
        from,
    });
}

/** How far, in pixels, a press on a grip must move to drag the flag */
export const FLAG_DRAG_PX = 4;
/** The grip's widest, in pixels; narrow boxes get a narrower one (`gripWidth`) */
const GRIP_WIDTH = 12;
/**
 * The grip is the page line through the whole page-box row (owner, 2026-10-08: "just the line
 * at the top in the page boxes"). The playhead's head, the start pennant and the loop's ends are
 * grabbed in the headroom strip above it (UI-20), and a page box's click puts the playhead on its
 * flag
 */
const GRIP_TOP = TIMELINE_PAGE_ROW_TOP;
const GRIP_HEIGHT = TIMELINE_PAGE_ROW_HEIGHT;

/** A flag being dragged: where it would land, and why it stopped there, if it did */
export interface TimelinePageFlagPreview {
    readonly pageId: string | number;
    /** The flag's beat before the drag */
    readonly from: BeatPosition;
    readonly beat: BeatPosition;
    /** What stopped the flag, when the pointer is past where it may go */
    readonly blocked: string | null;
}

/** A page box on the ruler, in show order, with its range (`TimelineRuler`) */
export interface TimelineFlagBox {
    readonly page: TimelinePageMarker;
    readonly range: TimelineBeatRange | null;
}

/** A flag's page and the beat it is moved to */
export type TimelinePageFlagPlace = Pick<
    TimelinePageFlagPreview,
    "pageId" | "beat"
>;

/** The pages after home in show order, each with its counts */
const flagPagesOf = (pages: readonly TimelinePageMarker[]) =>
    pages
        .filter((page) => !page.isInitial)
        .sort((a, b) => a.atBeat - b.atBeat)
        .map((page, i, ordered) => ({
            page,
            start: page.atBeat,
            // As `getPageRange`: a page ends where the next one starts, the last at its flag
            end: ordered[i + 1]?.atBeat ?? page.endBeat ?? Infinity,
        }));

/**
 * `pages` with flag `moves` applied one after the other, as the edit queue will: each to the pages
 * the ones before it left, and by the write's own rule (`flagFitsAt`). A move whose page is gone,
 * or that no longer fits between the flags beside it, changes nothing.
 */
export function pagesWithFlagMoves(
    pages: readonly TimelinePageMarker[],
    moves: readonly TimelinePageFlagPlace[],
): readonly TimelinePageMarker[] {
    if (moves.length === 0) return pages;
    const before = flagPagesOf(pages);
    let after = before;
    for (const { pageId, beat } of moves) {
        const index = after.findIndex(({ page }) => page.id === pageId);
        if (
            index >= 0 &&
            beat !== after[index]!.end &&
            flagFitsAt(after, index, beat)
        )
            after = pagesWithFlagAt(after, index, beat);
    }
    if (after === before) return pages;
    return pages.map((page) => {
        const moved = after.find((p) => p.page === page);
        return moved && !before.includes(moved)
            ? { ...page, atBeat: moved.start, endBeat: moved.end }
            : page;
    });
}

/**
 * A dragged flag's `preview` between the flags beside it as `pages` have them now: a move that
 * made room for it may be refused before it is let go. Null once its page is gone.
 */
export function fitFlagPreview(
    pages: readonly TimelinePageMarker[],
    preview: TimelinePageFlagPreview | null,
): TimelinePageFlagPreview | null {
    if (!preview) return null;
    const ordered = flagPagesOf(pages);
    const index = ordered.findIndex(({ page }) => page.id === preview.pageId);
    if (index < 0) return null;
    const beat = clamp(
        preview.beat,
        ordered[index]!.start + 1,
        (ordered[index + 1]?.end ?? Infinity) - 1,
    );
    return beat === preview.beat ? preview : { ...preview, beat };
}

/** The neighbors' limits, used until `pageFlagMove.limits` answers */
const neighborLimits = (
    boxes: readonly TimelineFlagBox[],
    pageId: string | number,
    beatCount: number,
    homeLabel: string | undefined,
): TimelinePageFlagLimits | null => {
    const index = boxes.findIndex((b) => b.page.id === pageId);
    const box = boxes[index];
    if (!box?.range) return null;
    const next = boxes[index + 1];
    const previous = boxes[index - 1];
    return {
        flag: box.range.endBeatIndex,
        min: box.range.startBeatIndex + 1,
        max: next?.range ? next.range.endBeatIndex - 1 : beatCount,
        minReason: previous
            ? tolgee.t("timeline.rangeName.flag", {
                  page: previous.page.label,
              })
            : homeLabel
              ? tolgee.t("timeline.rangeName.flag", { page: homeLabel })
              : tolgee.t("timeline.pageFlagBlock.showStart"),
        maxReason: next
            ? tolgee.t("timeline.rangeName.flag", { page: next.page.label })
            : tolgee.t("timeline.pageFlagBlock.showEnd"),
    };
};

/**
 * A landing on a hole (a beat the flag passes over but can't land on) moves back toward where the
 * flag started, to the nearest beat it can land on, and says why.
 */
const landOutsideHoles = (
    limits: TimelinePageFlagLimits,
    preview: TimelinePageFlagPreview,
): TimelinePageFlagPreview => {
    const holes = limits.holes ?? [];
    const hole = holes.find((h) => h.beat === preview.beat);
    if (!hole) return preview;
    const beat = stepOffForbidden(
        preview.beat,
        preview.from,
        new Set(holes.map((h) => h.beat)),
    );
    return { ...preview, beat, blocked: hole.reason };
};

const counts = (range: TimelineBeatRange | null) =>
    range ? range.endBeatIndex - range.startBeatIndex : 0;

/**
 * A grip's width: 12px, but at most a third of the narrower box beside it (at least 4px), so
 * zoomed out a press on a box still mostly scrubs or selects it instead of grabbing a flag
 */
const gripWidth = (
    left: TimelineBeatRange,
    right: TimelineBeatRange | null,
    pixelsPerBeat: number,
) => {
    const narrowest = Math.min(counts(left), right ? counts(right) : Infinity);
    return Math.max(
        4,
        Math.min(GRIP_WIDTH, Math.floor((narrowest * pixelsPerBeat) / 3)),
    );
};

/**
 * What the drag readout says: each page's counts, before and after ("Page 2: 8 → 10 counts"), and
 * what stopped the flag.
 */
export function describeFlagPreview(
    boxes: readonly TimelineFlagBox[],
    preview: TimelinePageFlagPreview,
): { pages: string[]; blocked: string | null } {
    const index = boxes.findIndex((b) => b.page.id === preview.pageId);
    const box = boxes[index];
    const next = boxes[index + 1];
    // From where the boxes have the flag, which a drop still being saved has moved on from
    const delta = preview.beat - (box?.range?.endBeatIndex ?? preview.from);
    const pages: string[] = [];
    if (box) {
        const before = counts(box.range);
        pages.push(
            tolgee.t("timeline.pageFlag.readoutLine", {
                page: box.page.label,
                before,
                after: before + delta,
            }),
        );
    }
    if (next) {
        const before = counts(next.range);
        pages.push(
            tolgee.t("timeline.pageFlag.readoutLine", {
                page: next.page.label,
                before,
                after: before - delta,
            }),
        );
    }
    return { pages, blocked: preview.blocked };
}

export const TimelinePageFlagGrips = memo(function TimelinePageFlagGrips({
    boxes,
    homeLabel,
    beatCount,
    pixelsPerBeat,
    height,
    snapBeats,
    snapPlayhead,
    pageFlagMove,
    preview,
    onPreviewChange,
    saving,
    onSend,
    onSelectPage,
    selectedBoxIds = "",
    lineBeats = [],
}: {
    /** Where the start flag and the playhead are: a grip under one has no finger hit area */
    lineBeats?: readonly number[];
    /** The selected page boxes' ids, one per line: their grips show and win on a tablet */
    selectedBoxIds?: string;
    /** The page boxes with the drops still being saved, without the preview */
    boxes: readonly TimelineFlagBox[];
    /** Home's page label, for "Page 0's flag" */
    homeLabel: string | undefined;
    beatCount: number;
    pixelsPerBeat: number;
    /** The timeline's height, for the dragged flag's line */
    height: number;
    /** The measures' downbeats (not the page lines): where a dragged flag lands when near */
    snapBeats: readonly number[];
    /** The playhead, which a dragged flag lands on when near too */
    snapPlayhead?: () => BeatPosition;
    pageFlagMove: TimelinePageFlagMove;
    preview: TimelinePageFlagPreview | null;
    onPreviewChange: (preview: TimelinePageFlagPreview | null) => void;
    /** Whether flag moves are still being saved */
    saving: boolean;
    /**
     * Sends a move, drawn at `beat` until it's saved. A step has no beat until it has `landed`:
     * only its write knows what the flag passes over.
     */
    onSend: (
        pageId: string | number,
        beat: BeatPosition | null,
        send: (landed: (beat: BeatPosition) => void) => Promise<void> | void,
    ) => void;
    onSelectPage: (page: TimelinePageMarker) => void;
}) {
    const drag = useRef<{
        pointerId: number;
        pageId: string | number;
        startClientX: number;
        /** How far it moves before it drags: further for a finger (`fingerDragSlop`) */
        slop: number;
        surface: Element;
        /** The playhead when the drag started, which the flag lands on when near */
        playhead: number | null;
        moved: boolean;
        /** A finger's offset from the line it grabbed (`touchGrabOffset`); 0 for a mouse */
        grab: number;
        /** Where the flag was drawn when it was picked up */
        pickedUpAt: BeatPosition;
        limits: TimelinePageFlagLimits;
        /** Set once `pageFlagMove.limits` answers */
        checked: boolean;
        last: TimelinePageFlagPreview;
        /** The pointer when `last` was worked out */
        lastClientX: number;
    } | null>(null);
    // A drag that ends unmounted (the grips hide when playback starts) writes nothing
    useEffect(
        () => () => {
            drag.current = null;
        },
        [],
    );

    /** Until they're checked, the neighbors as drawn now: a drop beside it may have been refused */
    const limitsNow = (current: NonNullable<typeof drag.current>) =>
        (current.checked
            ? null
            : neighborLimits(boxes, current.pageId, beatCount, homeLabel)) ??
        current.limits;

    const landing = (
        clientX: number,
        altKey: boolean,
    ): TimelinePageFlagPreview | null => {
        const current = drag.current;
        if (!current) return null;
        const limits = limitsNow(current);
        const left = current.surface.getBoundingClientRect().left;
        const raw = clamp(
            (clientX + current.grab - left) / pixelsPerBeat,
            0,
            beatCount,
        );
        // The edge rule (UI-15): page lines and the playhead within 12px, downbeats within 6px
        const snapped = flagSnapBeat({
            beat: raw,
            downbeats: snapBeats,
            playheadBeat: current.playhead,
            pixelsPerBeat,
            snapDisabled: isPageSnapDisabled({ altKey }),
            from: limits.flag,
        });
        const { min, max, minReason, maxReason } = limits;
        return landOutsideHoles(limits, {
            pageId: current.pageId,
            from: limits.flag,
            beat: clamp(snapped, min, max),
            blocked:
                snapped < min ? minReason : snapped > max ? maxReason : null,
        });
    };

    const cancel = (element?: Element | null) => {
        const current = drag.current;
        if (!current) return false;
        drag.current = null;
        if (element?.hasPointerCapture?.(current.pointerId))
            element.releasePointerCapture(current.pointerId);
        onPreviewChange(null);
        return true;
    };

    // The dragged flag's page can be deleted by an edit saved meanwhile, its grip with it
    useEffect(() => {
        const current = drag.current;
        if (current && !boxes.some((b) => b.page.id === current.pageId))
            cancel();
    });

    const onPointerDown = (
        event: ReactPointerEvent<HTMLElement>,
        index: number,
    ) => {
        if (event.button !== 0 || event.ctrlKey || event.metaKey) return;
        // The press is the grip's: no scrub, no range
        event.stopPropagation();
        const box = boxes[index];
        const limits =
            box && neighborLimits(boxes, box.page.id, beatCount, homeLabel);
        const surface = event.currentTarget.closest(
            '[data-testid="timeline-pointer-surface"]',
        );
        if (!box || !limits || !surface) return;
        const started: NonNullable<typeof drag.current> = {
            pointerId: event.pointerId,
            pageId: box.page.id,
            startClientX: event.clientX,
            slop: fingerDragSlop(event.pointerType, FLAG_DRAG_PX),
            surface,
            playhead: snapPlayhead ? Math.round(snapPlayhead()) : null,
            moved: false,
            grab: touchGrabOffset(
                event.pointerType,
                event.clientX,
                surface.getBoundingClientRect().left +
                    beatToX(limits.flag, pixelsPerBeat),
            ),
            pickedUpAt: limits.flag,
            limits,
            checked: false,
            last: {
                pageId: box.page.id,
                from: limits.flag,
                beat: limits.flag,
                blocked: null,
            },
            lastClientX: event.clientX,
        };
        drag.current = started;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        void pageFlagMove.limits(box.page.id).then(
            (checked) => {
                if (drag.current !== started) return;
                if (!checked) {
                    // The flag can't move after all (say, the show changed under the press)
                    drag.current = null;
                    onPreviewChange(null);
                    return;
                }
                started.limits = checked;
                started.checked = true;
                if (!started.moved) return;
                const beat = clamp(started.last.beat, checked.min, checked.max);
                started.last = landOutsideHoles(checked, {
                    ...started.last,
                    from: checked.flag,
                    beat,
                    blocked:
                        beat !== started.last.beat
                            ? beat < started.last.beat
                                ? checked.maxReason
                                : checked.minReason
                            : started.last.blocked,
                });
                onPreviewChange(started.last);
            },
            () => {
                if (drag.current === started) cancel();
            },
        );
    };

    const onPointerMove = (event: ReactPointerEvent<HTMLElement>) => {
        const current = drag.current;
        if (!current || current.pointerId !== event.pointerId) return;
        if (
            !current.moved &&
            Math.abs(event.clientX - current.startClientX) < current.slop
        )
            return;
        // Esc cancels through the grip's own keys, so a drag takes focus. A press sent on from the
        // playhead's line didn't give it any (`attachSelectedEdgePress`)
        if (!current.moved && event.pointerType !== "touch")
            event.currentTarget.focus({ preventScroll: true });
        current.moved = true;
        current.lastClientX = event.clientX;
        const next = landing(event.clientX, event.altKey);
        if (
            !next ||
            (next.beat === current.last.beat &&
                next.blocked === current.last.blocked &&
                preview !== null)
        )
            return;
        current.last = next;
        onPreviewChange(next);
    };

    const onPointerUp = (event: ReactPointerEvent<HTMLElement>) => {
        const current = drag.current;
        if (!current || current.pointerId !== event.pointerId) return;
        const element = event.currentTarget;
        if (current.moved) {
            // Let go without moving on: where it's drawn, whatever room was made since
            const { min, max } = limitsNow(current);
            const next =
                event.clientX === current.lastClientX
                    ? {
                          ...current.last,
                          beat: clamp(current.last.beat, min, max),
                      }
                    : (landing(event.clientX, event.altKey) ?? current.last);
            cancel(element);
            // A drop where it was picked up writes nothing (case 20): sent, it would bring back a move
            // an undo is still taking back
            if (next.beat === current.pickedUpAt) return;
            // Nor does one where the limits say it is now. The write decides while they, or moves
            // before this one, are still to come
            if (current.checked && !saving && next.beat === current.limits.flag)
                return;
            // Sent at once, so playback hiding the grips can't lose it. A drop before the limits
            // answered keeps to the neighbors, and the write refuses anything else with a toast.
            onSend(current.pageId, next.beat, () =>
                pageFlagMove.commit(current.pageId, next.beat),
            );
            return;
        }
        cancel(element);
        // A click on the line parked on the selected page's flag changes nothing, as before the flag
        // took its press: the flag's right half would select the next page
        if (
            element.hasAttribute("data-selected-edge") &&
            lineBeats.some((line) => Math.round(line) === current.pickedUpAt) &&
            Math.abs(event.clientX - centerClientX(element)) <= GRIP_WIDTH / 2
        )
            return;
        // A click: the box on the side of the flag that was pressed
        const index = boxes.findIndex((b) => b.page.id === current.pageId);
        const box = boxes[index];
        const after = boxes[index + 1];
        if (!box) return;
        const flagX =
            element.getBoundingClientRect().left +
            element.getBoundingClientRect().width / 2;
        onSelectPage(event.clientX >= flagX && after ? after.page : box.page);
    };

    const onKeyDown = (
        event: ReactKeyboardEvent<HTMLButtonElement>,
        index: number,
    ) => {
        if (event.key === "Escape") {
            if (cancel(event.currentTarget)) {
                event.preventDefault();
                event.stopPropagation();
            }
            return;
        }
        const delta =
            event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
        if (delta === 0) return;
        // The arrow moves the flag, not the selected marchers (the window's nudge keys)
        event.preventDefault();
        event.stopPropagation();
        if (drag.current) return;
        const box = boxes[index];
        if (!box) return;
        onSend(box.page.id, null, (landed) =>
            pageFlagMove.step(box.page.id, delta, landed),
        );
    };

    // The same handlers across renders, so a grip only draws again when it changes
    const press = useLatestCallback(onPointerDown)!;
    const move = useLatestCallback(onPointerMove)!;
    const release = useLatestCallback(onPointerUp)!;
    const pressKey = useLatestCallback(onKeyDown)!;
    const cancelDrag = useLatestCallback((element?: Element) => {
        cancel(element);
    })!;
    const selectPage = useLatestCallback(onSelectPage)!;
    const isOffScreen = useIsOffScreen();

    const shownPreview =
        preview && preview.beat !== preview.from ? preview : null;
    const readout = preview ? describeFlagPreview(boxes, preview) : null;
    const selectedIds = new Set(selectedBoxIds.split("\n"));
    return (
        <>
            {boxes.map(({ page, range }, index) => {
                if (!range) return null;
                const dragging = preview?.pageId === page.id;
                const beat = dragging ? preview.beat : range.endBeatIndex;
                // The selected page's own flag, or the flag it starts at
                const next = boxes[index + 1]?.page.id;
                const ownSelected = selectedIds.has(String(page.id));
                const ofSelected =
                    ownSelected ||
                    (next !== undefined && selectedIds.has(String(next)));
                // Where a line is on a flag the line wins (UI-21), for a finger too, except on the
                // selected page's own flag, where selecting it parked the playhead (#1468)
                const underLine = lineBeats.some(
                    (line) => Math.round(line) === beat,
                );
                return (
                    <PageFlagGrip
                        key={page.id}
                        page={page}
                        range={range}
                        nextRange={boxes[index + 1]?.range ?? null}
                        index={index}
                        beat={beat}
                        beatCount={beatCount}
                        dragging={dragging}
                        ofSelected={ofSelected}
                        ownSelected={ownSelected}
                        underLine={underLine}
                        pixelsPerBeat={
                            !dragging && isOffScreen(beat, beat)
                                ? null
                                : pixelsPerBeat
                        }
                        onPointerDown={press}
                        onPointerMove={move}
                        onPointerUp={release}
                        onCancel={cancelDrag}
                        onKeyDown={pressKey}
                        onSelectPage={selectPage}
                    />
                );
            })}
            {shownPreview && (
                <span
                    aria-hidden="true"
                    data-testid="timeline-page-flag-drag-line"
                    className={clsx(
                        "pointer-events-none absolute top-0 z-[57] w-px",
                        shownPreview.blocked ? "bg-red" : "bg-text",
                    )}
                    style={{
                        left: Math.round(
                            beatToX(shownPreview.beat, pixelsPerBeat),
                        ),
                        height,
                    }}
                />
            )}
            {preview && readout && drag.current?.moved && (
                <div
                    role="status"
                    data-testid="timeline-page-flag-readout"
                    className="bg-bg-1 border-stroke rounded-6 text-text text-sub pointer-events-none absolute z-[60] flex flex-col gap-2 border px-6 py-4 font-mono leading-tight whitespace-nowrap shadow-sm"
                    style={{
                        left:
                            Math.round(beatToX(preview.beat, pixelsPerBeat)) +
                            8,
                        top: TIMELINE_PAGE_ROW_BOTTOM + 2,
                    }}
                >
                    {readout.pages.map((line) => (
                        <span key={line}>{line}</span>
                    ))}
                    {readout.blocked && (
                        <span className="text-red">{readout.blocked}</span>
                    )}
                </div>
            )}
        </>
    );
});

/** One flag's grip (`TimelinePageFlagGrips`): only re-renders when it changes */
const PageFlagGrip = memo(function PageFlagGrip({
    page,
    range,
    nextRange,
    index,
    beat,
    beatCount,
    dragging,
    ofSelected,
    ownSelected,
    underLine,
    pixelsPerBeat: drawnPixelsPerBeat,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onCancel,
    onKeyDown,
    onSelectPage,
}: {
    page: TimelinePageMarker;
    range: TimelineBeatRange;
    /** The next page's box, which the grip reaches into too */
    nextRange: TimelineBeatRange | null;
    /** The page's place in the page boxes */
    index: number;
    /** Where the flag is drawn */
    beat: number;
    beatCount: number;
    dragging: boolean;
    /** The flag at either end of the selected page */
    ofSelected: boolean;
    /** The selected page's own flag, at its end */
    ownSelected: boolean;
    underLine: boolean;
    /** Null while the grip is off screen (`useIsOffScreen`): it is parked */
    pixelsPerBeat: number | null;
    onPointerDown: (
        event: ReactPointerEvent<HTMLElement>,
        index: number,
    ) => void;
    onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
    onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
    onCancel: (element?: Element) => void;
    onKeyDown: (
        event: ReactKeyboardEvent<HTMLButtonElement>,
        index: number,
    ) => void;
    onSelectPage: (page: TimelinePageMarker) => void;
}) {
    const { t } = useTranslate();
    const pixelsPerBeat = drawnPixelsPerBeat ?? 0;
    return (
        <button
            type="button"
            data-testid="timeline-page-flag-grip"
            data-page-id={page.id}
            data-selected-page={ofSelected || undefined}
            // A press on a line here is this grip's (`attachSelectedEdgePress`, #1468)
            data-selected-edge={ownSelected ? "" : undefined}
            data-timeline-interactive="true"
            // Its arrow keys move the flag, not the selected marchers (UI-14's marker)
            data-timeline-own-keys="true"
            aria-label={t("timeline.pageFlag.gripLabel", {
                page: page.label,
                counts: counts(range),
            })}
            title={t("timeline.pageFlag.gripTooltip", {
                page: page.label,
            })}
            onPointerDown={(event) => onPointerDown(event, index)}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={(event) => onCancel(event.currentTarget)}
            onLostPointerCapture={() => onCancel()}
            onKeyDown={(event) => onKeyDown(event, index)}
            // The click is the pointer's (`onPointerUp`); a keyboard Enter selects too
            onClick={(event) => {
                if (event.detail === 0) onSelectPage(page);
            }}
            // `!`: the shared `button { cursor: pointer }` sits outside any CSS layer, so it beats any
            // cursor utility on a button without it. Under the start flag (z-40) and the
            // playhead (z-50): where a line is on a flag, the line wins (UI-21, project
            // owner 2026-10-14), except on the selected page's own flag (`data-selected-edge`)
            className={clsx(
                "group focus-visible:ring-accent pointer-events-auto absolute z-[35] -translate-x-1/2 cursor-ew-resize! touch-none border-0 bg-transparent p-0 outline-hidden focus-visible:ring-2",
                drawnPixelsPerBeat === null && PARKED_CLASS,
            )}
            style={{
                width: gripWidth(range, nextRange, pixelsPerBeat),
                left:
                    drawnPixelsPerBeat === null
                        ? parkedSpan(
                              { startBeatIndex: beat, endBeatIndex: beat },
                              beatCount,
                          ).left
                        : Math.round(beatToX(beat, pixelsPerBeat)),
                top: GRIP_TOP,
                height: GRIP_HEIGHT,
            }}
        >
            <span
                aria-hidden="true"
                data-touch-drawn=""
                className={clsx(
                    "bg-text absolute inset-y-[3px] left-1/2 w-[3px] -translate-x-1/2 rounded-full transition-opacity",
                    dragging
                        ? "opacity-90"
                        : clsx(
                              "opacity-0 group-hover:opacity-70 group-focus-visible:opacity-70",
                              ofSelected && "touch:opacity-70",
                          ),
                )}
            />
            {(ownSelected || !underLine) && (
                // Straddles the line, from the page row's top down: the headroom above is the flags'
                // tops' and the loop ends' (UI-20). Under a line it stops at the row's bottom, so
                // below the row the line, hold ends and keyframes keep their presses (#1468)
                <TouchHitArea
                    selected={ofSelected}
                    overLines={ownSelected}
                    className={clsx(
                        "touch:block pointer-events-auto absolute top-0 left-1/2 hidden w-44 -translate-x-1/2",
                        underLine ? "h-full" : "h-44",
                    )}
                />
            )}
        </button>
    );
});
