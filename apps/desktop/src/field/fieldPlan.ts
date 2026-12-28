import {
    FieldProperties,
    type Checkpoint,
    type RgbaColor,
} from "@openmarch/core";
import {
    arrowDirectionFor,
    yardNumberPath,
    yardNumberSides,
} from "./fieldNumbers";
import {
    turnPathData,
    type FieldSize,
    type FieldViewFrom,
} from "./fieldViewFrom";

/**
 * The 2D field's layout, in field units. Everything sits exactly on its
 * coordinates. One plan for everything that draws the field flat: the drill
 * chart SVG export (`drillChartSvg.ts`) and the field
 * (`three/fieldGeometry.ts`). Change what the 2D field shows here, once.
 *
 * Renderer-free: no three.js, no DOM.
 */

export type FieldPlanLine = {
    role: "grid" | "halfLine" | "yardLine" | "hash" | "yLine";
    x1: number;
    y1: number;
    x2: number;
    y2: number;
    color: RgbaColor;
    /** Stroke width in field units, centered on the line, with butt ends. */
    width: number;
};

export type FieldPlanText = {
    role: "checkpointLabel" | "yardNumber" | "audienceMark";
    text: string;
    /** Where `anchor` puts the text horizontally. */
    x: number;
    /** The baseline. */
    y: number;
    fontSize: number;
    /** A CSS font family. */
    fontFamily: string;
    anchor: "start" | "middle" | "end";
    color: RgbaColor;
    /** Extra space after each character, in field units. */
    letterSpacing: number;
    /** Turned half a turn about its center (`textCenterY`), to read from the back sideline. */
    flipped: boolean;
};

/** A filled outline, such as a painted yard number. */
export type FieldPlanShape = {
    role: "yardNumber";
    /** An SVG path of absolute M, L, Q and Z commands, filled nonzero. */
    path: string;
    color: RgbaColor;
};

export type FieldPlanImage = {
    x: number;
    y: number;
    width: number;
    height: number;
    opacity: number;
    /** Drawn turned half a turn about its center (the performers' view) */
    turned?: boolean;
};

export type FieldPlan2d = {
    width: number;
    height: number;
    background: RgbaColor;
    /** The field image, under the lines; null when there's none to show. */
    image: FieldPlanImage | null;
    /** In paint order. */
    lines: FieldPlanLine[];
    /** In paint order, over the lines. */
    texts: FieldPlanText[];
    /** Filled shapes (the yard numbers), over the lines with the texts. */
    shapes: FieldPlanShape[];
    /**
     * A rectangle stroked over everything, the stroke centered on its edge; null when the venue
     * paints the field's border (`painted`).
     */
    border: {
        x: number;
        y: number;
        width: number;
        height: number;
        strokeWidth: number;
        color: RgbaColor;
    } | null;
};

/** Markings a field surface under the grid paints whole: every one of its kind. */
export type PaintedMarking = "yardLine" | "yLine" | "yardNumber" | "border";

/**
 * What a field surface under the grid paints for it: the venue's turf in Full color
 * (`venuePaintedMarkings`). The grid leaves these out so they don't show twice; the step grid,
 * half lines and the labels outside the field stay, since no field paints those.
 */
export type PaintedMarkings = {
    kinds: ReadonlySet<PaintedMarking>;
    /**
     * The hash rows the surface paints, by their y checkpoint's `stepsFromCenterFront`. Only
     * these: a college turf paints the real back hash, not the grid's reference hash beside it,
     * so the grid keeps that one (marchers are placed on it).
     */
    hashRows: ReadonlySet<number>;
};

export const NOTHING_PAINTED: PaintedMarkings = {
    kinds: new Set(),
    hashRows: new Set(),
};

export type FieldPlanOptions = {
    /** The user's grid lines setting (every step). */
    gridLines: boolean;
    /** The user's half lines setting. */
    halfLines: boolean;
    /**
     * The field image's natural size, when the show has one; 0 by 0 if it
     * didn't decode. Drawn only if the field properties show it.
     */
    image?: { width: number; height: number } | null;
    /** The side the field is seen from; the audience's by default (`fieldViewFrom.ts`). */
    viewFrom?: FieldViewFrom;
    /** Markings the surface under the grid already paints, left out here. */
    painted?: PaintedMarkings;
    /**
     * The audience mark's words ("AUDIENCE"), off the field past the front sideline's labels, so a
     * chart or video seen from the performers' side shows where the audience is. Left out when
     * missing; callers pass it only for the performers' view.
     */
    audienceMark?: string;
};

const GRID_STROKE = FieldProperties.GRID_STROKE_WIDTH;
/** The text box is 1.13 font sizes tall, with the baseline 0.778 of the way down */
const TEXT_BOX = 1.13;
const BASELINE_FROM_TOP = TEXT_BOX * (1 - 0.222);
/** From the middle of the text box to the baseline, in font sizes */
export const BASELINE_BELOW_CENTER = BASELINE_FROM_TOP - TEXT_BOX / 2;
const LABEL_FONT_SIZE = 20;
/**
 * How far the labels outside the field reach past its edges, in field pixels: the top and bottom
 * labels 25 px out plus their text, the side labels 10 px out plus a short name ("F12", about four
 * characters of the fallback monospace), which is also more than half the widest top label
 */
export const OUTSIDE_LABEL_ROOM = { x: 64, y: 32 } as const;
/** A font that doesn't exist, so the platform's fallback draws the labels. */
const LABEL_FONT = "mono";
/** The font the yard numbers use */
const NUMBER_FONT = "Times New Roman";
/** Yard numbers: letter spacing 160 thousandths of an em */
const YARD_NUMBER_SPACING = 0.16;
const HASH_WIDTH = 20;

/** The center of a text's box, the point a flipped text turns about. */
export const textCenterY = (text: FieldPlanText) =>
    text.y - BASELINE_BELOW_CENTER * text.fontSize;

/**
 * The line the step grid starts from, front to back: the front line, or the first drawn line when
 * that's a fraction of a step from the front edge. With no line drawn in front of the back one, as
 * when they're all hidden, it's the front line. Coordinate Rounding counts from here too.
 */
export const gridStartLine = (
    yCheckpoints: readonly Checkpoint[],
): Checkpoint | undefined => {
    const [front, ...behind] = [...yCheckpoints].sort(
        (a, b) => b.stepsFromCenterFront - a.stepsFromCenterFront,
    );
    if (!front || front.visible) return front;
    const first = behind.slice(0, -1).find((line) => line.visible);
    return first && first.stepsFromCenterFront % 1 !== 0 ? first : front;
};

/** Where the y grid starts, in field units (`gridStartLine`) */
export const gridStartY = ({
    yCheckpoints,
    centerFrontPoint,
    pixelsPerStep,
}: Pick<
    FieldProperties,
    "yCheckpoints" | "centerFrontPoint" | "pixelsPerStep"
>): number =>
    centerFrontPoint.yPixels +
    (gridStartLine(yCheckpoints)?.stepsFromCenterFront ?? 0) * pixelsPerStep;

const checkpointX = (fp: FieldProperties, c: Checkpoint) =>
    fp.centerFrontPoint.xPixels + c.stepsFromCenterFront * fp.pixelsPerStep;
const checkpointY = (fp: FieldProperties, c: Checkpoint) =>
    fp.centerFrontPoint.yPixels + c.stepsFromCenterFront * fp.pixelsPerStep;

/** Lines every `interval` px from `from`, both ways, on the field: `from` itself in [0, `end`) */
const linesFrom = (from: number, interval: number, end: number): number[] => {
    const out: number[] = [];
    for (let i = from; i < end; i += interval) if (i >= 0) out.push(i);
    for (let i = from - interval; i > 0; i -= interval) out.push(i);
    return out;
};

/** The y loops start on the start line and only go back */
const backFrom = (from: number, interval: number) => {
    const out: number[] = [];
    for (let i = from; i > 0; i -= interval) out.push(i);
    return out;
};

/**
 * The field's lines a shape's edge can be pulled onto (#425), in field units: x for lines side to
 * side, y for front to back. The checkpoints used as references, visible or not (a front
 * sideline is invisible but still a line), and the half lines where the field has them unless
 * `halfLines` is false (a selection of marchers lands on checkpoints only, #585). Not the step
 * grid.
 */
export function fieldReferenceLines(
    fp: FieldProperties,
    { halfLines = true }: { halfLines?: boolean } = {},
): {
    x: number[];
    y: number[];
} {
    const x = fp.xCheckpoints
        .filter((c) => c.useAsReference)
        .map((c) => checkpointX(fp, c));
    const y = fp.yCheckpoints
        .filter((c) => c.useAsReference)
        .map((c) => checkpointY(fp, c));
    // The half lines where the 2D plan draws them
    if (halfLines && fp.halfLineXInterval)
        x.push(
            ...linesFrom(
                fp.centerFrontPoint.xPixels,
                fp.pixelsPerStep * fp.halfLineXInterval,
                fp.width,
            ),
        );
    if (halfLines && fp.halfLineYInterval) {
        const interval = fp.pixelsPerStep * fp.halfLineYInterval;
        y.push(...backFrom(gridStartY(fp) - interval, interval));
    }
    const once = (values: number[]) =>
        values
            .sort((a, b) => a - b)
            .filter((v, i, all) => i === 0 || v - all[i - 1]! > 1e-6);
    return { x: once(x), y: once(y) };
}

/** Where a field image goes, fit or fill */
export const fieldImagePlacement = (
    fieldProperties: Pick<
        FieldProperties,
        "width" | "height" | "imageFillOrFit"
    >,
    image: { width: number; height: number },
) => {
    const { width, height } = fieldProperties;
    const fieldWider = image.width / image.height <= width / height;
    // "fill" covers the field; anything else fits inside it
    const byHeight =
        fieldProperties.imageFillOrFit === "fill" ? !fieldWider : fieldWider;
    const scale = byHeight ? height / image.height : width / image.width;
    return {
        x: (width - image.width * scale) / 2,
        y: (height - image.height * scale) / 2,
        width: image.width * scale,
        height: image.height * scale,
    };
};

/**
 * Where the field image is drawn and how opaque, or null when the field
 * properties hide it or there's no image. An image whose size is unknown (it
 * didn't decode) is stretched over the field.
 */
export function planFieldImage(
    fieldProperties: FieldProperties,
    image: FieldPlanOptions["image"],
    viewFrom: FieldViewFrom = "audience",
): FieldPlanImage | null {
    if (!fieldProperties.showFieldImage || !image) return null;
    const { width, height } = fieldProperties;
    const at =
        image.width > 0 && image.height > 0
            ? fieldImagePlacement(fieldProperties, image)
            : { x: 0, y: 0, width, height };
    const placed = { ...at, opacity: fieldProperties.backgroundImageOpacity };
    return viewFrom === "performer"
        ? turnImage(placed, fieldProperties)
        : placed;
}

const turnImage = (image: FieldPlanImage, size: FieldSize): FieldPlanImage => ({
    ...image,
    x: size.width - image.x - image.width,
    y: size.height - image.y - image.height,
    turned: !image.turned,
});

const SWAPPED_ANCHOR: Record<FieldPlanText["anchor"], FieldPlanText["anchor"]> =
    { start: "end", middle: "middle", end: "start" };

/**
 * A text seen from the other side. Painted yard numbers turn with the field, as they would on
 * the grass; the labels around the field move with their point but stay upright.
 */
function turnText(t: FieldPlanText, size: FieldSize): FieldPlanText {
    const centerY = size.height - textCenterY(t);
    const painted = t.role === "yardNumber";
    return {
        ...t,
        x: size.width - t.x,
        y: centerY + BASELINE_BELOW_CENTER * t.fontSize,
        anchor: painted ? t.anchor : SWAPPED_ANCHOR[t.anchor],
        flipped: painted ? !t.flipped : t.flipped,
    };
}

/**
 * The plan seen from the performers' side: everything turned half a turn about the field's
 * center, the labels around it kept upright (`turnText`).
 */
export function turnFieldPlan(plan: FieldPlan2d): FieldPlan2d {
    const size = { width: plan.width, height: plan.height };
    const { border } = plan;
    return {
        ...plan,
        image: plan.image && turnImage(plan.image, size),
        lines: plan.lines.map((l) => ({
            ...l,
            x1: size.width - l.x1,
            y1: size.height - l.y1,
            x2: size.width - l.x2,
            y2: size.height - l.y2,
        })),
        texts: plan.texts.map((t) => turnText(t, size)),
        shapes: plan.shapes.map((s) => ({
            ...s,
            path: turnPathData(s.path, size),
        })),
        border: border && {
            ...border,
            x: size.width - border.x - border.width,
            y: size.height - border.y - border.height,
        },
    };
}

/** Plans the 2D field of `fieldProperties`, painted with its theme. */
// eslint-disable-next-line max-lines-per-function
export function planField2d(
    fieldProperties: FieldProperties,
    {
        gridLines,
        halfLines,
        image,
        viewFrom = "audience",
        painted = NOTHING_PAINTED,
        audienceMark,
    }: FieldPlanOptions,
): FieldPlan2d {
    const fp = fieldProperties;
    const { width, height, pixelsPerStep, centerFrontPoint, theme } = fp;
    const lines: FieldPlanLine[] = [];
    const line = (
        role: FieldPlanLine["role"],
        x1: number,
        y1: number,
        x2: number,
        y2: number,
        color: RgbaColor,
        lineWidth: number,
    ) => {
        if (
            (role === "yardLine" || role === "yLine") &&
            painted.kinds.has(role)
        )
            return;
        lines.push({ role, x1, y1, x2, y2, color, width: lineWidth });
    };

    const startY = gridStartY(fp);
    if (gridLines) {
        for (const x of linesFrom(
            centerFrontPoint.xPixels,
            pixelsPerStep,
            width,
        ))
            line("grid", x, 0, x, height, theme.tertiaryStroke, GRID_STROKE);
        for (const y of backFrom(startY, pixelsPerStep))
            line("grid", 0, y, width, y, theme.tertiaryStroke, GRID_STROKE);
    }

    if (halfLines) {
        if (fp.halfLineXInterval) {
            const interval = pixelsPerStep * fp.halfLineXInterval;
            for (const x of linesFrom(
                centerFrontPoint.xPixels,
                interval,
                width,
            ))
                line(
                    "halfLine",
                    x,
                    0,
                    x,
                    height,
                    theme.secondaryStroke,
                    GRID_STROKE,
                );
        }
        if (fp.halfLineYInterval) {
            const interval = pixelsPerStep * fp.halfLineYInterval;
            for (const y of backFrom(startY - interval, interval))
                line(
                    "halfLine",
                    0,
                    y,
                    width,
                    y,
                    theme.secondaryStroke,
                    GRID_STROKE,
                );
        }
    }

    // Yard lines and hashes
    for (const xCheckpoint of fp.xCheckpoints) {
        if (!xCheckpoint.visible) continue;
        const x = checkpointX(fp, xCheckpoint);
        line("yardLine", x, 0, x, height, theme.primaryStroke, GRID_STROKE);
        if (!fp.useHashes) continue;
        for (const yCheckpoint of fp.yCheckpoints) {
            if (!yCheckpoint.visible) continue;
            if (painted.hashRows.has(yCheckpoint.stepsFromCenterFront))
                continue;
            const y = checkpointY(fp, yCheckpoint);
            // As wide as the hash width plus the yard line, clipped to the field
            const half = (HASH_WIDTH + GRID_STROKE) / 2;
            const reference = yCheckpoint.useAsReference;
            line(
                "hash",
                Math.max(x - half, 0),
                y,
                Math.min(x + half, width),
                y,
                reference ? theme.primaryStroke : theme.secondaryStroke,
                GRID_STROKE * (reference ? 3 : 2),
            );
        }
    }
    if (!fp.useHashes)
        for (const yCheckpoint of fp.yCheckpoints) {
            if (!yCheckpoint.visible) continue;
            const y = checkpointY(fp, yCheckpoint);
            line("yLine", 0, y, width, y, theme.primaryStroke, GRID_STROKE);
        }

    // Border: three grid lines wide, just outside the field's edge
    const borderWidth = GRID_STROKE * 3;
    const inset = (borderWidth - GRID_STROKE) / 2;
    const numbers = painted.kinds.has("yardNumber")
        ? { shapes: [], texts: [] }
        : yardNumbers(fp);

    const plan: FieldPlan2d = {
        width,
        height,
        background: theme.background,
        image: planFieldImage(fp, image),
        lines,
        texts: [
            ...checkpointLabels(fp),
            ...numbers.texts,
            ...(audienceMark ? [audienceMarkText(fp, audienceMark)] : []),
        ],
        shapes: numbers.shapes,
        border: painted.kinds.has("border")
            ? null
            : {
                  x: -inset,
                  y: -inset,
                  width: width + 2 * inset,
                  height: height + 2 * inset,
                  strokeWidth: borderWidth,
                  color: theme.primaryStroke,
              },
    };
    return viewFrom === "performer" ? turnFieldPlan(plan) : plan;
}

/**
 * A label's width, a little wide: the labels draw in the platform's fallback font, so this is
 * 0.6 em a character (wider than its digits and capitals) and 0.3 em a space.
 */
export function labelWidthEstimate(text: string, fontSize: number): number {
    const spaces = text.split(" ").length - 1;
    return fontSize * (0.6 * (text.length - spaces) + 0.3 * spaces);
}

/** Room left between two labels side by side, in font sizes */
const LABEL_GAP = 0.25;
/**
 * How tall a label is when thinning front-to-back labels, in font sizes: its letters, not its
 * text box, so labels a little closer than a line of text still both show (a college field's
 * grid and real back hashes, 1.33 steps apart)
 */
const LABEL_INK_HEIGHT = 0.7;

/**
 * The labels along one edge that don't overlap, as an axis thins its tick labels: the label
 * nearest `first` is kept, then each label further out is kept when it clears every label kept
 * so far. On a wide floor at short steps, some lines past the grid's 0 line go unlabeled
 * ("S1 24" is wider than 4 steps at 12 inches); the lines themselves still draw.
 */
function thinLabels<T>(
    labels: readonly T[],
    position: (label: T) => number,
    size: (label: T) => number,
    first: number,
    gap: number,
): T[] {
    const kept: { at: number; half: number }[] = [];
    const out: T[] = [];
    const byNearness = [...labels].sort(
        (a, b) => Math.abs(position(a) - first) - Math.abs(position(b) - first),
    );
    for (const label of byNearness) {
        const at = position(label);
        const half = size(label) / 2;
        if (kept.some((k) => Math.abs(k.at - at) < k.half + half + gap))
            continue;
        kept.push({ at, half });
        out.push(label);
    }
    return labels.filter((label) => out.includes(label));
}

/** The audience mark's size and letter spacing (in em), and the gap past the labels before it */
const AUDIENCE_MARK_FONT_SIZE = 24;
const AUDIENCE_MARK_SPACING = 0.25;
const AUDIENCE_MARK_GAP = 10;

/** How far the audience mark's box starts past the front sideline: beyond the checkpoint labels */
function audienceMarkStart(fp: FieldProperties): number {
    const labels = fp.bottomLabelsVisible ? 5 + TEXT_BOX * LABEL_FONT_SIZE : 0;
    return labels + AUDIENCE_MARK_GAP;
}

/**
 * How far past the front sideline the audience mark reaches, so a drill chart's margin can hold it
 * (`drillChartEdges`).
 */
export function audienceMarkReach(fp: FieldProperties): number {
    return audienceMarkStart(fp) + TEXT_BOX * AUDIENCE_MARK_FONT_SIZE;
}

/**
 * The audience mark: `text` in spaced capitals off the field at its center, past the checkpoint
 * labels beyond the front sideline. Turned with the rest of the plan for the performers' view, so
 * it lands at the top, upright.
 */
function audienceMarkText(fp: FieldProperties, text: string): FieldPlanText {
    const { centerFrontPoint, theme } = fp;
    const fontSize = AUDIENCE_MARK_FONT_SIZE;
    const top = centerFrontPoint.yPixels + audienceMarkStart(fp);
    return {
        role: "audienceMark",
        text: text.toLocaleUpperCase(),
        x: centerFrontPoint.xPixels,
        y: top + BASELINE_FROM_TOP * fontSize,
        fontSize,
        fontFamily: LABEL_FONT,
        anchor: "middle",
        color: theme.primaryStroke,
        letterSpacing: AUDIENCE_MARK_SPACING * fontSize,
        flipped: false,
    };
}

/** The checkpoint labels outside the field, thinned so none overlap (`thinLabels`) */
function checkpointLabels(fp: FieldProperties): FieldPlanText[] {
    const { centerFrontPoint, width, theme } = fp;
    const label = (
        text: string,
        x: number,
        baseline: number,
        anchor: FieldPlanText["anchor"],
    ): FieldPlanText => ({
        role: "checkpointLabel",
        text,
        x,
        y: baseline,
        fontSize: LABEL_FONT_SIZE,
        fontFamily: LABEL_FONT,
        anchor,
        color: theme.externalLabel,
        letterSpacing: 0,
        flipped: false,
    });
    const out: FieldPlanText[] = [];
    const labelBaselineBelowTop = BASELINE_FROM_TOP * LABEL_FONT_SIZE;
    // Side to side: kept from the center out, by each label's width
    const xLabels = thinLabels(
        fp.xCheckpoints.filter((c) => c.visible),
        (c) => checkpointX(fp, c),
        (c) => labelWidthEstimate(c.terseName, LABEL_FONT_SIZE),
        centerFrontPoint.xPixels,
        LABEL_GAP * LABEL_FONT_SIZE,
    );
    for (const xCheckpoint of xLabels) {
        const x = checkpointX(fp, xCheckpoint);
        if (fp.bottomLabelsVisible)
            out.push(
                label(
                    xCheckpoint.terseName,
                    x,
                    centerFrontPoint.yPixels + 5 + labelBaselineBelowTop,
                    "middle",
                ),
            );
        if (fp.topLabelsVisible)
            out.push(
                label(
                    xCheckpoint.terseName,
                    x,
                    -25 + labelBaselineBelowTop,
                    "middle",
                ),
            );
    }
    const sidePadding = 10;
    // Front to back: kept from the front, by the height of each label's letters
    const yLabels = thinLabels(
        fp.yCheckpoints.filter((c) => c.visible),
        (c) => checkpointY(fp, c),
        () => LABEL_INK_HEIGHT * LABEL_FONT_SIZE,
        centerFrontPoint.yPixels,
        0,
    );
    for (const yCheckpoint of yLabels) {
        const baseline =
            checkpointY(fp, yCheckpoint) +
            BASELINE_BELOW_CENTER * LABEL_FONT_SIZE;
        if (fp.leftLabelsVisible)
            out.push(
                label(yCheckpoint.terseName, -sidePadding, baseline, "end"),
            );
        if (fp.rightLabelsVisible)
            out.push(
                label(
                    yCheckpoint.terseName,
                    width + sidePadding,
                    baseline,
                    "start",
                ),
            );
    }
    return out;
}

/**
 * Yard numbers on the field, painted like a football field's (`fieldNumbers.ts`): digits and
 * an arrow toward the nearer goal, as filled shapes, in each side's band that has both of its
 * coordinates. The far side's read from the back sideline. A label that isn't digits ("G") is
 * text instead, centered on its yard line in the band.
 */
function yardNumbers(fp: FieldProperties): {
    shapes: FieldPlanShape[];
    texts: FieldPlanText[];
} {
    const { pixelsPerStep, centerFrontPoint, theme } = fp;
    const sides = yardNumberSides(
        fp.yardNumberCoordinates,
        (steps) => centerFrontPoint.yPixels - steps * pixelsPerStep,
    );
    const shapes: FieldPlanShape[] = [];
    const texts: FieldPlanText[] = [];
    for (const xCheckpoint of fp.xCheckpoints) {
        const label = xCheckpoint.fieldLabel?.trim();
        if (!label) continue;
        const lineX = checkpointX(fp, xCheckpoint);
        const arrowDirection = arrowDirectionFor(
            xCheckpoint.stepsFromCenterFront,
        );
        for (const { insideY, outsideY } of sides) {
            const path = yardNumberPath({
                label,
                lineX,
                insideY,
                outsideY,
                arrowDirection,
            });
            if (path) {
                shapes.push({
                    role: "yardNumber",
                    path,
                    color: theme.fieldLabel,
                });
                continue;
            }
            const fontSize = Math.abs(outsideY - insideY);
            const centerY =
                Math.min(insideY, outsideY) + (TEXT_BOX * fontSize) / 2;
            texts.push({
                role: "yardNumber",
                text: label,
                x: lineX,
                y: centerY + BASELINE_BELOW_CENTER * fontSize,
                fontSize,
                fontFamily: NUMBER_FONT,
                anchor: "middle",
                color: theme.fieldLabel,
                letterSpacing: YARD_NUMBER_SPACING * fontSize,
                flipped: outsideY < insideY,
            });
        }
    }
    return { shapes, texts };
}
