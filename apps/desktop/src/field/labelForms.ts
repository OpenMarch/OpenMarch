/** A marcher's label as drawn: its center, and the size of its full drill number */
export interface LabelBox {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
}

/** One number for a grid cell; field positions are far inside what a row holds */
const CELL_ROW = 2 ** 20;

/**
 * Whether any two labels would touch, all written in full. Asked on every frame a marcher moves
 * (a scrub, a drag), so it stops at the first pair that touches and makes no strings.
 */
export function labelsTouch(boxes: readonly LabelBox[], gap = 2): boolean {
    if (boxes.length < 2) return false;
    // As large as the largest box each way, so labels that touch are in the same or next cells
    let cell = 1;
    for (const box of boxes) cell = Math.max(cell, box.width + gap, box.height);
    // The boxes seen so far, by grid cell: the last one in each, and from it the ones before
    const lastIn = new Map<number, number>();
    const before = new Int32Array(boxes.length);
    for (let i = 0; i < boxes.length; i++) {
        const box = boxes[i]!;
        const own = Math.floor(box.x / cell) * CELL_ROW;
        const cy = Math.floor(box.y / cell);
        for (let row = own - CELL_ROW; row <= own + CELL_ROW; row += CELL_ROW) {
            for (let key = row + cy - 1; key <= row + cy + 1; key++) {
                for (let j = lastIn.get(key) ?? -1; j >= 0; j = before[j]!) {
                    const other = boxes[j]!;
                    if (
                        Math.abs(box.x - other.x) <
                            (box.width + other.width) / 2 + gap &&
                        Math.abs(box.y - other.y) <
                            (box.height + other.height) / 2
                    )
                        return true;
                }
            }
        }
        before[i] = lastIn.get(own + cy) ?? -1;
        lastIn.set(own + cy, i);
    }
    return false;
}

/** The sizes Auto tries, largest first, when labels crowd; the last is the smallest readable */
export const AUTO_LABEL_SCALES = [1, 0.85, 0.72, 0.6] as const;

/**
 * How Auto sizes the labels: the largest of {@link AUTO_LABEL_SCALES} at which no two labels
 * touch, else the smallest. Full drill numbers stay (section letters matter when sections share
 * numbers); every label shrinks together (owner, 2026-10-11: shrink rather than drop letters).
 */
export function autoLabelScale(
    boxesAt: (scale: number) => readonly LabelBox[],
): number {
    for (const scale of AUTO_LABEL_SCALES)
        if (!labelsTouch(boxesAt(scale))) return scale;
    return AUTO_LABEL_SCALES[AUTO_LABEL_SCALES.length - 1];
}
