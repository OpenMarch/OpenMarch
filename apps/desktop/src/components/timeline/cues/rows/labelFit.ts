/**
 * Whether a block's label fits (docs/timeline/ui.md, UI-39): a label is drawn whole or not at
 * all, so each block is given the fullest of its labels that fits its width, measured in the
 * lanes' own type. Widths are kept, so a label is measured once.
 */

/** The lanes' label type: `text-micro`, medium */
const LABEL_SIZE_PX = 10;
/** A label's width where nothing can measure it (tests): about this much per letter */
const FALLBACK_LETTER_PX = 5.6;

const widths = new Map<string, number>();
let context: CanvasRenderingContext2D | null | undefined;

function measurer(): CanvasRenderingContext2D | null {
    if (context !== undefined) return context;
    context = null;
    if (
        typeof document === "undefined" ||
        // jsdom has no canvas, and says so loudly
        (typeof navigator !== "undefined" &&
            navigator.userAgent.includes("jsdom"))
    )
        return context;
    const made = document.createElement("canvas").getContext("2d");
    if (made) {
        const family = getComputedStyle(document.body).fontFamily;
        made.font = `500 ${LABEL_SIZE_PX}px ${family || "sans-serif"}`;
        context = made;
    }
    return context;
}

/** How wide `text` draws as a block's label, in px */
export function labelWidth(text: string): number {
    const known = widths.get(text);
    if (known !== undefined) return known;
    const measure = measurer();
    const width = measure
        ? measure.measureText(text).width
        : text.length * FALLBACK_LETTER_PX;
    widths.set(text, width);
    return width;
}

/** The fullest of `labels` (fullest first) that fits `room` px whole; undefined when none does */
export function fittingLabel(
    labels: readonly string[],
    room: number,
): string | undefined {
    for (const label of labels) if (labelWidth(label) <= room) return label;
    return undefined;
}
