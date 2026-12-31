/**
 * Plans how a third-party drill ({@link DrillShow}, from `@openmarch/drill-interop`) becomes an
 * OpenMarch show in the timeline model. Pure: no database. `writeDrillImport.ts` writes the plan.
 *
 * - Performers become marchers; props become items (with their box in meters). A prop another
 *   stands on is a Platform, so the 3D View stands that one on it (`withPropsStoodOn`).
 * - Every count is a beat, timed from the source's audio sync (or its tempo); each set after the
 *   first is a page on the beat it starts, subsets flagged, with the set's chart note.
 * - Set 1's spots are the homes; every later set is one move over its page (C-11).
 * - A drawn path becomes the marcher's own route: corners where it turns, smooth points along
 *   its curves, and a few fitted smooth points along a curve sampled one point per count.
 *   Follow-the-leader groups become one follow-the-leader move along their trail, when every
 *   member is a marcher. Supplemental performers get no marcher and no route.
 * - A walk a route can't reproduce is stored as an exact path (ADR 0018) instead: a hold inside
 *   the move, a change of pace, or a curve the route strays from (see {@link planWalk}). A
 *   follow-the-leader member whose walk the trail can't keep leaves the trail for a route or an
 *   exact path of its own when it is at the line's tail; otherwise the whole group walks on its own.
 *
 * Routes keep a steady pace and draw curves as Catmull–Rom splines. They stay the stored form
 * where they reproduce the walk, since a route's points can be edited and an exact path's can't.
 * The plan reports a walk that is neither reproduced by its route nor stored exactly.
 */
import {
    drillPathToExactPath,
    frontSidelineUnits,
    type DrillFollowGroup,
    type DrillGrid,
    type DrillPath,
    type DrillPerformer,
    type DrillPoint,
    type DrillSet,
    type DrillShow,
    type DrillTrailPoint,
} from "@openmarch/drill-interop";
import {
    alongEnds,
    alongPoint,
    arcCircle,
    checkExactPath,
    makeAlongTrail,
    generatePageNames,
    exactPlayer,
    routePath,
    routePoint,
    routePolyline,
    TICKS_PER_BEAT,
    type ExactPath,
    type RoutePath,
} from "@openmarch/core";
import { PROP_DRILL_PREFIX } from "@/db-functions/items";
import { equipmentRotationAt } from "@/items/newEquipment";
import { pitVariant } from "@/view3d/core/pit/catalog";
import { PODIUM_REACH } from "@/view3d/core/props/platformLift";
import { resolveCast, type CastPicks } from "./castMapping";
import {
    canStandOnProp,
    isGeneratedShape,
    isStandInProp,
    MIN_PROP_DEPTH_M,
    propBuiltInModelOf,
    propKindOf,
    propOutlineOf,
    propShapeOf,
} from "./drillPropShapes";
import { planDrillCues, type PlannedCue } from "./planDrillCues";
import {
    distanceToPolyline,
    fitSmoothRouteIndices,
    type PlannedRoutePoint,
    type XY,
} from "./smoothRoute";

export type { PlannedRoutePoint, XY };

/** Where the field's front center is and how big a step is, in canvas pixels. */
export interface DrillImportField {
    centerFront: XY;
    pixelsPerStep: number;
    /** The field's own step size; source distances are converted through real inches */
    stepSizeInches: number;
    /** The sections and starting equipment picked for the drill's labels (`castMapping.ts`) */
    castPicks?: CastPicks;
    /** When adding the drill to a show: the performers it adds, the only ones the picks reach */
    castPicksFor?: ReadonlySet<string>;
    /** The show's page numbering offset (page 0's number), to name pages in notices */
    pageNumberOffset?: number;
    /** The show's first page's letter, when it has one */
    firstPageLetter?: string;
    /**
     * When adding: whether the drill's first set lands on a lettered page, because the drill
     * opens on one of the number the show ends on (45A after 45)
     */
    firstPageIsSubset?: boolean;
    /**
     * When adding the drill after an existing show: that show's pages (page 0 first), as
     * "is a lettered page" flags. The drill's first set becomes the page after them, so notices
     * name pages as the whole show will.
     */
    pagesBefore?: boolean[];
    /**
     * The drill number the drill's first prop gets (`PROP<n>`), to name a prop with no label in
     * notices as the show will: 1 in a new show, one past the show's last prop when adding to it
     */
    firstPropNumber?: number;
    /** Podiums (prop ids) to keep as blocks: the show the drill is added to has people in their way */
    blockPodiums?: ReadonlySet<string>;
}

export interface PlannedMarcher {
    /** The source performer id */
    key: string;
    name: string | null;
    section: string;
    drill_prefix: string;
    drill_order: number;
    home: XY;
    /** Continuity phrases for this marcher that belong to no one set, one per line */
    notes: string | null;
}

export interface PlannedItem {
    key: string;
    /** Equipment for a built-in podium, so a performer on it stands on its deck; else a prop */
    kind: "prop" | "equipment";
    name: string;
    home: XY;
    color: string | null;
    surfaceType: "floor" | "platform" | "obstacle";
    /** The footprint's outline: a circle for a round prop (`drillPropShapes.ts`) */
    outline: "rectangle" | "circle";
    /** Meters */
    width: number;
    depth: number;
    height: number;
    /** Degrees clockwise on screen, at page 0. */
    rotation: number;
    /** Rotation at the end of each page that changes it: [pageIndex, degrees]. */
    turns: [number, number][];
    /**
     * The model it is drawn as: a built-in its shape id names (`pit/<name>`, `drillPropShapes.ts`)
     * or a generated one wearing its picture (`library:<id>@<version hash>`); none draws it as a
     * block
     */
    model?: string;
}

export interface PlannedPage {
    /** Index into the show's sets */
    setIndex: number;
    name: string;
    /** Beat position the page starts on (1 for the first page after page 0) */
    startBeat: number;
    /** Exclusive */
    endBeat: number;
    isSubset: boolean;
    notes: string | null;
    /** Spots at the page's end, by source performer id */
    spots: Map<string, XY>;
}

export interface PlannedRoute {
    pageIndex: number;
    key: string;
    points: PlannedRoutePoint[];
}

export interface PlannedTrail {
    pageIndex: number;
    /** Tail first, leader last */
    keys: string[];
    /** The trail's drawn part after the leader's start, in walking order */
    points: PlannedRoutePoint[];
}

/** A drawn walk stored as an exact path (ADR 0018): one its route can't reproduce */
export interface PlannedExactPath {
    pageIndex: number;
    key: string;
    path: ExactPath;
}

export interface DrillImportNotice {
    kind:
        | "pace"
        | "curve"
        | "pause"
        | "merged"
        /** Added to an existing show: a performer it didn't have */
        | "added"
        /** Added to an existing show: a marcher the drill doesn't have, who holds */
        | "absent"
        /** An animation with no cue yet; `label` is its name, `amount` how many performers */
        | "animation"
        /** Equipment the source numbers but isn't known; `label` is its number */
        | "equipment"
        /** The show's props whose size the file doesn't hold (`amount` of them) */
        | "sizeInferred"
        /** A picture in the file that nothing uses (label: its role and number) */
        | "pictureUnused"
        /**
         * Performers who wear a picture (by inference a uniform or costume), which isn't brought
         * in: once for the whole show (`amount` of them)
         */
        | "performerPictures"
        /**
         * A picture props wear that couldn't be put on them, so they're drawn without it (label: the
         * first such prop's name; `amount`: how many such props wear it)
         */
        | "pictureNotApplied"
        /**
         * Props that were given a generated model wearing their picture, once for the whole
         * show (`amount` of them). Information, not something left out
         */
        | "propsModeled"
        /**
         * Props of one kind that came in as a stand-in (a block, or a built-in model of something
         * similar) because OpenMarch can't draw their shape yet (label: the kind's translation
         * key, `drillPropShapes.ts`; `amount`: how many such props)
         */
        | "propsStandIn"
        /**
         * Props the file turns after the start, whose turn isn't brought in, once for the whole
         * show (`amount` of them): they keep the way they face at the start
         */
        | "propTurnNotApplied"
        /**
         * Props whose shape's model couldn't be made or stored, so they came in as plain blocks,
         * once for the whole show (`amount` of them)
         */
        | "shapeNotMade"
        /** March style changes no cue carries, for the whole show (`amount` of them) */
        | "styleNotApplied"
        /** Something the file holds that isn't carried (label: its code) */
        | "notCarried"
        /**
         * A `.3dz` field picture that isn't drawn the usual way, so it was put on the field whole
         * and its painted lines may not sit on the grid's (label: "field picture")
         */
        | "fieldPictureNotFitted"
        /**
         * The drill's field picture has more pixels than the app decodes, so it was left out
         * (label: "field picture")
         */
        | "fieldPictureTooLarge"
        /**
         * The drill's music couldn't be stored in the show (refused or failed), so the show has
         * none yet; it can be added from the Music panel (label: "music")
         */
        | "musicNotStored"
        /**
         * The import stored exact paths in a show that had none, so versions of OpenMarch from
         * before exact paths can't open it any more (`amount` of them). Information, not
         * something left out
         */
        | "newerVersionNeeded";
    /** The page's name; `""` for a notice about the whole show */
    page: string;
    label: string;
    /** How far off, in steps (curve) or share of the move (pace) */
    amount: number;
    /**
     * For a prop with no name of its own: its kind's translation key under
     * `drillImport.propKind.` (`drillPropShapes.ts`), said in place of the label
     */
    kindKey?: string;
}

export interface DrillImportPlan {
    marchers: PlannedMarcher[];
    items: PlannedItem[];
    /** Section name -> rgba() fill, for sections whose members all share one color. */
    sectionColors: Map<string, string>;
    /** Duration of each beat from position 1 on, in seconds */
    beatDurations: number[];
    /** Page 0's note (the first set's chart note) */
    firstPageNotes: string | null;
    firstPageName: string;
    pages: PlannedPage[];
    lastPageCounts: number;
    routes: PlannedRoute[];
    trails: PlannedTrail[];
    /** The drawn walks stored exactly: each has no route and is in no trail */
    exactPaths: PlannedExactPath[];
    /** Where performers face, when they kneel and what they hold */
    cues: PlannedCue[];
    notices: DrillImportNotice[];
    /** Seconds of audio before count 0, when the source synced audio */
    audioLeadInSeconds: number;
}

/** `DrillGrid` steps are eight-to-five: 22.5 in */
export const SOURCE_STEP_INCHES = 22.5;
const FEET_PER_STEP = SOURCE_STEP_INCHES / 12;
const METERS_PER_FOOT = 0.3048;

/** Allowed gap between a source curve and its route, in steps. */
export const CURVE_TOLERANCE_STEPS = 0.25;
/** Allowed pace change along a path, as a share of the move's counts. */
export const PACE_TOLERANCE = 0.05;
/** The depth a flat panel the file sizes (depth 0) is given so it draws, in steps. */
export const PANEL_DEPTH_STEPS = 0.25;
/**
 * A prop's box in meters, as its item is sized: the file's size (a default without one), a flat
 * panel the file sizes given a little depth so it draws. A width or depth is at least
 * {@link MIN_PROP_DEPTH_M} and a height at least 0, whatever the file says, a value that isn't
 * finite among them: an item of no size can't be stored. A round prop is as deep as it is wide:
 * its width is its diameter.
 */
export function propItemSize(
    p: Pick<DrillPerformer, "propSize" | "propSizeSource" | "propModel">,
    grid: Pick<DrillGrid, "stepsPerUnitX" | "stepsPerUnitY">,
): { width: number; depth: number; height: number } {
    /** Source units to meters; a prop's depth runs along Y, so it takes the Y scale */
    const unitsToMeters = (u: number, stepsPerUnit = grid.stepsPerUnitX) =>
        u * stepsPerUnit * FEET_PER_STEP * METERS_PER_FOOT;
    const atLeast = (v: number, min: number) =>
        Number.isFinite(v) ? Math.max(v, min) : min;
    const size = p.propSize ?? { width: 0.5, depth: 0.5, height: 0 };
    const depth =
        size.depth === 0 && p.propSizeSource === "file"
            ? PANEL_DEPTH_STEPS * FEET_PER_STEP * METERS_PER_FOOT
            : unitsToMeters(size.depth, grid.stepsPerUnitY);
    const width = atLeast(unitsToMeters(size.width), MIN_PROP_DEPTH_M);
    const height = atLeast(unitsToMeters(size.height), 0);
    if (propKindOf(p)?.size === "diameter")
        return { width, depth: width, height };
    return { width, depth: atLeast(depth, MIN_PROP_DEPTH_M), height };
}

const METERS_PER_YARD = 0.9144;
/** A podium this near its default size on every side comes in as the built-in one, in meters */
const PODIUM_TOLERANCE_M = 0.3;

/** A podium whose color has no channel (0 to 255) this high comes in as the black one */
const DARK_CHANNEL = 64;

/** Whether a source color (`rgb(…)`) is black or close to it; a deep red or blue isn't */
function isDark(css: string | undefined): boolean {
    const channels = (css?.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
    return channels.length === 3 && Math.max(...channels) < DARK_CHANNEL;
}

/**
 * Prop id -> the built-in podium it comes in as (`DrillPropCatalogRow.podium`), the black one when
 * its color is dark. The built-ins draw at one size, so a podium the designer resized stays a
 * stand-in block; one the file gives no size is taken as the default. So does a podium that
 * more than one performer comes near, or that someone only passes ({@link podiumIsFree}), and one
 * in `blocked`.
 */
export function podiumModels(
    show: Pick<DrillShow, "props" | "grid" | "performers" | "sets">,
    blocked: ReadonlySet<string> = new Set(),
): Map<string, string> {
    const models = new Map<string, string>();
    let placed: ReturnType<typeof placedMoves> | undefined;
    for (const p of show.props) {
        const kind = propKindOf(p);
        if (!kind?.podium || !kind.defaultSize || blocked.has(p.id)) continue;
        if (p.propSize && p.propSizeSource !== "inferred") {
            const { width, height, depth } = propItemSize(p, show.grid);
            const [w, h, d] = kind.defaultSize.map((v) => v * METERS_PER_YARD);
            const near = [width - w!, height - h!, depth - d!].every(
                (off) => Math.abs(off) <= PODIUM_TOLERANCE_M,
            );
            if (!near) continue;
        }
        const black = `${kind.podium}-black`;
        const model =
            isDark(p.color) && pitVariant(black) ? black : kind.podium;
        const footprint = pitVariant(model)?.footprint;
        placed ??= placedMoves(show.sets);
        if (footprint && podiumIsFree(show, placed, p, footprint))
            models.set(p.id, model);
    }
    return models;
}

/** How closely a walk past a podium is looked at, in steps a move */
const PASSING_SAMPLES = 64;

/** One move of the show as the import makes it: who is where at each end, and the paths they draw */
interface PlacedMove {
    from: Record<string, DrillPoint>;
    to: Record<string, DrillPoint>;
    paths: Record<string, DrillPath>;
}

/**
 * Where everyone is as the imported show places them: `stops`, the spots everyone stands on at the
 * start and at each page's end, and the moves between them. A zero-count set has no page of its
 * own, so the spots before it become its spots; someone with no spot in a set holds their last one.
 */
function placedMoves(sets: readonly DrillSet[]): {
    stops: Record<string, DrillPoint>[];
    moves: PlacedMove[];
} {
    let now: Record<string, DrillPoint> = { ...sets[0]?.coordinates };
    let home = now;
    const moves: PlacedMove[] = [];
    for (const set of sets.slice(1)) {
        const to = { ...now, ...set.coordinates };
        const last = moves.at(-1);
        if (set.counts > 0)
            moves.push({ from: now, to, paths: { ...set.paths } });
        else if (last) {
            // A path drawn to a spot that changed isn't walked
            for (const [id, p] of Object.entries(set.coordinates)) {
                const was = last.to[id];
                if (was?.x !== p.x || was.y !== p.y) delete last.paths[id];
            }
            last.to = to;
        } else home = to;
        now = to;
    }
    return { stops: [home, ...moves.map((m) => m.to)], moves };
}

/** Where someone with no spot yet stands, as `planDrillImport` homes them */
const NO_SPOT: DrillPoint = { x: 0, y: 0 };

/**
 * Whether a spot `along` and `across` (m) from a podium's center, in its own axes, is one the 3D
 * View lifts onto its deck
 */
const inPodiumReach = (
    along: number,
    across: number,
    { width, depth }: { width: number; depth: number },
) =>
    Math.abs(along) <= width / 2 + PODIUM_REACH &&
    Math.abs(across) <= depth / 2 + PODIUM_REACH;

/**
 * Whether the podium can be equipment without lifting anyone who isn't on it: the 3D View puts
 * everyone within {@link PODIUM_REACH} of a podium on its deck, at one spot, facing the band. So
 * it is free when nobody ever comes that near, or only one performer does and they stand on it at
 * the start or a page's end, rather than walk past.
 */
function podiumIsFree(
    { grid, performers }: Pick<DrillShow, "grid" | "performers">,
    { stops, moves }: ReturnType<typeof placedMoves>,
    podium: DrillPerformer,
    footprint: { width: number; depth: number },
): boolean {
    const meters = (units: number, stepsPerUnit: number) =>
        units * stepsPerUnit * FEET_PER_STEP * METERS_PER_FOOT;
    const radians = ((podium.propAngle ?? 0) * Math.PI) / 180;
    const inReach = (at: DrillPoint, center: DrillPoint) => {
        const dx = meters(at.x - center.x, grid.stepsPerUnitX);
        const dy = meters(at.y - center.y, grid.stepsPerUnitY);
        return inPodiumReach(
            dx * Math.cos(radians) + dy * Math.sin(radians),
            -dx * Math.sin(radians) + dy * Math.cos(radians),
            footprint,
        );
    };
    const standsOn = (id: string) =>
        stops.some((at) =>
            inReach(at[id] ?? NO_SPOT, at[podium.id] ?? NO_SPOT),
        );
    const comesNear = (id: string) =>
        moves.some((move) => {
            for (let k = 0; k <= PASSING_SAMPLES; k++) {
                const t = k / PASSING_SAMPLES;
                if (
                    inReach(
                        spotDuring(move, id, t),
                        spotDuring(move, podium.id, t),
                    )
                )
                    return true;
            }
            return false;
        });
    const near = performers.filter((p) => standsOn(p.id) || comesNear(p.id));
    return near.length === 0 || (near.length === 1 && standsOn(near[0]!.id));
}

/** Where `id` is at share `t` of a move: on its drawn path, or straight */
function spotDuring(move: PlacedMove, id: string, t: number): DrillPoint {
    const path = move.paths[id];
    let from = path?.from ?? move.from[id] ?? NO_SPOT;
    const end = move.to[id] ?? NO_SPOT;
    let startedAt = 0;
    const segments: DrillPath["segments"] = path?.segments ?? [
        { kind: "line", to: end, at: 1 },
    ];
    for (const s of segments) {
        if (t <= s.at) {
            const u =
                s.at > startedAt ? (t - startedAt) / (s.at - startedAt) : 1;
            if (s.kind !== "line") return curveAt(from, s, u);
            return {
                x: from.x + (s.to.x - from.x) * u,
                y: from.y + (s.to.y - from.y) * u,
            };
        }
        from = s.to;
        startedAt = s.at;
    }
    return end;
}

/** Whether someone at canvas point `at` is lifted onto `podium` when its center is at `center` */
export function onPodium(
    podium: Pick<PlannedItem, "width" | "depth" | "rotation">,
    center: XY,
    at: XY,
    pixelsPerMeter: number,
): boolean {
    const radians = (podium.rotation * Math.PI) / 180;
    const dx = (at[0] - center[0]) / pixelsPerMeter;
    const dy = (at[1] - center[1]) / pixelsPerMeter;
    return inPodiumReach(
        dx * Math.cos(radians) + dy * Math.sin(radians),
        -dx * Math.sin(radians) + dy * Math.cos(radians),
        podium,
    );
}

/** The podiums a plan draws as built-in ones, by prop id, as {@link podiumModels} gives them */
export const plannedPodiums = (
    plan: Pick<DrillImportPlan, "items">,
): Map<string, string> =>
    new Map(
        plan.items.flatMap((i) =>
            i.kind === "equipment" && i.model ? [[i.key, i.model]] : [],
        ),
    );

/** A prop lower than this is a Floor prop (a tarp, a mat), in meters */
export const FLOOR_PROP_HEIGHT_M = 0.05;
/** Whether a prop `height` meters tall is a Floor prop */
export const isFloorProp = (height: number) => height < FLOOR_PROP_HEIGHT_M;

/** A prop no taller than this (m), and no narrower than it, is a Platform prop on its own */
const LOW_PLATFORM_M = 0.5;

/** A prop taller than this (m, about 8 ft) has nothing shorter put on top of it: a wall or a tower */
const STAGE_MAX_M = 2.5;

/**
 * A prop's surface type from its box alone: Floor, a low Platform when it `canStandOn` it
 * (`canStandOnProp`), else an Obstacle
 */
function surfaceOfSize(
    width: number,
    depth: number,
    height: number,
    canStandOn: boolean,
): PlannedItem["surfaceType"] {
    if (isFloorProp(height)) return "floor";
    return canStandOn &&
        height <= LOW_PLATFORM_M &&
        Math.min(width, depth) >= LOW_PLATFORM_M
        ? "platform"
        : "obstacle";
}

/** A footprint's area, in m² */
const footprintArea = (item: PlannedItem) =>
    item.outline === "circle"
        ? (Math.PI * item.width * item.depth) / 4
        : item.width * item.depth;

/** Whether canvas point `at` is inside `item`'s footprint at its home, as the field turns it */
function onFootprint(item: PlannedItem, at: XY, pixelsPerMeter: number) {
    const radians = (item.rotation * Math.PI) / 180;
    const dx = (at[0] - item.home[0]) / pixelsPerMeter;
    const dy = (at[1] - item.home[1]) / pixelsPerMeter;
    // Into the item's own axes: undo its clockwise turn
    const along = dx * Math.cos(radians) + dy * Math.sin(radians);
    const across = -dx * Math.sin(radians) + dy * Math.cos(radians);
    const halfW = item.width / 2;
    const halfD = item.depth / 2;
    return item.outline === "circle"
        ? (along / halfW) ** 2 + (across / halfD) ** 2 <= 1
        : Math.abs(along) <= halfW && Math.abs(across) <= halfD;
}

/**
 * The items with every prop that another stands on made a Platform, so the 3D View stands that
 * one on its top (`propLayout.ts`) and performers whose dots cross it step up onto it: a prop
 * stands on another when, at their homes (count 0), its center is inside the other's footprint
 * and the other is larger (its footprint's area) and one of `flatTopped` (item keys,
 * `canStandOnProp`). The other must also be lower than what stands on it, or no taller than a
 * stage ({@link STAGE_MAX_M}): a crate on a stage is shorter than the stage, and left on the ground
 * it would be drawn inside it. Floor props neither stand on anything nor are stood on.
 */
export function withPropsStoodOn(
    items: readonly PlannedItem[],
    pixelsPerMeter: number,
    flatTopped: ReadonlySet<string>,
): PlannedItem[] {
    const solid = items.filter((item) => item.surfaceType !== "floor");
    return items.map((under) => {
        if (under.surfaceType !== "obstacle" || !flatTopped.has(under.key))
            return under;
        const stoodOn = solid.some(
            (on) =>
                on !== under &&
                (on.height > under.height || under.height <= STAGE_MAX_M) &&
                footprintArea(under) > footprintArea(on) &&
                onFootprint(under, on.home, pixelsPerMeter),
        );
        return stoodOn ? { ...under, surfaceType: "platform" } : under;
    });
}

/** A prop's turn from one page to the next smaller than this, in degrees, isn't written. */
const TURN_TOLERANCE_DEGREES = 0.5;

// One pass per part of the show (cast, beats, pages, paths), in the order the writer needs them
// eslint-disable-next-line max-lines-per-function
export function planDrillImport(
    show: DrillShow,
    field: DrillImportField,
): DrillImportPlan {
    const grid = show.grid;
    const front = frontSidelineUnits(grid);
    // The source's steps are eight-to-five; the field's may not be
    const unitsToFieldSteps = (units: number, stepsPerUnit: number) =>
        (units * stepsPerUnit * SOURCE_STEP_INCHES) / field.stepSizeInches;
    // Canvas y grows toward the front: the back sideline is above the front one
    const toCanvas = (p: DrillPoint): XY => [
        field.centerFront[0] +
            unitsToFieldSteps(p.x, grid.stepsPerUnitX) * field.pixelsPerStep,
        field.centerFront[1] -
            unitsToFieldSteps(front - p.y, grid.stepsPerUnitY) *
                field.pixelsPerStep,
    ];
    const stepsPerUnit = grid.stepsPerUnitX;
    const canvas: RouteCanvas = {
        toCanvas,
        pixelsPerStep:
            (field.pixelsPerStep * SOURCE_STEP_INCHES) / field.stepSizeInches,
    };

    const first = show.sets[0];
    if (!first) throw new Error("The drill has no sets");
    // Supplemental performers get no marcher, but notices still name them by their label
    const labelOf = new Map(
        [...show.performers, ...show.props, ...show.supplemental].map((p) => [
            p.id,
            p.label,
        ]),
    );
    /** Notices by page index (-1 is page 0); named as OpenMarch numbers the pages at the end */
    const pending: (Omit<DrillImportNotice, "page"> & { pageIndex: number })[] =
        [];
    // Zero-count sets straight after the first can't have pages of their own: the homes are
    // where they leave everyone
    const homeSource: Record<string, DrillPoint> = { ...first.coordinates };
    let firstMove = 1;
    while (firstMove < show.sets.length && show.sets[firstMove]!.counts <= 0) {
        Object.assign(homeSource, show.sets[firstMove]!.coordinates);
        pending.push({ kind: "merged", pageIndex: -1, label: "", amount: 0 });
        firstMove++;
    }
    const homeOf = (id: string) => toCanvas(homeSource[id] ?? { x: 0, y: 0 });
    /** Degrees a prop has turned by `count`: its last record at or before it, 0 before its first */
    const turnAt = (id: string, count: number): number => {
        const turns = show.propTurns?.[id] ?? [];
        for (let c = Math.min(count, turns.length - 1); c >= 0; c--) {
            const turn = turns[c];
            if (turn !== null && turn !== undefined) return turn;
        }
        return 0;
    };
    const podiums = podiumModels(show, field.blockPodiums);
    /**
     * A prop's angle at the start: the file's, else none, or for a podium the turn one placed
     * there by hand gets, so its performer faces the field from behind it too
     */
    const startAngle = (p: DrillPerformer): number => {
        if (p.propAngle !== undefined) return p.propAngle;
        const variant = pitVariant(podiums.get(p.id));
        if (!variant) return 0;
        const [x, y] = homeOf(p.id);
        const [xPixels, yPixels] = field.centerFront;
        // The canvas starts at the back sideline, so the front one is the field's height down
        return equipmentRotationAt(
            variant,
            { x, y },
            { centerFrontPoint: { xPixels, yPixels }, height: yPixels },
        );
    };
    const angleOf = new Map(show.props.map((p) => [p.id, startAngle(p)]));
    /** Degrees a prop's x axis points by `count`: its angle on its first frame plus its turn since */
    const rotationAt = (id: string, count: number): number =>
        (angleOf.get(id) ?? 0) + turnAt(id, count);
    const homeCount = show.sets[firstMove - 1]!.startCount;

    // Marchers: unique drill numbers, in cast order
    const cast = resolveCast(show, field.castPicks, field.castPicksFor);
    const sectionOf = (p: DrillPerformer) =>
        cast.sectionOf.get(p.id) ?? "Other";
    const taken = new Set<string>();
    const marchers: PlannedMarcher[] = [];
    for (const p of show.performers) {
        const prefix = p.drill_prefix || "M";
        let order = p.drill_order;
        while (taken.has(`${prefix}\u0000${order}`)) order += 1000;
        taken.add(`${prefix}\u0000${order}`);
        marchers.push({
            key: p.id,
            name: cast.nameOf.get(p.id) ?? null,
            section: sectionOf(p),
            drill_prefix: prefix,
            drill_order: order,
            home: homeOf(p.id),
            notes: null,
        });
    }

    const pixelsPerMeter =
        field.pixelsPerStep / ((field.stepSizeInches / 12) * METERS_PER_FOOT);
    const sized: PlannedItem[] = show.props.map((p) => {
        const podium = podiums.get(p.id);
        // A podium takes the built-in's own size, as one placed from the Front ensemble panel does
        const { width, depth, height } =
            pitVariant(podium)?.footprint ?? propItemSize(p, grid);
        const builtIn = podium ?? propBuiltInModelOf(p);
        return {
            key: p.id,
            kind: podium ? "equipment" : "prop",
            name: p.label,
            home: homeOf(p.id),
            color: cssToRgba(p.color),
            surfaceType: surfaceOfSize(width, depth, height, canStandOnProp(p)),
            outline: propOutlineOf(p),
            width,
            depth,
            height,
            rotation: rotationAt(p.id, homeCount),
            turns: [],
            ...(builtIn ? { model: builtIn } : {}),
        };
    });
    const items = withPropsStoodOn(
        sized,
        pixelsPerMeter,
        new Set(show.props.filter(canStandOnProp).map((p) => p.id)),
    );

    const pages: PlannedPage[] = [];
    /** Set index -> page index; a zero-count set shares the page before it */
    const pageOfSet = new Map<number, number>();
    /** Page index -> performers whose end spot a merged zero-count set moved */
    const movedByMerge = new Map<number, Set<string>>();
    for (let i = firstMove; i < show.sets.length; i++) {
        const set = show.sets[i]!;
        const spots = new Map<string, XY>();
        for (const [id, p] of Object.entries(set.coordinates)) {
            spots.set(id, toCanvas(p));
        }
        const previous = pages[pages.length - 1];
        if (set.counts <= 0 && previous) {
            // Two pages can't start on one beat: the move before lands on this set's spots,
            // so a path drawn to the old spot no longer fits
            const index = pages.length - 1;
            const moved = movedByMerge.get(index) ?? new Set<string>();
            for (const [id, at] of spots) {
                const was = previous.spots.get(id);
                if (!was || was[0] !== at[0] || was[1] !== at[1]) moved.add(id);
                previous.spots.set(id, at);
            }
            movedByMerge.set(index, moved);
            pageOfSet.set(i, index);
            pending.push({
                kind: "merged",
                pageIndex: index,
                label: "",
                amount: 0,
            });
            continue;
        }
        const startBeat = show.sets[i - 1]!.startCount + 1;
        pageOfSet.set(i, pages.length);
        pages.push({
            setIndex: i,
            name: set.name,
            startBeat,
            endBeat: startBeat + set.counts,
            isSubset: set.isSubset,
            notes: set.notes ?? null,
            spots,
        });
    }
    const lastPage = pages[pages.length - 1];
    const trailing = show.trailingCounts ?? 0;
    if (trailing > 0) {
        // The closing hold after the last set: a lettered page where everyone stays put, so
        // playback and exports keep it
        const lastSet = show.sets[show.sets.length - 1]!;
        const startBeat = lastPage?.endBeat ?? 1;
        pages.push({
            setIndex: show.sets.length - 1,
            name: nextSubsetName(lastSet.name),
            startBeat,
            endBeat: startBeat + trailing,
            isSubset: true,
            notes: null,
            spots: new Map(
                lastPage?.spots ??
                    Object.entries(lastSet.coordinates).map(
                        ([id, p]) => [id, toCanvas(p)] as const,
                    ),
            ),
        });
    }

    // Beats: one per count the pages cover, page 0 alone on beat 0. None past the last page's
    // end: a stored beat no page covers would be pushed to the end by a later add-a-drill
    const beatCount = (pages.at(-1)?.endBeat ?? 1) - 1;
    const timestamps = show.audioSync?.timestamps;
    // The tempo of each count: the tempo of the move it belongs to
    const tempoOfCount: number[] = [];
    for (let i = 1; i < show.sets.length; i++) {
        const set = show.sets[i]!;
        for (let c = 0; c < set.counts; c++)
            tempoOfCount.push(set.tempo ?? 120);
    }
    while (tempoOfCount.length < beatCount) {
        tempoOfCount.push(tempoOfCount.at(-1) ?? 120);
    }
    const beatDurations: number[] = [];
    for (let c = 0; c < beatCount; c++) {
        const synced =
            timestamps && c + 1 < timestamps.length
                ? timestamps[c + 1]! - timestamps[c]!
                : NaN;
        beatDurations.push(
            Number.isFinite(synced) && synced > 0
                ? synced
                : 60 / tempoOfCount[c]!,
        );
    }

    // Props turn over a page to their turn at its set; a page that barely turns them writes nothing
    for (const item of items) {
        if (!show.propTurns?.[item.key]) continue;
        let was = item.rotation;
        pages.forEach((page, pageIndex) => {
            const turn = rotationAt(
                item.key,
                show.sets[page.setIndex]!.startCount,
            );
            if (Math.abs(turn - was) < TURN_TOLERANCE_DEGREES) return;
            item.turns.push([pageIndex, turn]);
            was = turn;
        });
    }

    // Paths and trails, for the marchers and items the writer makes
    const planned = new Set([
        ...marchers.map((m) => m.key),
        ...items.map((m) => m.key),
    ]);
    const routes: PlannedRoute[] = [];
    const trails: PlannedTrail[] = [];
    const exactPaths: PlannedExactPath[] = [];
    show.sets.forEach((set, i) => {
        if (i === 0 || !set.paths || set.counts <= 0) return;
        const paths = set.paths;
        const pageIndex = pageOfSet.get(i)!;
        const moved = movedByMerge.get(pageIndex) ?? new Set<string>();
        const starts = show.sets[i - 1]!.coordinates;
        const inGroup = new Set<string>();
        for (const group of set.followTheLeader ?? []) {
            if (group.performerIds.some((id) => moved.has(id))) continue;
            // A member with no marcher (a supplemental performer) can't join a trail the writer
            // draws, so the marchers in the group walk on their own
            if (!group.performerIds.every((id) => planned.has(id))) continue;
            // A member stays on the trail only where the trail puts it within the curve tolerance
            // of its own walk at every count
            const walks: TrailWalks = {
                starts: (id) => toCanvas(starts[id] ?? { x: 0, y: 0 }),
                ends: (id) => set.coordinates[id] ?? starts[id]!,
                drawn: new Map(
                    group.performerIds.flatMap((id) => {
                        const path = paths[id];
                        if (!path) return [];
                        const at = walkPlayer(
                            path,
                            set.counts,
                            canvas,
                            usableExactPath(path, set.counts, canvas),
                        );
                        return [[id, { at, holds: paceDeviation(path).pause }]];
                    }),
                ),
                counts: set.counts,
            };
            const membersOn = (points: readonly PlannedRoutePoint[]) =>
                trailMembers(group.performerIds, (ids) =>
                    trailKeeps(ids, points, walks, canvas),
                );
            const trail = trailPoints(
                group,
                starts,
                canvas,
                (points) => new Set(membersOn(points)),
            );
            if (!trail) continue;
            const keys = membersOn(trail);
            if (!keys) continue;
            keys.forEach((id) => inGroup.add(id));
            trails.push({ pageIndex, keys, points: trail });
        }
        for (const [id, path] of Object.entries(paths)) {
            if (moved.has(id) || !planned.has(id) || inGroup.has(id)) continue;
            const walk = planWalk(path, set.counts, stepsPerUnit, canvas);
            const label = labelOf.get(id) ?? "";
            if (walk.kind === "exact") {
                exactPaths.push({ pageIndex, key: id, path: walk.path });
                continue;
            }
            for (const notice of walk.notices)
                pending.push({ ...notice, pageIndex, label });
            if (walk.points.length === 0) continue;
            routes.push({
                pageIndex,
                key: id,
                points: walk.points.map((p) => ({
                    at: toCanvas(p.at),
                    ...(p.smooth ? { tension: 1 } : {}),
                })),
            });
        }
    });

    // Cues, with a notice on the page of each change no cue carries
    const { cues, skipped } = planDrillCues(
        { ...show, changes: cast.changes },
        {
            sectionOf: cast.sectionOf,
            beats: beatDurations.length,
            appending: field.pagesBefore !== undefined,
        },
    );
    for (const s of skipped) {
        const at = pages.findIndex(
            (p) => p.startBeat <= s.beat && s.beat < p.endBeat,
        );
        pending.push({
            kind: s.kind,
            pageIndex: s.beat === 0 ? -1 : at === -1 ? pages.length - 1 : at,
            label: s.label,
            amount: s.amount,
        });
    }

    const before = field.pagesBefore ?? [];
    const names = generatePageNames(
        [
            ...before,
            field.firstPageIsSubset ?? false,
            ...pages.map((p) => p.isSubset),
        ],
        field.pageNumberOffset ?? 0,
        field.firstPageLetter,
    );
    /** Page index (-1 is page 0) -> its name as OpenMarch numbers it */
    const nameOf = (pageIndex: number) =>
        names[before.length + pageIndex + 1] ?? "";
    const notices: DrillImportNotice[] = [
        ...pending.map(({ pageIndex, ...n }) => ({
            ...n,
            page: nameOf(pageIndex),
        })),
        ...showNotices(show, field.firstPropNumber ?? 1, podiums),
    ];

    // Continuity: a phrase within one move goes to that move's page (a merged set's to the page
    // it was merged into), any other to each of its marchers
    const continuity = new Map<number, string[]>();
    const marcherNotes = new Map<string, string[]>();
    const marcherKeys = new Set(marchers.map((m) => m.key));
    const add = <K>(to: Map<K, string[]>, key: K, line: string) =>
        to.set(key, [...(to.get(key) ?? []), line]);
    for (const phrase of show.continuity ?? []) {
        const ids = phrase.performerIds.filter((id) => planned.has(id));
        if (ids.length === 0) continue;
        if (phrase.setIndex === undefined) {
            for (const id of ids)
                if (marcherKeys.has(id)) add(marcherNotes, id, phrase.text);
            continue;
        }
        const pageIndex =
            phrase.setIndex < firstMove ? -1 : pageOfSet.get(phrase.setIndex);
        if (pageIndex === undefined) continue;
        const labels = ids.map((id) => labelOf.get(id) ?? "").join(", ");
        add(continuity, pageIndex, `${labels}: ${phrase.text}`);
    }
    for (const m of marchers)
        m.notes = marcherNotes.get(m.key)?.join("\n") ?? null;
    /** A page's notes: its set's name when it isn't the page's own, the set's note, continuity */
    const notesOf = (set: DrillSet, pageIndex: number): string | null => {
        const lines: string[] = [];
        if (
            set.name !== "" &&
            // The reader's own set at the drill's end has a name no one gave it
            !set.added &&
            set.name !== nameOf(pageIndex)
        )
            lines.push(set.name);
        if (set.notes) lines.push(set.notes);
        lines.push(...(continuity.get(pageIndex) ?? []));
        return lines.length > 0 ? lines.join("\n") : null;
    };
    pages.forEach((page, pageIndex) => {
        // The closing hold has no set of its own
        if (pageOfSet.get(page.setIndex) !== pageIndex) return;
        page.notes = notesOf(show.sets[page.setIndex]!, pageIndex);
    });

    return {
        marchers,
        items,
        sectionColors: sectionColorsOf(show.performers, sectionOf),
        beatDurations,
        firstPageNotes: notesOf(first, -1),
        firstPageName: first.name,
        pages,
        lastPageCounts: Math.max(
            1,
            (pages.at(-1)?.endBeat ?? 1) - (pages.at(-1)?.startBeat ?? 0),
        ),
        routes,
        trails,
        exactPaths,
        cues,
        notices,
        audioLeadInSeconds: Math.max(0, timestamps?.[0] ?? 0),
    };
}

/**
 * Each section's fill, for sections whose members all have one color. "Other" collects
 * performers of any section, so it gets none.
 */
function sectionColorsOf(
    performers: readonly DrillPerformer[],
    sectionOf: (p: DrillPerformer) => string,
): Map<string, string> {
    const colors = new Map<string, string>();
    const mixed = new Set<string>();
    for (const p of performers) {
        const section = sectionOf(p);
        if (section === "Other" || mixed.has(section)) continue;
        const color = cssToRgba(p.color);
        const had = colors.get(section);
        if (color === null || (had !== undefined && had !== color)) {
            mixed.add(section);
            colors.delete(section);
        } else colors.set(section, color);
    }
    return colors;
}

/** The notice for the props whose size the file doesn't hold, if any. */
export function sizeInferredNotices(
    props: readonly DrillPerformer[],
): DrillImportNotice[] {
    const amount = props.filter(
        (p) => !p.propSize || p.propSizeSource === "inferred",
    ).length;
    return amount > 0
        ? [{ kind: "sizeInferred", page: "", label: "props", amount }]
        : [];
}

/**
 * A notice per kind of the `props` that come in as a stand-in because OpenMarch can't draw their
 * shape yet, or doesn't know it (`isStandInProp`): a block or a built-in model of something
 * similar. Labeled by the kind's translation key (`drillPropShapes.ts`), counted, in the order
 * each kind first appears. Those in `podiums` ({@link podiumModels}) are drawn as podiums.
 */
export function standInNotices(
    props: readonly DrillPerformer[],
    podiums: ReadonlyMap<string, string>,
): DrillImportNotice[] {
    const kinds = new Map<string, number>();
    for (const p of props) {
        if (podiums.has(p.id) || !isStandInProp(p)) continue;
        const key = propKindOf(p)!.key;
        kinds.set(key, (kinds.get(key) ?? 0) + 1);
    }
    return [...kinds].map(([label, amount]) => ({
        kind: "propsStandIn",
        page: "",
        label,
        amount,
    }));
}

/**
 * A notice per picture in the package: the props that wear it and don't show it (all but
 * `shown`, by prop id), named by the first of them, or that nothing wears it. A picture every
 * wearer shows gets none, and so does one only performers or supplemental performers wear
 * ({@link performerPictureNotices} says that once for the show, counting performers only).
 * `podiums` are the props drawn as podiums ({@link podiumModels}).
 */
export function pictureNotices(
    show: DrillShow,
    firstPropNumber: number,
    podiums: ReadonlyMap<string, string>,
    shown: ReadonlySet<string> = new Set(),
): DrillImportNotice[] {
    // A prop with no label is known by the drill number the import gives it. Podiums, being
    // equipment, take none of those: one with no label is known by what it is
    const propName = (
        i: number,
    ): Pick<DrillImportNotice, "label" | "kindKey"> => {
        const p = show.props[i]!;
        if (p.label) return { label: p.label };
        if (podiums.has(p.id))
            return { label: p.id, kindKey: propKindOf(p)!.key };
        const before = show.props.slice(0, i).filter((q) => !podiums.has(q.id));
        return {
            label: `${PROP_DRILL_PREFIX}${firstPropNumber + before.length}`,
        };
    };
    const worn = wornPictures(show);
    return (show.images ?? []).flatMap((image, i): DrillImportNotice[] => {
        const wears = (p: DrillPerformer) => p.propImage === image.name;
        if (!show.props.some(wears)) {
            if (worn.pictures.has(image.name)) return [];
            return [
                {
                    kind: "pictureUnused",
                    page: "",
                    label: `${image.role} picture ${i + 1}`,
                    amount: 0,
                },
            ];
        }
        const first = show.props.findIndex((p) => wears(p) && !shown.has(p.id));
        if (first < 0) return [];
        return [
            {
                kind: "pictureNotApplied",
                page: "",
                ...propName(first),
                amount: show.props.filter((p) => wears(p) && !shown.has(p.id))
                    .length,
            },
        ];
    });
}

/**
 * The pictures the show's performers and supplemental performers wear, at the start or from a
 * later change, and the performers who wear one. Supplemental performers get no marcher, so
 * they make a picture worn but aren't among the performers counted.
 */
function wornPictures(show: DrillShow): {
    pictures: Set<string>;
    performers: Set<string>;
} {
    const ids = new Set(show.performers.map((p) => p.id));
    const wearers = [...show.performers, ...show.supplemental];
    const wearerIds = new Set(wearers.map((p) => p.id));
    const pictures = new Set<string>();
    const performers = new Set<string>();
    const wear = (id: string, image: string) => {
        pictures.add(image);
        if (ids.has(id)) performers.add(id);
    };
    for (const p of wearers)
        if (p.wornImage !== undefined) wear(p.id, p.wornImage);
    for (const c of show.changes ?? [])
        if (c.kind === "picture" && wearerIds.has(c.performerId))
            wear(c.performerId, c.image);
    return { pictures, performers };
}

/** One notice for the whole show: how many performers wear a picture, which isn't brought in */
export function performerPictureNotices(show: DrillShow): DrillImportNotice[] {
    const amount = wornPictures(show).performers.size;
    return amount > 0
        ? [{ kind: "performerPictures", page: "", label: "performers", amount }]
        : [];
}

/** One notice for the show's props that turn later in the file, whose turn isn't brought in */
export function propTurnNotices(
    props: readonly DrillPerformer[],
): DrillImportNotice[] {
    const amount = props.filter((p) => p.propTurnsLater).length;
    return amount > 0
        ? [{ kind: "propTurnNotApplied", page: "", label: "props", amount }]
        : [];
}

/**
 * One notice for the `props` of a generated shape that got no model (`propModels`, once they are
 * made), so they come in as plain blocks. One wearing a picture counts too: {@link pictureNotices}
 * says only that its picture wasn't put on.
 */
export function shapeNotMadeNotices(
    props: readonly DrillPerformer[],
    propModels: ReadonlyMap<string, string>,
): DrillImportNotice[] {
    const amount = props.filter(
        (p) => !propModels.has(p.id) && isGeneratedShape(propShapeOf(p)),
    ).length;
    return amount > 0
        ? [{ kind: "shapeNotMade", page: "", label: "props", amount }]
        : [];
}

/**
 * `plan` with its props drawn as the models their pictures were made into (prop id -> the
 * `items.model` value, from `drillPropPictures.ts`), and its picture notices saying so: a prop
 * with a model drops out of them, and a generated shape left without one is said. The models are
 * made once the plan has succeeded, so a drill that can't be planned stores none.
 * `firstPropNumber` as the plan was made with; `withoutPicture` holds the props whose model is
 * their shape alone, as their picture couldn't be read.
 */
export function withPropModels(
    plan: DrillImportPlan,
    show: DrillShow,
    propModels: ReadonlyMap<string, string>,
    firstPropNumber = 1,
    withoutPicture: ReadonlySet<string> = new Set(),
): DrillImportPlan {
    const notMade = shapeNotMadeNotices(show.props, propModels);
    if (propModels.size === 0)
        return notMade.length > 0
            ? { ...plan, notices: [...plan.notices, ...notMade] }
            : plan;
    const isPicture = (n: DrillImportNotice) => n.kind.startsWith("picture");
    const others = plan.notices.filter((n) => !isPicture(n));
    const first = plan.notices.findIndex(isPicture);
    const at = first < 0 ? others.length : first;
    const pictures = pictureNotices(
        show,
        firstPropNumber,
        plannedPodiums(plan),
        new Set([...propModels.keys()].filter((id) => !withoutPicture.has(id))),
    );
    const items = plan.items.map((item) => {
        const model = propModels.get(item.key);
        return model ? { ...item, model } : item;
    });
    // Props wearing their picture, not models: several props can share one model, and a
    // generated shape with no picture isn't news
    const pictured = new Set(
        show.props
            .filter((p) => p.propImage && !withoutPicture.has(p.id))
            .map((p) => p.id),
    );
    const modeled = items.filter(
        (item) =>
            item.model && propModels.has(item.key) && pictured.has(item.key),
    ).length;
    return {
        ...plan,
        items,
        // Where the picture notices were, as the plan ordered them
        notices: [
            ...others.slice(0, at),
            ...pictures,
            ...others.slice(at),
            ...notMade,
            ...(modeled > 0
                ? [
                      {
                          kind: "propsModeled",
                          page: "",
                          label: "props",
                          amount: modeled,
                      } satisfies DrillImportNotice,
                  ]
                : []),
        ],
    };
}

/**
 * Notices about the whole show: prop sizes, stand-in props, pictures (worn by props, by performers
 * or unused), march styles, what isn't carried. No prop shows its picture yet:
 * {@link withPropModels} gives them theirs.
 */
function showNotices(
    show: DrillShow,
    firstPropNumber: number,
    podiums: ReadonlyMap<string, string>,
): DrillImportNotice[] {
    const performers = new Set(show.performers.map((p) => p.id));
    const styles = (show.changes ?? []).filter(
        (c) => c.kind === "style" && performers.has(c.performerId),
    ).length;
    return [
        ...sizeInferredNotices(show.props),
        ...standInNotices(show.props, podiums),
        ...propTurnNotices(show.props),
        ...pictureNotices(show, firstPropNumber, podiums),
        ...performerPictureNotices(show),
        ...(styles > 0
            ? [
                  {
                      kind: "styleNotApplied",
                      page: "",
                      label: "march style",
                      amount: styles,
                  } satisfies DrillImportNotice,
              ]
            : []),
        ...(show.notCarried ?? []).map(
            (code): DrillImportNotice => ({
                kind: "notCarried",
                page: "",
                label: code,
                amount: 0,
            }),
        ),
    ];
}

/** "rgb(255, 0, 255)" -> "rgba(255, 0, 255, 1)"; anything else is left out. */
function cssToRgba(css: string | undefined): string | null {
    const m = css?.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/);
    if (!m) return null;
    return `rgba(${m[1]}, ${m[2]}, ${m[3]}, ${m[4] ?? 1})`;
}

// ---------------------------------------------------------------------------
// Paths to routes
// ---------------------------------------------------------------------------

type RouteDraft = { at: DrillPoint; smooth: boolean };

/** A drawn segment that isn't straight: a cubic or a circular arc. */
type CurveSegment = Extract<
    DrillPath["segments"][number],
    { kind: "cubic" | "arc" }
>;

const cubicAt = (
    p0: DrillPoint,
    c1: DrillPoint,
    c2: DrillPoint,
    p3: DrillPoint,
    u: number,
): DrillPoint => {
    const v = 1 - u;
    const a = v * v * v;
    const b = 3 * v * v * u;
    const c = 3 * v * u * u;
    const d = u * u * u;
    return {
        x: a * p0.x + b * c1.x + c * c2.x + d * p3.x,
        y: a * p0.y + b * c1.y + c * c2.y + d * p3.y,
    };
};

const near = (a: DrillPoint, b: DrillPoint, eps = 1e-6) =>
    Math.hypot(a.x - b.x, a.y - b.y) <= eps;

/** An arc's circle in source axes; null when its chord or bend is out of range. */
const circleOf = (
    from: DrillPoint,
    s: Extract<CurveSegment, { kind: "arc" }>,
) => arcCircle([from.x, from.y], [s.to.x, s.to.y], s.bend);

/** The point at parameter `u` (0 to 1) of a curve; along an arc, `u` is the share of its length. */
function curveAt(from: DrillPoint, s: CurveSegment, u: number): DrillPoint {
    if (s.kind === "cubic") return cubicAt(from, s.c1, s.c2, s.to, u);
    const circle = circleOf(from, s);
    if (!circle) {
        return {
            x: from.x + (s.to.x - from.x) * u,
            y: from.y + (s.to.y - from.y) * u,
        };
    }
    const angle = circle.startAngle + circle.sweep * u;
    return {
        x: circle.center[0] + circle.radius * Math.cos(angle),
        y: circle.center[1] + circle.radius * Math.sin(angle),
    };
}

/** Points along a curve, evenly spaced by length (interior only). */
function curveSamples(
    from: DrillPoint,
    s: CurveSegment,
    count: number,
): DrillPoint[] {
    const fine: DrillPoint[] = [];
    const lengths = [0];
    const N = 128;
    for (let i = 0; i <= N; i++) {
        fine.push(curveAt(from, s, i / N));
        if (i > 0) {
            lengths.push(
                lengths[i - 1]! +
                    Math.hypot(
                        fine[i]!.x - fine[i - 1]!.x,
                        fine[i]!.y - fine[i - 1]!.y,
                    ),
            );
        }
    }
    const total = lengths[N]!;
    const out: DrillPoint[] = [];
    for (let k = 1; k < count; k++) {
        const target = (total * k) / count;
        let j = 1;
        while (j < N && lengths[j]! < target) j++;
        const span = lengths[j]! - lengths[j - 1]!;
        const f = span > 0 ? (target - lengths[j - 1]!) / span : 0;
        out.push({
            x: fine[j - 1]!.x + (fine[j]!.x - fine[j - 1]!.x) * f,
            y: fine[j - 1]!.y + (fine[j]!.y - fine[j - 1]!.y) * f,
        });
    }
    return out;
}

/**
 * A drawn path as route points (inner points only, walking order): a corner at each turn, and
 * smooth points along each curve, more on longer curves. A run of straight legs that barely turn
 * (a curve sampled one point per count) becomes a few smooth points fitted on `canvas`, when
 * the whole route stays within the curve tolerance of the source (and, with `canvas.timing`, of
 * where it is at each count). `worstGap` is how far, in steps, the route strays from the source.
 */
export function routePointsOf(
    path: DrillPath,
    stepsPerUnit: number,
    canvas: RouteCanvas = {
        toCanvas: (p) => [p.x * stepsPerUnit, p.y * stepsPerUnit],
        pixelsPerStep: 1,
    },
): { points: RouteDraft[]; worstGap: number } {
    /** Each draft with whether the piece arriving at it is a straight `line` segment */
    const drafts: (RouteDraft & { line: boolean })[] = [];
    let from = path.from;
    for (const s of path.segments) {
        if (s.kind !== "line") {
            const lengthSteps = curveLength(from, s) * stepsPerUnit;
            const count = Math.max(2, Math.min(16, Math.ceil(lengthSteps / 2)));
            for (const p of curveSamples(from, s, count)) {
                drafts.push({ at: p, smooth: true, line: false });
            }
        }
        if (!near(from, s.to))
            drafts.push({
                at: s.to,
                smooth: s.kind !== "line",
                line: s.kind === "line",
            });
        from = s.to;
    }
    // The last point is the destination, not an inner point
    const end = drafts.pop();
    if (
        end &&
        drafts.length > 0 &&
        near(drafts[drafts.length - 1]!.at, end.at)
    ) {
        drafts.pop();
    }
    // A curve's end joins the next piece smoothly only when the next piece is a curve too
    const kept = drafts.filter(
        (d, i) => i === 0 || !near(d.at, drafts[i - 1]!.at),
    );
    if (!end) return { points: [], worstGap: curveGap(path, [], stepsPerUnit) };
    const walk = [{ at: path.from, smooth: false, line: false }, ...kept, end];
    return fitSampledCurves(path, walk, stepsPerUnit, canvas);
}

/**
 * A walk's route points (its inner points) with each sampled curve (a run of short straight
 * legs that barely turn) replaced by a few smooth points, when the whole route stays as close
 * to the source as the plain points do. `walk` runs from the path's start to its end; `line` is
 * whether the leg arriving at a point is a straight segment.
 */
function fitSampledCurves(
    path: DrillPath,
    walk: readonly (RouteDraft & { line: boolean })[],
    stepsPerUnit: number,
    canvas: RouteCanvas,
): { points: RouteDraft[]; worstGap: number } {
    const xy = walk.map((d) => canvas.toCanvas(d.at));
    const pointsWith = (fate: RunFate): RouteDraft[] => {
        const out: RouteDraft[] = [];
        for (let i = 1; i + 1 < walk.length; i++) {
            const f = fate.get(i);
            if (f === false) continue;
            out.push({ at: walk[i]!.at, smooth: f ?? walk[i]!.smooth });
        }
        return out;
    };
    const drawn = (points: RouteDraft[]) =>
        drawnRoute(walk[0]!.at, points, walk[walk.length - 1]!.at, canvas);
    /** Steps between the steady walker and the source at the move's counts (0 with no timing) */
    const countGap = (route: RoutePath) =>
        canvas.timing ? steadyCountGap(route, canvas.timing, canvas) : 0;
    const plain = pointsWith(new Map());
    const plainGap = curveGap(path, plain, stepsPerUnit);
    const runs = fitGentleRuns(
        xy,
        (i) => walk[i]!.line,
        CURVE_TOLERANCE_STEPS * canvas.pixelsPerStep,
    );
    if (runs.length === 0) return { points: plain, worstGap: plainGap };
    const plainCountGap = countGap(drawn(plain));
    const fate = keepFits(runs, (trial) => {
        const points = pointsWith(trial);
        const route = drawn(points);
        return (
            shapeGap(xy, route) / canvas.pixelsPerStep <=
                CURVE_TOLERANCE_STEPS &&
            curveGap(path, points, stepsPerUnit) <=
                Math.max(CURVE_TOLERANCE_STEPS, plainGap) &&
            countGap(route) <= Math.max(CURVE_TOLERANCE_STEPS, plainCountGap)
        );
    });
    const points = pointsWith(fate);
    if (fate.size === 0) return { points, worstGap: plainGap };
    return {
        points,
        worstGap: Math.max(
            curveGap(path, points, stepsPerUnit),
            shapeGap(xy, drawn(points)) / canvas.pixelsPerStep,
        ),
    };
}

/** How a walk's source points are drawn on the canvas, to fit smooth routes there. */
export interface RouteCanvas {
    toCanvas: (p: DrillPoint) => XY;
    /** Canvas pixels per source (eight-to-five) step */
    pixelsPerStep: number;
    /**
     * The move's counts and where the source walk is at each count, on the canvas. With it, a
     * fit is kept only when the route walked at a steady pace is within the curve tolerance of
     * the source at every count, or no further off than the plain points leave it.
     */
    timing?: { counts: number; sourceAt: (count: number) => XY };
}

/** The farthest any of `points` is from a drawn route, in canvas pixels. */
function shapeGap(points: readonly XY[], route: RoutePath): number {
    const line = routePolyline(route);
    let worst = 0;
    for (const p of points)
        worst = Math.max(worst, distanceToPolyline(p, line));
    return worst;
}

/** The most a sampled curve turns at one of its points, in canvas space. */
const GENTLE_TURN_RADIANS = Math.PI / 6;
/** The fewest straight legs in a row that are read as a sampled curve. */
const GENTLE_RUN_LEGS = 4;

/**
 * The runs of a walk (canvas points, first and last its ends) that are a sampled curve: at
 * least {@link GENTLE_RUN_LEGS} straight legs in a row whose joints each turn by less than
 * {@link GENTLE_TURN_RADIANS}. `lineInto(i)` is whether the leg arriving at point `i` is straight.
 * Runs are walk indices, both ends included; a sharp corner ends one run and starts the next.
 */
function gentleRuns(
    xy: readonly XY[],
    lineInto: (i: number) => boolean,
): { first: number; last: number }[] {
    const runs: { first: number; last: number }[] = [];
    const close = (first: number, last: number) => {
        if (last - first >= GENTLE_RUN_LEGS) runs.push({ first, last });
    };
    const turn = (a: XY, b: XY, c: XY) => {
        const ux = b[0] - a[0];
        const uy = b[1] - a[1];
        const vx = c[0] - b[0];
        const vy = c[1] - b[1];
        return Math.abs(Math.atan2(ux * vy - uy * vx, ux * vx + uy * vy));
    };
    let first = 0;
    for (let k = 1; k < xy.length; k++) {
        if (!lineInto(k)) {
            close(first, k - 1);
            first = k;
        } else if (
            k - 1 > first &&
            turn(xy[k - 2]!, xy[k - 1]!, xy[k]!) >= GENTLE_TURN_RADIANS
        ) {
            close(first, k - 1);
            first = k - 1;
        }
    }
    close(first, xy.length - 1);
    return runs;
}

/** Walk indices inside fitted runs: kept as a smooth point (true) or left out (false). */
type RunFate = Map<number, boolean>;

/**
 * Fits a smooth route to each sampled-curve run of a walk ({@link gentleRuns}), each on its own
 * with its ends as the route's: for each run, its {@link RunFate}s from the loosest fit (within
 * `tolerancePx`) to the tightest (an eighth of it), fewest points first. A run the fit gives up
 * on is left out. The runs' ends are never in a fate: they always stay.
 */
function fitGentleRuns(
    xy: readonly XY[],
    lineInto: (i: number) => boolean,
    tolerancePx: number,
): RunFate[][] {
    const fits: RunFate[][] = [];
    for (const run of gentleRuns(xy, lineInto)) {
        const samples = xy.slice(run.first, run.last + 1);
        const tries: RunFate[] = [];
        let previous: string | undefined;
        for (const share of [1, 1 / 2, 1 / 4, 1 / 8]) {
            const inner = fitSmoothRouteIndices(samples, tolerancePx * share);
            if (!inner) break;
            if (inner.join() === previous) continue;
            previous = inner.join();
            const fate: RunFate = new Map();
            for (let k = run.first + 1; k < run.last; k++) fate.set(k, false);
            for (const i of inner) fate.set(run.first + i, true);
            tries.push(fate);
        }
        if (tries.length > 0) fits.push(tries);
    }
    return fits;
}

/**
 * The runs' fits that hold up in the whole walk, in walk order: each run's tries are put on top
 * of the fits already kept, and the first that `holds` accepts is kept; a run none holds for
 * keeps its plain points. A run fitted on its own can stray in place, where a corner or a curve
 * beside it changes its ends' tangents, and a steady walk along it can drift off the counts.
 */
function keepFits(
    fits: readonly RunFate[][],
    holds: (fate: RunFate) => boolean,
): RunFate {
    let kept: RunFate = new Map();
    for (const tries of fits) {
        for (const fit of tries) {
            const trial: RunFate = new Map([...kept, ...fit]);
            if (holds(trial)) {
                kept = trial;
                break;
            }
        }
    }
    return kept;
}

/** A curve's length in source units: exact for an arc, from 32 chords for a cubic. */
function curveLength(from: DrillPoint, s: CurveSegment): number {
    if (s.kind === "arc") {
        const circle = circleOf(from, s);
        return circle
            ? circle.radius * Math.abs(circle.sweep)
            : Math.hypot(s.to.x - from.x, s.to.y - from.y);
    }
    let len = 0;
    let prev = from;
    for (let i = 1; i <= 32; i++) {
        const p = cubicAt(from, s.c1, s.c2, s.to, i / 32);
        len += Math.hypot(p.x - prev.x, p.y - prev.y);
        prev = p;
    }
    return len;
}

/** Largest distance (steps) from the source curve's samples to the route polyline's. */
function curveGap(
    path: DrillPath,
    points: RouteDraft[],
    stepsPerUnit: number,
): number {
    if (!path.segments.some((s) => s.kind !== "line")) return 0;
    const lastTo = path.segments[path.segments.length - 1]!.to;
    const route = [path.from, ...points.map((p) => p.at), lastTo].map(
        (p): XY => [p.x, p.y],
    );
    let worst = 0;
    let from = path.from;
    for (const s of path.segments) {
        if (s.kind !== "line") {
            for (let i = 1; i < 16; i++) {
                const p = curveAt(from, s, i / 16);
                worst = Math.max(worst, distanceToPolyline([p.x, p.y], route));
            }
        }
        from = s.to;
    }
    return worst * stepsPerUnit;
}

/**
 * How far the source's timing strays from a steady pace: at each segment end, the share of the
 * move by length minus the share by time. A pause (a segment that takes time but goes nowhere)
 * is reported on its own. `length` is the path's length in source units, so `worst × length` is
 * how far along the path the steady walker is off.
 */
export function paceDeviation(path: DrillPath): {
    worst: number;
    pause: boolean;
    length: number;
} {
    const lengths: number[] = [];
    let from = path.from;
    for (const s of path.segments) {
        lengths.push(
            s.kind === "line"
                ? Math.hypot(s.to.x - from.x, s.to.y - from.y)
                : curveLength(from, s),
        );
        from = s.to;
    }
    const total = lengths.reduce((a, b) => a + b, 0);
    if (total <= 0) return { worst: 0, pause: false, length: 0 };
    let acc = 0;
    let worst = 0;
    let pause = false;
    let prevAt = 0;
    path.segments.forEach((s, i) => {
        if (lengths[i]! < 1e-9 && s.at - prevAt > 1e-6) pause = true;
        acc += lengths[i]!;
        worst = Math.max(worst, Math.abs(acc / total - s.at));
        prevAt = s.at;
    });
    return { worst, pause, length: total };
}

/**
 * The notice for a path a steady walk can't keep: a pause, or a change of pace over
 * {@link PACE_TOLERANCE} of the move or that puts the walker over {@link CURVE_TOLERANCE_STEPS}
 * off along the path (a small share of a long move). Null when the pace is kept.
 */
function paceNotice(
    path: DrillPath,
    stepsPerUnit: number,
): { kind: "pause" | "pace"; amount: number } | null {
    const pace = paceDeviation(path);
    if (pace.pause) return { kind: "pause", amount: pace.worst };
    if (
        pace.worst > PACE_TOLERANCE ||
        pace.worst * pace.length * stepsPerUnit > CURVE_TOLERANCE_STEPS
    ) {
        return { kind: "pace", amount: pace.worst };
    }
    return null;
}

/**
 * The route the writer draws through `points` (source units, inner points) from `from` to `to`,
 * on the canvas: corners, and smooth points at tension 1.
 */
function drawnRoute(
    from: DrillPoint,
    points: readonly RouteDraft[],
    to: DrillPoint,
    canvas: Pick<RouteCanvas, "toCanvas">,
): RoutePath {
    return routePath(
        canvas.toCanvas(from),
        points.map((p) => ({
            at: canvas.toCanvas(p.at),
            tension: p.smooth ? 1 : 0,
        })),
        canvas.toCanvas(to),
    );
}

/**
 * The farthest, in steps, a walker at a steady pace along `route` is from where the source walk
 * is (`timing.sourceAt`) at the move's inner counts.
 */
function steadyCountGap(
    route: RoutePath,
    timing: NonNullable<RouteCanvas["timing"]>,
    canvas: Pick<RouteCanvas, "pixelsPerStep">,
): number {
    let worst = 0;
    for (let c = 1; c < timing.counts; c++) {
        const [x, y] = routePoint(route, c / timing.counts);
        const [wx, wy] = timing.sourceAt(c);
        worst = Math.max(worst, Math.hypot(x - wx, y - wy));
    }
    return worst / canvas.pixelsPerStep;
}

/** A curve's point at share `u` of its length (an arc's `curveAt` already is). */
function curvePointByLength(
    from: DrillPoint,
    s: CurveSegment,
    u: number,
): DrillPoint {
    if (s.kind === "arc" || u <= 0 || u >= 1) return curveAt(from, s, u);
    const N = 64;
    const lengths = [0];
    let prev = from;
    for (let i = 1; i <= N; i++) {
        const p = curveAt(from, s, i / N);
        lengths.push(lengths[i - 1]! + Math.hypot(p.x - prev.x, p.y - prev.y));
        prev = p;
    }
    const target = u * lengths[N]!;
    let j = 1;
    while (j < N && lengths[j]! < target) j++;
    const span = lengths[j]! - lengths[j - 1]!;
    const f = span > 0 ? (target - lengths[j - 1]!) / span : 0;
    return curveAt(from, s, (j - 1 + f) / N);
}

/**
 * Where a drawn walk is at share `f` (0 to 1) of its move's time: each segment walked at an even
 * pace by length between its start and end times, a segment that goes nowhere a hold.
 */
function drillPathPointAt(path: DrillPath, f: number): DrillPoint {
    let from = path.from;
    let prevAt = 0;
    for (const s of path.segments) {
        if (f <= s.at) {
            const u =
                s.at > prevAt ? Math.max(0, (f - prevAt) / (s.at - prevAt)) : 1;
            if (s.kind === "line")
                return {
                    x: from.x + (s.to.x - from.x) * u,
                    y: from.y + (s.to.y - from.y) * u,
                };
            return curvePointByLength(from, s, u);
        }
        from = s.to;
        prevAt = s.at;
    }
    return from;
}

/** A walk's notices about what its route doesn't keep */
type WalkNotice = { kind: "pause" | "pace" | "curve"; amount: number };

/** How one drawn walk is stored: see {@link planWalk}. */
type PlannedWalk =
    | {
          kind: "route";
          /** The route's inner points in source units, walking order; none for a straight move */
          points: RouteDraft[];
          /** What the route doesn't keep: only when the walk has no usable exact path */
          notices: WalkNotice[];
      }
    | { kind: "exact"; path: ExactPath };

/**
 * The walk as an exact path the writer can store, or null: it goes nowhere, it breaks an
 * exact-path rule, or the move isn't a whole number of counts (an exact path's last key must be
 * the move's length in ticks, which only a whole move has).
 */
function usableExactPath(
    path: DrillPath,
    counts: number,
    canvas: Pick<RouteCanvas, "toCanvas">,
): ExactPath | null {
    if (!Number.isInteger(counts)) return null;
    const exact = drillPathToExactPath(path, counts, canvas.toCanvas);
    if (!exact || checkExactPath(exact).length > 0) return null;
    return exact.keys[exact.keys.length - 1]!.tick === counts * TICKS_PER_BEAT
        ? exact
        : null;
}

/**
 * How a drawn walk over `counts` counts is stored. Its fitted route when that reproduces it: the
 * pace stays within {@link PACE_TOLERANCE} of even and within {@link CURVE_TOLERANCE_STEPS} along
 * the path, the route's shape stays within that tolerance of the drawn curve, and a steady walk
 * along the route is within it of the drawn walk at every count. Otherwise its exact path (ADR
 * 0018), which plays the walk as drawn: a hold inside the move, a change of pace, a curve the fit
 * can't follow. A hold counts however short it is: standing still is part of the drill, and a
 * route would have the marcher drift through it. A walk with no usable exact path
 * ({@link usableExactPath}) keeps its route, with a notice for each way it strays, so the import
 * is never refused over it.
 */
function planWalk(
    path: DrillPath,
    counts: number,
    stepsPerUnit: number,
    canvas: RouteCanvas,
): PlannedWalk {
    const exact = usableExactPath(path, counts, canvas);
    const timing = {
        counts,
        sourceAt: walkPlayer(path, counts, canvas, exact),
    };
    const pace = paceNotice(path, stepsPerUnit);
    const { points, worstGap } = routePointsOf(path, stepsPerUnit, {
        ...canvas,
        timing,
    });
    const notices: WalkNotice[] = [];
    if (pace) notices.push(pace);
    if (worstGap > CURVE_TOLERANCE_STEPS)
        notices.push({ kind: "curve", amount: worstGap });
    if (exact && notices.length > 0) return { kind: "exact", path: exact };
    // The route as the writer draws it, from the walk's start to its end, walked steadily
    const last = path.segments[path.segments.length - 1]?.to ?? path.from;
    const countGap = steadyCountGap(
        drawnRoute(path.from, points, last, canvas),
        timing,
        canvas,
    );
    if (countGap > CURVE_TOLERANCE_STEPS) {
        if (exact) return { kind: "exact", path: exact };
        if (!notices.some((n) => n.kind === "curve"))
            notices.push({ kind: "curve", amount: countGap });
    }
    return { kind: "route", points, notices };
}

/**
 * Where a drawn walk is, on the canvas, at each count of its move: as its exact path plays it, or
 * as drawn when it has none. The path is made ready once, for every count asked for.
 */
function walkPlayer(
    path: DrillPath,
    counts: number,
    canvas: Pick<RouteCanvas, "toCanvas">,
    exact: ExactPath | null,
): (count: number) => XY {
    if (!exact)
        return (c) => canvas.toCanvas(drillPathPointAt(path, c / counts));
    const player = exactPlayer(exact);
    return (c) => player.pointAt(c * TICKS_PER_BEAT) as XY;
}

/** The walks a follow-the-leader group's members make over one move */
interface TrailWalks {
    starts: (id: string) => XY;
    ends: (id: string) => DrillPoint;
    /** By member with a drawn walk: where it is at each count, and whether it stands still inside it */
    drawn: ReadonlyMap<string, { at: (count: number) => XY; holds: boolean }>;
    counts: number;
}

/**
 * The members of a follow-the-leader group (`ids`, tail first) that the trail the writer draws
 * walks as drawn: at every inner count of the move, where the trail puts the member (an along-way
 * through the members' starts and the trail's `points`, R-13″) is within
 * {@link CURVE_TOLERANCE_STEPS} of where its own walk is. One that holds inside its walk isn't,
 * however short the hold: the trail would have it drift through it, as a route would
 * ({@link planWalk}). A member with no drawn walk is kept.
 */
function trailKeeps(
    ids: readonly string[],
    points: readonly PlannedRoutePoint[],
    walks: TrailWalks,
    canvas: RouteCanvas,
): Set<string> {
    const origins = ids.map(walks.starts);
    const last = points[points.length - 1];
    const route = last
        ? {
              from: origins[origins.length - 1]!,
              to: last.at,
              points: points.map((p) => ({
                  at: p.at,
                  ...(p.tension ? { tension: p.tension } : {}),
              })),
          }
        : null;
    const trail = makeAlongTrail(origins, route);
    const startDist = origins.map((_, q) => trail.cum[q]!);
    const spots = ids.map((id) => canvas.toCanvas(walks.ends(id)));
    const ends = alongEnds(trail, spots, startDist);
    const kept = new Set<string>();
    ids.forEach((id, q) => {
        const walk = walks.drawn.get(id);
        if (!walk) {
            kept.add(id);
            return;
        }
        if (walk.holds) return;
        let worst = 0;
        for (let c = 1; c < walks.counts; c++) {
            const [x, y] = alongPoint(
                trail,
                startDist[q]!,
                ends.endDist[q]!,
                ends.turn[q]!,
                ends.straight[q]!,
                spots[q]!,
                c / walks.counts,
            );
            const [wx, wy] = walk.at(c);
            worst = Math.max(worst, Math.hypot(x - wx, y - wy));
        }
        if (worst / canvas.pixelsPerStep <= CURVE_TOLERANCE_STEPS) kept.add(id);
    });
    return kept;
}

/**
 * The members of a follow-the-leader group (tail first) that stay on its trail, given which of a
 * line of them the trail walks as drawn (`keptOf`): all of them; or, when only members at the tail
 * aren't kept, the rest, if at least two remain. Where a member ends holds the ones ahead of it
 * past that spot, so each time the tail is left out the rest are asked about again. The trail
 * behind the leader is the line through the members' starts, so leaving out a member from further
 * up the line would change the walk of those behind it: then null, and the whole group walks on
 * its own.
 */
export function trailMembers(
    ids: readonly string[],
    keptOf: (ids: readonly string[]) => ReadonlySet<string>,
): string[] | null {
    for (let tail = 0; ids.length - tail >= 2; tail++) {
        const rest = ids.slice(tail);
        const kept = keptOf(rest);
        if (rest.every((id) => kept.has(id))) return rest;
        if (kept.has(rest[0]!)) return null;
    }
    return null;
}

/**
 * The trail's drawn part for OpenMarch, on the canvas: the points after the leader's start, in
 * walking order. A sampled curve along it becomes a few smooth points, as in a route; its ends
 * and the trail's corners stay where they are. A fit is kept only when every member the plain
 * points keep on the trail (`keptOn`, {@link trailMembers}) stays on it. Null when the leader's
 * start isn't on the trail (the group can't be written as one trail).
 */
function trailPoints(
    group: DrillFollowGroup,
    starts: Record<string, DrillPoint>,
    canvas: RouteCanvas,
    keptOn: (points: readonly PlannedRoutePoint[]) => ReadonlySet<string>,
): PlannedRoutePoint[] | null {
    // A trail that comes back over itself (a conveyor belt, a loop) has no single place along
    // it for each spot, so it's walked as each marcher's own path instead
    if (selfCrossing(group.trail)) return null;
    const leader = group.performerIds[group.performerIds.length - 1]!;
    const leaderStart = starts[leader];
    if (!leaderStart) return null;
    const at = group.trail.findIndex((p) => near(p, leaderStart, 1e-4));
    if (at < 0) return null;
    // From the leader's start, which the drawn part is walked from
    const walk: DrillTrailPoint[] = group.trail.slice(at);
    const xy = walk.map(canvas.toCanvas);
    const pointsWith = (fate: RunFate): PlannedRoutePoint[] => {
        const out: PlannedRoutePoint[] = [];
        for (let i = 1; i < walk.length; i++) {
            const f = fate.get(i);
            if (f === false) continue;
            out.push({
                at: xy[i]!,
                ...((f ?? walk[i]!.smooth) ? { tension: 1 } : {}),
            });
        }
        return out;
    };
    const fits = fitGentleRuns(
        xy,
        (i) => !walk[i]!.smooth,
        CURVE_TOLERANCE_STEPS * canvas.pixelsPerStep,
    );
    // Each fit is kept only when every trail point stays within the tolerance of the trail as
    // it is drawn: from the leader's start through the points to the last one, and it moves no
    // member off its own walk who the plain points keep on it
    const plainKept = fits.length > 0 ? [...keptOn(pointsWith(new Map()))] : [];
    const fate = keepFits(fits, (trial) => {
        const points = pointsWith(trial);
        const route = routePath(xy[0]!, points.slice(0, -1), points.at(-1)!.at);
        if (shapeGap(xy, route) / canvas.pixelsPerStep > CURVE_TOLERANCE_STEPS)
            return false;
        const kept = keptOn(points);
        return plainKept.every((id) => kept.has(id));
    });
    return pointsWith(fate);
}

/** Whether a polyline revisits a point or crosses itself. */
export function selfCrossing(line: readonly DrillPoint[]): boolean {
    for (let i = 0; i < line.length; i++) {
        for (let j = i + 2; j < line.length; j++) {
            if (near(line[i]!, line[j]!, 1e-4)) return true;
        }
    }
    const cross = (a: DrillPoint, b: DrillPoint, c: DrillPoint) =>
        (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    for (let i = 0; i + 1 < line.length; i++) {
        for (let j = i + 2; j + 1 < line.length; j++) {
            const [a, b, c, d] = [
                line[i]!,
                line[i + 1]!,
                line[j]!,
                line[j + 1]!,
            ];
            const d1 = cross(a, b, c);
            const d2 = cross(a, b, d);
            const d3 = cross(c, d, a);
            const d4 = cross(c, d, b);
            if (d1 * d2 < -1e-12 && d3 * d4 < -1e-12) return true;
        }
    }
    return false;
}

/**
 * The next lettered page after `name`: "72" -> "72A", "56E" -> "56F", "9Z" -> "9AA", "72a" ->
 * "72b". Only letters after a number are a subset's; any other name gets "A" added.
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
