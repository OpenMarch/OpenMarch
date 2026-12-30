import tolgee from "@/global/singletons/Tolgee";
import {
    memo,
    useCallback,
    useMemo,
    useRef,
    useSyncExternalStore,
    type CSSProperties,
} from "react";
import {
    belowLayers,
    useFieldLayerRects,
    type FieldLayerKind,
    type Rect,
} from "@/components/canvas/fieldLayers";
import { useIsTouchMode } from "@/stores/InputModeStore";
import { GlyphText } from "@/shapes/editor/GlyphText";
import { useTranslate } from "@tolgee/react";
import { rgbaToString, type FieldTheme } from "@openmarch/core";
import type {
    FieldEditor,
    FieldModeDrawing,
    SelectionPivot as SelectionPivotDrawing,
} from "@/field/editor/fieldEditor";
import type { AreaShape } from "@/field/editor/areaGestures";
import { HANDLE_SIZE, type HandleId } from "@/field/editor/groupTransform";
import type { FieldRect } from "@/field/editor/selectionArea";
import type { PropToolShape } from "@/field/editor/propTool";
import type { FieldMarchers } from "./fieldMarchers";
import type { FieldItems } from "./fieldItems";
import {
    fieldSvgTransform,
    fieldToElement,
    useFieldViewStore,
} from "./fieldView";
import { ScissorsIcon } from "@phosphor-icons/react";
import {
    SCISSORS_RADIUS_PX,
    SCISSORS_RING_PX,
    useSplitPreviewStore,
} from "@/shapes/placed/splitPreview";
import {
    drawnSelectionBox,
    selectionHandles,
    type DrawnSelectionBox,
} from "./selectionFrame";
import { dotSizes, ringReach, SELECTION_COLOR } from "./selectionRing";
import MarkerSvg from "./MarkerSvg";
import {
    markerShapeOf,
    ringShapeOf,
    spotShapeOf,
    type MarkerShape,
} from "../markerShape";
import { marcherShapes } from "./useMarcherShapes";
import { DOT_RADIUS } from "@/field/editor/hitTest";
import { resolveMarcherLook } from "@/entity-components/appearance";
import { GUIDE_INK, GUIDE_INK_TEXT } from "./guideInk";
import { shapeAlone, useMarchersHidden } from "@/shapes/field/marchersHidden";
import { useShapeGuidesStore } from "@/shapes/field/shapeGuides";
import {
    GROUP_LABEL_HEIGHT,
    GROUP_LABEL_PX,
    groupLabelWidth,
    placeGroupLabels,
} from "@/shapes/field/groupDrawing";
import { PivotHint } from "./PivotHint";
import {
    AgentHighlightBadge,
    AgentHighlightRings,
} from "./AgentHighlightOverlay";
import HeldRolesChip, { HeldRolesChipBelowTip } from "./HeldRolesChip";
import { useFieldUnderlayStore } from "@/field/editor/fieldUnderlayStore";
import { useSelectionCoverStore } from "@/field/editor/selectionCoverStore";
import { useItemHandlesStore } from "@/items/itemHandlesStore";
import { prefersReducedMotion } from "@/components/timeline/reducedMotion";
import ClearOfFinger from "./ClearOfFinger";
import { spotlightOpacity } from "@/field/fieldSpotlight";
import { useFieldSpotlight } from "@/field/useFieldSpotlight";

/** The selection border width, in CSS px. */
const BOX_WIDTH = 2;
/**
 * The selection box standing clear of an order lane (pathways step 4j): a 1 CSS px hairline, 8 px
 * corner squares and a smaller rotate knob. Presses still take a handle anywhere in its
 * {@link HANDLE_SIZE} square.
 */
const CLEAR_BOX_WIDTH = 1;
const CLEAR_HANDLE_SIZE = 8;
const CLEAR_ROTATE_RADIUS = 4.5;
/** The middle handles, drawn on a box clear of a lane only while pointed at */
const MIDDLE_HANDLES: ReadonlySet<HandleId> = new Set(["n", "e", "s", "w"]);
/** The marquee border width, in CSS px. */
const MARQUEE_WIDTH = 2;
/** The lasso stroke: 2 CSS px, dashed 5 on, 5 off. */
const LASSO_WIDTH = 2;
const LASSO_DASH = "5 5";
/**
 * A marquee or lasso that subtracts (Alt at the press) is told apart by its line: the marquee's
 * border dashed as a lasso's is, with a fainter fill, and the lasso dotted.
 */
const SUBTRACT_LASSO_DASH = "2 4";
/**
 * A mode's look (the shape tool, a selected placed box): the outline 1 CSS px
 * wide, dashed 6 on, 4 off; spots of radius 4 field units, 1.5 wide; walks 1
 * field unit wide; handles 9 CSS px squares with a 1.5 px rim. As on Fabric.
 */
const SHAPE_OUTLINE_WIDTH = 1;
const SHAPE_OUTLINE_DASH = "6 4";
/** A spot a paste leaves empty (#961): dashes in field units round a marcher-sized ring */
const EMPTY_SPOT_DASH = "2 1.5";
/** How far an angle line runs from its circle's center, in field units: past any field */
const GUIDE_REACH = 100_000;
const SPOT_RADIUS = 4;
const SPOT_WIDTH = 1.5;
const WALK_WIDTH = 1;
/** A shape's walks, the faint line from each marcher to its spot, in the shape's color this strong */
const WALK_ALPHA = 0.4;
const SHAPE_HANDLE_SIZE = 9;
/** A handle that adds a point (a line's midpoint, #524): a small ring, over the center dot */
const ADD_HANDLE_RADIUS = 3;
/** An end of a selected point's tangent bar (#557): a round knob on a thin line from the point */
const BAR_HANDLE_RADIUS = 4;
const BAR_LINE_WIDTH = 1;
const SHAPE_HANDLE_WIDTH = 1.5;

/**
 * A Line's interval groups while the editor's group menu is open (#526 follow-up): a ring round
 * each spot in its group's color, in field units like the spot; faint with no group pointed at,
 * then the group pointed at drawn thick with a soft fill and the others nearly gone. Its gaps'
 * labels are small pills in CSS px.
 */
const GROUP_RING_RADIUS = SPOT_RADIUS + 2.5;
/** A seam's label: the rule between two groups, in a neutral ink */
const GROUP_SEAM_INK = "#4b5563";
const GROUP_RING_LOOK = {
    faint: { width: 1.25, opacity: 0.6, fill: 0 },
    lit: { width: 2, opacity: 1, fill: 0.3 },
    dim: { width: 1, opacity: 0.2, fill: 0 },
} as const;

/** The prop tool's line while drawing, in CSS px. */
const PROP_PREVIEW_WIDTH = 2;

/** The rotate handle's connecting line, in CSS px. */
const ROTATE_LINE_WIDTH = 1;
/**
 * A shape's rotate knob, center dot and pivot, in CSS px (08-shape-system-ux.md). The knob and
 * the dot sit a couple of handles apart, so they differ in fill as well as color: the knob is
 * the pivot's yellow ringed in ink with a white pip, as every turn control on the field is
 * drawn (the plain selection box's too); the dot is white ringed in ink, off the shape's color
 * so it never reads as one more spot. The knob's stem is solid on a white casing, so it holds
 * on a dark field and at the calm fade
 */
const KNOB_RADIUS = 5;
const KNOB_RING = 2;
const KNOB_PIP = 1.5;
const CLEAR_KNOB_PIP = 1.25;
const KNOB_STEM_WIDTH = 1.5;
const KNOB_STEM_CASING = 3.5;
const SELECTION_STEM_CASING = 3;
const CENTER_DOT_RADIUS = 6;
const CENTER_DOT_EDGE = 2.25;
/** The ink the knob and dot are ringed in: near black, so it holds on white and on dark */
const CONTROL_INK = "#111827";
const PIVOT_RADIUS = 4;
const PIVOT_COLOR = "#facc15";
/** The pivot's crosshair once it's out of the center (#350): its arms and ring, in CSS px */
const PIVOT_MARK_ARM = 9;
const PIVOT_MARK_RING = 5;
/**
 * The guide along a field line a shape's edge is on (#425, #427): a solid line across the whole
 * canvas at any zoom, named at the canvas edge, over a dark edge that carries it on turf and
 * images; the shape's side on it 2½ times the outline, so a snap is plain to see. In the guide
 * ink (`guideInk.ts`).
 */
const GUIDE_WIDTH = 1.5;
const GUIDE_CASING = "rgba(0, 0, 0, 0.35)";
const GUIDE_CASING_WIDTH = GUIDE_WIDTH + 2;
const GUIDE_EDGE_WIDTH = 2.5 * SHAPE_OUTLINE_WIDTH;
/** A corner or center on a guide with no side along it (#446): a ring in CSS px, as the pivot's */
const GUIDE_MARK_RADIUS = 6;
const GUIDE_MARK_WIDTH = GUIDE_EDGE_WIDTH;
/**
 * A mirrored paste's mirror point (Paste mirrored): pink, apart from the pivot's yellow and the
 * guides' orange. The lines it mirrors across are dashed at full strength; the others faint.
 */
const MIRROR_COLOR = "#db2777";
const MIRROR_TEXT = "white";
const MIRROR_POINT_RADIUS = 7;
const MIRROR_LINE_WIDTH = 1.5;
/** A guide's name tag at the canvas edge, in CSS px */
const GUIDE_LABEL_PX = 12;
const GUIDE_LABEL_HEIGHT = 20;
const GUIDE_LABEL_INSET = 6;
/** How strong an open shape's controls are while the pointer is away from it (#403) */
const CALM_CONTROLS_OPACITY = 0.25;
/** Spot labels and the pointer tip, in CSS px. */
const SPOT_LABEL_PX = 10;
const TIP_PX = 12;
const TIP_OFFSET_PX = 14;
/** Room for a readout's pill in the overlay's SVG; it lays itself out inside, from the top left */
const TIP_BOX = { width: 360, height: 32 };

/**
 * The SVG overlay over the field (ADR 0005 D-2): what the editor draws on top
 * of the WebGL field in screen space. The selection box around a selection of
 * two or more marchers (#193) with its scale and rotate handles (#198), the
 * marquee and lasso while one is drawn (#195), and what a mode draws: the
 * shape tool's box, or a selected placed box's (#204).
 *
 * It reads the camera from the view store, as the WebGL camera does, and
 * re-renders only when what it draws changes: with no box, playback doesn't
 * render it. During a marquee, lasso or handle drag it re-renders on every
 * pointer move; nothing else in the app does. It takes no pointer events: the
 * field under it does, and the editor hit-tests the handles as it does the
 * marchers.
 */
export default function FieldOverlay({
    marchers,
    items,
    editor,
    theme,
}: {
    marchers: FieldMarchers;
    items: FieldItems;
    editor: FieldEditor;
    theme: FieldTheme;
}) {
    const subscribeEditor = useCallback(
        (listener: () => void) => editor.subscribe(listener),
        [editor],
    );
    // The box as a string, so an unchanged box is an unchanged snapshot
    const box = useSyncExternalStore(
        useCallback(
            (listener: () => void) => {
                const off = [
                    marchers.subscribe(listener),
                    items.subscribe(listener),
                    subscribeEditor(listener),
                    useSelectionCoverStore.subscribe(listener),
                    useItemHandlesStore.subscribe(listener),
                ];
                return () => off.forEach((unsubscribe) => unsubscribe());
            },
            [marchers, items, subscribeEditor],
        ),
        () => JSON.stringify(drawnSelectionBox(marchers, editor, items)),
    );
    const area = useSyncExternalStore(subscribeEditor, () =>
        editor.areaShape(),
    );
    const hoveredHandle = useSyncExternalStore(subscribeEditor, () =>
        editor.hoveredHandle(),
    );
    // As a string, as the box is: it moves with the marchers
    const pivot = useSyncExternalStore(
        useCallback(
            (listener: () => void) => {
                const off = [
                    marchers.subscribe(listener),
                    subscribeEditor(listener),
                ];
                return () => off.forEach((unsubscribe) => unsubscribe());
            },
            [marchers, subscribeEditor],
        ),
        () => JSON.stringify(editor.selectionPivot()),
    );
    const drawn = useSyncExternalStore(subscribeEditor, () =>
        editor.modeDrawing(),
    );
    // Held or latched H shows the shape on its own (#558)
    const hideMarchers = useMarchersHidden();
    const modeDrawing = useMemo(
        () => (drawn && hideMarchers ? shapeAlone(drawn) : drawn),
        [drawn, hideMarchers],
    );
    const propTool = useSyncExternalStore(subscribeEditor, () =>
        editor.propToolShape(),
    );
    // A selected box's members' closed group path, under the box (pathways)
    const under = useFieldUnderlayStore((s) => s.drawing);
    const pathUnder = useMemo(
        () => (under && hideMarchers ? shapeAlone(under) : under),
        [under, hideMarchers],
    );
    // Group paths Paths All draws as objects at the playhead (pathways step 3a)
    const objects = useFieldUnderlayStore((s) => s.objects);
    const pathObjects = useMemo(
        () => (hideMarchers ? objects.map((d) => shapeAlone(d)) : objects),
        [objects, hideMarchers],
    );
    // Other groups' paths step back while who goes where is picked by hand (`fieldSpotlight.ts`).
    // The shape's own drawing, and its marchers' group path under it, stay as they are
    const stepBack = spotlightOpacity(useFieldSpotlight());
    // A finger's drag puts its readouts above the finger, where they aren't covered
    const touch = useSyncExternalStore(
        subscribeEditor,
        () => editor.pressKind() === "touch",
    );

    return (
        <>
            <HeldRolesChip
                belowTip={
                    modeDrawing?.tip !== undefined || areaHasPreview(area)
                }
                touch={touch}
            />
            <PivotHint pivot={JSON.parse(pivot)} />
            <svg
                className="pointer-events-none absolute inset-0 h-full w-full"
                data-testid="fieldOverlay"
            >
                <SelectionBox
                    frame={JSON.parse(box) as DrawnSelectionBox | null}
                    hovered={hoveredHandle}
                />
                <SelectionPivot pivot={JSON.parse(pivot)} />
                {area?.kind === "marquee" && (
                    <Marquee
                        rect={area.rect}
                        subtract={area.subtract}
                        theme={theme}
                    />
                )}
                {area?.kind === "lasso" && <Lasso lasso={area} theme={theme} />}
                <g opacity={stepBack} data-testid="fieldPathObjects">
                    {pathObjects.map((drawing, i) => (
                        <ModeDrawing
                            key={i}
                            drawing={drawing}
                            theme={theme}
                            marchers={marchers}
                            testId="fieldPathObject"
                        />
                    ))}
                </g>
                {pathUnder && pathUnder !== modeDrawing && (
                    <ModeDrawing
                        drawing={pathUnder}
                        theme={theme}
                        marchers={marchers}
                        testId="fieldPathUnderBox"
                    />
                )}
                {area && (
                    <AreaPreviewMarks
                        area={area}
                        theme={theme}
                        touch={touch}
                        isItem={(id) => items.isItem(id)}
                    />
                )}
                {modeDrawing && (
                    <ModeDrawing
                        drawing={modeDrawing}
                        theme={theme}
                        marchers={marchers}
                    />
                )}
                {propTool && <PropToolPreview tool={propTool} theme={theme} />}
                <AgentHighlightRings marchers={marchers} items={items} />
                <SplitMark />
            </svg>
            <AgentHighlightBadge marchers={marchers} items={items} />
            {modeDrawing?.tip && (
                <ModeTip tip={modeDrawing.tip} touch={touch} />
            )}
        </>
    );
}

/**
 * The box around a multi-selection, clear of the selection rings, with its
 * handles (#198): squares on the corners and middles, and the rotate handle
 * above the top middle, joined to it by a line. Turned with the marchers
 * while a rotation is dragged.
 *
 * Standing clear of an order lane (`covers`, pathways step 4j) it's a hairline
 * with small corner squares and the rotate handle; a middle handle shows only
 * while it's pointed at (`hovered`), and takes presses either way.
 */
function SelectionBox({
    frame,
    hovered,
}: {
    frame: DrawnSelectionBox | null;
    hovered: HandleId | null;
}) {
    const view = useFieldViewStore();
    if (!frame) return null;
    const clear = !!frame.covers;
    const screen = Object.fromEntries(
        Object.entries(selectionHandles(frame, view.zoom)).map(([id, at]) => [
            id,
            fieldToElement(view, at.x, at.y),
        ]),
    ) as Record<HandleId, { x: number; y: number }>;
    const corners = [screen.nw, screen.ne, screen.se, screen.sw]
        .map(({ x, y }) => `${x},${y}`)
        .join(" ");
    const size = clear ? CLEAR_HANDLE_SIZE : HANDLE_SIZE;
    const half = size / 2;
    const shown = (Object.keys(screen) as HandleId[]).filter(
        (id) => !clear || !MIDDLE_HANDLES.has(id) || id === hovered,
    );
    return (
        <g data-testid="fieldSelectionBox" data-clear={clear || undefined}>
            <polygon
                points={corners}
                fill="none"
                stroke={SELECTION_COLOR}
                strokeWidth={clear ? CLEAR_BOX_WIDTH : BOX_WIDTH}
            />
            <line
                x1={screen.n.x}
                y1={screen.n.y}
                x2={screen.rot.x}
                y2={screen.rot.y}
                stroke="white"
                strokeWidth={SELECTION_STEM_CASING}
            />
            <line
                x1={screen.n.x}
                y1={screen.n.y}
                x2={screen.rot.x}
                y2={screen.rot.y}
                stroke={SELECTION_COLOR}
                strokeWidth={KNOB_STEM_WIDTH}
            />
            {shown.map((id) =>
                id === "rot" ? (
                    <g key={id}>
                        <circle
                            cx={screen.rot.x}
                            cy={screen.rot.y}
                            r={clear ? CLEAR_ROTATE_RADIUS : half}
                            fill={PIVOT_COLOR}
                            stroke={CONTROL_INK}
                            strokeWidth={KNOB_RING}
                        />
                        <circle
                            cx={screen.rot.x}
                            cy={screen.rot.y}
                            r={clear ? CLEAR_KNOB_PIP : KNOB_PIP}
                            fill="white"
                        />
                    </g>
                ) : (
                    <rect
                        key={id}
                        x={-half}
                        y={-half}
                        width={size}
                        height={size}
                        transform={`translate(${screen[id].x} ${screen[id].y}) rotate(${frame.angle})`}
                        fill="white"
                        stroke={SELECTION_COLOR}
                        strokeWidth={1}
                    />
                ),
            )}
        </g>
    );
}

/**
 * A pivot's crosshair, at `at` in element px: yellow arms and ring on a dark edge, so it reads on
 * grass and on white. A shape's once it's out of the center (#350), and a plain selection's.
 */
function PivotCrosshair({
    at: p,
    style,
    opacity,
    halo = false,
    armed,
    testId,
}: {
    at: { x: number; y: number };
    style?: CSSProperties;
    opacity?: number;
    /**
     * A little larger on a soft halo, at full strength: where a pivot menu's cell pointed at would
     * put it (#437), or with $mod held over it so a drag pulls it out
     */
    halo?: boolean;
    /** Whether $mod is held over it, for tests; `halo` draws it */
    armed?: boolean;
    testId: string;
}) {
    const grow = halo ? 1.3 : 1;
    const r = PIVOT_MARK_ARM * grow;
    const ring = PIVOT_MARK_RING * grow;
    const edge = halo ? 4 : 3.5;
    const ink = halo ? 2 : 1.5;
    const cross = `M ${p.x - r} ${p.y} H ${p.x + r} M ${p.x} ${p.y - r} V ${p.y + r}`;
    return (
        <g
            data-testid={testId}
            data-armed={armed}
            style={style}
            opacity={opacity}
            pointerEvents="none"
        >
            {halo && (
                <circle
                    cx={p.x}
                    cy={p.y}
                    r={r + 4}
                    fill={PIVOT_COLOR}
                    fillOpacity={0.25}
                />
            )}
            <path d={cross} stroke="black" strokeWidth={edge} />
            <circle
                cx={p.x}
                cy={p.y}
                r={ring}
                fill="none"
                stroke="black"
                strokeWidth={edge}
            />
            <path d={cross} stroke={PIVOT_COLOR} strokeWidth={ink} />
            <circle
                cx={p.x}
                cy={p.y}
                r={ring}
                fill="none"
                stroke={PIVOT_COLOR}
                strokeWidth={ink}
            />
        </g>
    );
}

/** A plain selection's pivot on the center: a small faint dot, in CSS px */
const CENTER_PIVOT_RADIUS = 2.5;
const CENTER_PIVOT_OPACITY = 0.7;
/** The dot with $mod held over it, so a drag pulls it out: larger, full strength, on a halo */
const ARMED_PIVOT_RADIUS = 4;

/**
 * A plain selection's pivot (`selectionPivot.ts`), what the rotate knob and the inspector's
 * rotation turn the selection around. On the center, its default, a small faint dot that takes no
 * plain press (the marcher or the box under it does); out of it, the crosshair, which drags once
 * it's set for this selection, and only with $mod where a new selection started it (#1314). A pivot
 * grid cell pointed at shows where it would go.
 */
export function SelectionPivot({
    pivot,
}: {
    pivot: SelectionPivotDrawing | null;
}) {
    const view = useFieldViewStore();
    if (!pivot) return null;
    const p = fieldToElement(view, pivot.at.x, pivot.at.y);
    const armed = pivot.hover === "armed";
    return (
        <>
            {pivot.own ? (
                <PivotCrosshair
                    at={p}
                    halo={armed}
                    armed={armed}
                    testId="fieldSelectionPivot"
                />
            ) : (
                <g data-testid="fieldSelectionPivot" data-armed={armed}>
                    {armed && (
                        <circle
                            cx={p.x}
                            cy={p.y}
                            r={ARMED_PIVOT_RADIUS + 4}
                            fill={PIVOT_COLOR}
                            fillOpacity={0.25}
                        />
                    )}
                    <circle
                        cx={p.x}
                        cy={p.y}
                        r={armed ? ARMED_PIVOT_RADIUS : CENTER_PIVOT_RADIUS}
                        fill={PIVOT_COLOR}
                        stroke="black"
                        strokeWidth={1}
                        opacity={armed ? 1 : CENTER_PIVOT_OPACITY}
                    />
                </g>
            )}
            {pivot.preview && (
                <PivotCrosshair
                    at={fieldToElement(view, pivot.preview.x, pivot.preview.y)}
                    halo
                    testId="fieldSelectionPivotPreview"
                />
            )}
        </>
    );
}

/**
 * The prop tool's Outline as it's drawn (C2.1): the theme's line color,
 * filled at 30% when it's a closed shape.
 */
function PropToolPreview({
    tool,
    theme,
}: {
    tool: PropToolShape;
    theme: FieldTheme;
}) {
    const view = useFieldViewStore();
    const { preview } = tool;
    if (!preview) return null;
    const points = preview.points
        .map((point) => {
            const at = fieldToElement(view, point.x, point.y);
            return `${at.x},${at.y}`;
        })
        .join(" ");
    const stroke = rgbaToString(theme.primaryStroke);
    return preview.closed ? (
        <polygon
            data-testid="fieldPropTool"
            points={points}
            fill={rgbaToString({ ...theme.primaryStroke, a: 0.3 })}
            stroke={stroke}
            strokeWidth={PROP_PREVIEW_WIDTH}
        />
    ) : (
        <polyline
            data-testid="fieldPropTool"
            points={points}
            fill="none"
            stroke={stroke}
            strokeWidth={PROP_PREVIEW_WIDTH}
        />
    );
}

/** The marquee: the theme's shape color, filled at 20%; dashed and filled at 8% when it subtracts. */
function Marquee({
    rect,
    subtract,
    theme,
}: {
    rect: FieldRect;
    subtract: boolean;
    theme: FieldTheme;
}) {
    const view = useFieldViewStore();
    // Turned (the performers' view), the field's top-left corner is drawn bottom-right
    const a = fieldToElement(view, rect.left, rect.top);
    const b = fieldToElement(view, rect.right, rect.bottom);
    return (
        <rect
            data-testid="fieldMarquee"
            data-subtract={subtract}
            x={Math.min(a.x, b.x)}
            y={Math.min(a.y, b.y)}
            width={Math.abs(b.x - a.x)}
            height={Math.abs(b.y - a.y)}
            fill={rgbaToString({ ...theme.shape, a: subtract ? 0.08 : 0.2 })}
            stroke={rgbaToString(theme.shape)}
            strokeWidth={MARQUEE_WIDTH}
            strokeDasharray={subtract ? LASSO_DASH : undefined}
        />
    );
}

/**
 * The lasso's line, dashed (dotted when it subtracts): the theme's stroke
 * color, and its next-path green while releasing would close it.
 */
function Lasso({
    lasso,
    theme,
}: {
    lasso: AreaShape & { kind: "lasso" };
    theme: FieldTheme;
}) {
    const view = useFieldViewStore();
    const points = lasso.points
        .map((point) => {
            const at = fieldToElement(view, point.x, point.y);
            return `${at.x},${at.y}`;
        })
        .join(" ");
    return (
        <polyline
            data-testid="fieldLasso"
            data-closes={lasso.closes}
            data-subtract={lasso.subtract}
            points={points}
            fill="none"
            stroke={rgbaToString(
                lasso.closes ? theme.nextPath : theme.primaryStroke,
            )}
            strokeWidth={LASSO_WIDTH}
            strokeDasharray={lasso.subtract ? SUBTRACT_LASSO_DASH : LASSO_DASH}
        />
    );
}

/**
 * What a mode draws (#204): the shape's outline, dashed, the spots its
 * marchers will stand on, a faint line from each marcher to its spot, and its
 * handles, in the theme's shape color.
 */
/**
 * A group path's lanes (pathways step 15): thin and very faint, so the reference line, the one
 * being edited, stands out (owner, 2026-11-05: too much noise at 0.45)
 */
const LANE_ALPHA = 0.18;
const LANE_WIDTH = 1;
/** A lane the pointer is on (pathways step 3b): stands out from the faint ones, less than a picked one */
const LANE_HIGHLIGHT_ALPHA = 0.5;
const LANE_HIGHLIGHT_WIDTH = 1.5;
/** A drawn path's line (pathways), solid and heavier than a shape's outline: drawn or open, shown */
const PATH_LINE_WIDTH = {
    edited: 2.5,
    shown: 1.75,
    quiet: 1.75,
    selected: 2.5,
    context: 1.25,
} as const;
/**
 * A line that isn't being edited, in the faint path color (pathways interaction round 3): the
 * selected marchers' lines while quiet, and the members' lanes round the group path being edited.
 * The walks' color, at a shown path's weight, so only the line being edited reads deep; the
 * lanes' fainter one lost a single selected marcher's line on the field.
 */
const QUIET_LINE_ALPHA = WALK_ALPHA;
/** How far the group path's line goes to grey behind the lane being worked on (0 to 1), and its alpha */
const PATH_CONTEXT_GREY = 0.75;
const PATH_CONTEXT_ALPHA = 0.7;
/** `color` taken toward its own grey, so the muted line suits any field theme */
function contextLineColor(color: FieldTheme["shape"]): string {
    const grey = 0.3 * color.r + 0.59 * color.g + 0.11 * color.b;
    const toGrey = (c: number) =>
        Math.round(c + (grey - c) * PATH_CONTEXT_GREY);
    return rgbaToString({
        r: toGrey(color.r),
        g: toGrey(color.g),
        b: toGrey(color.b),
        a: PATH_CONTEXT_ALPHA,
    });
}
/** A selected path's halo under its line (pathways step 3a), as a selected object's outline reads */
const PATH_HALO_WIDTH = 7;
const PATH_HALO_ALPHA = 0.3;
/**
 * Rings round a group's members (blue) and selected marchers off it (orange), pathways step 15, in
 * each marcher's shape (`ringShapeOf`)
 */
const GROUP_RING = "rgb(59, 130, 246)";
const OWN_RING = "rgb(249, 115, 22)";
/** Record mode's armed marchers: the record button's red */
const RECORD_RING = "rgb(220, 38, 38)";
const MEMBER_RING_SCALE = 1.9;
const MEMBER_RING_WIDTH = 2;
/** A detached member's ring: dashed, off the group path (interaction system, rule 5) */
const MEMBER_RING_DASH = "3 2";
/** An adjusted lane, in the group ring's color: quieter than the line being edited */
const LANE_ADJUSTED_ALPHA = 0.7;
/** The Follow tool's pull arrows (pathways step 4d), in dot radii, and their loop in seconds */
const PULL_ARROW = {
    /** From the end's center to the first chevron */
    first: 3.2,
    /** Between chevrons, and how far each slides in one loop */
    gap: 2,
    /** Half a chevron's height, and its depth: about a marcher's dot, so they read at 100% */
    half: 1.4,
    period: 1.1,
    /** Heavier than a ring's line: three short strokes carry the whole cue */
    width: 2.5,
} as const;

/** How see-through a start ghost is (#417; the owner picked ghosts over rings in the lab) */
const GHOST_OPACITY = 0.35;
/** Picking by hand: the start ghosts while they're the shape picked from */
const PICK_FRONT_GHOST_OPACITY = 0.85;
/** Picking by hand: the shape not picked from, drawn behind the other */
const PICK_BEHIND_OPACITY = 0.4;
/**
 * Picking by hand: the start ghost of a marcher already paired, faded so the ones not yet given a
 * spot stand out (owner, 2026-11-30)
 */
const PICK_PAIRED_GHOST_OPACITY = 0.15;
/**
 * Picking by hand (2026-12-06), in CSS pixels: a walk not placed by hand, one placed by hand, the
 * one pointed at; and how faint the other walks go while one is pointed at
 */
const PICK_WALK = { line: 1.5, hand: 2.25, strong: 3, faded: 0.2 } as const;

/**
 * Where an open shape's marchers start (#346, #417): a faint, see-through dot in each marcher's
 * own color and shape, at the start flag
 */
const StartMarks = memo(function StartMarks({
    drawing,
    theme,
    marchers,
    looks,
    scale,
}: {
    drawing: FieldModeDrawing;
    theme: FieldTheme;
    marchers: FieldMarchers;
    /** The marchers' appearance version */
    looks: number;
    /** The dots' size step at this zoom (`dotSizes`) */
    scale: number;
}) {
    const ringIds = drawing.ringIds;
    const ringKey = ringIds?.join(",");
    const { ids } = marchers;
    // Each ghost's color and shape, worked out again only when whose ghosts or their looks change
    // (#455)
    const ghosts = useMemo(() => {
        const index = new Map(marchers.ids.map((id, i) => [id, i]));
        return (ringIds ?? []).map((id) => {
            const row = index.get(id);
            if (row === undefined) return null;
            const look = resolveMarcherLook(marchers.stacks[row] ?? [], theme);
            return {
                color: rgbaToString(
                    look.shape === "cross" ? look.crossColor : look.fill,
                ),
                shape: markerShapeOf(look.shape),
            };
        });
        // ringIds by content, marchers by their versions
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ringKey, theme, marchers, looks, ids]);
    const shape = rgbaToString(theme.shape);
    const r = DOT_RADIUS * scale;
    // Picking by hand (09-who-goes-where.md): the ghosts are what's picked while they're in front,
    // and step back behind the spots otherwise
    // Previewing the move, they're the marchers walking: solid
    const ghostOpacity = drawing.movePreview
        ? 1
        : drawing.pick
          ? drawing.pick.front === "marchers"
              ? PICK_FRONT_GHOST_OPACITY
              : PICK_BEHIND_OPACITY
          : GHOST_OPACITY;
    const paired = new Set(drawing.pick?.paired.map((p) => p.id));
    return (
        <>
            {drawing.rings?.map((point, i) => {
                const done =
                    !drawing.movePreview &&
                    ringIds?.[i] !== undefined &&
                    paired.has(ringIds[i]!);
                return (
                    // In the marcher's own shape, as where it stands now is
                    <MarkerSvg
                        key={i}
                        shape={ghosts[i]?.shape ?? "circle"}
                        x={point.x}
                        y={point.y}
                        r={r}
                        fill={ghosts[i]?.color ?? shape}
                        opacity={
                            done ? PICK_PAIRED_GHOST_OPACITY : ghostOpacity
                        }
                        data-paired={done || undefined}
                        data-testid="fieldShapeStartGhost"
                    />
                );
            })}
        </>
    );
});

/** The guides' names (#427), below the task's card at the field's top in the touch layout (#933) */
function GuideLabels({
    guides,
    at,
    view,
}: {
    guides: FieldModeDrawing["guides"];
    at: (p: { x: number; y: number }) => { x: number; y: number };
    view: { width: number; height: number };
}) {
    const ref = useRef<SVGGElement>(null);
    const touchLayout = useIsTouchMode();
    const field = useCallback(
        () => ref.current?.ownerSVGElement?.parentElement ?? null,
        [],
    );
    // Listened to only while a guide has a name to show
    const named = guides?.some((g) => g.label) ?? false;
    const overTop = useFieldLayerRects(field, TOP_LAYERS, touchLayout && named);
    return (
        <g ref={ref}>
            {guides?.map(({ from, to, label }, i) => {
                if (!label) return null;
                const upright = Math.abs(at(from).x - at(to).x) < 1e-6;
                const p = at(from);
                return (
                    <GuideLabel
                        key={i}
                        text={label}
                        at={upright ? { x: p.x, y: 0 } : { x: 0, y: p.y }}
                        upright={upright}
                        width={view.width}
                        height={view.height}
                        overTop={overTop}
                    />
                );
            })}
        </g>
    );
}

/** What a guide's name at the top keeps below: the task's cards, the toolbar panel and the pill */
const TOP_LAYERS: readonly FieldLayerKind[] = ["task", "cover", "pill"];

type MirrorShown = NonNullable<FieldModeDrawing["mirror"]>;

/**
 * Where a split would cut a placed line (#1336): a dashed stroke across the gap, at its middle,
 * square to it, while Split here is pointed at in a menu; over a gap of the selected line, up to
 * the scissors a click splits on. A box's cut (#1337) runs across the whole box.
 */
function SplitMark() {
    const gap = useSplitPreviewStore((s) => s.gap);
    const scissors = useSplitPreviewStore((s) => s.scissors);
    const cut = useSplitPreviewStore((s) => s.cut);
    const hot = useSplitPreviewStore((s) => s.hot);
    const sides = useSplitPreviewStore((s) => s.sides);
    const mark = useSplitPreviewStore((s) => s.mark);
    const view = useFieldViewStore();
    if (mark) {
        const at = fieldToElement(view, mark.at.x, mark.at.y);
        return <SplitMarkComing at={at} near={mark.near} />;
    }
    if (!gap) return null;
    const tip = scissors ? fieldToElement(view, scissors.x, scissors.y) : null;
    let p1: { x: number; y: number };
    let away: { x: number; y: number };
    if (cut) {
        // A box's cut (#1337): across the whole box, from past its far edge to the scissors
        away = fieldToElement(view, cut.from.x, cut.from.y);
        p1 = tip ?? fieldToElement(view, cut.to.x, cut.to.y);
    } else {
        const a = fieldToElement(view, gap.from.x, gap.from.y);
        const b = fieldToElement(view, gap.to.x, gap.to.y);
        const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
        // Where the cut crosses the line, on it: on a curve that's off the straight gap
        const mid = gap.mid
            ? fieldToElement(view, gap.mid.x, gap.mid.y)
            : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        const n = (() => {
            if (!gap.mid || !gap.across)
                return { x: -(b.y - a.y) / len, y: (b.x - a.x) / len };
            const o = fieldToElement(
                view,
                gap.mid.x + gap.across.x,
                gap.mid.y + gap.across.y,
            );
            const d = Math.hypot(o.x - mid.x, o.y - mid.y) || 1;
            return { x: (o.x - mid.x) / d, y: (o.y - mid.y) / d };
        })();
        // Square to the line, half a gap long each way but never under a finger's width; with
        // scissors, from just past the line up to them
        const half = Math.max(14, len / 2);
        p1 = tip ?? { x: mid.x + n.x * half, y: mid.y + n.y * half };
        away = tip
            ? (() => {
                  const d = Math.hypot(tip.x - mid.x, tip.y - mid.y) || 1;
                  return {
                      x: mid.x - ((tip.x - mid.x) / d) * 14,
                      y: mid.y - ((tip.y - mid.y) / d) * 14,
                  };
              })()
            : { x: mid.x - n.x * half, y: mid.y - n.y * half };
    }
    return (
        <g data-testid="fieldSplitMark" pointerEvents="none">
            <line
                x1={p1.x}
                y1={p1.y}
                x2={away.x}
                y2={away.y}
                stroke={GUIDE_CASING}
                strokeWidth={GUIDE_CASING_WIDTH}
            />
            <line
                x1={p1.x}
                y1={p1.y}
                x2={away.x}
                y2={away.y}
                stroke={MIRROR_COLOR}
                strokeWidth={MIRROR_LINE_WIDTH}
                strokeDasharray="6 4"
            />
            {tip && <SplitScissors at={tip} hot={hot} />}
            {tip &&
                sides?.map((side, i) => {
                    // Beside the scissors along the cut's edge, on its piece's side
                    const len = Math.hypot(tip.x - away.x, tip.y - away.y) || 1;
                    const along = {
                        x: -(tip.y - away.y) / len,
                        y: (tip.x - away.x) / len,
                    };
                    const t = fieldToElement(
                        view,
                        side.toward.x,
                        side.toward.y,
                    );
                    const sign =
                        (t.x - away.x) * along.x + (t.y - away.y) * along.y < 0
                            ? -1
                            : 1;
                    const dir = { x: along.x * sign, y: along.y * sign };
                    // "4 loose" is wider than a count: running out from the scissors on a side,
                    // it starts just past their edge rather than centered over them (review)
                    const sideways = side.loose && Math.abs(dir.x) > 0.3;
                    const off = SCISSORS_RADIUS_PX + (sideways ? 4 : 10);
                    return (
                        <text
                            key={i}
                            data-testid="fieldSplitCount"
                            x={tip.x + dir.x * off}
                            y={tip.y + dir.y * off}
                            textAnchor={
                                sideways
                                    ? dir.x > 0
                                        ? "start"
                                        : "end"
                                    : "middle"
                            }
                            dominantBaseline="central"
                            fontSize={12}
                            fontWeight={600}
                            fill={MIRROR_COLOR}
                            stroke="white"
                            strokeWidth={3}
                            paintOrder="stroke"
                        >
                            {side.loose
                                ? tolgee.t(
                                      "shapes.placed.splitLoose",
                                      "{count} loose",
                                      { count: side.count },
                                  )
                                : side.count}
                        </text>
                    );
                })}
        </g>
    );
}

/**
 * A split mark the pointer is coming near (#1337, edge marks): the scissors small and faint far
 * off, growing toward the full button as the pointer comes closer
 */
function SplitMarkComing({
    at,
    near,
}: {
    at: { x: number; y: number };
    near: number;
}) {
    const scale = 0.45 + 0.55 * near;
    return (
        <g
            transform={`translate(${at.x},${at.y}) scale(${scale})`}
            opacity={0.55 + 0.45 * near}
            data-testid="fieldSplitMarkComing"
            pointerEvents="none"
        >
            <circle
                r={SCISSORS_RADIUS_PX}
                fill="white"
                stroke={MIRROR_COLOR}
                strokeWidth={SCISSORS_RING_PX}
            />
            <ScissorsIcon
                x={-7}
                y={-7}
                size={14}
                weight="bold"
                color={MIRROR_COLOR}
            />
        </g>
    );
}

/** The scissors a click splits a placed line on (#1336): a round button with scissors in it */
function SplitScissors({
    at,
    hot,
}: {
    at: { x: number; y: number };
    hot: boolean;
}) {
    return (
        <g
            transform={`translate(${at.x},${at.y})`}
            data-testid="fieldSplitScissors"
            data-hot={hot || undefined}
        >
            <circle
                r={SCISSORS_RADIUS_PX}
                fill={hot ? MIRROR_COLOR : "white"}
                stroke={MIRROR_COLOR}
                strokeWidth={SCISSORS_RING_PX}
            />
            <ScissorsIcon
                x={-7}
                y={-7}
                size={14}
                weight="bold"
                color={hot ? "white" : MIRROR_COLOR}
            />
        </g>
    );
}

/**
 * A mirrored paste's mirror point (Paste mirrored): a line through it each way across the whole
 * canvas, at any zoom, and the point itself, which drags. The lines the paste mirrors across are
 * dashed and strong; the other is faint, so which way it mirrors reads before anything is pressed.
 */
function MirrorMark({
    mirror,
    at,
    view,
}: {
    mirror: MirrorShown;
    at: (p: { x: number; y: number }) => { x: number; y: number };
    view: { width: number; height: number };
}) {
    const p = at(mirror.at);
    const line = (on: boolean, a: XYPoint, b: XYPoint, testId: string) => (
        <g data-testid={testId} data-on={on ? "true" : "false"}>
            {on && (
                <line
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke={GUIDE_CASING}
                    strokeWidth={GUIDE_CASING_WIDTH}
                />
            )}
            <line
                x1={a.x}
                y1={a.y}
                x2={b.x}
                y2={b.y}
                stroke={MIRROR_COLOR}
                strokeWidth={on ? MIRROR_LINE_WIDTH : 1}
                strokeDasharray={on ? "8 5" : "2 5"}
                opacity={on ? 1 : 0.6}
            />
        </g>
    );
    const r = mirror.dragging ? MIRROR_POINT_RADIUS + 1 : MIRROR_POINT_RADIUS;
    return (
        <g data-testid="fieldShapeMirror" pointerEvents="none">
            {line(
                mirror.across,
                { x: p.x, y: 0 },
                { x: p.x, y: view.height },
                "fieldShapeMirrorAcross",
            )}
            {line(
                mirror.deep,
                { x: 0, y: p.y },
                { x: view.width, y: p.y },
                "fieldShapeMirrorDeep",
            )}
            <circle
                cx={p.x}
                cy={p.y}
                r={r + 1.5}
                fill="none"
                stroke="black"
                strokeOpacity={0.45}
                strokeWidth={2}
            />
            <circle
                cx={p.x}
                cy={p.y}
                r={r}
                fill={MIRROR_COLOR}
                stroke="white"
                strokeWidth={2}
                data-testid="fieldShapeMirrorPoint"
            />
            <circle cx={p.x} cy={p.y} r={2} fill="white" />
        </g>
    );
}

/** The mirror's lines named at the canvas edge, as a guide's are, in the mirror's pink */
function MirrorLabels({
    mirror,
    at,
    view,
}: {
    mirror: MirrorShown;
    at: (p: { x: number; y: number }) => { x: number; y: number };
    view: { width: number; height: number };
}) {
    const ref = useRef<SVGGElement>(null);
    const touchLayout = useIsTouchMode();
    const field = useCallback(
        () => ref.current?.ownerSVGElement?.parentElement ?? null,
        [],
    );
    const overTop = useFieldLayerRects(
        field,
        TOP_LAYERS,
        touchLayout && !!mirror.acrossLabel,
    );
    const p = at(mirror.at);
    return (
        <g ref={ref}>
            {mirror.acrossLabel && (
                <GuideLabel
                    text={mirror.acrossLabel}
                    at={{ x: p.x, y: 0 }}
                    upright
                    width={view.width}
                    height={view.height}
                    overTop={overTop}
                    ink={MIRROR_COLOR}
                    inkText={MIRROR_TEXT}
                    testId="fieldShapeMirrorLabel"
                />
            )}
            {mirror.deepLabel && (
                <GuideLabel
                    text={mirror.deepLabel}
                    at={{ x: 0, y: p.y }}
                    upright={false}
                    width={view.width}
                    height={view.height}
                    ink={MIRROR_COLOR}
                    inkText={MIRROR_TEXT}
                    testId="fieldShapeMirrorLabel"
                />
            )}
        </g>
    );
}

type XYPoint = { x: number; y: number };

/**
 * A guide's name at the canvas edge (#427): at the top for a line side to side, at the left for
 * one front to back, kept inside the canvas. At the top it goes below any of `overTop` it would be
 * under (#933: the line tool's card)
 */
function GuideLabel({
    text,
    at,
    upright,
    width,
    height,
    overTop = [],
    ink = GUIDE_INK,
    inkText = GUIDE_INK_TEXT,
    testId = "fieldShapeGuideLabel",
}: {
    text: string;
    at: { x: number; y: number };
    upright: boolean;
    width: number;
    height: number;
    overTop?: readonly Rect[];
    /** The tag's fill and text: the guides' orange unless given (a mirror's pink) */
    ink?: string;
    inkText?: string;
    testId?: string;
}) {
    // About the width of the text in DM Sans at this size, with room either side
    const w = text.length * GUIDE_LABEL_PX * 0.55 + 16;
    const h = GUIDE_LABEL_HEIGHT;
    const clamp = (v: number, max: number) =>
        Math.max(GUIDE_LABEL_INSET, Math.min(max - GUIDE_LABEL_INSET, v));
    const x = upright ? clamp(at.x - w / 2, width - w) : GUIDE_LABEL_INSET;
    const y = upright
        ? belowLayers(
              { left: x, top: GUIDE_LABEL_INSET, width: w, height: h },
              overTop,
              GUIDE_LABEL_INSET,
          )
        : clamp(at.y - h / 2, height - h);
    return (
        <g data-testid={testId}>
            <rect x={x} y={y} width={w} height={h} rx={h / 2} fill={ink} />
            <text
                x={x + w / 2}
                y={y + h / 2}
                fontSize={GUIDE_LABEL_PX}
                fontWeight={600}
                className="font-sans"
                fill={inkText}
                textAnchor="middle"
                dominantBaseline="central"
            >
                {text}
            </text>
        </g>
    );
}

/**
 * The controls fade while the pointer is away from the shape (#403), and come back over it: at
 * once for people who ask their system for less motion
 */
export const controlsStyle = (
    calm: boolean | undefined,
): { opacity: number; transition?: string } =>
    window.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true
        ? { opacity: calm ? CALM_CONTROLS_OPACITY : 1 }
        : {
              opacity: calm ? CALM_CONTROLS_OPACITY : 1,
              transition: "opacity 150ms ease-out",
          };

/**
 * The Follow tool's grab cue on one end of the line (pathways step 4d): three chevrons pointing
 * out along the line's way, each sliding outward from the end and fading in and out, a third of
 * a loop apart, so they read as a steady pull, evenly spaced. SVG's own animation runs it: no React render or field
 * frame per step. With the system's reduced motion on, they stand still, fading outward.
 */
const PullArrows = memo(function PullArrows({
    at,
    dir,
    unit,
}: {
    at: { x: number; y: number };
    dir: { x: number; y: number };
    /** A dot's radius in field units */
    unit: number;
}) {
    const still = prefersReducedMotion();
    const angle = (Math.atan2(dir.y, dir.x) * 180) / Math.PI;
    const { first, gap, half, period } = PULL_ARROW;
    const h = half * unit;
    return (
        <g
            transform={`translate(${at.x} ${at.y}) rotate(${angle})`}
            data-testid="followPullArrows"
            data-still={still || undefined}
            pointerEvents="none"
        >
            {[0, 1, 2].map((k) => (
                <g key={k} opacity={still ? 1 - k * 0.3 : 0}>
                    <polyline
                        points={`${-h},${-h} 0,0 ${-h},${h}`}
                        transform={`translate(${(first + (still ? k * gap : 0)) * unit} 0)`}
                        fill="none"
                        stroke={OWN_RING}
                        strokeWidth={PULL_ARROW.width}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        vectorEffect="non-scaling-stroke"
                    />
                    {!still && (
                        <>
                            <animateTransform
                                attributeName="transform"
                                type="translate"
                                values={`0 0;${3 * gap * unit} 0`}
                                dur={`${period}s`}
                                begin={`${(-k * period) / 3}s`}
                                repeatCount="indefinite"
                            />
                            <animate
                                attributeName="opacity"
                                values="0;1;0"
                                dur={`${period}s`}
                                begin={`${(-k * period) / 3}s`}
                                repeatCount="indefinite"
                            />
                        </>
                    )}
                </g>
            ))}
        </g>
    );
});

/**
 * The shape's outline, where its marchers start, their walks and its spots, in field units
 * under the view's transform: the outline's stroke stays in CSS px (#455)
 */
const ShapeBody = memo(function ShapeBody({
    drawing,
    theme,
    marchers,
    looks,
    scale,
    spotShape,
}: {
    drawing: FieldModeDrawing;
    theme: FieldTheme;
    marchers: FieldMarchers;
    /** The marchers' appearance version: their looks changed, so the ghosts redraw */
    looks: number;
    scale: number;
    /** The marchers' shared shape, for the spots (`spotShapeOf`) */
    spotShape: MarkerShape;
}) {
    const shape = rgbaToString(theme.shape);
    const quietLine = rgbaToString({ ...theme.shape, a: QUIET_LINE_ALPHA });
    const walk = rgbaToString({ ...theme.shape, a: WALK_ALPHA });
    const fill = rgbaToString({ ...theme.shape, a: 0.06 });
    const open = drawing.stage === "open";
    const dots = drawing.stage === "drawing";
    // Each marcher's shape, for the member rings
    const ringShapes = useMemo(
        () =>
            drawing.memberRings?.length
                ? marcherShapes(marchers, theme)
                : new Map<number, MarkerShape>(),
        // marchers by their looks
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [drawing.memberRings, marchers, theme, looks],
    );
    const guides = useShapeGuidesStore((s) => s.shown);
    // A shape's guides: solid, a shade lighter than the shape (owner on #634)
    const guide = rgbaToString({ ...theme.shape, a: 0.55 });
    return (
        <>
            {guides.angles &&
                drawing.construction?.flatMap(({ center, spokes }, i) =>
                    (spokes ?? []).flatMap((to, j) => {
                        // From the circle's center out through an arc's end and on past it, so
                        // its angle reads (#634)
                        const d = Math.hypot(to.x - center.x, to.y - center.y);
                        if (!(d > 0)) return [];
                        const k = GUIDE_REACH / d;
                        return [
                            <line
                                key={`spoke-${i}-${j}`}
                                x1={center.x}
                                y1={center.y}
                                x2={center.x + (to.x - center.x) * k}
                                y2={center.y + (to.y - center.y) * k}
                                stroke={guide}
                                strokeWidth={SHAPE_OUTLINE_WIDTH}
                                vectorEffect="non-scaling-stroke"
                                data-testid="fieldShapeAngleLine"
                            />,
                        ];
                    }),
                )}
            {guides.circle &&
                drawing.construction?.map(({ center, rx, ry, rotation }, i) => (
                    // The circle or ellipse an arc is part of, under it (#634)
                    <ellipse
                        key={`construction-${i}`}
                        cx={center.x}
                        cy={center.y}
                        rx={rx}
                        ry={ry}
                        transform={`rotate(${(rotation * 180) / Math.PI} ${center.x} ${center.y})`}
                        fill="none"
                        stroke={guide}
                        strokeWidth={SHAPE_OUTLINE_WIDTH}
                        vectorEffect="non-scaling-stroke"
                        data-testid="fieldShapeConstruction"
                    />
                ))}
            {/* Under the path's line, which is the one being edited */}
            {drawing.lanes?.map((lane, i) =>
                drawing.lanesWeight === "quiet" ? (
                    // A marcher's own walked line, at a shown path's weight, faint unless pointed at
                    <polyline
                        key={`lane${i}`}
                        points={lane.map((p) => `${p.x},${p.y}`).join(" ")}
                        fill="none"
                        stroke={
                            drawing.laneHighlights?.includes(i)
                                ? shape
                                : quietLine
                        }
                        strokeWidth={
                            drawing.laneHighlights?.includes(i)
                                ? PATH_LINE_WIDTH.selected
                                : PATH_LINE_WIDTH.shown
                        }
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        vectorEffect="non-scaling-stroke"
                        data-testid="pathMemberLine"
                        data-marcher={drawing.laneIds?.[i]}
                    />
                ) : (
                    <polyline
                        key={`lane${i}`}
                        points={lane.map((p) => `${p.x},${p.y}`).join(" ")}
                        fill="none"
                        stroke={rgbaToString({
                            ...theme.shape,
                            a: drawing.laneHighlights?.includes(i)
                                ? LANE_HIGHLIGHT_ALPHA
                                : LANE_ALPHA,
                        })}
                        strokeWidth={
                            drawing.laneHighlights?.includes(i)
                                ? LANE_HIGHLIGHT_WIDTH
                                : LANE_WIDTH
                        }
                        vectorEffect="non-scaling-stroke"
                        data-testid="pathGroupLane"
                    />
                ),
            )}
            {/* Adjusted lanes (pathways, interaction system rule 5), over the faint ones */}
            {drawing.lanesAdjusted?.map((i) =>
                drawing.lanes?.[i] ? (
                    <polyline
                        key={`laneAdjusted${i}`}
                        points={drawing.lanes[i]!.map(
                            (p) => `${p.x},${p.y}`,
                        ).join(" ")}
                        fill="none"
                        stroke={GROUP_RING}
                        strokeOpacity={LANE_ADJUSTED_ALPHA}
                        strokeWidth={
                            drawing.lanesWeight === "quiet"
                                ? PATH_LINE_WIDTH.quiet
                                : LANE_HIGHLIGHT_WIDTH
                        }
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        vectorEffect="non-scaling-stroke"
                        data-testid="pathAdjustedLane"
                    />
                ) : null,
            )}
            {drawing.outline && drawing.pathLine === "selected" && (
                <polyline
                    points={drawing.outline
                        .map((p) => `${p.x},${p.y}`)
                        .join(" ")}
                    fill="none"
                    stroke={SELECTION_COLOR}
                    strokeOpacity={PATH_HALO_ALPHA}
                    strokeWidth={PATH_HALO_WIDTH}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                    data-testid="pathSelectedHalo"
                />
            )}
            {drawing.outline &&
                (drawing.openOutline ? (
                    // A line has no inside to fill (#524)
                    <polyline
                        points={drawing.outline
                            .map((p) => `${p.x},${p.y}`)
                            .join(" ")}
                        fill="none"
                        stroke={
                            drawing.pathLine === "selected"
                                ? SELECTION_COLOR
                                : drawing.pathLine === "context"
                                  ? contextLineColor(theme.shape)
                                  : drawing.pathLine === "quiet"
                                    ? quietLine
                                    : shape
                        }
                        strokeWidth={
                            drawing.pathLine
                                ? PATH_LINE_WIDTH[drawing.pathLine]
                                : SHAPE_OUTLINE_WIDTH
                        }
                        strokeDasharray={
                            open || drawing.pathLine
                                ? undefined
                                : SHAPE_OUTLINE_DASH
                        }
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        vectorEffect="non-scaling-stroke"
                        data-testid={drawing.pathLine ? "pathLine" : undefined}
                        data-path-line={drawing.pathLine}
                    />
                ) : (
                    <polygon
                        points={drawing.outline
                            .map((p) => `${p.x},${p.y}`)
                            .join(" ")}
                        // The faint fill shows with the controls, on hover (#403)
                        fill={open && !drawing.calm ? fill : "none"}
                        stroke={shape}
                        strokeWidth={SHAPE_OUTLINE_WIDTH}
                        strokeDasharray={open ? undefined : SHAPE_OUTLINE_DASH}
                        vectorEffect="non-scaling-stroke"
                    />
                ))}
            {/* The shape's other rows (spec #1190): each drawn as its own line is */}
            {drawing.rows?.map((row, i) => (
                <polyline
                    key={`row-${i}`}
                    points={row.map((p) => `${p.x},${p.y}`).join(" ")}
                    fill="none"
                    stroke={shape}
                    strokeWidth={SHAPE_OUTLINE_WIDTH}
                    strokeDasharray={open ? undefined : SHAPE_OUTLINE_DASH}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                    data-testid="fieldShapeRow"
                />
            ))}
            {/* Over the muted group line: the one heavy line while a lane is worked on */}
            {drawing.lanePicked !== undefined &&
                drawing.lanes?.[drawing.lanePicked] && (
                    <polyline
                        points={drawing.lanes[drawing.lanePicked]!.map(
                            (p) => `${p.x},${p.y}`,
                        ).join(" ")}
                        fill="none"
                        stroke={shape}
                        strokeWidth={PATH_LINE_WIDTH.edited}
                        strokeLinejoin="round"
                        strokeLinecap="round"
                        vectorEffect="non-scaling-stroke"
                        data-testid="pathPickedLane"
                    />
                )}
            {drawing.pick && <PickWalks pick={drawing.pick} theme={theme} />}
            <StartMarks
                drawing={drawing}
                theme={theme}
                marchers={marchers}
                looks={looks}
                scale={scale}
            />
            {/* Spots a paste leaves empty (#961): a dashed ring the size of a marcher, so the whole
                copy reads, at full strength however calm the shape is */}
            {drawing.emptySpots?.map((p, i) => (
                <MarkerSvg
                    key={`empty-${i}`}
                    // An X is drawn in its fill, so an empty one is a ring
                    shape={spotShape === "cross" ? "circle" : spotShape}
                    x={p.x}
                    y={p.y}
                    r={DOT_RADIUS * scale}
                    fill="none"
                    stroke={shape}
                    strokeWidth={SHAPE_OUTLINE_WIDTH}
                    strokeDasharray={EMPTY_SPOT_DASH}
                    vectorEffect="non-scaling-stroke"
                    data-testid="fieldShapeEmptySpot"
                />
            ))}
            {drawing.memberRings?.map((ring, i) => (
                // In the marcher's shape, as its selection ring is
                <MarkerSvg
                    key={`ring${i}`}
                    shape={ringShapeOf(ringShapes.get(ring.marcherId))}
                    x={ring.at.x}
                    y={ring.at.y}
                    r={DOT_RADIUS * scale * MEMBER_RING_SCALE}
                    fill="none"
                    stroke={
                        ring.kind === "group"
                            ? GROUP_RING
                            : ring.kind === "record"
                              ? RECORD_RING
                              : OWN_RING
                    }
                    strokeWidth={MEMBER_RING_WIDTH}
                    strokeDasharray={ring.dashed ? MEMBER_RING_DASH : undefined}
                    vectorEffect="non-scaling-stroke"
                    data-testid="pathMemberRing"
                    data-kind={ring.kind}
                    data-dashed={ring.dashed || undefined}
                    data-pulse={ring.pulse || undefined}
                    // The pull arrows carry the motion (step 4d); the ring stays still beside them
                    className={
                        ring.pulse && !drawing.pullArrows?.length
                            ? "animate-pulse"
                            : undefined
                    }
                    aria-label={ring.label}
                >
                    <title>{ring.label}</title>
                </MarkerSvg>
            ))}
            {drawing.pullArrows?.map((arrow, i) => (
                <PullArrows
                    key={`pull${i}`}
                    at={arrow.at}
                    dir={arrow.dir}
                    unit={DOT_RADIUS * scale}
                />
            ))}
            {drawing.walks.map(({ from: a, to: b }, i) => {
                return (
                    <line
                        key={i}
                        x1={a.x}
                        y1={a.y}
                        x2={b.x}
                        y2={b.y}
                        stroke={walk}
                        strokeWidth={WALK_WIDTH}
                    />
                );
            })}
            {drawing.pick?.trail && drawing.pick.trail.length > 1 && (
                <polyline
                    points={drawing.pick.trail
                        .map((p) => `${p.x},${p.y}`)
                        .join(" ")}
                    fill="none"
                    stroke={shape}
                    strokeOpacity={0.3}
                    strokeWidth={DOT_RADIUS * scale * 2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    data-testid="fieldShapePickTrail"
                />
            )}
            {drawing.pick?.hover && (
                <circle
                    cx={drawing.pick.hover.at.x}
                    cy={drawing.pick.hover.at.y}
                    r={DOT_RADIUS * scale * 1.9}
                    fill="none"
                    stroke={shape}
                    strokeWidth={1.5}
                    strokeDasharray="3 2"
                    vectorEffect="non-scaling-stroke"
                    data-testid="fieldShapePickHover"
                />
            )}
            {/* A press on a pair already made: both its ends flash twice, so the click isn't dead
                and shows what it's paired with (09-who-goes-where.md) */}
            {drawing.pick?.flash.map((p, i) => (
                <circle
                    key={`flash${i}-${p.x},${p.y}`}
                    cx={p.x}
                    cy={p.y}
                    r={DOT_RADIUS * scale * 2.1}
                    fill="none"
                    stroke={shape}
                    strokeWidth={3}
                    vectorEffect="non-scaling-stroke"
                    data-testid="fieldShapePickFlash"
                >
                    <animate
                        attributeName="opacity"
                        values="1;0.15;1;0.15;1"
                        dur="0.8s"
                        fill="freeze"
                    />
                </circle>
            ))}
            {/* The real marchers stand on them instead (pathways step 4c). Picking by hand, they
                step back while the marchers are picked from */}
            <g
                opacity={
                    drawing.pick?.front === "marchers"
                        ? PICK_BEHIND_OPACITY
                        : undefined
                }
            >
                {(drawing.marchersAt ? [] : drawing.spots).map((p, i) => {
                    return (
                        // In the marchers' shape, so a spot under a square marcher doesn't read as a
                        // round mark on it
                        <MarkerSvg
                            key={i}
                            shape={spotShape}
                            x={p.x}
                            y={p.y}
                            r={SPOT_RADIUS}
                            // Solid while drawn and once open (#403): the spots are where everyone will
                            // stand, unlike the hollow start rings
                            fill={dots || open ? shape : "none"}
                            stroke={dots || open ? "white" : shape}
                            strokeWidth={SPOT_WIDTH}
                            data-testid="fieldShapeSpot"
                        />
                    );
                })}
            </g>
            <PickedSpotLooks
                paired={drawing.pick?.paired}
                theme={theme}
                marchers={marchers}
                looks={looks}
                r={DOT_RADIUS * scale}
            />
        </>
    );
});

/**
 * Picking by hand (09-who-goes-where.md, 2026-12-06), under the starts and spots: every marcher's
 * walk, thin in the temporary-path color until placed by hand (then heavier, in the shape's color),
 * the one pointed at standing out while the others fade
 */
const PickWalks = memo(function PickWalks({
    pick,
    theme,
}: {
    pick: NonNullable<FieldModeDrawing["pick"]>;
    theme: FieldTheme;
}) {
    const shape = rgbaToString(theme.shape);
    const untouched = rgbaToString(theme.tempPath);
    return (
        <>
            {pick.lines.map(({ from: a, to: b, hand, strong, faded }, i) => (
                <line
                    key={i}
                    x1={a.x}
                    y1={a.y}
                    x2={b.x}
                    y2={b.y}
                    stroke={hand ? shape : untouched}
                    strokeWidth={
                        strong
                            ? PICK_WALK.strong
                            : hand
                              ? PICK_WALK.hand
                              : PICK_WALK.line
                    }
                    strokeOpacity={faded ? PICK_WALK.faded : undefined}
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                    data-hand={hand}
                    data-strong={strong || undefined}
                    data-testid="fieldShapePickWalk"
                />
            ))}
        </>
    );
});

/** What a drill number is outlined in while picking by hand: the field's own color, light or dark */
const haloOf = (theme: FieldTheme) => rgbaToString(theme.background);

/**
 * Picking by hand (09-who-goes-where.md): each spot paired, the marcher going there on it in their
 * own shape and color, solid, as where they stand now, so a section's look shows who went where
 * (owner, 2026-11-30: in place of drill numbers, which took too much room)
 */
const PickedSpotLooks = memo(function PickedSpotLooks({
    paired,
    theme,
    marchers,
    looks,
    r,
}: {
    paired: NonNullable<FieldModeDrawing["pick"]>["paired"] | undefined;
    theme: FieldTheme;
    marchers: FieldMarchers;
    /** The marchers' appearance version */
    looks: number;
    r: number;
}) {
    const { ids } = marchers;
    const byId = useMemo(() => {
        const index = new Map(marchers.ids.map((id, i) => [id, i]));
        return (id: number) => {
            const row = index.get(id);
            if (row === undefined) return null;
            const look = resolveMarcherLook(marchers.stacks[row] ?? [], theme);
            return {
                color: rgbaToString(
                    look.shape === "cross" ? look.crossColor : look.fill,
                ),
                shape: markerShapeOf(look.shape),
            };
        };
        // marchers by their versions
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [theme, marchers, looks, ids]);
    if (!paired?.length) return null;
    return (
        <>
            {paired.map(({ at: point, id }, i) => {
                const look = byId(id);
                if (!look) return null;
                return (
                    <MarkerSvg
                        key={i}
                        shape={look.shape}
                        x={point.x}
                        y={point.y}
                        r={r}
                        fill={look.color}
                        data-testid="fieldShapePickedLook"
                        data-marcher={id}
                    />
                );
            })}
        </>
    );
});

/** The spots on a guide and an outline's gaps, in field units over the guides (#455) */
const ShapeOnGuides = memo(function ShapeOnGuides({
    drawing,
    theme,
    spotShape,
}: {
    drawing: FieldModeDrawing;
    theme: FieldTheme;
    /** The marchers' shared shape, for the spots (`spotShapeOf`) */
    spotShape: MarkerShape;
}) {
    const shape = rgbaToString(theme.shape);
    const controls = controlsStyle(drawing.calm);
    return (
        <>
            {drawing.onGuides?.map((p, i) => {
                return (
                    <MarkerSvg
                        key={i}
                        shape={spotShape}
                        x={p.x}
                        y={p.y}
                        r={SPOT_RADIUS}
                        fill={GUIDE_INK}
                        stroke="white"
                        strokeWidth={SPOT_WIDTH}
                    />
                );
            })}
            {drawing.gaps?.map((p, i) => {
                return (
                    <MarkerSvg
                        key={i}
                        shape={spotShape}
                        x={p.x}
                        y={p.y}
                        r={SPOT_RADIUS}
                        fill="none"
                        stroke={shape}
                        strokeWidth={SPOT_WIDTH}
                        strokeDasharray="1.5 1.5"
                        style={controls}
                        data-testid="fieldShapeGap"
                    />
                );
            })}
            {drawing.groupMarks?.map(({ at, color, shade, group }, i) => {
                const look = GROUP_RING_LOOK[shade];
                return (
                    <circle
                        key={`group-${i}`}
                        cx={at.x}
                        cy={at.y}
                        r={GROUP_RING_RADIUS}
                        fill={color}
                        fillOpacity={look.fill}
                        stroke={color}
                        strokeOpacity={look.opacity}
                        strokeWidth={look.width}
                        data-testid="fieldShapeGroupMark"
                        data-shade={shade}
                        data-group={group}
                    />
                );
            })}
        </>
    );
});

/**
 * A gap of the group pointed at, labeled with its interval (#526 follow-up): a small pill in its
 * group's color. A seam, the rule between two groups, is a neutral pill with a dashed edge.
 */
function GroupGapLabel({
    text,
    at,
    color,
    seam,
}: {
    text: string;
    at: { x: number; y: number };
    color: string;
    seam: boolean;
}) {
    const w = groupLabelWidth(text);
    const h = GROUP_LABEL_HEIGHT;
    return (
        <g data-testid="fieldShapeGroupLabel" data-seam={seam || undefined}>
            <rect
                x={at.x - w / 2}
                y={at.y - h / 2}
                width={w}
                height={h}
                rx={h / 2}
                fill={seam ? "white" : color}
                stroke={seam ? GROUP_SEAM_INK : "white"}
                strokeWidth={1}
                strokeDasharray={seam ? "2 2" : undefined}
            />
            <text
                x={at.x}
                y={at.y}
                fontSize={GROUP_LABEL_PX}
                fontWeight={600}
                className="font-sans"
                fill={seam ? GROUP_SEAM_INK : "white"}
                textAnchor="middle"
                dominantBaseline="central"
            >
                {text}
            </text>
        </g>
    );
}

/**
 * A Line's step from its first marcher to the next (owner on #596): a dashed right angle in the
 * pivot's yellow on a dark edge, across then up or down, each leg's number in a pill beside it on
 * the side away from the step, so it reads where the next marcher comes from
 */
function OffsetStep({
    step,
    at,
    abovePx,
}: {
    step: NonNullable<FieldModeDrawing["offsetStep"]>;
    at: (point: { x: number; y: number }) => { x: number; y: number };
    /** What stands above each spot (its name), which a pill above the across leg clears */
    abovePx: number;
}) {
    const a = at(step.from);
    const c = at(step.corner);
    const b = at(step.to);
    const d = `M ${a.x} ${a.y} L ${c.x} ${c.y} L ${b.x} ${b.y}`;
    const h = GROUP_LABEL_HEIGHT;
    // The across leg's pill on the side away from the up-or-down leg, and that one's away from the
    // first marcher
    const below = b.y <= c.y ? 1 : -1;
    const outward = c.x >= a.x ? 1 : -1;
    const pill = (text: string, x: number, y: number, testId: string) => {
        const w = groupLabelWidth(text);
        return (
            <g data-testid={testId}>
                <rect
                    x={x - w / 2}
                    y={y - h / 2}
                    width={w}
                    height={h}
                    rx={h / 2}
                    fill={PIVOT_COLOR}
                    stroke="black"
                    strokeWidth={1}
                />
                <text
                    x={x}
                    y={y}
                    fontSize={GROUP_LABEL_PX}
                    fontWeight={600}
                    className="font-sans"
                    fill="black"
                    textAnchor="middle"
                    dominantBaseline="central"
                >
                    {text}
                </text>
            </g>
        );
    };
    const deepW = groupLabelWidth(step.deep);
    return (
        <g data-testid="fieldShapeOffsetStep" pointerEvents="none">
            <path d={d} fill="none" stroke="black" strokeWidth={3.5} />
            <path
                d={d}
                fill="none"
                stroke={PIVOT_COLOR}
                strokeWidth={1.5}
                strokeDasharray="5 3"
            />
            {pill(
                step.across,
                (a.x + c.x) / 2,
                (a.y + c.y) / 2 +
                    below * (h / 2 + 4) -
                    (below < 0 ? abovePx : 0),
                "fieldShapeOffsetAcross",
            )}
            {pill(
                step.deep,
                (c.x + b.x) / 2 + outward * (deepW / 2 + 4),
                (c.y + b.y) / 2,
                "fieldShapeOffsetDeep",
            )}
        </g>
    );
}

/**
 * The gap from a Line's drawn row to the next (#1190), while Rows apart or Slant is engaged, at an
 * end of the block: a dashed leg across in the pivot's yellow on a dark edge, ticked at both rows,
 * then one along the next row by the slant, and the numbers in one pill outside the block, so it
 * never covers a spot
 */
function RowsGapMark({
    gap,
    at,
}: {
    gap: NonNullable<FieldModeDrawing["rowsGap"]>;
    at: (point: { x: number; y: number }) => { x: number; y: number };
}) {
    const a = at(gap.from);
    const c = at(gap.corner);
    const b = at(gap.to);
    // Away from the block on screen
    const o = at({
        x: gap.from.x + gap.outward.x,
        y: gap.from.y + gap.outward.y,
    });
    const ol = Math.hypot(o.x - a.x, o.y - a.y);
    const u =
        ol > 1e-6
            ? { x: (o.x - a.x) / ol, y: (o.y - a.y) / ol }
            : { x: 1, y: 0 };
    const tick = (p: { x: number; y: number }) =>
        `M ${p.x - u.x * 2} ${p.y - u.y * 2} L ${p.x + u.x * 6} ${p.y + u.y * 6}`;
    const d = [
        gap.slant
            ? `M ${a.x} ${a.y} L ${c.x} ${c.y} L ${b.x} ${b.y}`
            : `M ${a.x} ${a.y} L ${c.x} ${c.y}`,
        tick(a),
        tick(c),
    ].join(" ");
    const text = gap.slant ? `${gap.apart} · ${gap.slant}` : gap.apart;
    const h = GROUP_LABEL_HEIGHT;
    const w = groupLabelWidth(text);
    // Clear of the leg, its ticks and the end spot's handle
    const r = (Math.abs(u.x) * w) / 2 + (Math.abs(u.y) * h) / 2 + 12;
    const x = (a.x + c.x) / 2 + u.x * r;
    const y = (a.y + c.y) / 2 + u.y * r;
    return (
        <g data-testid="fieldShapeRowsGap" pointerEvents="none">
            <path d={d} fill="none" stroke="black" strokeWidth={3.5} />
            <path
                d={d}
                fill="none"
                stroke={PIVOT_COLOR}
                strokeWidth={1.5}
                strokeDasharray="5 3"
            />
            <rect
                x={x - w / 2}
                y={y - h / 2}
                width={w}
                height={h}
                rx={h / 2}
                fill={PIVOT_COLOR}
                stroke="black"
                strokeWidth={1}
            />
            <text
                x={x}
                y={y}
                fontSize={GROUP_LABEL_PX}
                fontWeight={600}
                className="font-sans"
                fill="black"
                textAnchor="middle"
                dominantBaseline="central"
                data-testid="fieldShapeRowsGapLabel"
            >
                {text}
            </text>
        </g>
    );
}

/** The shape a mode's spots take: its marchers' when they share one (`spotShapeOf`). */
function useSpotShape(
    drawing: FieldModeDrawing,
    marchers: FieldMarchers,
    theme: FieldTheme,
): MarkerShape {
    const ringKey = drawing.ringIds?.join(",");
    const looks = marchers.appearanceVersion;
    return useMemo(() => {
        const shapes = marcherShapes(marchers, theme);
        return spotShapeOf(
            (drawing.ringIds ?? []).map((id) => shapes.get(id) ?? "circle"),
        );
        // ringIds by content, marchers by their versions
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [ringKey, looks, marchers, theme]);
}

/**
 * The note by the pointer (a drag's readout, a lane's name): a solid pill, so it reads over any
 * part of the field (owner). Over the field's floating bars too, outside the overlay's SVG: the
 * path bar sits beside the lines, so a note by a hovered line often lands on it (owner, MVP lab).
 */
function ModeTip({
    tip,
    touch,
}: {
    tip: NonNullable<FieldModeDrawing["tip"]>;
    /** The press is a finger's: the tip sits above it, clear of the finger */
    touch: boolean;
}) {
    const view = useFieldViewStore();
    const p = fieldToElement(view, tip.at.x, tip.at.y);
    const stack = <PointerTipStack text={tip.text} testId="fieldShapeTip" />;
    if (touch) {
        // Over the whole field, so the stack can center above the finger and stay inside the
        // field's edges
        return (
            <div className="pointer-events-none absolute inset-0 z-20">
                <ClearOfFinger
                    finger={p}
                    bounds={{ width: view.width, height: view.height }}
                >
                    {stack}
                </ClearOfFinger>
            </div>
        );
    }
    return (
        <div
            className="pointer-events-none absolute z-20"
            style={{
                left: p.x + TIP_OFFSET_PX,
                top: p.y + TIP_OFFSET_PX,
            }}
        >
            {stack}
        </div>
    );
}

function ModeDrawing({
    drawing,
    theme,
    marchers,
    testId = "fieldShapeMode",
}: {
    drawing: FieldModeDrawing;
    theme: FieldTheme;
    marchers: FieldMarchers;
    /** Another drawing than the mode's, under it, names itself */
    testId?: string;
}) {
    const view = useFieldViewStore();
    const shape = rgbaToString(theme.shape);
    const z = view.zoom;
    const at = (point: { x: number; y: number }) =>
        fieldToElement(view, point.x, point.y);
    const half = SHAPE_HANDLE_SIZE / 2;
    const controls = controlsStyle(drawing.calm);
    // What scales with the field is drawn in field units under the view's transform, and redrawn
    // only when the drawing changes, not on every pan or zoom frame (#455)
    const transform = fieldSvgTransform(view);
    const spotShape = useSpotShape(drawing, marchers, theme);
    return (
        <g data-testid={testId} data-stage={drawing.stage}>
            <g transform={transform}>
                <ShapeBody
                    drawing={drawing}
                    theme={theme}
                    marchers={marchers}
                    looks={marchers.appearanceVersion}
                    scale={dotSizes(z).scale}
                    spotShape={spotShape}
                />
            </g>
            {drawing.guides?.map(({ from, to }, i) => {
                const upright = Math.abs(at(from).x - at(to).x) < 1e-6;
                // Across the whole canvas, at any zoom
                const p = at(from);
                const a = upright ? { x: p.x, y: 0 } : { x: 0, y: p.y };
                const b = upright
                    ? { x: p.x, y: view.height }
                    : { x: view.width, y: p.y };
                return (
                    <g key={i} data-testid="fieldShapeGuide">
                        <line
                            x1={a.x}
                            y1={a.y}
                            x2={b.x}
                            y2={b.y}
                            stroke={GUIDE_CASING}
                            strokeWidth={GUIDE_CASING_WIDTH}
                        />
                        <line
                            x1={a.x}
                            y1={a.y}
                            x2={b.x}
                            y2={b.y}
                            stroke={GUIDE_INK}
                            strokeWidth={GUIDE_WIDTH}
                        />
                    </g>
                );
            })}
            {drawing.guideEdges?.map(({ from, to }, i) => {
                const a = at(from);
                const b = at(to);
                return (
                    <line
                        key={i}
                        x1={a.x}
                        y1={a.y}
                        x2={b.x}
                        y2={b.y}
                        stroke={GUIDE_INK}
                        strokeWidth={GUIDE_EDGE_WIDTH}
                        strokeLinecap="round"
                        data-testid="fieldShapeGuideEdge"
                    />
                );
            })}
            {drawing.guideMarks?.map((point, i) => {
                // A turned box's corner or a center on the line: no side shows it, so a ring does
                const p = at(point);
                return (
                    <circle
                        key={i}
                        cx={p.x}
                        cy={p.y}
                        r={GUIDE_MARK_RADIUS}
                        fill="none"
                        stroke={GUIDE_INK}
                        strokeWidth={GUIDE_MARK_WIDTH}
                        data-testid="fieldShapeGuideMark"
                    />
                );
            })}
            <g transform={transform}>
                <ShapeOnGuides
                    drawing={drawing}
                    theme={theme}
                    spotShape={spotShape}
                />
            </g>
            {drawing.groupLabels &&
                placeGroupLabels(
                    drawing.groupLabels,
                    at,
                    GROUP_RING_RADIUS * z,
                    // Clear of the spots' names, drawn above them
                    drawing.labels?.length ? SPOT_LABEL_PX + 1 : 0,
                ).map(({ at: p, text, color, seam }, i) => (
                    <GroupGapLabel
                        key={`group-${i}`}
                        text={text}
                        at={p}
                        color={color}
                        seam={seam}
                    />
                ))}
            {drawing.offsetStep && (
                <OffsetStep
                    step={drawing.offsetStep}
                    at={at}
                    // Clear of the spots' names, drawn above them
                    abovePx={drawing.labels?.length ? SPOT_LABEL_PX + 1 : 0}
                />
            )}
            {drawing.rowsGap && <RowsGapMark gap={drawing.rowsGap} at={at} />}
            {drawing.labels?.map(({ at: point, text }, i) => {
                const p = at(point);
                return (
                    <text
                        key={i}
                        x={p.x}
                        y={p.y - (SPOT_RADIUS + 2) * z}
                        fontSize={SPOT_LABEL_PX}
                        className="font-sans"
                        textAnchor="middle"
                        fill={shape}
                        // Picking by hand, the names step back with the spots
                        opacity={
                            drawing.pick?.front === "marchers"
                                ? 0.35
                                : undefined
                        }
                        data-testid="fieldShapeSpotLabel"
                    >
                        {text}
                    </text>
                );
            })}
            {/* Picking by hand (09-who-goes-where.md): each marcher's name where it starts, the
                spots left bare; they step back with the marchers */}
            {drawing.pick?.names.map(({ at: point, text, done }, i) => {
                const p = at(point);
                return (
                    <text
                        key={`name${i}`}
                        x={p.x}
                        y={p.y - (DOT_RADIUS + 3) * z}
                        fontSize={SPOT_LABEL_PX}
                        className="font-sans"
                        textAnchor="middle"
                        fill={shape}
                        stroke={haloOf(theme)}
                        strokeWidth={3}
                        paintOrder="stroke"
                        opacity={
                            done
                                ? PICK_PAIRED_GHOST_OPACITY
                                : drawing.pick?.front === "spots"
                                  ? 0.35
                                  : undefined
                        }
                        data-testid="fieldShapePickName"
                    >
                        {text}
                    </text>
                );
            })}
            {/* Picking by hand (09-who-goes-where.md): each pair made, numbered at both ends in
                the order picked, then each pick waiting for a partner, and the name of what a
                press would pick */}
            {drawing.pick?.marks.map(({ at: point, text }, i) => {
                const p = at(point);
                return (
                    <text
                        key={`pick${i}`}
                        x={p.x - (DOT_RADIUS + 3) * z}
                        y={p.y + 4}
                        fontSize={SPOT_LABEL_PX + 2}
                        fontWeight={700}
                        className="font-sans"
                        textAnchor="end"
                        fill={shape}
                        stroke={haloOf(theme)}
                        strokeWidth={3}
                        paintOrder="stroke"
                        data-testid="fieldShapePickMark"
                    >
                        {text}
                    </text>
                );
            })}
            {drawing.pick?.hover &&
                (() => {
                    const p = at(drawing.pick.hover.at);
                    return (
                        <text
                            x={p.x}
                            y={p.y + (DOT_RADIUS * 2 + 2) * z + SPOT_LABEL_PX}
                            fontSize={SPOT_LABEL_PX}
                            fontWeight={600}
                            className="font-sans"
                            textAnchor="middle"
                            fill={shape}
                            stroke={haloOf(theme)}
                            strokeWidth={3}
                            paintOrder="stroke"
                            data-testid="fieldShapePickHoverLabel"
                        >
                            {drawing.pick.hover.text}
                        </text>
                    );
                })()}
            {drawing.knob &&
                (() => {
                    const a = at(drawing.knob.stem);
                    const b = at(drawing.knob.at);
                    return (
                        <g data-testid="fieldShapeKnob" style={controls}>
                            <line
                                x1={a.x}
                                y1={a.y}
                                x2={b.x}
                                y2={b.y}
                                stroke="white"
                                strokeWidth={KNOB_STEM_CASING}
                            />
                            <line
                                x1={a.x}
                                y1={a.y}
                                x2={b.x}
                                y2={b.y}
                                stroke={shape}
                                strokeWidth={KNOB_STEM_WIDTH}
                            />
                            <circle
                                cx={b.x}
                                cy={b.y}
                                r={KNOB_RADIUS}
                                fill={PIVOT_COLOR}
                                stroke={CONTROL_INK}
                                strokeWidth={KNOB_RING}
                            />
                            <circle
                                cx={b.x}
                                cy={b.y}
                                r={KNOB_PIP}
                                fill="white"
                            />
                        </g>
                    );
                })()}
            {drawing.handles.map((point, i) => {
                const p = at(point);
                return (
                    <rect
                        key={i}
                        x={p.x - half}
                        y={p.y - half}
                        width={SHAPE_HANDLE_SIZE}
                        height={SHAPE_HANDLE_SIZE}
                        fill="white"
                        stroke={shape}
                        strokeWidth={SHAPE_HANDLE_WIDTH}
                        style={controls}
                        data-testid="fieldShapeHandle"
                    />
                );
            })}
            {drawing.selectedHandles?.map((point, i) => {
                const p = at(point);
                return (
                    <rect
                        key={i}
                        x={p.x - half}
                        y={p.y - half}
                        width={SHAPE_HANDLE_SIZE}
                        height={SHAPE_HANDLE_SIZE}
                        fill={shape}
                        stroke={shape}
                        strokeWidth={SHAPE_HANDLE_WIDTH}
                        style={controls}
                        data-testid="fieldShapeSelectedHandle"
                    />
                );
            })}
            {drawing.barHandles?.map(({ at: point, from }, i) => {
                const p = at(point);
                const a = at(from);
                return (
                    <g
                        key={i}
                        style={controls}
                        data-testid="fieldShapeBarHandle"
                    >
                        <line
                            x1={a.x}
                            y1={a.y}
                            x2={p.x}
                            y2={p.y}
                            stroke={shape}
                            strokeWidth={BAR_LINE_WIDTH}
                        />
                        <circle
                            cx={p.x}
                            cy={p.y}
                            r={BAR_HANDLE_RADIUS}
                            fill={shape}
                            stroke="white"
                            strokeWidth={SHAPE_HANDLE_WIDTH}
                        />
                    </g>
                );
            })}
            {drawing.centerDot &&
                (() => {
                    const p = at(drawing.centerDot);
                    return (
                        <circle
                            cx={p.x}
                            cy={p.y}
                            r={CENTER_DOT_RADIUS}
                            fill="white"
                            stroke={CONTROL_INK}
                            strokeWidth={CENTER_DOT_EDGE}
                            style={controls}
                            data-testid="fieldShapeCenterDot"
                        />
                    );
                })()}
            {/* A line's bend points, squares as a path's points are; the round spots beside them
                (addHandles) are where to grab it for a new bend (round 3) */}
            {drawing.adjustHandles?.map(({ at: point, selected }, i) => {
                const p = at(point);
                return (
                    <rect
                        key={`adjust${i}`}
                        x={p.x - half}
                        y={p.y - half}
                        width={SHAPE_HANDLE_SIZE}
                        height={SHAPE_HANDLE_SIZE}
                        fill={selected ? shape : "white"}
                        stroke={shape}
                        strokeWidth={SHAPE_HANDLE_WIDTH}
                        style={controls}
                        data-testid="fieldPathAdjustKey"
                        data-selected={selected ? "true" : undefined}
                    />
                );
            })}
            {drawing.addHandles?.map((point, i) => {
                const p = at(point);
                return (
                    <circle
                        key={i}
                        cx={p.x}
                        cy={p.y}
                        r={ADD_HANDLE_RADIUS}
                        fill="white"
                        stroke={shape}
                        strokeWidth={SHAPE_HANDLE_WIDTH}
                        style={controls}
                        data-testid="fieldShapeAddHandle"
                    />
                );
            })}
            {drawing.pivotMark && (
                <PivotCrosshair
                    at={at(drawing.pivotMark)}
                    style={controls}
                    testId="fieldShapePivotMark"
                />
            )}
            {drawing.pivotPreview && (
                <PivotCrosshair
                    at={at(drawing.pivotPreview)}
                    halo
                    testId="fieldShapePivotPreview"
                />
            )}
            {drawing.pivot &&
                (() => {
                    const a = at(drawing.pivot.at);
                    const b = at(drawing.pivot.to);
                    return (
                        <g data-testid="fieldShapePivot">
                            <line
                                x1={a.x}
                                y1={a.y}
                                x2={b.x}
                                y2={b.y}
                                stroke={PIVOT_COLOR}
                                strokeWidth={ROTATE_LINE_WIDTH}
                                strokeDasharray="4 3"
                            />
                            <circle
                                cx={a.x}
                                cy={a.y}
                                r={PIVOT_RADIUS}
                                fill={PIVOT_COLOR}
                                stroke="black"
                                strokeWidth={1}
                            />
                        </g>
                    );
                })()}
            {drawing.mirror && (
                <MirrorMark mirror={drawing.mirror} at={at} view={view} />
            )}
            {/* The guides' names last, over every line, edge and spot, so nothing crosses
                their text (owner on #427) */}
            <GuideLabels guides={drawing.guides} at={at} view={view} />
            {drawing.mirror && (
                <MirrorLabels mirror={drawing.mirror} at={at} view={view} />
            )}
        </g>
    );
}

/** A readout's solid pill, with the held-roles chip stacked under it, never over it */
function PointerTipStack({
    text,
    testId,
    opacity,
}: {
    text: string;
    testId: string;
    opacity?: number;
}) {
    return (
        <div className="flex flex-col items-start gap-4" style={{ opacity }}>
            <div
                className="rounded-6 border-stroke bg-bg-1 bg-modal text-text shadow-modal inline-flex items-center gap-2 border px-6 py-2 whitespace-nowrap tabular-nums"
                style={{ fontSize: TIP_PX }}
                data-testid={testId}
            >
                <GlyphText text={text} size={12} />
            </div>
            <HeldRolesChipBelowTip />
        </div>
    );
}

/**
 * A readout by the pointer, at `p` in element px: a solid pill, so it reads over any part of the
 * field (owner), with the held-roles chip stacked under it. Below and right of a mouse pointer;
 * above a finger, clear of it.
 */
function PointerTip({
    at: p,
    text,
    touch,
    testId,
    opacity,
}: {
    at: { x: number; y: number };
    text: string;
    touch: boolean;
    testId: string;
    opacity?: number;
}) {
    const view = useFieldViewStore();
    const stack = (
        <PointerTipStack text={text} testId={testId} opacity={opacity} />
    );
    if (touch) {
        // Over the whole field, so the stack can center above the finger and stay inside the
        // field's edges
        return (
            <foreignObject x={0} y={0} width={view.width} height={view.height}>
                <div className="relative h-full w-full">
                    <ClearOfFinger
                        finger={p}
                        bounds={{ width: view.width, height: view.height }}
                    >
                        {stack}
                    </ClearOfFinger>
                </div>
            </foreignObject>
        );
    }
    return (
        <foreignObject
            x={p.x + TIP_OFFSET_PX}
            y={p.y + TIP_OFFSET_PX}
            width={TIP_BOX.width}
            height={TIP_BOX.height}
            overflow="visible"
        >
            {stack}
        </foreignObject>
    );
}

/** The squares around the marchers a marquee or lasso would change: 1.5 CSS px, clear of the ring */
const AREA_MARK_WIDTH = 1.5;
const AREA_MARK_GAP = 1.5;
/** A lasso that wouldn't close if released now shows what it would take this faintly */
const AREA_OPEN_OPACITY = 0.55;

/** Whether an area shape has marchers to preview (and so a count by the pointer). */
export function areaHasPreview(area: AreaShape | null): boolean {
    return (area?.preview.ids.length ?? 0) > 0;
}

/**
 * While a marquee or lasso is drawn: a small square around each marcher releasing it would change
 * (select, add, or take out), in the area's color, and how many by the pointer, so it's clear when
 * a marcher registers. Faint while a lasso wouldn't close.
 */
function AreaPreviewMarks({
    area,
    theme,
    touch,
    isItem,
}: {
    area: AreaShape;
    theme: FieldTheme;
    touch: boolean;
    /** Whether a marcher row is a prop or equipment, counted apart (props epic) */
    isItem: (id: number) => boolean;
}) {
    const { t } = useTranslate();
    const view = useFieldViewStore();
    const { preview } = area;
    if (preview.ids.length === 0) return null;
    const opacity =
        area.kind === "lasso" && !area.closes ? AREA_OPEN_OPACITY : undefined;
    // Just outside where a selected marcher's ring would be
    const half =
        ringReach(view.zoom) * view.zoom + AREA_MARK_GAP + AREA_MARK_WIDTH / 2;
    const squares: string[] = [];
    for (let i = 0; i < preview.ids.length; i++) {
        const p = fieldToElement(
            view,
            preview.positions[i * 2],
            preview.positions[i * 2 + 1],
        );
        squares.push(
            `M${p.x - half} ${p.y - half}h${half * 2}v${half * 2}h${-half * 2}z`,
        );
    }
    const props = preview.ids.filter(isItem).length;
    const count = preview.ids.length - props;
    const choice =
        preview.choice === "add"
            ? "add"
            : preview.choice === "subtract"
              ? "subtract"
              : "select";
    // Marchers and props counted apart, as the inspector does ("8 marchers and 1 prop")
    const text =
        props === 0
            ? t(`field.areaCount.${choice}`, { count })
            : count === 0
              ? t(`field.areaCount.${choice}Props`, { props })
              : t(`field.areaCount.${choice}Both`, { marchers: count, props });
    return (
        <g data-testid="fieldAreaPreview" opacity={opacity}>
            <path
                d={squares.join("")}
                fill="none"
                stroke={rgbaToString(theme.shape)}
                strokeWidth={AREA_MARK_WIDTH}
                strokeDasharray={area.subtract ? "3 2" : undefined}
            />
            <PointerTip
                at={fieldToElement(view, preview.pointer.x, preview.pointer.y)}
                text={text}
                touch={touch}
                testId="fieldAreaCount"
            />
        </g>
    );
}
