import clsx from "clsx";

/**
 * One choice card among a few (Editor mode, Waveform): `bg-fg-2` with a `border-stroke` border,
 * and only the border turns accent when chosen, as docs/conventions/ui-styling.md asks of every
 * choice people pick from. Hover tints the border; focus draws an outline, nothing moves. Add the
 * layout and padding.
 */
export function choiceCardClass(selected: boolean) {
    return clsx(
        "bg-fg-2 rounded-6 border transition-colors duration-150 ease-out",
        "focus-visible:outline-accent outline-hidden focus-visible:outline-2 focus-visible:outline-offset-2",
        selected ? "border-accent" : "border-stroke hover:border-accent/60",
    );
}
