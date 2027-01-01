import { useEffect, useRef, useState } from "react";
import { useTranslate } from "@tolgee/react";
import type { KeyboardEvent, PointerEvent, ReactNode } from "react";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import { useIsBasicMode } from "@/stores/EditorModeStore";
import { useIsPreviewMode } from "@/stores/PreviewModeStore";
import {
    markLayoutResizedByHand,
    setLayoutResizing,
} from "@/global/layoutResize";
import { useTempoModeStore } from "@/tempo/tempoModeStore";
import { TimelinePaneStretchContext } from "./timelinePaneStretch";
import { TouchHitArea } from "./TouchHitArea";
import {
    MIN_TIMELINE_HEIGHT,
    TIMELINE_SPLIT_KEY_STEP,
    clampTimelineHeight,
    maxTimelineHeight,
} from "./timelineSplit";

/**
 * The timeline pane with a draggable divider on top. With no saved height the pane is as small as
 * it can be and still show every track. Once the divider moves, the pane keeps that height,
 * clamped to the workspace it sits in (its parent): taller than the tracks, the grid fills the
 * extra room; shorter, the tracks scroll. Drag, arrow keys, or double-click (back to fitted).
 *
 * Basic has one row of page boxes and nothing to give more room, so its pane stays fitted and has
 * no divider (the height Expert saved is kept for when you switch back). So does Preview, which
 * draws Basic's row, and tempo mode, whose lanes are a fixed height.
 *
 * A drag writes the pane's height straight to the DOM, once a frame, and commits it to the store
 * on release: React doesn't render on every pointer move, and the field canvas holds its size
 * until the drag ends (`setLayoutResizing`).
 */
export function TimelineSplitter({ children }: { children: ReactNode }) {
    const { t } = useTranslate();
    const basicMode = useIsBasicMode();
    const preview = useIsPreviewMode();
    // Tempo mode fits the pane to its lanes, so they are never cut off (tempo mode)
    const tempoMode = useTempoModeStore((s) => s.on);
    const basic = basicMode || preview || tempoMode;
    const savedHeight = useUiSettingsStore((s) => s.uiSettings.timelineHeight);
    const saved = basic ? null : savedHeight;
    const setTimelineHeight = useUiSettingsStore((s) => s.setTimelineHeight);
    const paneRef = useRef<HTMLDivElement>(null);
    const [available, setAvailable] = useState(Infinity);
    const [measured, setMeasured] = useState(MIN_TIMELINE_HEIGHT);
    // Set on grab and release only, so the surface may fill the pane while it's dragged
    const [dragging, setDragging] = useState(false);
    /** The drag in progress: the pane's fixed bottom edge, where on the divider it was grabbed */
    const drag = useRef<{
        bottom: number;
        grab: number;
        available: number;
        height: number;
        frame: number | null;
    } | null>(null);

    useEffect(() => {
        const pane = paneRef.current;
        const parent = pane?.parentElement;
        if (!pane || !parent) return;
        const measure = () => {
            // The drag owns the pane's height until it ends
            if (drag.current) return;
            setAvailable(parent.clientHeight);
            setMeasured(pane.offsetHeight);
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(parent);
        observer.observe(pane);
        return () => {
            observer.disconnect();
            const current = drag.current;
            if (current?.frame != null) cancelAnimationFrame(current.frame);
            if (current) setLayoutResizing(false);
            drag.current = null;
        };
    }, []);

    const height =
        saved === null ? null : clampTimelineHeight(saved, available);
    const shown = height ?? measured;

    /** Shows `next` as the pane's height without rendering */
    const applyHeight = (next: number) => {
        const pane = paneRef.current;
        if (!pane) return;
        pane.style.maxHeight = "";
        pane.style.height = `${next}px`;
        pane.querySelector('[role="separator"]')?.setAttribute(
            "aria-valuenow",
            String(next),
        );
    };

    const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
        event.preventDefault();
        const pane = paneRef.current;
        if (!pane) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        // Read once: the pane's bottom edge stays put, so the divider follows the pointer
        const bottom = pane.getBoundingClientRect().bottom;
        const parentHeight = pane.parentElement?.clientHeight ?? available;
        drag.current = {
            bottom,
            // Where on the divider it was grabbed, so the pane doesn't jump on the first move
            grab: bottom - event.clientY - shown,
            available: parentHeight,
            height: shown,
            frame: null,
        };
        setLayoutResizing(true);
        setDragging(true);
        applyHeight(shown);
    };
    const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
        const current = drag.current;
        if (!current) return;
        current.height = clampTimelineHeight(
            current.bottom - event.clientY - current.grab,
            current.available,
        );
        // One write a frame, however often the pointer reports
        if (current.frame !== null) return;
        current.frame = requestAnimationFrame(() => {
            current.frame = null;
            applyHeight(current.height);
        });
    };
    const onPointerUp = () => {
        const current = drag.current;
        if (!current) return;
        if (current.frame !== null) cancelAnimationFrame(current.frame);
        applyHeight(current.height);
        drag.current = null;
        setAvailable(current.available);
        setTimelineHeight(current.height);
        setDragging(false);
        setLayoutResizing(false);
    };
    const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
        const step = event.shiftKey
            ? TIMELINE_SPLIT_KEY_STEP * 4
            : TIMELINE_SPLIT_KEY_STEP;
        if (event.key === "Home") {
            event.preventDefault();
            markLayoutResizedByHand();
            setTimelineHeight(null);
            return;
        }
        const next =
            event.key === "ArrowUp"
                ? shown + step
                : event.key === "ArrowDown"
                  ? shown - step
                  : null;
        if (next === null) return;
        event.preventDefault();
        markLayoutResizedByHand();
        setTimelineHeight(clampTimelineHeight(next, available));
    };

    return (
        <div
            ref={paneRef}
            className="flex min-h-0 shrink-0 flex-col"
            style={
                height === null
                    ? { maxHeight: maxTimelineHeight(available) }
                    : { height }
            }
            data-testid="timeline-pane"
        >
            {basic ? (
                <div className="-mt-6 h-8 shrink-0" aria-hidden />
            ) : (
                <div
                    role="separator"
                    aria-orientation="horizontal"
                    aria-label={t("timeline.splitter.label")}
                    aria-valuemin={MIN_TIMELINE_HEIGHT}
                    aria-valuenow={shown}
                    tabIndex={0}
                    data-testid="timeline-splitter"
                    // In the touch layout a 44px hit area (tablet plan 3.3) from the divider's
                    // bottom up, over the field's bottom edge. Never down: the transport bar
                    // below keeps its taps. No z-index, so the field's floating controls (the
                    // zoom and drag pills, z-indexed) stay above it
                    className="group touch:relative -mt-6 flex h-8 shrink-0 cursor-row-resize touch-none items-center justify-center outline-none"
                    onPointerDown={onPointerDown}
                    onPointerMove={onPointerMove}
                    onPointerUp={onPointerUp}
                    onPointerCancel={onPointerUp}
                    onDoubleClick={() => {
                        markLayoutResizedByHand();
                        setTimelineHeight(null);
                    }}
                    onKeyDown={onKeyDown}
                >
                    <div className="bg-stroke group-hover:bg-accent group-focus-visible:bg-accent h-2 w-48 rounded-full transition-colors" />
                    <TouchHitArea className="touch:block pointer-events-auto absolute inset-x-0 bottom-0 hidden h-44" />
                </div>
            )}
            <div className="flex min-h-0 flex-1 flex-col">
                <TimelinePaneStretchContext.Provider
                    value={dragging || height !== null}
                >
                    {children}
                </TimelinePaneStretchContext.Provider>
            </div>
        </div>
    );
}
