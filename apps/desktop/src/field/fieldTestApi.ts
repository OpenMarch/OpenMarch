/**
 * The field test API: one read-only view of the field for the browser scenario
 * harness (`e2e/browser`), so the same scenarios run against any field renderer.
 *
 * It says what the field shows, never how it's drawn. Keep this file free of
 * renderer imports: each field renderer implements it and installs it with
 * `installFieldTestApi`.
 *
 * Units: field positions are in field units, as the timeline stores them.
 * Screen positions are CSS pixels in the window's viewport, ready for mouse
 * events.
 */

import type { FieldQuality, GlKind, LowQualityReason } from "./fieldQuality";

/** A point in viewport CSS pixels. */
export type ScreenPoint = { x: number; y: number };

export type FieldTestMarcher = {
    id: number;
    /** The marcher's label text, as drawn on the field (its drill number). */
    label: string;
    /**
     * The equipment icon drawn after the label at the beat shown ("Rifle"), for whom the
     * Equipment icons setting shows one (#992); "" for none.
     */
    equipmentIcon: string;
    /**
     * The pip drawn beside the dot while the Equipment tab is open (UI-35): the lane tone of what
     * a cue has them hold on the count shown ("flag", "rifle", "none"); "" for no pip (on their
     * own instrument, the tab closed, or hidden).
     */
    equipmentPip: string;
    /**
     * Which way the field's facing caret points for them (fork #1316), in unwrapped degrees (0
     * front, 90 side 2), or null for no caret (Show facing off, a prop, or hidden)
     */
    facing: number | null;
    /**
     * How far its label is drawn from its usual place round the dot, in field units: moved to the
     * dot's other side, off its facing caret (fork #1316). 0, 0 when it isn't moved.
     */
    labelMoved: { x: number; y: number };
    /** Where the dot is drawn, in field units. */
    x: number;
    y: number;
    /** The dot's center in the viewport. */
    screen: ScreenPoint;
    /** False when the dot is scrolled out of the visible field. */
    onScreen: boolean;
    /** How the marcher is drawn: its appearance at the beat shown. */
    look: FieldTestLook;
    /**
     * Drawn dimmed because it's outside the isolated move (UI-9), the open shape, or the
     * spotlight while who goes where is picked by hand (`fieldSpotlight.ts`); a dimmed
     * marcher can't be selected.
     */
    dimmed: boolean;
    /**
     * How opaque the dot is drawn: 1, dimmed by isolation, a faint dot outside an open shape or
     * off the field but shown anyway (a Visible cue, #1245), fainter outside the spotlight while
     * who goes where is picked by hand, or 0 for the open shape's own marchers once it's drawn
     * (#417) and for one off the field and not shown.
     */
    opacity: number;
    /** Whether its label is drawn (not for an open shape's faint or hidden marchers) */
    labelShown: boolean;
    /**
     * Drawn Not defined (a dashed edge) because nothing decides its position on the count shown:
     * no move it's walking or arriving in, no Held hold (#478, holds
     * decisions 8 and 9). Reports the drawn look: false while playing, and false when dimmed,
     * which takes over. A Not defined marcher can still be selected.
     */
    notDefined: boolean;
    /**
     * Its label is drawn bold: on a keyframe (a coordinate of its own on the count shown), while
     * playing, or dimmed. Off a keyframe the label is lighter, whether walking, Held or Not
     * defined (#478).
     */
    labelBold: boolean;
};

/**
 * A marcher's look on the field. Colors are `rgba(r, g, b, a)` as
 * `rgbaToString` writes them.
 */
export type FieldTestLook = {
    /**
     * False for a hidden marcher (off the field by a Visible cue, or an appearance's `visible`):
     * neither its dot nor its label is drawn.
     */
    visible: boolean;
    labelVisible: boolean;
    shape: "circle" | "square" | "triangle" | "x";
    /** The dot's fill; an X's line color. */
    fill: string;
    /** The dot's outline; null for an X, which is lines only. */
    outline: string | null;
    labelColor: string;
};

export type FieldTestHandle =
    | "nw"
    | "n"
    | "ne"
    | "e"
    | "se"
    | "s"
    | "sw"
    | "w"
    | "rot";

/**
 * What the user is doing on the field right now. `shape` covers the whole
 * shape tool, from opening it until it places or cancels; `box` is a drag on a
 * selected placed box (its handles, or inside it); `prop` the prop tool, from
 * the Props panel's Draw until it's turned off.
 */
export type FieldTestGesture =
    | "marquee"
    | "lasso"
    | "move"
    | "scale"
    | "rotate"
    | "pivot"
    | "pan"
    | "shape"
    | "box"
    | "prop"
    /** The path pen drawing a path, or a path's corner dragged (pathways step 1) */
    | "path"
    /** Set order sweeping through a line's marchers (pathways step 4g) */
    | "order";

/** How the field draws on this machine (the new field only, #205). */
export type FieldTestQuality = {
    /** `low` in low-quality mode. */
    mode: FieldQuality["mode"];
    /** Why it's in low-quality mode, or null at full quality. */
    reason: LowQualityReason | null;
    /** What draws WebGL: a GPU, software, or nothing; null before it's known. */
    gl: GlKind | null;
    /** The WebGL renderer string, when there's WebGL. */
    renderer: string | null;
    /** Device pixels per CSS pixel the field draws at; null with no canvas. */
    pixelRatio: number | null;
    /** Marcher labels are hidden below this many CSS pixels per em. */
    labelsHiddenBelow: number;
    /** The field's WebGL context is lost and not yet recovered. */
    contextLost: boolean;
};

export interface FieldTestApi {
    /** Every marcher on the field, hidden ones included (`look.visible`). */
    marchers(): FieldTestMarcher[];
    /** The ids of the selected marchers, ascending. */
    selection(): number[];
    /**
     * `zoom` is screen pixels per field unit; `pan` is where field point (0, 0)
     * sits, in CSS pixels from the field's top-left corner. `turn`: how the field is drawn turned,
     * in quarter turns clockwise (`fieldViewTurns.ts`).
     */
    viewport(): {
        zoom: number;
        pan: { x: number; y: number };
        turn: number;
        /** The field and the strips beside it as drawn, in field units: what a fit shows whole */
        field?: { width: number; height: number };
        /**
         * A fit to the pane's new height is waiting for a press on the field to be over
         * (`fieldNavigation.ts`): the view is about to change
         */
        settling?: boolean;
    };
    /** The selection box's handles, or null when none are shown. */
    handles(): Record<FieldTestHandle, ScreenPoint> | null;
    /**
     * A plain selection's pivot crosshair, in the viewport, with where it is in field units and
     * whether it's out of the center; null when none is shown.
     */
    selectionPivot?(): {
        screen: ScreenPoint;
        x: number;
        y: number;
        own: boolean;
    } | null;
    /** The gesture in progress, or null. */
    activeGesture(): FieldTestGesture | null;
    /** The id of the page the field shows, or null before one is shown. */
    pageId(): number | null;
    /** How the field draws on this machine. Only the new field has quality modes. */
    quality?(): FieldTestQuality;
    /**
     * Where the show's field image is drawn, in field units, and how opaque;
     * null when none is shown (no image, hidden, or not loaded yet).
     */
    fieldImage(): FieldTestImage | null;
    /**
     * What the shape tool, or a selected placed box, draws over the field
     * (#204), or null when neither is on the field.
     */
    shapeOverlay?(): FieldTestShapeOverlay | null;
    /**
     * False while the edited shape's marchers (their dots, labels and paths,
     * and the shape's spots and walks) are hidden so the shape is seen on its
     * own (#558, H). Everyone else, and the start ghosts, still show: read
     * who's hidden from each marcher's `opacity` (0)
     */
    marchersShown?(): boolean;
    /** The placed boxes outlined on the field (the View tab's Shapes setting). */
    placedBoxes?(): FieldTestPlacedBox[];
    /**
     * The props and equipment drawn (C2.1), by ascending marcher id. Items Off
     * field at the beat shown, or hidden by the user, are left out.
     */
    items?(): FieldTestItem[];
    /** The prop tool while it's on, or null when it's off (C2.1). */
    propTool?(): FieldTestPropTool | null;
    /** The Edit field mode (#824) while it's on, or null when it's off. */
    fieldEdit?(): FieldTestFieldEdit | null;
}

/**
 * The Edit field mode as the field shows it (#824). Lines are the field's checkpoints; steps are
 * as stored (X from the center, side 1 negative; Y from the front, at most 0).
 */
export type FieldTestFieldEdit = {
    /** Edits on an X line also edit its twin across the center */
    mirror: boolean;
    /** Every line: X side 1 to side 2, then Y front to back */
    lines: {
        axis: "x" | "y";
        id: number;
        name: string;
        shortName: string;
        /** As readouts and lists name it ("S1 45", "50", "FH") */
        label: string;
        steps: number;
        visible: boolean;
        reference: boolean;
        /** The yard number painted for it, or null */
        fieldLabel: string | null;
        /** Picked */
        selected: boolean;
        /** Drawn picked: picked, or the twin of a picked line with mirror on */
        highlighted: boolean;
        /** A point on the line, in the middle of the field on screen, to press it */
        screen: ScreenPoint;
        /** Its tab on its ruler */
        tab: ScreenPoint;
    }[];
    /** Each ruler's long middle line, from end to end, in the viewport */
    rulers: Record<"x" | "y", { from: ScreenPoint; to: ScreenPoint }>;
    /** A drag in progress: where it would put its line(s), and whether it's over its ruler */
    drag: {
        kind: "add" | "move";
        axis: "x" | "y";
        steps: number;
        overRuler: boolean;
    } | null;
};

/** The prop tool as the field shows it. */
export type FieldTestPropTool = {
    outlineType: string;
    /** The Outline being drawn, in field units, or null before there's enough of it */
    preview: { points: { x: number; y: number }[]; closed: boolean } | null;
};

/** An item's Outline as the field draws it. */
export type FieldTestItem = {
    /** The item's marcher id */
    id: number;
    outlineType: string;
    /** In meters, with any size being dragged */
    width: number;
    depth: number;
    /** In degrees, clockwise on screen */
    rotation: number;
    /** Where the timeline (or a drag) has it, in field units */
    x: number;
    y: number;
    /** Its center in the viewport */
    screen: ScreenPoint;
    /** Locked: a click, drag or marquee on the field passes over it */
    locked?: boolean;
    /** A pit instrument's playing spot as drawn, in field units, or null for none */
    playingSpot?: { x: number; y: number } | null;
    /** Drawn as its built-in model from above (silhouette and edges), not as its Outline */
    drawnAsModel?: boolean;
};

/**
 * A shape drawn over the field: by the open shape tool, or a selected placed
 * box edited in place. Field positions are in field units.
 */
export type FieldTestShapeOverlay = {
    /** The shape's outline, a closed polygon; null before one is drawn. */
    outline: { x: number; y: number }[] | null;
    /** Where its marchers will stand. */
    spots: { x: number; y: number }[];
    /** From each marcher to its spot; empty during a gesture. */
    walks: { from: { x: number; y: number }; to: { x: number; y: number } }[];
    /** The hollow rings where its marchers start (at the start flag), field units. */
    rings: { x: number; y: number }[];
    /** How many group path lanes are drawn (pathways step 15) */
    lanes: number;
    /** Each lane as drawn, on screen (pathways step 3b) */
    laneLines: { x: number; y: number }[][];
    /** Adjust keys' handles, on screen */
    adjustHandles: { x: number; y: number }[];
    /** The rings round a group's members and selected marchers off it (pathways step 15) */
    memberRings: {
        at: { x: number; y: number };
        kind: "group" | "own" | "record";
        label: string;
    }[];
    /** Spots it leaves empty on purpose (an odd-count outline's gap), field units. */
    gaps: { x: number; y: number }[];
    /** Spots a paste leaves empty (#961) */
    emptySpots: { x: number; y: number }[];
    /** Circles it's drawn on (an Arc's whole circle, #634), field units. */
    construction: {
        center: { x: number; y: number };
        rx: number;
        ry: number;
        rotation: number;
        /** Whether the circle itself is drawn (the Guides menu's Circle, #634) */
        shown: boolean;
        /** The ends its angle lines run through from its center (#634), field units; none when hidden */
        spokes: { x: number; y: number }[];
    }[];
    /** Its handles, in the viewport. */
    handles: ScreenPoint[];
    /** Its handles that add a point (a line's segment midpoints, #524), in the viewport. */
    addHandles: ScreenPoint[];
    /** Handles selected by a click (a line's point, #557), also in `handles` */
    selectedHandles: ScreenPoint[];
    /** The ends of a selected point's bar (its tangent, #557), each with the point it runs from */
    barHandles: { at: ScreenPoint; from: ScreenPoint }[];
    /** Drawing (a drag draws it) or open; null for a mode that doesn't say. */
    stage: "drawing" | "open" | null;
    /** The rotate knob and the center dot, in the viewport; null when not drawn. */
    knob: ScreenPoint | null;
    centerDot: ScreenPoint | null;
    /** The pivot's crosshair once it's out of the center (#350), or null at the center */
    pivotMark: ScreenPoint | null;
    /** The pivot a cell of the editor's pivot menu points at (#437), in field units; null without one */
    pivotPreview: { x: number; y: number } | null;
    /**
     * A mirrored paste's mirror point (Paste mirrored): where it is in field units and in the
     * viewport, which ways it mirrors, and the names shown for its lines; null without one
     */
    mirror: {
        at: { x: number; y: number };
        screen: ScreenPoint;
        across: boolean;
        deep: boolean;
        acrossLabel: string | null;
        deepLabel: string | null;
    } | null;
    /** Who will stand on each spot, as labeled. */
    labels: string[];
    /** The readout by the pointer during a gesture ("7½ × 2 steps · ↔ 2½ ↕ 2 apart"), or null. */
    tip: string | null;
    /** The spots are still gliding to where they're going after a change (#387). */
    gliding: boolean;
    /** The controls are faint: the pointer is away from the shape (#403). */
    calm: boolean;
    /** Guides along the field's lines the shape's edges are on, field units (#425). */
    guides: {
        from: { x: number; y: number };
        to: { x: number; y: number };
        label: string | null;
    }[];
    /** The shape's sides on a guide's line, drawn thicker, field units (#425). */
    guideEdges: {
        from: { x: number; y: number };
        to: { x: number; y: number };
    }[];
    /** The shape's corners or center on a guide with no side along it, ringed, field units (#446). */
    guideMarks: { x: number; y: number }[];
    /** The spots standing on a guide, tinted, field units (#425). */
    onGuides: { x: number; y: number }[];
    /**
     * While the editor's menu of a Line's interval groups is open: each spot ringed in its
     * group's color, field units, `faint` with no group pointed at, else that group `lit` and the
     * rest `dim`.
     */
    groupMarks: {
        x: number;
        y: number;
        shade: "faint" | "lit" | "dim";
        group: number;
    }[];
    /**
     * Each gap of the group pointed at, labeled with its interval ("3", "↔ 2½"), at its middle in
     * field units; a `seam` is where the group meets a neighbor, with the interval there.
     */
    groupLabels: { x: number; y: number; text: string; seam: boolean }[];
    /**
     * While a Line's Offset numbers are engaged or an end is dragged: the step from the first
     * marcher to the next, field units, across to `corner` then up or down to `to`, with its two
     * labels ("↔ 2", "↕ −1"). Null otherwise.
     */
    offsetStep: {
        from: { x: number; y: number };
        corner: { x: number; y: number };
        to: { x: number; y: number };
        across: string;
        deep: string;
    } | null;
    /**
     * While a Line's Rows apart or Slant number is engaged: the gap from the drawn row to the
     * next, field units, across to `corner` then along to `to`, with its labels ("4 steps apart",
     * "Slant 1" or null). Null otherwise.
     */
    rowsGap: {
        from: { x: number; y: number };
        corner: { x: number; y: number };
        to: { x: number; y: number };
        outward: { x: number; y: number };
        apart: string;
        slant: string | null;
    } | null;
};

/** A placed box outlined on the field. */
export type FieldTestPlacedBox = {
    /** Its recipe's id. */
    id: number;
    /** The label under it, such as "8 × 4". */
    label: string;
    /** Its outline's corners, in field units: left, top, right, bottom. */
    rect: { left: number; top: number; right: number; bottom: number };
};

export type FieldTestImage = {
    x: number;
    y: number;
    width: number;
    height: number;
    opacity: number;
};

declare global {
    // eslint-disable-next-line no-unused-vars
    interface Window {
        /** The field test API of the field on screen; see `fieldTestApi.ts`. */
        fieldTest?: FieldTestApi;
    }
}

/** Makes `api` the page's field test API (`window.fieldTest`). */
export function installFieldTestApi(api: FieldTestApi | undefined) {
    window.fieldTest = api;
}
