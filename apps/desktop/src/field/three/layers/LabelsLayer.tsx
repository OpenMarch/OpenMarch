import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import type { FieldTheme } from "@openmarch/core";
import { rgba01 } from "../fieldGeometry";
import type { FieldMarchers } from "../fieldMarchers";
import type { FieldDimming } from "../fieldDimming";
import {
    labelOpacity,
    labelWeight,
    type FieldNotDefined,
} from "../fieldNotDefined";
import { useFieldDraw } from "../fieldDrawContext";
import {
    fieldPointAt,
    shownDirection,
    shownPoint,
    viewAngle,
    uprightAngle,
    type MaybeTurnedView,
} from "../fieldView";
import { labelsShown, writeMarcherLooks } from "../marcherLooks";
import { dotSizes } from "../selectionRing";
import { TextBatch, type GlyphAtlas } from "../sdfText";
import { autoLabelScale, type LabelBox } from "@/field/labelForms";
import type { LabelIcons } from "@/cues/useEquipmentIcons";
import type {
    EquipmentIconKey,
    EquipmentIconPlace,
} from "@/cues/equipmentIcons";
import {
    IconBatch,
    useIconAtlas,
    type FieldIcon,
    type PictureAtlas,
} from "../iconBatch";
import type { FieldFacing } from "@/cues/useFieldFacing";
import {
    anchorsClearOfCarets,
    caretSizes,
    ICON_DOT_REACH,
    type CaretSizes,
} from "../facingCaret";
import {
    anchorsClearOfFigures,
    type FigurePictures,
    type LabelFigures,
} from "../labelsClearOfFigures";

/**
 * A marcher label: 14 field units, its center 2.2 dot radii above the dot,
 * or (beside) its left end 1.6 dot radii right of the dot.
 */
const LABEL_SIZE = 14;
const DOT_RADIUS = 5;
const LABEL_LIFT = DOT_RADIUS * 2.2;
const LABEL_BESIDE = DOT_RADIUS * 1.6;
/**
 * An equipment icon's box, and the gap before it after the drill number, in em. The drawings fill
 * about two thirds of their box, so 1.6 em draws them a little taller than the digits.
 */
const ICON_EM = 1.6;
const ICON_GAP_EM = 0.1;
/** An icon in place of a dot: its box in field units (the drawing fills about two thirds). */
const DOT_ICON = DOT_RADIUS * 4.4;
/** How much wider an icon makes a label, in em (for Auto's spacing). */
const ICON_WIDTH_EM = ICON_EM + ICON_GAP_EM;

/** The baseline's offset below the label's center, in em. */
const CENTER_BASELINE = 0.35;
/**
 * How far its capitals and digits reach above the label's center, in em
 * (the baseline is {@link CENTER_BASELINE} below it).
 */
const CENTER_CAP_TOP = 0.25;

/**
 * Where a label is drawn for a marcher at `x`, `y`, in field units: its
 * middle, its width (`widthEm` of text, an em `size` across) and an em's
 * height, or with `ink` only the band its capitals and digits fill.
 */
export function labelBoxAt(
    x: number,
    y: number,
    widthEm: number,
    size: number,
    beside: boolean,
    ink = false,
): LabelBox {
    const width = widthEm * size;
    const middle = {
        x: x + (beside ? LABEL_BESIDE + width / 2 : 0),
        y: y - (beside ? 0 : LABEL_LIFT),
    };
    if (!ink) return { ...middle, width, height: size };
    return {
        x: middle.x,
        y: middle.y + ((CENTER_BASELINE - CENTER_CAP_TOP) / 2) * size,
        width,
        height: (CENTER_BASELINE + CENTER_CAP_TOP) * size,
    };
}

/** A label's size in field units at a style, before Auto shrinks it. */
export const labelSizeOf = (style: LabelStyle) => LABEL_SIZE * style.scale;

/**
 * The View tab's label form: `labels` written as given (full drill numbers,
 * or numbers only), off, or `auto`, which shrinks every label together until
 * none touch. `scale` is the label size setting.
 */
export type LabelStyle = {
    form: "fixed" | "auto" | "off";
    scale: number;
    beside: boolean;
};

const DEFAULT_STYLE: LabelStyle = { form: "fixed", scale: 1, beside: false };

/**
 * The size Auto draws the labels at, for where `marchers` stand: the style's size shrunk until no
 * two labels touch
 */
export function autoLabelSizeOf(
    style: LabelStyle,
    marchers: Pick<FieldMarchers, "ids" | "positions" | "hidden">,
    labels: ReadonlyMap<number, string>,
    atlas: GlyphAtlas,
    /** Marchers with an equipment icon after their label, which makes it wider */
    icons?: ReadonlyMap<number, unknown>,
): number {
    const fixed = labelSizeOf(style);
    const { ids, positions, hidden } = marchers;
    const widths = ids.map(
        (id) =>
            atlas.measure(labels.get(id) ?? "") +
            (icons?.has(id) ? ICON_WIDTH_EM : 0),
    );
    return (
        fixed *
        autoLabelScale((scale) => {
            const em = fixed * scale;
            const boxes: LabelBox[] = [];
            for (let i = 0; i < ids.length; i++) {
                if (hidden[i]) continue;
                boxes.push(
                    labelBoxAt(
                        positions[i * 2],
                        positions[i * 2 + 1],
                        widths[i],
                        em,
                        style.beside,
                    ),
                );
            }
            return boxes;
        })
    );
}

/**
 * Every marcher's label (drill number) in one instanced draw of SDF glyphs,
 * in the theme's label color. A marcher whose
 * appearance hides its label has no glyphs. The text is laid out again only
 * when the marchers, their labels or which labels show change; dimming only
 * rewrites the colors, the keyframe look only the weights, and a frame only
 * the anchors.
 */
/**
 * `points` (x, y pairs) moved by `move` (`shownPoint` to where the turned view draws them,
 * `fieldPointAt` back), into the scratch buffer `key`, which grows to fit and is reused frame to
 * frame.
 */
function movedInto<K extends "shownSpots" | "fieldAnchors">(
    buffers: Record<K, Float64Array>,
    key: K,
    points: Float64Array,
    view: MaybeTurnedView,
    move: typeof shownPoint,
): Float64Array {
    if (buffers[key].length !== points.length)
        buffers[key] = new Float64Array(points.length);
    const out = buffers[key];
    for (let i = 0; i + 1 < points.length; i += 2) {
        const p = move(view, points[i]!, points[i + 1]!);
        out[i] = p.x;
        out[i + 1] = p.y;
    }
    return out;
}

/** Directions (x, y pairs) as the turned view draws them, into a reused buffer. */
function shownDirections(
    buffers: { directions: Float32Array },
    directions: Float32Array,
    view: MaybeTurnedView,
): Float32Array {
    if (buffers.directions.length !== directions.length)
        buffers.directions = new Float32Array(directions.length);
    const out = buffers.directions;
    for (let i = 0; i + 1 < directions.length; i += 2) {
        const d = shownDirection(view, directions[i]!, directions[i + 1]!);
        out[i] = d.x;
        out[i + 1] = d.y;
    }
    return out;
}

export default function LabelsLayer({
    marchers,
    dimming,
    look,
    labels,
    theme,
    atlas,
    style = DEFAULT_STYLE,
    holdAutoSize = false,
    drawnSize = null,
    icons = null,
    pictures = null,
    iconPlace = "beside",
    hovered = null,
    facing = null,
    figures = null,
    placed = null,
}: {
    marchers: FieldMarchers;
    /** Marchers whose labels are drawn dimmed (#201). */
    dimming: FieldDimming;
    /** Labels drawn lighter in weight off a keyframe (#324, #478); dimming wins. */
    look: FieldNotDefined;
    /** Each marcher's label text (its drill number, or the number only), by id. */
    labels: ReadonlyMap<number, string>;
    theme: FieldTheme;
    atlas: GlyphAtlas;
    /** The View tab's label form and Settings › Field's label size and position; exports keep the default. */
    style?: LabelStyle;
    /** Keeps Auto's size as it is (during playback or a scrub), so labels don't change size as marchers pass. */
    holdAutoSize?: boolean;
    /** The size the labels are drawn at, written each frame */
    drawnSize?: { current: number | null } | null;
    /**
     * An icon after some drill numbers at the beat drawn: what a performer holds (fork #992), for
     * whom the Equipment icons setting says. Read every frame; laid out again only when the icons
     * change.
     */
    icons?: LabelIcons | null;
    /** The show's flags' pictures, for the icons of performers holding one (`useFlagPictures`) */
    pictures?: PictureAtlas | null;
    /** Where the icons go: after the drill number, in place of the dot, or of the number */
    iconPlace?: EquipmentIconPlace;
    /**
     * The marcher the pointer rests on, read every frame, and when it changes: in place of the
     * number, an icon gives way to the number while its marcher is hovered or selected
     */
    hovered?: {
        get(): number | null;
        subscribe(changed: () => void): () => void;
    } | null;
    /**
     * Which way each performer faces at the beat drawn, while facing carets show (fork #1316): a
     * label moves to the other side of its dot when the caret points through it
     */
    facing?: FieldFacing | null;
    /**
     * The performer figures the field draws, while Figures is on (fork #1319): a label moves out
     * past its performer's figure (#1369)
     */
    figures?: LabelFigures | null;
    /**
     * Where each label is anchored as drawn (x, y per marcher, field units): the marcher's spot,
     * or moved off its facing caret. Read by the field test API; don't write it.
     */
    placed?: { current: Float64Array | null } | null;
}) {
    const invalidate = useThree((s) => s.invalidate);
    const draw = useFieldDraw();
    const text = useMemo(() => {
        const batch = new TextBatch(atlas);
        // Under the dots, over the pathways: every dot covers every label, so
        // a crowded neighbor's dot hides a number rather than a number hiding
        // a dot (#208)
        batch.mesh.renderOrder = 1.9;
        return batch;
    }, [atlas]);
    // The icons' atlas is drawn once, the first time a field has an icon to show
    const iconAtlas = useIconAtlas(icons !== null);
    const iconBatch = useMemo(() => {
        if (!iconAtlas) return null;
        const batch = new IconBatch(iconAtlas);
        batch.mesh.renderOrder = 1.9;
        return batch;
    }, [iconAtlas]);
    useEffect(() => {
        invalidate();
        return () => iconBatch?.dispose();
    }, [iconBatch, invalidate]);
    // The show's flags' pictures (fork #985): who holds which flag, in its own colors. They go on
    // the icons with the layout (in the frame), so a layout never reads the last set's places.
    useEffect(() => {
        invalidate();
    }, [pictures, invalidate]);
    const drawn = useRef({
        version: -1,
        idsVersion: -1,
        appearanceVersion: -1,
        dimVersion: -1,
        lookVersion: -1,
        labels,
        theme,
        style,
        size: labelSizeOf(style),
        /** Something Auto's size depends on changed while it was held */
        sizeStale: false,
        shown: new Uint8Array(0) as Uint8Array,
        iconKey: "",
        iconBatch: null as IconBatch | null,
        pictures: null as PictureAtlas | null,
        iconPlace,
        hoveredId: null as number | null,
        selectionVersion: -1,
        facing: null as FieldFacing | null,
        /** Labels were moved off facing carets: Show facing is on and labels or icons show */
        offCarets: false,
        /** The zoom and selection they were moved off at (carets change with both) */
        caretZoom: 0,
        caretSelection: -1,
        /** The figures' pictures the labels were moved past */
        figurePictures: null as FigurePictures | null,
        /** The beat they were moved past turned figures at */
        turnBeat: null as number | null,
        /** The quarter turns of the camera they were placed for (`fieldViewTurns.ts`) */
        turn: 0,
    });
    // The labels' widths, how far each caret starts in dot radii, and the anchors moved off the
    // carets, reused frame to frame
    const scratch = useRef({
        widths: new Float64Array(0),
        reach: new Float32Array(0),
        anchors: new Float64Array(0),
        clear: new Float64Array(0),
        /** Turned: the spots, and the anchors placed for them, as drawn */
        shownSpots: new Float64Array(0),
        fieldAnchors: new Float64Array(0),
        directions: new Float32Array(0),
    });

    useEffect(() => {
        invalidate();
        return () => text.dispose();
    }, [text, invalidate]);

    // New labels, a new theme or style lay the text out again on the next frame
    useEffect(
        () => invalidate(),
        [
            labels,
            theme,
            style,
            icons,
            iconPlace,
            facing,
            figures,
            // Let go of, Auto's size is worked out again
            holdAutoSize,
            invalidate,
        ],
    );
    useEffect(() => hovered?.subscribe(invalidate), [hovered, invalidate]);
    // The icons carry the label's offset themselves: one in place of a dot has none
    useEffect(() => {
        text.setOffset(
            style.beside ? LABEL_BESIDE : 0,
            style.beside ? 0 : -LABEL_LIFT,
        );
    }, [text, style.beside]);
    useEffect(() => look.subscribe(invalidate), [look, invalidate]);

    useFrame(() => {
        const view = draw.view.getState();
        const { zoom } = view;
        // With the camera turned (`aimFieldCamera`) the labels are placed round the spots as drawn,
        // then turned back onto the field, and read upright
        // While the field turns the angle moves every frame: the labels are placed again each one
        const turn = viewAngle(view);
        const turned = turn !== 0;
        text.upright = uprightAngle(view);
        if (iconBatch) iconBatch.upright = uprightAngle(view);
        // Labels scale with the field and fade out when they'd be too small to read
        // (`QUALITY_SETTINGS`: low-quality mode hides them sooner)
        const { labelFadeFrom, labelFadeTo } = draw.quality();
        const last = drawn.current;
        const iconsNow = icons?.at(marchers.drawnBeat) ?? null;
        const iconKey = iconsNow?.key ?? "";
        const { size, sizeStale } = labelSize(
            last.size,
            iconsNow?.icons,
            iconKey,
        );
        if (drawnSize) drawnSize.current = size;
        const opacity = Math.min(
            1,
            Math.max(
                0,
                (size * zoom - labelFadeFrom) / (labelFadeTo - labelFadeFrom),
            ),
        );
        text.opacity = opacity;
        // Hidden labels cost nothing to draw, which matters most in software GL
        text.mesh.visible = opacity > 0 && style.form !== "off";
        const onDots = iconPlace === "dot";
        if (iconBatch) {
            // In place of a dot it's drawn as the dot is: never faded, and as large when zoomed out
            iconBatch.opacity = onDots ? 1 : opacity;
            iconBatch.dotScale = dotSizes(zoom).scale;
            iconBatch.mesh.visible = iconKey !== "" && (onDots || opacity > 0);
        }
        const hoveredId = hovered?.get() ?? null;
        // In place of the number, who's hovered or selected decides which numbers show
        const byNumber = iconPlace === "label" && iconKey !== "";
        let shown = last.shown;
        if (
            marchers.appearanceVersion !== last.appearanceVersion ||
            marchers.idsVersion !== last.idsVersion ||
            theme !== last.theme
        ) {
            const now = labelsShown(marchers.stacks, theme);
            // Nobody not drawn has a label or an icon: off the field (a Visible cue, fork
            // #1245), an item before it's drawn. `hidden` changes bump the appearance version.
            const hidden = marchers.hidden;
            if (hidden.length === now.length)
                for (let i = 0; i < now.length; i++) if (hidden[i]) now[i] = 0;
            if (!sameBytes(now, shown)) shown = now;
        }
        const newLayout =
            iconKey !== last.iconKey ||
            iconBatch !== last.iconBatch ||
            pictures !== last.pictures ||
            iconPlace !== last.iconPlace ||
            (byNumber &&
                (hoveredId !== last.hoveredId ||
                    marchers.selectionVersion !== last.selectionVersion)) ||
            // The dots' colors
            (onDots && marchers.appearanceVersion !== last.appearanceVersion) ||
            marchers.idsVersion !== last.idsVersion ||
            turn !== last.turn ||
            labels !== last.labels ||
            theme !== last.theme ||
            shown !== last.shown ||
            style !== last.style ||
            size !== last.size ||
            // Dimming hides or recolors labels: laid out again
            dimming.version !== last.dimVersion ||
            // Facing carets on or off: the labels' widths are measured
            facing !== last.facing;
        // The keyframe look (and each frame of its ease on Stop) only
        // changes the weights
        const weightsChanged = look.version !== last.lookVersion;
        const weightOf = (id: number) => labelWeight(dimming, look, id);
        if (newLayout) {
            const color = rgba01(theme.defaultMarcher.label);
            const texts = marchers.ids.map((id, i) =>
                shown[i] &&
                dimming.labelShown(id) &&
                !(
                    byNumber &&
                    iconsNow?.icons.has(id) &&
                    !revealed(id, i, hoveredId)
                )
                    ? (labels.get(id) ?? "")
                    : "",
            );
            // How wide each label is, its icon included, for keeping it off its facing caret
            // (#1316); and how far the caret starts, past an icon in place of the dot
            if (facing) {
                const withLabel = onDots ? undefined : iconsNow?.icons;
                scratch.current.widths = Float64Array.from(
                    marchers.ids,
                    (id, i) => {
                        // Labels Off draws no numbers, only icons
                        const drawnText = style.form === "off" ? "" : texts[i];
                        // An icon is drawn after the number, or alone where the label would be
                        const iconWidth =
                            withLabel?.has(id) &&
                            shown[i] &&
                            dimming.labelShown(id)
                                ? drawnText
                                    ? ICON_WIDTH_EM
                                    : ICON_EM
                                : 0;
                        return (atlas.measure(drawnText) + iconWidth) * size;
                    },
                );
                const iconDots = onDots ? iconsNow?.icons : undefined;
                scratch.current.reach = Float32Array.from(marchers.ids, (id) =>
                    iconDots?.has(id) ? ICON_DOT_REACH : 1,
                );
            }
            text.setLabels(
                marchers.ids.map((id, i) => ({
                    text: texts[i],
                    size,
                    align: style.beside ? "left" : "center",
                    baseline: CENTER_BASELINE,
                    color: [
                        color[0],
                        color[1],
                        color[2],
                        color[3] * labelOpacity(dimming, id),
                    ],
                    weight: weightOf(id),
                })),
            );
            iconBatch?.setPictures(pictures);
            iconBatch?.setIcons(
                iconsOf(iconsNow?.icons, shown, size, color, hoveredId),
            );
        } else if (weightsChanged) {
            text.setWeights((i) => weightOf(marchers.ids[i]!));
        }
        // Labels move off facing carets only while something is drawn there: the labels, or icons
        // with them
        const figurePictures = figures?.at(marchers.drawnBeat) ?? null;
        const offCarets =
            facing !== null &&
            opacity > 0 &&
            (style.form !== "off" || (iconKey !== "" && !onDots));
        if (
            newLayout ||
            marchers.version !== last.version ||
            offCarets !== last.offCarets ||
            // The carets' sizes change with zoom, and a selected marcher's starts past its ring
            (offCarets &&
                (zoom !== last.caretZoom ||
                    marchers.selectionVersion !== last.caretSelection)) ||
            figurePictures !== last.figurePictures ||
            // Turning figures (#1371) reach further or less as they turn
            (figurePictures !== null &&
                figures?.turns !== undefined &&
                marchers.drawnBeat !== last.turnBeat)
        ) {
            const spots = turned
                ? movedInto(
                      scratch.current,
                      "shownSpots",
                      marchers.positions,
                      view,
                      shownPoint,
                  )
                : marchers.positions;
            const offCaret = offCarets
                ? anchorsOffCarets(caretSizes(zoom), size, spots, view)
                : spots;
            const shownAnchors = figurePictures
                ? clearOfFigures(offCaret, figurePictures, size, spots, view)
                : offCaret;
            const anchors = turned
                ? movedInto(
                      scratch.current,
                      "fieldAnchors",
                      shownAnchors,
                      view,
                      fieldPointAt,
                  )
                : shownAnchors;
            text.setAnchors(anchors);
            // In place of a dot an icon stays on the spot
            iconBatch?.setAnchors(onDots ? marchers.positions : anchors);
            if (placed) placed.current = anchors;
        }
        drawn.current = {
            version: marchers.version,
            idsVersion: marchers.idsVersion,
            appearanceVersion: marchers.appearanceVersion,
            dimVersion: dimming.version,
            lookVersion: look.version,
            labels,
            theme,
            style,
            size,
            sizeStale,
            shown,
            iconKey,
            iconBatch,
            pictures,
            iconPlace,
            hoveredId,
            selectionVersion: marchers.selectionVersion,
            facing,
            offCarets,
            caretZoom: zoom,
            caretSelection: marchers.selectionVersion,
            figurePictures,
            turnBeat: marchers.drawnBeat,
            turn,
        };
    });

    /** Each label's anchor moved out past its performer's figure (#1369), on the side it sits. */
    function clearOfFigures(
        anchors: Float64Array,
        pictures: FigurePictures,
        size: number,
        spots: Float64Array,
        view: MaybeTurnedView,
    ): Float64Array {
        const buffers = scratch.current;
        const beat = marchers.drawnBeat;
        const n = marchers.positions.length;
        if (buffers.clear.length !== n) buffers.clear = new Float64Array(n);
        const turns =
            beat === null
                ? null
                : (figures?.turns?.(marchers.ids, beat) ?? null);
        return anchorsClearOfFigures({
            ids: marchers.ids,
            positions: spots,
            anchors,
            pictures,
            label: {
                beside: style.beside,
                offset: style.beside ? LABEL_BESIDE : LABEL_LIFT,
                inkAbove: CENTER_CAP_TOP * size,
                inkBelow: CENTER_BASELINE * size,
            },
            turns:
                viewAngle(view) !== 0 && turns
                    ? shownDirections(buffers, turns, view)
                    : turns,
            skip: marchers.isItem,
            out: buffers.clear,
        });
    }

    /** Each label's anchor: its marcher's spot, moved off its facing caret (#1316). */
    function anchorsOffCarets(
        caret: CaretSizes,
        size: number,
        spots: Float64Array,
        view: MaybeTurnedView,
    ): Float64Array {
        const beat = marchers.drawnBeat;
        if (!facing || beat === null) return spots;
        const n = marchers.positions.length;
        const buffers = scratch.current;
        if (buffers.anchors.length !== n) buffers.anchors = new Float64Array(n);
        const directions = facing.directions(marchers.ids, beat);
        return anchorsClearOfCarets({
            positions: spots,
            directions:
                viewAngle(view) !== 0
                    ? shownDirections(buffers, directions, view)
                    : directions,
            widths: buffers.widths,
            reach: buffers.reach,
            selected: marchers.selected,
            label: {
                beside: style.beside,
                offset: style.beside ? LABEL_BESIDE : LABEL_LIFT,
                height: size,
            },
            caret,
            out: buffers.anchors,
        });
    }

    /** Whether a marcher's drill number shows in place of its icon: hovered or selected. */
    function revealed(id: number, i: number, hoveredId: number | null) {
        return hoveredId === id || marchers.selected[i] === 1;
    }

    /**
     * Each marcher's icon, where `iconPlace` says. After the drill number (or where the label would
     * be when it's off or empty) and in place of the number, it's drawn like the label: its size,
     * color and dimming. In place of the dot it's centered on the marcher's spot in the dot's
     * color, about the dot's size.
     */
    function iconsOf(
        byId: ReadonlyMap<number, EquipmentIconKey> | undefined,
        shown: Uint8Array,
        size: number,
        color: readonly number[],
        hoveredId: number | null,
    ): FieldIcon[] {
        if (!byId || byId.size === 0) return [];
        if (iconPlace === "dot") return iconsOnDots(byId);
        const out: FieldIcon[] = [];
        const iconSize = ICON_EM * size;
        // The label's offset from the dot, and the middle of its capitals and digits
        const ox = style.beside ? LABEL_BESIDE : 0;
        const y =
            (style.beside ? 0 : -LABEL_LIFT) +
            ((CENTER_BASELINE - CENTER_CAP_TOP) / 2) * size;
        marchers.ids.forEach((id, i) => {
            const icon = byId.get(id);
            if (!icon || !shown[i] || !dimming.labelShown(id)) return;
            const numberShows =
                iconPlace === "beside" || revealed(id, i, hoveredId);
            const text =
                style.form === "off" || !numberShows
                    ? ""
                    : (labels.get(id) ?? "");
            const width = atlas.measure(text) * size;
            const after = text ? ICON_GAP_EM * size + iconSize / 2 : 0;
            out.push({
                icon,
                owner: i,
                x:
                    ox +
                    (style.beside
                        ? width + (text ? after : iconSize / 2)
                        : width / 2 + after),
                y,
                size: iconSize,
                color: [
                    color[0],
                    color[1],
                    color[2],
                    color[3] * labelOpacity(dimming, id),
                ],
            });
        });
        return out;
    }

    /** Icons in place of the dots, in each dot's color, faded as a dimmed dot is. */
    function iconsOnDots(
        byId: ReadonlyMap<number, EquipmentIconKey>,
    ): FieldIcon[] {
        const n = marchers.ids.length;
        const fill = new Float32Array(n * 4);
        writeMarcherLooks(marchers.stacks, theme, {
            fill,
            outline: new Float32Array(n * 4),
            shape: new Float32Array(n),
        });
        const out: FieldIcon[] = [];
        marchers.ids.forEach((id, i) => {
            const icon = byId.get(id);
            const alpha = fill[i * 4 + 3];
            if (!icon || marchers.isItem[i] || alpha === 0) return;
            out.push({
                icon,
                owner: i,
                x: 0,
                y: 0,
                size: DOT_ICON,
                scaled: true,
                color: [
                    fill[i * 4],
                    fill[i * 4 + 1],
                    fill[i * 4 + 2],
                    alpha * dimming.opacityOf(id),
                ],
            });
        });
        return out;
    }

    /**
     * The size labels are drawn at: the style's, or Auto's for where the
     * marchers stand, worked out again when they move, or once it's let go of if it's held.
     */
    function labelSize(
        before: number,
        withIcons: ReadonlyMap<number, unknown> | undefined,
        iconKey: string,
    ): { size: number; sizeStale: boolean } {
        if (style.form !== "auto")
            return { size: labelSizeOf(style), sizeStale: false };
        const last = drawn.current;
        const stale =
            last.sizeStale ||
            marchers.version !== last.version ||
            marchers.idsVersion !== last.idsVersion ||
            labels !== last.labels ||
            style !== last.style ||
            iconKey !== last.iconKey ||
            iconPlace !== last.iconPlace;
        if (!stale || (holdAutoSize && style === last.style))
            return { size: before, sizeStale: stale };
        // Only after the number does an icon make a label wider
        const size = autoLabelSizeOf(
            style,
            marchers,
            labels,
            atlas,
            iconPlace === "beside" ? withIcons : undefined,
        );
        return { size, sizeStale: false };
    }

    return (
        <>
            <primitive object={text.mesh} />
            {iconBatch && <primitive object={iconBatch.mesh} />}
        </>
    );
}

const sameBytes = (a: Uint8Array, b: Uint8Array) =>
    a.length === b.length && a.every((value, i) => value === b[i]);
