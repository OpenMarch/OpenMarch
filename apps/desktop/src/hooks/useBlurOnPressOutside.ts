import { useEffect, type RefObject } from "react";

/**
 * For a popover whose fields save as they lose focus: takes the focus out of one when a press lands
 * outside `content`. The press can close the popover, and React drops the blur of a field it is
 * removing, so what was typed would be lost.
 *
 * On the window, ahead of everything the press does: a menu's button that closes it without moving
 * the focus, or the field starting a drag from the shape as it was before the save.
 *
 * `waitsForClick`: pressed there, it saves on the click, still ahead of the button's own. Saving
 * can move the buttons, and the release would miss the one pressed. A scrub number that refused what
 * was typed has nothing to save, and keeps the focus so it can be put right.
 */
export function useBlurOnPressOutside(
    content: RefObject<HTMLElement | null>,
    waitsForClick?: (pressed: Element) => boolean,
) {
    useEffect(() => {
        const onPress = (e: MouseEvent) => {
            const field = document.activeElement;
            const pressed = e.target;
            if (
                !(field instanceof HTMLElement) ||
                !field.matches("input, textarea") ||
                !(pressed instanceof Element) ||
                !content.current?.contains(field) ||
                content.current.contains(pressed)
            )
                return;
            if (e.type !== "click") {
                if (!waitsForClick?.(pressed)) field.blur();
            } else if (
                !field.matches('[data-scrub-number] [aria-invalid="true"]')
            )
                field.blur();
        };
        window.addEventListener("pointerdown", onPress, true);
        window.addEventListener("click", onPress, true);
        return () => {
            window.removeEventListener("pointerdown", onPress, true);
            window.removeEventListener("click", onPress, true);
        };
    }, [content, waitsForClick]);
}
