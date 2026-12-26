import { useRef } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useBlurOnPressOutside } from "../useBlurOnPressOutside";

const isPlace = (pressed: Element) => pressed.textContent === "Place";

/** A menu with a number box and, outside it, the editor's Place button and the field */
function Menu({ refused }: { refused: boolean }) {
    const content = useRef<HTMLDivElement>(null);
    useBlurOnPressOutside(content, isPlace);
    return (
        <>
            <div ref={content}>
                <span data-scrub-number>
                    <input aria-invalid={refused || undefined} />
                </span>
            </div>
            <button>Place</button>
            <p>Field</p>
        </>
    );
}

const focusedBox = (refused: boolean) => {
    render(<Menu refused={refused} />);
    const box = screen.getByRole("textbox");
    box.focus();
    return box;
};

describe("useBlurOnPressOutside", () => {
    it("saves on the click, not the press, where the press must not move the buttons", () => {
        const box = focusedBox(false);
        fireEvent.pointerDown(screen.getByText("Place"));
        expect(box).toHaveFocus();
        fireEvent.click(screen.getByText("Place"));
        expect(box).not.toHaveFocus();
    });

    it("leaves the focus in a number box that refused what was typed", () => {
        const box = focusedBox(true);
        fireEvent.pointerDown(screen.getByText("Place"));
        fireEvent.click(screen.getByText("Place"));
        expect(box).toHaveFocus();
    });

    it("saves on a press anywhere else", () => {
        const box = focusedBox(false);
        fireEvent.pointerDown(screen.getByText("Field"));
        expect(box).not.toHaveFocus();
    });
});
