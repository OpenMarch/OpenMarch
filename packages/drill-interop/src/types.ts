/**
 * Normalized, vendor-neutral representation of a drill produced by a third-party
 * drill-design tool and read from a drill interchange package (`.3dz`).
 *
 * All coordinates are expressed in the source tool's own units (steps measured
 * from the center of the field). Consumers are responsible for converting these
 * into their own coordinate space using {@link DrillFieldBorder}.
 */
export interface DrillShow {
    /** Human-readable show title, when present in the document. */
    title?: string;
    /** Every performer in the cast, in document order. */
    performers: DrillPerformer[];
    /** Prop markers discovered from non-cast coordinate records. */
    props: DrillPerformer[];
    /** Performers present in page frames but absent from the cast list. */
    supplemental: DrillPerformer[];
    /** Ordered formations ("sets"), each with the coordinates that define it. */
    sets: DrillSet[];
    /** The field boundary rectangle the coordinates are measured against. */
    field: DrillFieldBorder;
    /**
     * The full source grid: step ratio, sidelines, hashes, and yard lines. Used
     * to convert coordinates by true step size and to reconstruct the field the
     * drill was designed on.
     */
    grid: DrillGrid;
    /**
     * Show-level production notes (a closing credit / thank-you block), when the
     * document carries one. Not tied to any set.
     */
    productionNotes?: string;
    /** Total number of counts (beats) in the show, across all sets. */
    totalCounts: number;
    /**
     * Counts that follow the last set (a closing hold the source times but
     * draws no set for). Included in {@link totalCounts}.
     */
    trailingCounts?: number;
    /**
     * Per-count audio timestamps from the document's `SYNC` chunk, when present.
     * Used to build real beat durations and align the imported audio.
     */
    audioSync?: DrillAudioSync;
    /** Embedded show audio, when the package includes it. */
    audio?: DrillAudio;
    /** Embedded field-surface image, when the package includes it. */
    surface?: DrillImage;
    /**
     * What performers do besides walking (turn, kneel, switch equipment), in
     * count order, when the source records it. Each performer's state at the
     * first set comes first, at count 0.
     */
    changes?: DrillPerformerChange[];
}

/** What a performer holds, by kind: a horn (winds), a drum (battery), guard equipment or nothing. */
export type DrillCarry =
    | "winds"
    | "battery"
    | "flag"
    | "rifle"
    | "sabre"
    | "none";

/**
 * Something a performer does from a count on, besides walking. `count` is a
 * moment in counts from the first set (0): the move into set `i` ends on
 * `sets[i].startCount`.
 */
export type DrillPerformerChange =
    | {
          kind: "facing";
          performerId: string;
          count: number;
          /**
           * Where the performer faces from here on, in degrees: 0 the audience,
           * 90 the audience's right (+x), 180 the back sideline, 270 the left.
           */
          degrees: number;
      }
    | {
          kind: "animation";
          performerId: string;
          count: number;
          /** The source's name for it, e.g. `"Kneel 3"` */
          name: string;
          /** When it ends: the next animation, or the end of the move it's in. */
          until: number;
      }
    | {
          kind: "equipment";
          performerId: string;
          count: number;
          /** What the performer holds from here on; undefined when the source's id isn't known. */
          carry?: DrillCarry;
          /** The source's own id for the equipment. */
          source: string;
      };

/**
 * Audio alignment from a `SYNC` chunk: seconds into the audio file when each
 * count occurs (`timestamps[i]` ↔ count `i`).
 */
export type DrillAudioSync = {
    /** Source-tool path to the audio file (informational). */
    path: string;
    timestamps: number[];
};

/** A single performer/marcher in the cast. */
export interface DrillPerformer {
    /** Stable identifier used to join a performer to their per-set coordinates. */
    id: string;
    /** Drill label shown to the user, e.g. `"T3"`, `"G10"`. */
    label: string;
    /** Parsed alphabetic prefix from {@link label}, e.g. `"TS"`. */
    drill_prefix: string;
    /** Parsed numeric suffix from {@link label}, e.g. `3`. */
    drill_order: number;
    /** Instrument or role as the source names it, e.g. `"Alto Sax"`, when known. */
    section?: string;
    /** Performer's name, when the source stores one. */
    name?: string;
    /** Display color as CSS, e.g. `"rgb(255, 0, 255)"`, when the source sets one. */
    color?: string;
    /** For a prop: its box, in source units (width along X, depth along Y). */
    propSize?: { width: number; depth: number; height: number };
}

/** A formation the performers move between. */
export interface DrillSet {
    /** The set's display name, e.g. `"91-94"` or `"130"`. */
    name: string;
    /**
     * The count (beat) index, from the start of this document, at which the set
     * is reached. The first set is `0`.
     */
    startCount: number;
    /**
     * Counts from the previous set's arrival to this set's arrival (0 for the
     * first set). In OpenMarch the first page is a 0-count anchor; these counts
     * land on the *next* page (transition to this set).
     */
    counts: number;
    /**
     * When true, this set is a lettered page after the set before it (`1A`, `54B`): OpenMarch's
     * `pages.is_subset`. In `.3dz` files it marks a labeled hold; in `.drl` files a subset can
     * move.
     */
    isSubset: boolean;
    /** Optional director note attached to the set. */
    notes?: string;
    /** Performer id -> position at this set, in source field units. */
    coordinates: Record<string, DrillPoint>;
    /** Tempo of the counts into this set, in beats per minute, when known. */
    tempo?: number;
    /**
     * Drawn paths for the move into this set, by performer id. A performer
     * with no entry walks straight from the previous set at an even pace.
     */
    paths?: Record<string, DrillPath>;
    /** Groups that follow the leader in the move into this set. */
    followTheLeader?: DrillFollowGroup[];
    /** Shapes (forms) the source drew at this set and the performers on them. */
    forms?: DrillForm[];
}

/**
 * One performer's drawn walk during one move: a start and a chain of straight
 * and cubic Bézier segments, each with the share of the move's counts at which
 * the performer reaches its end. Between those times the performer keeps an
 * even pace along the segment. Coordinates are source units, like
 * {@link DrillPoint}.
 */
export interface DrillPath {
    from: DrillPoint;
    segments: DrillPathSegment[];
}

export type DrillPathSegment =
    | { kind: "line"; to: DrillPoint; at: number }
    | {
          kind: "cubic";
          c1: DrillPoint;
          c2: DrillPoint;
          to: DrillPoint;
          at: number;
      };

/**
 * Performers who walk one shared trail in a move, each through the spots of
 * those ahead of it.
 */
export interface DrillFollowGroup {
    /** Performer ids from the tail (last in line) to the leader (first). */
    performerIds: string[];
    /**
     * The shared trail, tail end first, through every member's path. Points sampled along a
     * curve are `smooth`; the rest are corners.
     */
    trail: DrillTrailPoint[];
}

/** A point of a follow-the-leader trail: a corner, or a point along a curve. */
export type DrillTrailPoint = DrillPoint & { smooth?: true };

/** A shape the source drew and spaced performers on. */
export interface DrillForm {
    name: string;
    /** `curve`: a curved or straight line; `path`: a drawn path of segments. */
    kind: "curve" | "path";
    /** The shape's outline as a polyline, in source units. */
    outline: DrillPoint[];
    /** Performer ids on the shape, in slot order. */
    performerIds: string[];
}

/** A position in the source tool's field units, measured from field center. */
export interface DrillPoint {
    /** Left/right, positive toward the audience's right. */
    x: number;
    /**
     * Front/back, positive toward the **front** (audience) sideline — the
     * opposite of OpenMarch, which measures negative toward the back. The
     * importer measures from the front sideline with `frontSidelineUnits`.
     */
    y: number;
}

/** The field boundary the source coordinates are measured against. */
export interface DrillFieldBorder {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
}

/**
 * The full source grid definition, in the source tool's field units. Everything
 * needed to convert coordinates into real steps and to reconstruct the field the
 * drill was designed on. Distances multiply by {@link stepsPerUnitX}/
 * {@link stepsPerUnitY} to become 8-to-5 steps.
 */
export interface DrillGrid {
    /** The field boundary rectangle, in source units. */
    border: DrillFieldBorder;
    /** Steps per source unit on the X (left/right) axis, e.g. `1.6` for 8-to-5. */
    stepsPerUnitX: number;
    /** Steps per source unit on the Y (front/back) axis. */
    stepsPerUnitY: number;
    /**
     * Y positions of the horizontal major lines (the sidelines), in source
     * units. The source measures Y positive toward the audience, so the
     * **largest** is the front sideline and the smallest is the back — the
     * opposite of OpenMarch. Never read these by index; use
     * `frontSidelineUnits` / `backSidelineUnits`, which encode the rule.
     */
    sidelinesY: number[];
    /** Y positions of the hash lines, in source units. */
    hashesY: number[];
    /** X positions of the vertical major lines (yard lines), in source units. */
    yardLinesX: number[];
    /** Measurement system implied by the source grid's unit token. */
    measurementSystem: "imperial" | "metric";
    /** Grid template name, e.g. `"default"`, when present. */
    templateName?: string;
    /** Field-surface image file name, when the grid references one. */
    surfaceImageName?: string;
}

/** An embedded image extracted from the package. */
export interface DrillImage {
    /** Original file name within the package. */
    name: string;
    /** Raw file bytes. */
    data: Uint8Array;
}

/** Embedded audio extracted from the package. */
export interface DrillAudio {
    /** Original file name within the package. */
    name: string;
    /** Raw file bytes. */
    data: Uint8Array;
}
