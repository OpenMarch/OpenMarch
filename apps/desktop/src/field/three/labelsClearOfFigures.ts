/**
 * Drill numbers next to the performer figures (fork #1369): with Figures on, a label moves out
 * from its performer's spot until it clears their own figure, on the side it already sits (above,
 * or below when its facing caret points through it; right, or left), so a tuba's bell or a flag's
 * silk is never written over. A label the figure doesn't reach stays where it was, just off the
 * spot, so most brass and woodwind labels don't move.
 *
 * Tried and dropped (captures in the PR): keeping every label outside the farthest corner of its
 * figure, which holds however it turns but put the labels on the row behind in a block; and every
 * label under its figure, which reads as the next row's label in a block.
 */

/** A figure's picture as placement needs it, field units, y toward the front sideline. */
export interface FigureFootprint {
    /** The picture's width and height */
    readonly size: readonly [number, number];
    /** The performer's spot, from the picture's top left */
    readonly anchor: readonly [number, number];
}

/** Each performer's figure at a beat: what the field draws there (`FiguresLayer`). */
export interface LabelFigures {
    /**
     * The pictures drawn for each marcher at `beat`, by id: two across a crossfade. The same
     * object while none changes, so the labels are moved again only when one does.
     */
    at(beat: number | null): FigurePictures;
    /**
     * Which way each figure is turned at `beat`, x, y per marcher in `ids`' order (0, 0 for
     * unturned), as the figures turn with facing (#1371); missing while they all face the front.
     * It must be the turn `FiguresLayer` draws, so a label clears the figure as drawn.
     */
    turns?(ids: readonly number[], beat: number): Float32Array | null;
}

export interface FigurePictures {
    of(id: number): readonly FigureFootprint[];
}

/** The space between a figure's edge and its label's ink, in field units (2 in). */
export const FIGURE_LABEL_GAP = 1;

/**
 * How far a figure's picture reaches from the performer's spot toward the unit direction
 * (`ux`, `uy`): the farthest of its corners along it, with the picture turned to face (`dx`, `dy`)
 * (the front, (0, 1), as drawn unturned).
 */
export function figureReach(
    figure: FigureFootprint,
    ux: number,
    uy: number,
    dx = 0,
    dy = 1,
): number {
    const [w, h] = figure.size;
    const [ax, ay] = figure.anchor;
    // The direction in the unturned picture's own axes
    const vx = dy * ux - dx * uy;
    const vy = dx * ux + dy * uy;
    return (
        Math.max(-ax * vx, (w - ax) * vx) + Math.max(-ay * vy, (h - ay) * vy)
    );
}

/** Where a label sits round its performer's spot, as the labels layer draws it, in field units. */
export interface FigureLabelPlacement {
    /** Beside the spot (left end to its right) rather than centered above it */
    beside: boolean;
    /** Above: the label's center above the spot. Beside: its left end right of the spot */
    offset: number;
    /** How far its capitals and digits reach above and below its center (above only) */
    inkAbove: number;
    inkBelow: number;
}

/**
 * Each label's anchor (x, y per marcher) moved out past its performer's figure, on the side
 * `anchors` already puts it: a label above the spot stays above unless it was moved below (off a
 * facing caret), one beside it right unless moved left. A label already clear stays where it is.
 * `positions` are the spots, `anchors` where the labels sit before figures (the spots, or moved
 * off carets), `turns` which way each figure is turned (missing: all face the front). Writes into
 * `out` (which may be `anchors`) and returns it. Allocates nothing: it runs on frames the field
 * changes.
 */
export function anchorsClearOfFigures({
    ids,
    positions,
    anchors,
    pictures,
    label,
    turns,
    skip,
    out,
}: {
    ids: readonly number[];
    positions: Float64Array;
    anchors: Float64Array;
    pictures: FigurePictures;
    label: FigureLabelPlacement;
    turns?: Float32Array | null;
    /** 1 for a marcher drawn without a figure (a prop) */
    skip?: ArrayLike<number>;
    out: Float64Array;
}): Float64Array {
    if (out !== anchors) out.set(anchors);
    for (let i = 0; i < ids.length; i++) {
        if (skip?.[i]) continue;
        const figures = pictures.of(ids[i]!);
        if (figures.length === 0) continue;
        const x = i * 2;
        const y = x + 1;
        let dx = turns?.[x] ?? 0;
        let dy = turns?.[y] ?? 1;
        if (dx === 0 && dy === 0) dy = 1;
        if (label.beside) {
            const ux = out[x] >= positions[x] ? 1 : -1;
            const push =
                reachOf(figures, ux, 0, dx, dy) +
                FIGURE_LABEL_GAP -
                label.offset;
            if (push > 0) out[x] += ux * push;
        } else {
            const above = out[y] <= positions[y];
            const uy = above ? -1 : 1;
            // The center as far out as its ink next to the figure needs, else where it was
            const center =
                reachOf(figures, 0, uy, dx, dy) +
                FIGURE_LABEL_GAP +
                (above ? label.inkBelow : label.inkAbove);
            const push = center - label.offset;
            if (push > 0) out[y] += uy * push;
        }
    }
    return out;
}

/** The farthest any of a performer's pictures (two across a crossfade) reaches toward (ux, uy). */
function reachOf(
    figures: readonly FigureFootprint[],
    ux: number,
    uy: number,
    dx: number,
    dy: number,
): number {
    let reach = 0;
    for (const figure of figures)
        reach = Math.max(reach, figureReach(figure, ux, uy, dx, dy));
    return reach;
}

/** The labels layer's view of the figures the field draws, from the figures' own keys and pictures. */
export function labelFiguresOf(
    keys: {
        at(
            beat: number | null,
        ): ReadonlyMap<number, { readonly from: string; readonly to: string }>;
    },
    pictureOf: (key: string) => FigureFootprint | undefined,
    /**
     * Which way each performer faces, the source `FiguresLayer` turns the figures by (#1371);
     * null while nobody turns
     */
    facing: {
        directions(ids: readonly number[], beat: number): Float32Array;
    } | null = null,
): LabelFigures {
    let last: {
        keys: ReadonlyMap<number, { from: string; to: string }> | null;
        pictures: FigurePictures;
    } = { keys: null, pictures: { of: () => [] } };
    return {
        ...(facing && {
            turns: (ids, beat) => facing.directions(ids, beat),
        }),
        at(beat) {
            const now = keys.at(beat);
            if (now === last.keys) return last.pictures;
            // a crossfade hands a new map every frame for its mix alone: the pictures are the same
            if (last.keys && sameShown(now, last.keys)) {
                last = { keys: now, pictures: last.pictures };
                return last.pictures;
            }
            const byId = new Map<number, readonly FigureFootprint[]>();
            for (const [id, pick] of now) {
                const shown =
                    pick.from === pick.to ? [pick.to] : [pick.from, pick.to];
                byId.set(
                    id,
                    shown.flatMap((key) => pictureOf(key) ?? []),
                );
            }
            last = { keys: now, pictures: { of: (id) => byId.get(id) ?? [] } };
            return last.pictures;
        },
    };
}

/** Whether `a` and `b` draw the same pictures for everyone (their mixes aside). */
function sameShown(
    a: ReadonlyMap<number, { readonly from: string; readonly to: string }>,
    b: ReadonlyMap<number, { readonly from: string; readonly to: string }>,
): boolean {
    if (a.size !== b.size) return false;
    for (const [id, p] of a) {
        const q = b.get(id);
        if (!q || q.from !== p.from || q.to !== p.to) return false;
    }
    return true;
}
