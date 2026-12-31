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
    /** Every performer in the cast, in document order, less the cast members that are props. */
    performers: DrillPerformer[];
    /**
     * Prop markers: non-cast markers discovered from their coordinate records, and any marker,
     * cast or not, whose settings give it a shape model and a size.
     */
    props: DrillPerformer[];
    /** Performers present in page frames but absent from the cast list. */
    supplemental: DrillPerformer[];
    /** Ordered formations ("sets"), each with the coordinates that define it. */
    sets: DrillSet[];
    /**
     * The number the source prints for the first set, less any letter (`43` for `43A`): a show in
     * parts starts each part where the last left off, and some shows open on a set 0. Undefined
     * when the file holds none.
     */
    firstSetNumber?: number;
    /** The first set's letter (`A` for `43A`), when it has one. */
    firstSetLetter?: string;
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
    /**
     * Total number of counts (beats) in the show, across all sets. A `.3dz` show counts its
     * frames, count 0 included, so it is one more than a `.drl` show's for the same pages; the
     * beats a show stores are the ones its pages cover, not this.
     */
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
    /** Every kept marker's position at every count. Only readers with per-count data fill it. */
    tracks?: DrillTracks;
    /**
     * Degrees a prop has turned since count 0, per count; atan2(dy, dx) in DrillPoint axes, in
     * steps (x and y scaled by the grid's steps per unit first), unwrapped. Relative to the prop's
     * {@link DrillPerformer.propAngle}.
     */
    propTurns?: Record<string, (number | null)[]>;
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
    /**
     * The source keeps performers' names apart from their instruments, so
     * {@link DrillPerformer.section} is never a person's name (a `.drl`).
     */
    namesKeptApart?: true;
    /** Every picture in the package except the field surface. */
    images?: DrillShowImage[];
    /** The show's palette as CSS rgb() strings, in file order. */
    palette?: string[];
    /** Written move instructions and who they are for. */
    continuity?: DrillContinuity[];
    /** Fixed codes for things the file holds that are not carried, e.g. "FAB1". */
    notCarried?: string[];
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
 * The instrument or guard equipment a performer holds, more exactly than its {@link DrillCarry}.
 * Generic names, as OpenMarch's sections name them, lower case.
 */
export type DrillInstrument =
    | "piccolo"
    | "flute"
    | "clarinet"
    | "bass clarinet"
    | "alto sax"
    | "tenor sax"
    | "bari sax"
    | "trumpet"
    | "mellophone"
    | "baritone"
    | "trombone"
    | "tuba"
    | "snare"
    | "tenors"
    | "bass drum"
    | "cymbals"
    | "flag"
    | "rifle"
    | "sabre"
    | "baton"
    | "drum major baton";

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
          /** Which instrument or guard equipment, when the source's id says; never for "none". */
          instrument?: DrillInstrument;
          /** The source's own id for the equipment. */
          source: string;
      }
    | {
          kind: "style";
          performerId: string;
          count: number;
          /** The source's own id for the march style (such as single or double time); names are not in the file. */
          source: string;
      }
    | {
          /**
           * The performer changes the picture they wear ({@link DrillPerformer.wornImage}). Only
           * changes after the start: the picture worn at the start is `wornImage`, not a change.
           */
          kind: "picture";
          performerId: string;
          count: number;
          /** The name of the {@link DrillShow.images} entry worn from here on */
          image: string;
      };

/**
 * The layer a package picture belongs to: the `package.ini` `[Files]` key that lists it, as a
 * stable name. `props` → `"prop"`, `fabric` → `"fabric"`, `ground` → `"ground"`, `floorCover` →
 * `"floorCover"`, `figurines` → `"figurine"`, `satelliteView` → `"satelliteView"`. A picture no
 * such key lists (or one listed only under another key) is `"unknown"`. The `surface` key's
 * picture is {@link DrillShow.surface}, not an image.
 */
export type DrillPictureRole =
    | "prop"
    | "fabric"
    | "ground"
    | "floorCover"
    | "figurine"
    | "satelliteView"
    | "unknown";

/** A picture bundled in the package, other than the field surface. */
export interface DrillShowImage {
    /** File name within the package. */
    name: string;
    /** Raw file bytes. */
    data: Uint8Array;
    role: DrillPictureRole;
}

/** One written move instruction (a continuity phrase). */
export interface DrillContinuity {
    text: string;
    /** Ids of the performers and props it is for, as the show names them. */
    performerIds: string[];
    /**
     * Index into {@link DrillShow.sets} of the set whose move holds the phrase's counts. Absent
     * when the counts span more than one move or fall in none.
     */
    setIndex?: number;
}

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
    /**
     * Instrument or role as the source names it, e.g. `"Alto Sax"`, when known. A `.3dz` has one
     * text for this that designers also type the performer's own name into.
     */
    section?: string;
    /** Performer's name, when the source stores one. */
    name?: string;
    /** Display color as CSS, e.g. `"rgb(255, 0, 255)"`, when the source sets one. */
    color?: string;
    /** For a prop: its box, in source units (width along X, depth along Y). */
    propSize?: { width: number; depth: number; height: number };
    /** Where propSize came from. Absent when propSize is absent. */
    propSizeSource?: "file" | "inferred";
    /** For a prop built from several markers: every marker id it replaces, its own first. */
    propParts?: string[];
    /**
     * The angle of a prop's own x axis (the direction propSize.width runs) on its first frame, in
     * degrees, atan2(dy, dx) measured in steps. A merged prop's comes from its members; a prop the
     * file sizes takes it from its starting facing, when that isn't toward the audience.
     */
    propAngle?: number;
    /**
     * For a prop the file sizes itself: the file turns it to another facing after the start. Only
     * that it does is kept, not when or how far.
     */
    propTurnsLater?: true;
    /** For a prop the file sizes itself: the source's built-in shape id. */
    propModel?: number;
    /** For a prop: the name of the {@link DrillShow.images} entry drawn on it. */
    propImage?: string;
    /**
     * For a performer: the name of the {@link DrillShow.images} entry they wear at the start, by
     * inference a uniform or costume picture (`FORMAT.md` §2.7). Later changes are `"picture"`
     * {@link DrillShow.changes}.
     */
    wornImage?: string;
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
     * `pages.is_subset`. In `.3dz` files it marks a labeled hold, or the set the reader adds for a
     * move after the last named set; in `.drl` files a subset can move.
     */
    isSubset: boolean;
    /** Optional director note attached to the set. */
    notes?: string;
    /**
     * Set by the reader when the file has no set here: the opening formation when the first set
     * comes later, or the last frame anyone moves after the last named set.
     */
    added?: true;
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
 * One performer's drawn walk during one move: a start and a chain of straight,
 * circular-arc and cubic Bézier segments, each with the share of the move's counts at which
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
    /**
     * A circular arc to `to`. `bend` is the signed sagitta over the chord in
     * {@link DrillPoint} axes, `0 < |bend| <= 1/2`, as the exact-path format's
     * `ExactArc` defines it: the apex is the chord's midpoint plus
     * `bend × chord length` along the chord direction turned +90°.
     */
    | { kind: "arc"; to: DrillPoint; bend: number; at: number }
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

/**
 * tracks[id][c]: the marker's position at count c, or null when that frame has no record for it.
 * Entries are the same point objects as the sets' coordinates: never mutate them.
 */
export type DrillTracks = Record<string, (DrillPoint | null)[]>;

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
 * {@link stepsPerUnitY} to become 8-to-5 steps, whatever step the drill was
 * designed in ({@link stepInches}).
 */
export interface DrillGrid {
    /** The field boundary rectangle, in source units. */
    border: DrillFieldBorder;
    /**
     * Eight-to-five steps (22.5 in) per source unit on the X (left/right) axis:
     * `1.6` on a grid measured in yards.
     */
    stepsPerUnitX: number;
    /** Eight-to-five steps per source unit on the Y (front/back) axis. */
    stepsPerUnitY: number;
    /**
     * The step the drill was designed in, in inches, side to side: `22.5` for
     * eight-to-five, `30` for the six-to-five step indoor floors often use.
     */
    stepInches: number;
    /**
     * Y positions of the horizontal major lines, in source units: the sidelines,
     * or on an indoor floor every labeled line front to back. The source measures Y positive toward the audience, so the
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
    /** Raw file bytes; none when it is {@link tooLarge}. */
    data: Uint8Array;
    /** Set when the package's music is too large to unzip, so `data` is empty. */
    tooLarge?: true;
}
