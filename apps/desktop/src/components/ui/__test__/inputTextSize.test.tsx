import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Input } from "@openmarch/ui";

// The stock tailwind-merge read `text-body` as a color and dropped it next to `text-text`, so
// inputs took their container's size (packages/ui/src/components/base/twMerge.ts).
describe("Input text size", () => {
    it("keeps text-body beside its text color", () => {
        render(<Input aria-label="Name" />);
        const input = screen.getByRole("textbox", { name: "Name" });
        expect(input).toHaveClass("text-body", "text-text");
    });

    it("takes a size passed in className instead of its own, keeping its color", () => {
        render(<Input aria-label="Name" className="text-sub" />);
        const input = screen.getByRole("textbox", { name: "Name" });
        expect(input).toHaveClass("text-sub", "text-text");
        expect(input).not.toHaveClass("text-body");
    });
});
