import { useLayoutEffect, useRef, useState } from "react";
import clsx from "clsx";
import { PlusIcon } from "@phosphor-icons/react";
import ActionButton from "@/shortcuts/ActionButton";
import { useIsTouchMode } from "@/stores/InputModeStore";
import {
    TIMELINE_PAGE_ROW_BOTTOM,
    TIMELINE_PAGE_ROW_HEIGHT,
    TIMELINE_PAGE_ROW_TOP,
} from "./TimelineGeometry";
import { TOUCH_HIT_SIZE } from "./touchTargets";

/** The button as drawn */
const DRAWN_SIZE = 20;

/**
 * Where the button is:
 * - `row`: in the page row, right after the last page's flag.
 * - `edge`: where that spot is off screen or under the **Playhead** chip, at the timeline's right
 *   edge under the page row, clear of the page labels, flags and grips. Always the right edge,
 *   scrolled past the last page too: the bottom-left corner is the Lanes button's, which in
 *   Basic's short pane reaches up to this row.
 * - `away`: while the playhead's **+ Add N-Count Page** is on screen, which adds a page there
 *   instead.
 */
type Place = "row" | "edge" | "away";

/**
 * The **+** after the last page (UI-9, #1315): one click adds a page as long as the last one,
 * wherever the playhead is. On screen at every zoom and scroll, greyed out while playing or
 * isolated. Its place across the timeline is `position: sticky`; only `Place` is measured.
 */
export function TimelineAddPageButton({
    title,
    hint,
    lastFlagX,
    width,
    height,
    viewportWidth,
    pillX,
    chipSide,
}: {
    title: string;
    /** The second line of its tooltip and long press */
    hint: string;
    /** The last page's flag, in the pinned layer's pixels */
    lastFlagX: number;
    /** The pinned layer's width with the room after its last count */
    width: number;
    /** The pinned layer's visible height: the finger-sized button stays inside it */
    height: number;
    viewportWidth: number;
    /** The playhead under **+ Add N-Count Page**; null without one */
    pillX: number | null;
    /** The edge the **Playhead** chip is at, over the page row; null while it doesn't show */
    chipSide: "left" | "right" | null;
}) {
    const isTouch = useIsTouchMode();
    const size = isTouch ? TOUCH_HIT_SIZE : DRAWN_SIZE;
    // Past the flag's grip, which reaches 6px (its finger hit area's near half stays the grip's)
    const x = lastFlagX + (isTouch ? 12 : 8);
    const ref = useRef<HTMLDivElement>(null);
    /** When the last click that added a page was, in ms */
    const lastClick = useRef(-Infinity);
    const [place, setPlace] = useState<Place>("row");
    useLayoutEffect(() => {
        const layer = ref.current;
        // In the DOM, as a parent's ref isn't set yet on the first layout effect
        const viewport = layer?.closest<HTMLElement>(
            "[data-testid=timeline-viewport]",
        );
        if (!layer || !viewport) return;
        const measure = () => {
            // Not laid out: leave it in the row
            if (viewport.clientWidth === 0) return setPlace("row");
            const view = viewport.getBoundingClientRect().left;
            const origin = layer.getBoundingClientRect().left - view;
            const shows = (from: number, to: number) =>
                origin + from >= 0 && origin + to <= viewport.clientWidth;
            // Drawn over the viewport, beside it in the DOM
            const chip =
                chipSide &&
                viewport.parentElement
                    ?.querySelector("[data-testid=timeline-playhead-chip]")
                    ?.getBoundingClientRect();
            const underChip =
                !!chip &&
                origin + x < chip.right - view &&
                origin + x + size > chip.left - view;
            if (pillX !== null && shows(pillX, pillX)) setPlace("away");
            else setPlace(shows(x, x + size) && !underChip ? "row" : "edge");
        };
        measure();
        viewport.addEventListener("scroll", measure, { passive: true });
        return () => viewport.removeEventListener("scroll", measure);
    }, [chipSide, pillX, size, viewportWidth, width, x]);
    const top =
        place === "edge"
            ? TIMELINE_PAGE_ROW_BOTTOM
            : TIMELINE_PAGE_ROW_TOP + (TIMELINE_PAGE_ROW_HEIGHT - size) / 2;
    return (
        <div
            ref={ref}
            className="pointer-events-none absolute left-0 z-[55] flex h-0"
            style={{ top, width }}
        >
            {/* At the edge it starts from the layer's end, so it always sticks to the right */}
            <div
                className="shrink-0"
                style={{ width: place === "edge" ? width - size : x }}
            />
            {place !== "away" && (
                <ActionButton
                    action="timelineAddPageAfterLast"
                    aria-label={title}
                    hint={hint}
                    data-testid="timeline-add-page-after-last"
                    data-place={place}
                    data-timeline-interactive="true"
                    onPointerDown={(event) => event.stopPropagation()}
                    // As the transport's buttons: a click doesn't take keyboard focus, so Space
                    // after it still plays
                    onMouseDown={(event) => event.preventDefault()}
                    // A double-click's second click, and a held Enter, add no more pages. Timed, as
                    // `detail` also counts slower clicks; it's 0 for the keyboard's
                    onClick={(event) => {
                        if (event.detail === 0) return;
                        if (event.timeStamp - lastClick.current < 300)
                            event.preventDefault();
                        else lastClick.current = event.timeStamp;
                    }}
                    onKeyDown={(event) => {
                        if (event.repeat && event.key === "Enter")
                            event.preventDefault();
                    }}
                    className={clsx(
                        "group touch:right-0 pointer-events-auto sticky right-4 flex shrink-0 justify-center border-0 bg-transparent p-0 focus-visible:translate-y-0",
                        place === "edge" ? "items-start pt-1" : "items-center",
                    )}
                    style={{
                        width: size,
                        height: Math.min(
                            size,
                            Math.max(DRAWN_SIZE, height - top),
                        ),
                    }}
                >
                    <span className="border-accent text-accent bg-bg-1 group-enabled:group-hover:bg-accent group-enabled:group-hover:text-text-invert group-focus-visible:ring-accent flex size-20 shrink-0 items-center justify-center rounded-full border group-focus-visible:ring-2">
                        <PlusIcon size={12} weight="bold" />
                    </span>
                </ActionButton>
            )}
        </div>
    );
}
