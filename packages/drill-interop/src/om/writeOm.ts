/**
 * A drill ({@link DrillShow}) as an OpenMarch show (`@openmarch/schema`): performers, pages,
 * tempo, coordinates and the performance area. What the format has no place for (props, audio,
 * the field image, the show's notes, the source's ids) comes back beside it as
 * {@link DrillOmExtras}.
 *
 * - Performers are the cast then the supplemental performers, numbered 1..N, without names.
 *   Props never are performers. A performer with no spot in any set is left out
 *   ({@link DrillOmExtras.unplaced}); every other one has a coordinate on every page.
 * - Pages are the ones the desktop importer makes (`planDrillImport.ts`): page 0 on the zero-length
 *   beat 0, one page per set after it, a zero-count set merged into the page before, and a
 *   lettered closing-hold page for {@link DrillShow.trailingCounts}.
 * - Source count `k` is beat `k + 1`.
 * - Coordinates are steps from the field's center, y up-field (`yOrigin: "center"`).
 * - A move with a drawn path ({@link DrillSet.paths}) is an exact path over the counts the
 *   performer moves: a hold at the start or end of the move is left to the page's stand-still
 *   rule, a hold in the middle stays a key span inside the path. One straight leg over the whole
 *   move is the page's own straight walk and is not written.
 */
import {
    checkExactPath,
    SCHEMA_VERSION,
    TICKS_PER_BEAT,
    type Coordinate,
    type ExactPath,
    type ExactPathEntry,
    type OpenMarchShowData,
    type Page,
    type PerformanceArea,
    type TempoSection,
    type XCheckpoint,
    type YCheckpoint,
} from "@openmarch/schema";
import {
    backSidelineUnits,
    fieldDepthSteps,
    frontSidelineUnits,
    xUnitsToSteps,
    yUnitsToStepsFromCenter,
} from "../coords";
import { drillPathToExactPath, type XY } from "../motion/exactPath";
import { audioOffsetSecondsFromSync } from "../sync";
import type {
    DrillAudio,
    DrillAudioSync,
    DrillGrid,
    DrillImage,
    DrillPerformer,
    DrillPerformerChange,
    DrillPath,
    DrillPoint,
    DrillSet,
    DrillShow,
} from "../types";

/** A {@link DrillPerformerChange} with the written performer's .om id */
export type OmPerformerChange = DrillPerformerChange extends infer C
    ? C extends DrillPerformerChange
        ? Omit<C, "performerId"> & { performerId: number }
        : never
    : never;

export interface DrillOmExtras {
    /** Renumbered performer id -> the source's id */
    sourceIds: Record<number, string>;
    /** Source ids of performers with no spot in any set: they are not written */
    unplaced: string[];
    /**
     * Coordinates filled for a page whose set has no spot for the performer: the spot of the
     * nearest earlier page that has one, else the first later one (the performer stands still)
     */
    heldSpots: number;
    /** Drawn paths not written because they break an exact-path rule (EP-…) */
    droppedPaths: number;
    /**
     * Drawn paths not written because they don't start on the performer's coordinate on the page
     * before, or don't end on the one on their own page (more than 0.01 step off): a zero-count
     * set merged into the page moved the performer, or the spot is one held for them
     */
    mismatchedPaths: number;
    props: {
        sourceId: string;
        label: string;
        /** The prop's box in steps: width along x, depth along y, height */
        size?: { width: number; depth: number; height: number };
        sizeSource?: DrillPerformer["propSizeSource"];
        /** The source's built-in shape id, for a prop the file sizes itself */
        model?: number;
        /** Name of the `images` entry drawn on the prop */
        image?: string;
        /** Source ids of the markers a prop built from several is made of, its own first */
        parts?: string[];
        /**
         * For a merged prop: the angle of its own x axis (the direction `size.width` runs) on its
         * first frame, in degrees measured in steps. Positive is counter-clockwise on the .om's
         * up-field y axis. Absent when the source gives the prop no angle.
         */
        angle?: number;
        /**
         * Degrees the prop has turned since count 0, per count (null where it has no position),
         * relative to `angle`. Positive is counter-clockwise on the .om's up-field y axis.
         */
        turns?: (number | null)[];
        /** The prop's position at each count, in source units; empty when the source has none */
        track: (DrillPoint | null)[];
    }[];
    audio?: DrillAudio;
    audioSync?: DrillAudioSync;
    surface?: DrillImage;
    productionNotes?: string;
    /** The show's palette as CSS rgb() strings */
    palette?: string[];
    /** The pictures the source bundles: name and layer, not the bytes */
    images?: { name: string; role: string }[];
    /**
     * Written performer's .om id -> the name of the `images` entry they wear at the start
     * (`DrillPerformer.wornImage`); later changes are in `changes`
     */
    wornImages?: Record<number, string>;
    /**
     * Written move instructions: the written performers' .om ids they are for, and the name of
     * the page their set became (absent when the phrase has no set or the set has no page)
     */
    continuity?: { text: string; performerIds: number[]; page?: string }[];
    /**
     * What performers do besides walking, as {@link DrillShow.changes} has it, with `performerId`
     * the written performer's .om id. Changes for performers not written are left out.
     */
    changes?: OmPerformerChange[];
    /** Fixed codes for what the source holds that is not carried */
    notCarried?: string[];
}

/** `DrillGrid` steps are eight-to-five */
const STEP_INCHES = 22.5;
const DEFAULT_TEMPO = 120;
/** Beats this close in length are one tempo section */
const SAME_BEAT_SECONDS = 1e-6;

interface OmPage {
    name: string;
    /** First beat; page 0 is alone on beat 0 */
    startBeat: number;
    /** Exclusive */
    endBeat: number;
    isSubset: boolean;
    /** Source performer id -> spot at the page's end */
    spots: Record<string, DrillPoint>;
    /** The set whose move the page is, if it has one */
    move?: DrillSet;
}

export function drillShowToOm(show: DrillShow): {
    show: OpenMarchShowData;
    extras: DrillOmExtras;
} {
    const grid = show.grid;
    const pages = pagesOf(show);
    // A performer with no spot anywhere can't be placed; nothing invents a spot for them
    const everyone = [...show.performers, ...show.supplemental];
    const placed = (p: DrillPerformer) =>
        pages.some((page) => page.spots[p.id]);
    const cast = everyone.filter(placed);
    const unplaced = everyone.filter((p) => !placed(p)).map((p) => p.id);
    const sourceIds: Record<number, string> = {};
    cast.forEach((p, i) => (sourceIds[i + 1] = p.id));

    const beatCount = (pages.at(-1)?.endBeat ?? 1) - 1;
    const beats = beatSecondsOf(show, beatCount);

    const omPages: Page[] = pages.map((page, i) => {
        let duration = 0;
        for (let b = page.startBeat; b < page.endBeat; b++) {
            duration += beats[b - 1] ?? 0;
        }
        return {
            id: String(i + 1),
            name: page.name,
            startBeatIndex: page.startBeat,
            duration: i === 0 ? 0 : duration,
            ...(page.isSubset && { isSubset: true }),
        };
    });

    const { coordinates, heldSpots } = coordinatesOf(
        cast,
        pages,
        omPages,
        grid,
    );

    const {
        entries: exactPaths,
        dropped,
        mismatched,
    } = exactPathsOf(cast, pages, coordinates, grid);

    const timestamps = show.audioSync?.timestamps;
    const omShow: OpenMarchShowData = {
        omSchemaVersion: SCHEMA_VERSION,
        metadata: {
            // The source has no creation time: the file is made now
            createdAtUtc: new Date().toISOString(),
            ...(timestamps && {
                audioOffsetSeconds: audioOffsetSecondsFromSync(timestamps),
            }),
            ...(show.title && { info: { title: show.title } }),
            performanceArea: performanceAreaOf(grid),
        },
        performers: cast.map((p, i) => ({
            id: i + 1,
            label: p.label,
            // OpenMarch's own catch-all when the source names no section
            section: p.section ?? "Other",
            // No names: like OpenMarch's own .om export, a shared file carries no student's name
        })),
        pages: omPages,
        tempoSections: tempoSectionsOf(beats),
        coordinates,
        ...(exactPaths.length > 0 && { exactPaths }),
    };

    const extras: DrillOmExtras = {
        sourceIds,
        unplaced,
        heldSpots,
        droppedPaths: dropped,
        mismatchedPaths: mismatched,
        props: show.props.map((p) => {
            const turns = show.propTurns?.[p.id];
            return {
                sourceId: p.id,
                label: p.label,
                ...(p.propSize && {
                    size: {
                        width: xUnitsToSteps(p.propSize.width, grid),
                        depth: p.propSize.depth * grid.stepsPerUnitY,
                        // A height has no axis; it takes the x scale
                        height: xUnitsToSteps(p.propSize.height, grid),
                    },
                }),
                ...(p.propSize &&
                    p.propSizeSource && { sizeSource: p.propSizeSource }),
                ...(p.propModel !== undefined && { model: p.propModel }),
                ...(p.propImage && { image: p.propImage }),
                ...(p.propParts && { parts: [...p.propParts] }),
                // y is flipped, so an angle's and a turn's sign is (`+ 0` keeps zero from becoming -0)
                ...(p.propAngle !== undefined && { angle: -p.propAngle + 0 }),
                ...(turns && {
                    turns: turns.map((t) => (t === null ? null : -t + 0)),
                }),
                track: show.tracks?.[p.id] ?? [],
            };
        }),
        ...(show.audio && { audio: show.audio }),
        ...(show.audioSync && { audioSync: show.audioSync }),
        ...(show.surface && { surface: show.surface }),
        ...(show.productionNotes && { productionNotes: show.productionNotes }),
        ...(show.palette?.length && { palette: [...show.palette] }),
        ...(show.images?.length && {
            images: show.images.map((i) => ({ name: i.name, role: i.role })),
        }),
        ...wornImagesOf(cast),
        ...continuityOf(show, pages, sourceIds),
        ...changesOf(show, sourceIds),
        ...(show.notCarried?.length && { notCarried: [...show.notCarried] }),
    };
    return { show: omShow, extras };
}

/**
 * The continuity phrases for `extras`: only written performers, in their .om ids; a phrase left
 * with nobody is dropped. Empty when nothing is left.
 */
function continuityOf(
    show: DrillShow,
    pages: OmPage[],
    sourceIds: Record<number, string>,
): Pick<DrillOmExtras, "continuity"> {
    const omIdOf = new Map(
        Object.entries(sourceIds).map(([omId, id]) => [id, Number(omId)]),
    );
    const out: NonNullable<DrillOmExtras["continuity"]> = [];
    for (const phrase of show.continuity ?? []) {
        const performerIds = phrase.performerIds
            .map((id) => omIdOf.get(id))
            .filter((id): id is number => id !== undefined);
        if (performerIds.length === 0) continue;
        const set =
            phrase.setIndex === undefined
                ? undefined
                : show.sets[phrase.setIndex];
        // Set 0 is page 0; a merged zero-count set has no page of its own
        const page = !set
            ? undefined
            : set === show.sets[0]
              ? pages[0]
              : pages.find((p) => p.move === set);
        out.push({
            text: phrase.text,
            performerIds,
            ...(page && { page: page.name }),
        });
    }
    return out.length > 0 ? { continuity: out } : {};
}

/** The pictures the written performers (`cast`, .om ids from 1) wear; empty when none does. */
function wornImagesOf(
    cast: DrillPerformer[],
): Pick<DrillOmExtras, "wornImages"> {
    const out: Record<number, string> = {};
    cast.forEach((p, i) => {
        if (p.wornImage) out[i + 1] = p.wornImage;
    });
    return Object.keys(out).length > 0 ? { wornImages: out } : {};
}

/**
 * The performer changes for `extras`, in the model's order, with .om performer ids; a change for
 * a performer that is not written is left out. Empty when nothing is left.
 */
function changesOf(
    show: DrillShow,
    sourceIds: Record<number, string>,
): Pick<DrillOmExtras, "changes"> {
    const omIdOf = new Map(
        Object.entries(sourceIds).map(([omId, id]) => [id, Number(omId)]),
    );
    const out: NonNullable<DrillOmExtras["changes"]> = [];
    for (const change of show.changes ?? []) {
        const performerId = omIdOf.get(change.performerId);
        if (performerId !== undefined) out.push({ ...change, performerId });
    }
    return out.length > 0 ? { changes: out } : {};
}

/**
 * One coordinate per performer per page. Before a performer first appears, they stand where
 * they first appear; after, a page without them leaves them where they were. Every performer
 * has a spot on some page.
 */
function coordinatesOf(
    cast: DrillPerformer[],
    pages: OmPage[],
    omPages: Page[],
    grid: DrillGrid,
): { coordinates: Coordinate[]; heldSpots: number } {
    const coordinates: Coordinate[] = [];
    let heldSpots = 0;
    cast.forEach((performer, i) => {
        let at = pages.find((p) => p.spots[performer.id])!.spots[performer.id]!;
        pages.forEach((page, p) => {
            const spot = page.spots[performer.id];
            if (spot) at = spot;
            else heldSpots++;
            coordinates.push({
                marcherId: String(i + 1),
                pageId: omPages[p]!.id,
                xSteps: xUnitsToSteps(at.x, grid),
                ySteps: -yUnitsToStepsFromCenter(at.y, grid),
            });
        });
    });
    return { coordinates, heldSpots };
}

/** Steps a path's end may sit from the page coordinate it lands on */
const PATH_END_TOLERANCE_STEPS = 0.01;

/**
 * One entry per written performer per move with a drawn path, in performer then page order.
 * The move into a page runs from the page's first beat over its counts. A path whose start or
 * end isn't the performer's coordinate on the page before or on this page (a zero-count set
 * merged into the page moved them, or the spot is one held for them) isn't written: it is
 * counted in `mismatched`. One that breaks an exact-path rule is counted in `dropped`.
 */
function exactPathsOf(
    cast: DrillPerformer[],
    pages: OmPage[],
    coordinates: Coordinate[],
    grid: DrillGrid,
): { entries: ExactPathEntry[]; dropped: number; mismatched: number } {
    const toSteps = (p: DrillPoint): XY => [
        xUnitsToSteps(p.x, grid),
        -yUnitsToStepsFromCenter(p.y, grid),
    ];
    // coordinates are in cast order, one per page in page order
    const coordinateOf = (performer: number, page: number): XY => {
        const c = coordinates[performer * pages.length + page]!;
        return [c.xSteps, c.ySteps];
    };
    const entries: ExactPathEntry[] = [];
    let dropped = 0;
    let mismatched = 0;
    cast.forEach((performer, i) => {
        pages.forEach((page, p) => {
            const drawn = page.move?.paths?.[performer.id];
            if (!drawn || p === 0) return;
            const result = entryOf(
                String(i + 1),
                page.startBeat * TICKS_PER_BEAT,
                drawn,
                page.endBeat - page.startBeat,
                toSteps,
                [coordinateOf(i, p - 1), coordinateOf(i, p)],
            );
            if (result === "dropped") dropped++;
            else if (result === "mismatched") mismatched++;
            else if (result) entries.push(result);
        });
    });
    return { entries, dropped, mismatched };
}

/** Where an exact path ends */
function endOf(path: ExactPath): Readonly<XY> {
    const last = path.shapes.at(-1)!;
    return last.kind === "points" ? last.points.at(-1)! : last.to;
}

/**
 * The exact path of one drawn move starting at show tick `startTick`, its holds at either end
 * trimmed off; null when nothing is left to write, "mismatched" when it doesn't run between
 * `ends` (the page coordinates before and after the move), "dropped" when it breaks a rule.
 */
function entryOf(
    marcherId: string,
    startTick: number,
    drawn: DrillPath,
    counts: number,
    toSteps: (p: DrillPoint) => XY,
    ends: [Readonly<XY>, Readonly<XY>],
): ExactPathEntry | "dropped" | "mismatched" | null {
    const path = drillPathToExactPath(drawn, counts, toSteps, true);
    if (!path) return null;
    const off = (a: Readonly<XY>, b: Readonly<XY>) =>
        Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (
        off(path.from, ends[0]) > PATH_END_TOLERANCE_STEPS ||
        off(endOf(path), ends[1]) > PATH_END_TOLERANCE_STEPS
    ) {
        return "mismatched";
    }
    const keys = path.keys.map((k) => ({ ...k }));
    // A leading hold: the first two keys share u = 0
    let lead = 0;
    while (keys.length > 2 && keys[1]!.u === keys[0]!.u) {
        lead = keys[1]!.tick;
        keys.shift();
        keys[0]!.tick = 0;
    }
    for (let k = 1; k < keys.length; k++) keys[k]!.tick -= lead;
    // A trailing hold: the last two keys share u
    while (keys.length > 2 && keys.at(-1)!.u === keys.at(-2)!.u) keys.pop();
    const trimmed = keys.length !== path.keys.length;
    const exact: ExactPath = { ...path, keys };
    const oneLeg =
        exact.shapes.length === 1 &&
        exact.shapes[0]!.kind === "points" &&
        exact.shapes[0]!.points.length === 1 &&
        keys.length === 2;
    // One straight leg over the whole move is what a reader draws anyway
    if (oneLeg && !trimmed) return null;
    const problems = checkExactPath(exact);
    if (problems.length > 0) {
        if (isTest()) {
            throw new Error(
                `exact path breaks ${problems.map((x) => x.rule).join(", ")}`,
            );
        }
        return "dropped";
    }
    return {
        marcherId,
        startTick: startTick + lead,
        endTick: startTick + lead + keys.at(-1)!.tick,
        path: exact,
    };
}

/** Under a test runner a dropped path is an error, never silent */
function isTest(): boolean {
    const env = (
        globalThis as { process?: { env?: Record<string, string | undefined> } }
    ).process?.env;
    return env?.NODE_ENV === "test";
}

/**
 * The pages the desktop importer makes from a drill (the `pages` loop of `planDrillImport.ts`,
 * repeated here because this package can't import the app).
 */
function pagesOf(show: DrillShow): OmPage[] {
    const first = show.sets[0];
    if (!first) throw new Error("The drill has no sets");
    // Zero-count sets straight after the first can't have pages of their own: page 0 is where
    // they leave everyone
    const home: Record<string, DrillPoint> = { ...first.coordinates };
    let firstMove = 1;
    while (firstMove < show.sets.length && show.sets[firstMove]!.counts <= 0) {
        Object.assign(home, show.sets[firstMove]!.coordinates);
        firstMove++;
    }
    const pages: OmPage[] = [
        {
            name: first.name,
            startBeat: 0,
            endBeat: 1,
            isSubset: false,
            spots: home,
        },
    ];
    for (let i = firstMove; i < show.sets.length; i++) {
        const set = show.sets[i]!;
        if (set.counts <= 0 && pages.length > 1) {
            // Two pages can't start on one beat: the move before lands on this set's spots
            Object.assign(pages[pages.length - 1]!.spots, set.coordinates);
            continue;
        }
        const startBeat = show.sets[i - 1]!.startCount + 1;
        pages.push({
            name: set.name,
            startBeat,
            endBeat: startBeat + set.counts,
            isSubset: set.isSubset,
            spots: { ...set.coordinates },
            move: set,
        });
    }
    const trailing = show.trailingCounts ?? 0;
    if (trailing > 0) {
        // The closing hold after the last set: a lettered page where everyone stays put
        const last = pages[pages.length - 1]!;
        const startBeat = pages.length > 1 ? last.endBeat : 1;
        pages.push({
            name: nextSubsetName(show.sets[show.sets.length - 1]!.name),
            startBeat,
            endBeat: startBeat + trailing,
            isSubset: true,
            spots: { ...last.spots },
        });
    }
    return pages;
}

/**
 * Seconds of each beat from beat 1 on (`[k]` is source count `k` to `k + 1`): from the audio
 * sync where it reaches, else the tempo of the move each count belongs to, else 120.
 */
function beatSecondsOf(show: DrillShow, beatCount: number): number[] {
    const tempoOfCount: number[] = [];
    for (let i = 1; i < show.sets.length; i++) {
        const set = show.sets[i]!;
        for (let c = 0; c < set.counts; c++) {
            tempoOfCount.push(set.tempo ?? DEFAULT_TEMPO);
        }
    }
    while (tempoOfCount.length < beatCount) {
        tempoOfCount.push(tempoOfCount.at(-1) ?? DEFAULT_TEMPO);
    }
    // As the desktop planner does: a count past the end of the sync takes its set's tempo
    const timestamps = show.audioSync?.timestamps;
    return tempoOfCount.slice(0, beatCount).map((tempo, c) => {
        const synced =
            timestamps && c + 1 < timestamps.length
                ? timestamps[c + 1]! - timestamps[c]!
                : NaN;
        return Number.isFinite(synced) && synced > 0 ? synced : 60 / tempo;
    });
}

/** The zero-length beat 0, then one section per run of equal beats. */
function tempoSectionsOf(beatSeconds: number[]): TempoSection[] {
    const sections: TempoSection[] = [{ tempo: 0, numberOfBeats: 1 }];
    let runSeconds = NaN;
    for (const seconds of beatSeconds) {
        const last = sections[sections.length - 1]!;
        if (
            sections.length > 1 &&
            Math.abs(seconds - runSeconds) < SAME_BEAT_SECONDS
        ) {
            last.numberOfBeats++;
        } else {
            runSeconds = seconds;
            sections.push({ tempo: 60 / seconds, numberOfBeats: 1 });
        }
    }
    return sections;
}

/** The source grid as a performance area: steps from center, y up-field. */
function performanceAreaOf(grid: DrillGrid): PerformanceArea {
    const upField = (yUnits: number) => -yUnitsToStepsFromCenter(yUnits, grid);
    const checkpoint = (name: string, terseName: string) => ({
        name,
        terseName,
        useAsReference: true,
        visible: true,
    });

    const xCheckpoints: XCheckpoint[] = [...grid.yardLinesX]
        .map((x) => xUnitsToSteps(x, grid))
        .sort((a, b) => a - b)
        .map((steps) => {
            const terse = lineName(steps, grid);
            return {
                ...checkpoint(
                    grid.measurementSystem === "imperial" && /^\d+$/.test(terse)
                        ? `${terse} yard line`
                        : `${terse} steps from center`,
                    terse,
                ),
                stepsFromCenter: steps,
            };
        });

    const hashes = grid.hashesY.map(upField).sort((a, b) => a - b);
    const hashNames: [string, string][] =
        hashes.length === 2
            ? [
                  ["Front hash", "FH"],
                  ["Back hash", "BH"],
              ]
            : hashes.map((_, i) => [`Hash ${i + 1}`, `H${i + 1}`]);
    const yCheckpoints: YCheckpoint[] = [
        {
            ...checkpoint("Front sideline", "FSL"),
            stepsFromYOrigin: upField(frontSidelineUnits(grid)),
        },
        ...hashes.map((steps, i) => ({
            ...checkpoint(...hashNames[i]!),
            stepsFromYOrigin: steps,
        })),
        {
            ...checkpoint("Back sideline", "BSL"),
            stepsFromYOrigin: upField(backSidelineUnits(grid)),
        },
    ];

    const widthSteps = xUnitsToSteps(grid.border.maxX - grid.border.minX, grid);
    return {
        yOrigin: "center",
        inchesPerStep: STEP_INCHES,
        xCheckpoints,
        yCheckpoints,
        widthFeet: (widthSteps * STEP_INCHES) / 12,
        heightFeet: (fieldDepthSteps(grid) * STEP_INCHES) / 12,
        useHashes: grid.hashesY.length > 0,
    };
}

/**
 * A yard line's short name: on an imperial grid, its yard number (8 steps are 5 yards, the 50
 * at center), when that is whole; else its distance from center in steps.
 */
function lineName(steps: number, grid: DrillGrid): string {
    if (grid.measurementSystem === "imperial") {
        const yards = 50 - (Math.abs(steps) * 5) / 8;
        if (yards >= 0 && Math.abs(yards - Math.round(yards)) < 1e-6) {
            return String(Math.round(yards));
        }
    }
    return String(Math.round(steps * 100) / 100);
}

/**
 * The next lettered page after `name`: "72" -> "72A", "56E" -> "56F", "9Z" -> "9AA", "72a" ->
 * "72b". Only letters after a number are a subset's; any other name gets "A" added. A copy of
 * the desktop importer's `nextSubsetName`.
 */
export function nextSubsetName(name: string): string {
    const m = name.match(/^(.*\d)([A-Za-z]*)$/);
    if (!m || !m[2]) return `${name}A`;
    const lower = m[2] === m[2].toLowerCase();
    const chars = m[2].toUpperCase().split("");
    let i = chars.length - 1;
    while (i >= 0 && chars[i] === "Z") chars[i--] = "A";
    if (i < 0) chars.unshift("A");
    else chars[i] = String.fromCharCode(chars[i]!.charCodeAt(0) + 1);
    const letters = chars.join("");
    return m[1] + (lower ? letters.toLowerCase() : letters);
}
