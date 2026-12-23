/** The middle button's bit in `PointerEvent.buttons` */
const MIDDLE_HELD = 4;

/** A middle-click pastes into these on Linux */
const inTextField = (event: Event) =>
    event.target instanceof Element &&
    event.target.closest("input, textarea, [contenteditable='true']") !== null;

const isMiddlePress = (event: MouseEvent) =>
    event.button === 1 && !inTextField(event);

/**
 * Dragging with the middle button pans the timeline one to one, as it does the field: sideways,
 * and up and down when the tracks overflow the pane. The press starts anywhere on the timeline and
 * is only a pan: nothing under it (a clip, a page, the playhead) hears of it. `useTimelineFollow`
 * listens on the same element, so it still sees the drag and stops following. Returns the detach.
 */
export function attachTimelineMiddlePan(viewport: HTMLElement): () => void {
    let pan: { pointerId: number; x: number; y: number } | null = null;
    const end = () => {
        if (!pan) return;
        const { pointerId } = pan;
        pan = null;
        viewport.style.cursor = "";
        if (viewport.hasPointerCapture?.(pointerId))
            viewport.releasePointerCapture(pointerId);
    };
    const onPointerDown = (event: PointerEvent) => {
        if (event.pointerType === "touch" || !isMiddlePress(event)) return;
        event.stopPropagation();
        pan = {
            pointerId: event.pointerId,
            x: event.clientX,
            y: event.clientY,
        };
        // Moves outside the timeline still pan, and the cursor stays the same over everything
        viewport.setPointerCapture?.(event.pointerId);
        viewport.style.cursor = "grabbing";
    };
    const onPointerMove = (event: PointerEvent) => {
        if (!pan || event.pointerId !== pan.pointerId) return;
        // Let go while another button is held: that release sends no `pointerup`
        if ((event.buttons & MIDDLE_HELD) === 0) return end();
        event.stopPropagation();
        viewport.scrollLeft -= event.clientX - pan.x;
        viewport.scrollTop -= event.clientY - pan.y;
        pan.x = event.clientX;
        pan.y = event.clientY;
    };
    const onPointerEnd = (event: PointerEvent) => {
        if (!pan || event.pointerId !== pan.pointerId) return;
        event.stopPropagation();
        end();
    };
    // The browser's own middle-click scrolling (Windows)
    const onMouseDown = (event: MouseEvent) => {
        if (isMiddlePress(event)) event.preventDefault();
    };
    const capture = true;
    viewport.addEventListener("pointerdown", onPointerDown, capture);
    viewport.addEventListener("pointermove", onPointerMove, capture);
    viewport.addEventListener("pointerup", onPointerEnd, capture);
    viewport.addEventListener("pointercancel", onPointerEnd, capture);
    viewport.addEventListener("lostpointercapture", onPointerEnd, capture);
    viewport.addEventListener("mousedown", onMouseDown, capture);
    return () => {
        end();
        viewport.removeEventListener("pointerdown", onPointerDown, capture);
        viewport.removeEventListener("pointermove", onPointerMove, capture);
        viewport.removeEventListener("pointerup", onPointerEnd, capture);
        viewport.removeEventListener("pointercancel", onPointerEnd, capture);
        viewport.removeEventListener(
            "lostpointercapture",
            onPointerEnd,
            capture,
        );
        viewport.removeEventListener("mousedown", onMouseDown, capture);
    };
}
