import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ToggleButton } from "../Panel";

/** A panel button that can't be used now still says why (the Human eye button without graphics acceleration). */

afterEach(cleanup);

const show = (unavailable?: string) => {
    const onClick = vi.fn();
    render(
        <ToggleButton
            pressed={false}
            onClick={onClick}
            icon={<span />}
            label="Human eye"
            tooltip="See as wide as your own eyes do"
            unavailable={unavailable}
            iconOnly
            testId="eye"
        />,
    );
    return { onClick, button: screen.getByTestId("eye") };
};

describe("ToggleButton", () => {
    it("works as a toggle when it can be used", () => {
        const { onClick, button } = show();
        expect(button.getAttribute("aria-disabled")).toBeNull();
        expect(button.getAttribute("aria-pressed")).toBe("false");
        fireEvent.click(button);
        expect(onClick).toHaveBeenCalledOnce();
    });

    it("when unavailable, keeps focus and hover for its reason but ignores clicks", () => {
        const { onClick, button } = show("Needs graphics acceleration");
        expect(button.getAttribute("aria-disabled")).toBe("true");
        // Not natively disabled: that would stop the tooltip from opening
        expect((button as HTMLButtonElement).disabled).toBe(false);
        fireEvent.click(button);
        expect(onClick).not.toHaveBeenCalled();
    });
});
