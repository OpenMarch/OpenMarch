import type { MouseEvent as ReactMouseEvent } from "react";

/**
 * An `onMouseDown` for a row or panel of buttons: a press on one of its buttons leaves the keyboard
 * focus where it is, so page notes being typed keep the keyboard, and Space after a press is still
 * Play. Tab still reaches the buttons. Boxes to type in take the focus as usual, and so does a
 * popover opened from the row: React sends its events here too, but it isn't inside the row.
 */
export function keepFocus(event: ReactMouseEvent<HTMLElement>) {
    const button =
        event.target instanceof Element && event.target.closest("button");
    if (button && event.currentTarget.contains(button)) event.preventDefault();
}
