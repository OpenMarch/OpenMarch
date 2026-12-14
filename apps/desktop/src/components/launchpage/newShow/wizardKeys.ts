/** A step's control to start on when the step opens (the chosen card on the Start step) */
export const WIZARD_AUTOFOCUS = "data-wizard-autofocus";

/** What a key press in the New show dialog asks it to do */
export type WizardKeyIntent = "next" | null;

/** The parts of a keydown the dialog reads; a React or DOM KeyboardEvent both fit */
export interface WizardKeyEvent {
    key: string;
    repeat: boolean;
    defaultPrevented: boolean;
    altKey: boolean;
    ctrlKey: boolean;
    metaKey: boolean;
    shiftKey: boolean;
    target: EventTarget | null;
    nativeEvent?: { isComposing?: boolean };
    isComposing?: boolean;
    keyCode?: number;
}

/**
 * Controls whose own Enter does something: pressing it there runs the control, not Next. A
 * radio or checkbox isn't one: there Enter goes on, as it submits a form from one.
 */
const OWNS_ENTER = [
    "button",
    "a[href]",
    "textarea",
    "select",
    "summary",
    "[contenteditable]:not([contenteditable='false'])",
    "[role='button']",
    "[role='link']",
    "[role='tab']",
    "[role='combobox']",
    "[role='listbox']",
    "[role='option']",
    "[role='menu']",
    "[role='menuitem']",
    "[role='slider']",
    "[role='spinbutton']",
    // A form of its own in a step (the performers' Add form): Enter submits that form
    "form",
].join(",");

const GOES_ON = "[role='radio'],[role='checkbox'],[role='switch']";

/**
 * Whether Enter goes to the next step: a plain Enter (no modifier, not held down, not ending an
 * IME composition) from a text field or anywhere in the step that doesn't use Enter itself.
 */
export function wizardKeyIntent(event: WizardKeyEvent): WizardKeyIntent {
    if (event.key !== "Enter") return null;
    if (event.repeat) return null;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey)
        return null;
    // Enter that picks a word in a Japanese (or any IME) composition isn't a submit
    if (
        event.isComposing ||
        event.nativeEvent?.isComposing ||
        event.keyCode === 229
    )
        return null;

    const target = event.target;
    const element =
        target && typeof (target as Element).closest === "function"
            ? (target as Element)
            : null;
    if (element?.closest(GOES_ON)) return "next";
    // A control used it (a dropdown opened, an item was picked)
    if (event.defaultPrevented) return null;
    if (element?.closest(OWNS_ENTER)) return null;
    return "next";
}
