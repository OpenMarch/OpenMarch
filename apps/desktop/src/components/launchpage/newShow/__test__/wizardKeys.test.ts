// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { wizardKeyIntent, type WizardKeyEvent } from "../wizardKeys";

const press = (
    target: Element | null,
    overrides: Partial<WizardKeyEvent> = {},
): WizardKeyEvent => ({
    key: "Enter",
    repeat: false,
    defaultPrevented: false,
    altKey: false,
    ctrlKey: false,
    metaKey: false,
    shiftKey: false,
    target,
    ...overrides,
});

const make = (html: string, selector: string) => {
    const root = document.createElement("div");
    root.innerHTML = html;
    document.body.append(root);
    return root.querySelector(selector)!;
};

describe("wizardKeyIntent", () => {
    it("goes on from a text field", () => {
        const input = make(`<input type="text" />`, "input");
        expect(wizardKeyIntent(press(input))).toBe("next");
    });

    it("goes on from the step itself, with nothing focused in it", () => {
        const step = make(`<div tabindex="-1"></div>`, "div");
        expect(wizardKeyIntent(press(step))).toBe("next");
    });

    it("leaves other keys alone", () => {
        const input = make(`<input />`, "input");
        expect(wizardKeyIntent(press(input, { key: "a" }))).toBeNull();
        expect(wizardKeyIntent(press(input, { key: " " }))).toBeNull();
    });

    it("ignores Enter with a modifier, held down, or picking an IME word", () => {
        const input = make(`<input />`, "input");
        for (const overrides of [
            { shiftKey: true },
            { altKey: true },
            { ctrlKey: true },
            { metaKey: true },
            { repeat: true },
            { nativeEvent: { isComposing: true } },
            { keyCode: 229 },
        ])
            expect(wizardKeyIntent(press(input, overrides))).toBeNull();
    });

    it("leaves Enter to controls that use it", () => {
        for (const [html, selector] of [
            [`<button>Browse</button>`, "button"],
            [`<div role="button" tabindex="0">Blank show</div>`, "div"],
            [`<button role="combobox">Activity</button>`, "button"],
            [`<div role="option">Winter guard</div>`, "div"],
            [`<textarea></textarea>`, "textarea"],
            [`<a href="#">Help</a>`, "a"],
        ] as const)
            expect(wizardKeyIntent(press(make(html, selector)))).toBeNull();
    });

    it("leaves Enter to a form of its own in a step (adding performers)", () => {
        const input = make(`<form><input name="count" /></form>`, "input");
        expect(wizardKeyIntent(press(input))).toBeNull();
    });

    it("leaves Enter a control already used", () => {
        const input = make(`<input />`, "input");
        expect(
            wizardKeyIntent(press(input, { defaultPrevented: true })),
        ).toBeNull();
    });

    it("goes on from a radio or checkbox, even when it kept Enter from choosing", () => {
        const radio = make(`<button role="radio">Small</button>`, "button");
        expect(wizardKeyIntent(press(radio, { defaultPrevented: true }))).toBe(
            "next",
        );
        const box = make(`<button role="checkbox"></button>`, "button");
        expect(wizardKeyIntent(press(box))).toBe("next");
    });
});
