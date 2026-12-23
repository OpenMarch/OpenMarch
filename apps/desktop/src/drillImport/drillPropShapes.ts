/**
 * What a drill prop is drawn as, from the source's built-in shape id (`DrillPerformer.propModel`,
 * `FORMAT.md` §2.10.5 and §7 item 1): one catalog row per prop id in the source application's own
 * asset index, which names each id. So every row's identity is confirmed (`identityConfirmed`);
 * only a prop with an id outside the index (an add-on installed on one machine, an id a later
 * version adds) is a guess by its band ({@link propKindOf}).
 *
 * The ids fall in bands: 120xx shape props (resizable, many take a picture), 122xx pit props
 * (front ensemble instruments and whole front ensemble layouts, fixed size, never a picture),
 * 124xx structure props (stages, podiums, ramps and set pieces; resizable, some take a picture)
 * and 130xx custom props, add-ons that differ from one installation to another, so none has a row.
 * `drawsRealShape` says whether a row is drawn as what it is (a box, a cylinder, a shape the
 * import generates, `drillPropGeometry.ts`, or a matching built-in model) or as a stand-in block.
 * Labels and sizes are our own generic wording and the index's numbers; nothing else of the
 * source application's is used, and every model is our own.
 *
 * Each row can be changed or undone on its own: edit or remove that one row.
 */
import type { DrillPerformer } from "@openmarch/drill-interop";

/** The source's prop type, by the id's band */
export type DrillPropType = "shape" | "pit" | "structure" | "custom";

/**
 * A shape the import generates a model of (`drillPropGeometry.ts`), sized from the file's width,
 * height and depth. `disc`: a standing circle with some thickness. `prism`: a triangular prism
 * standing on its triangle; `lyingPrism`: one lying on a side, its ridge running across the
 * width. `tube`: a hollow upright cylinder. `ramp` rises toward {@link SLOPE_RISES_TOWARD}; `stairs` along their longer side (toward {@link STAIRS_RISE_TOWARD} when that is the width).
 */
export type GeneratedPropShape =
    | "disc"
    | "sphere"
    | "dome"
    | "cone"
    | "pyramid3"
    | "pyramid4"
    | "prism"
    | "lyingPrism"
    | "tube"
    | "ramp"
    | "stairs";

/**
 * The base shape the import builds. `box`, `panel` (a box the file gives no depth, so it is a
 * thin standing sheet) and `floor` (a box the file gives no height) all build the same block or
 * picture box; the word says what the prop is. `cylinder` is round: a circle outline and a
 * cylinder wearing its picture (on its top when it is as thin as a floor piece). A
 * {@link GeneratedPropShape} is a model the import writes. `pit/<name>` is a built-in front
 * ensemble model (`view3d/core/pit/catalog.ts`), which draws at its own real size.
 */
export type DrillPropBase =
    | "box"
    | "panel"
    | "floor"
    | "cylinder"
    | GeneratedPropShape
    | `pit/${string}`;

/**
 * How the file's size applies. `file`: width, height and depth as the file gives them.
 * `diameter`: the width is a round prop's diameter, and its depth is made the same.
 * `own`: the item keeps the file's footprint, but its built-in model draws at the model's own
 * size (a pit prop's size can't change in the source either).
 */
export type DrillPropSizing = "file" | "diameter" | "own";

/**
 * Where a picture the prop wears goes. `faces`: the front and back of a standing prop, the top of
 * a floor piece (`pictureBoxGlb.ts`), or each flat face a generated shape shows the audience
 * (`drillPropGeometry.ts`). `wrap`: once around a round prop's side, on the top of a round floor
 * piece (`pictureCylinderGlb.ts`), or over a sphere or dome. `none`: the source never puts one on
 * it (pit props), so one the file names isn't put on (`pictureNotApplied`).
 */
export type DrillPropPicture = "faces" | "wrap" | "none";

export interface DrillPropCatalogRow {
    /** The shape id */
    id: number;
    type: DrillPropType;
    /** A short plain name of our own, lower case, for diagnostics and tests */
    label: string;
    /**
     * The name's translation key under `drillImport.propKind.`, for the import's notice: needed
     * by every row that comes in as a stand-in
     */
    key: string;
    base: DrillPropBase;
    size: DrillPropSizing;
    picture: DrillPropPicture;
    /** What the prop is is known: from the source application's asset index for every row */
    identityConfirmed: boolean;
    /** Drawn as what it is (box, cylinder, a generated shape or a built-in model), not a stand-in block */
    drawsRealShape: boolean;
    /**
     * The index's default size, width × height × depth in yards, the unit of the file's sizes (a
     * box is 0.914 yd); null where the index gives none
     */
    defaultSize: readonly [number, number, number] | null;
    /**
     * The built-in podium the prop comes in as when it is near its default size
     * (`podiumModels`, `planDrillImport.ts`); at any other size the row's block stands in
     */
    podium?: `pit/${string}`;
}

type Row = DrillPropCatalogRow;
const SHAPE = { type: "shape", size: "file", identityConfirmed: true } as const;
const PIT = { type: "pit", picture: "none", identityConfirmed: true } as const;
const STRUCTURE = {
    type: "structure",
    size: "file",
    picture: "faces",
    identityConfirmed: true,
} as const;
/** A shape the import generates, wearing its picture `picture` */
const made = (base: GeneratedPropShape, picture: DrillPropPicture) =>
    ({ base, picture, drawsRealShape: true }) as const;
/** A shape prop drawn as a stand-in block wearing its picture on its faces */
const shapeBlock = {
    base: "box",
    picture: "faces",
    drawsRealShape: false,
} as const;
/** A pit prop drawn as a built-in model of nearly its size (within 0.3 m on every side) */
const pitModel = (base: `pit/${string}`) =>
    ({ base, size: "own", drawsRealShape: true }) as const;
/** A pit prop drawn as a block */
const pitBlock = { base: "box", size: "file", drawsRealShape: false } as const;

/** Every prop id in the source application's asset index, one row per line */
// prettier-ignore
export const DRILL_PROP_CATALOG: readonly DrillPropCatalogRow[] = [
    // Shape props: resizable, nearly always wearing a picture
    { id: 12001, ...SHAPE, label: "box", key: "box", base: "box", picture: "faces", drawsRealShape: true, defaultSize: [0.914, 0.914, 0.914] },
    { id: 12002, ...SHAPE, label: "floor panel", key: "floorPanel", base: "floor", picture: "faces", drawsRealShape: true, defaultSize: [0.914, 0, 0.914] },
    { id: 12003, ...SHAPE, label: "standing panel", key: "standingPanel", base: "panel", picture: "faces", drawsRealShape: true, defaultSize: [0.914, 0.914, 0] },
    // A circle on the ground: a cylinder as thin as a floor piece, its picture on top, cut round
    { id: 12004, ...SHAPE, label: "floor circle", key: "floorCircle", base: "cylinder", picture: "wrap", drawsRealShape: true, defaultSize: [0.914, 0.02, 0.91] },
    { id: 12005, ...SHAPE, label: "standing circle", key: "standingCircle", ...made("disc", "faces"), defaultSize: [0.91, 0.912, 0] },
    { id: 12006, ...SHAPE, label: "column", key: "column", base: "cylinder", size: "diameter", picture: "wrap", drawsRealShape: true, defaultSize: [0.912, 0.914, 0.911] },
    { id: 12007, ...SHAPE, label: "tube", key: "tube", ...made("tube", "wrap"), defaultSize: [0.912, 0.911, 0.914] },
    { id: 12008, ...SHAPE, label: "sphere", key: "sphere", ...made("sphere", "wrap"), defaultSize: [0.914, 0.914, 0.914] },
    { id: 12009, ...SHAPE, label: "dome", key: "dome", ...made("dome", "wrap"), defaultSize: [1.829, 0.914, 1.829] },
    { id: 12010, ...SHAPE, label: "three-sided pyramid", key: "pyramid3", ...made("pyramid3", "faces"), defaultSize: [0.914, 0.914, 0.914] },
    { id: 12011, ...SHAPE, label: "four-sided pyramid", key: "pyramid4", ...made("pyramid4", "faces"), defaultSize: [0.914, 0.914, 0.914] },
    { id: 12012, ...SHAPE, label: "cone", key: "cone", ...made("cone", "wrap"), defaultSize: [0.914, 0.914, 0.914] },
    { id: 12013, ...SHAPE, label: "flat torus", key: "flatTorus", ...shapeBlock, defaultSize: [1.268, 0.354, 1.268] },
    { id: 12014, ...SHAPE, label: "standing torus", key: "standingTorus", ...shapeBlock, defaultSize: [1.268, 1.268, 0.354] },
    { id: 12015, ...SHAPE, label: "pi shape", key: "piShape", ...shapeBlock, defaultSize: [1.665, 1.614, 0.339] },
    { id: 12016, ...SHAPE, label: "torus knot", key: "torusKnot", ...shapeBlock, defaultSize: [1.539, 1.177, 1.64] },
    { id: 12017, ...SHAPE, label: "standing triangular prism", key: "prism", ...made("prism", "faces"), defaultSize: [0.914, 0.914, 0.914] },
    { id: 12018, ...SHAPE, label: "lying triangular prism", key: "lyingPrism", ...made("lyingPrism", "faces"), defaultSize: [0.914, 0.914, 0.914] },
    // Pit props: one size per id, never pictured. A built-in model stands in only within 0.3 m
    // of the size the import gives the index's default on every side
    { id: 12201, ...PIT, label: "percussion rack", key: "percussionRack", ...pitBlock, defaultSize: [1.727, 1.33, 0.834] },
    { id: 12202, ...PIT, label: "concert bass drum", key: "concertBassDrum", ...pitModel("pit/concert-bass-36"), defaultSize: [1.253, 1.559, 0.828] },
    { id: 12203, ...PIT, label: "gong", key: "gong", ...pitModel("pit/gong-32"), defaultSize: [1.564, 1.4, 0.853] },
    { id: 12204, ...PIT, label: "marimba", key: "marimba", ...pitModel("pit/marimba-4.3"), defaultSize: [2.372, 1.18, 0.912] },
    { id: 12205, ...PIT, label: "xylophone", key: "xylophone", ...pitModel("pit/xylophone-3.5"), defaultSize: [1.774, 1.18, 0.867] },
    { id: 12206, ...PIT, label: "speakers", key: "speakers", ...pitBlock, defaultSize: [1.367, 1.381, 0.656] },
    // A set of timpani: the built-in timpani are single drums, so it stays a block
    { id: 12207, ...PIT, label: "timpani set", key: "timpaniSet", ...pitBlock, defaultSize: [2.38, 0.923, 1.494] },
    { id: 12208, ...PIT, label: "vibraphone", key: "vibraphone", ...pitModel("pit/vibraphone-3.0"), defaultSize: [1.598, 1.233, 0.873] },
    { id: 12209, ...PIT, label: "keyboard", key: "keyboard", ...pitModel("pit/synth-61"), defaultSize: [1.635, 1.223, 0.678] },
    { id: 12210, ...PIT, label: "subwoofer", key: "subwoofer", ...pitBlock, defaultSize: [1.367, 0.882, 0.656] },
    // The built-in glockenspiel is too small (more than 0.3 m narrower): the xylophone stands in
    { id: 12211, ...PIT, label: "pedal glockenspiel", key: "pedalGlockenspiel", base: "pit/xylophone-3.5", size: "own", drawsRealShape: false, defaultSize: [1.269, 1.179, 0.712] },
    { id: 12212, ...PIT, label: "tubular bells", key: "tubularBells", ...pitModel("pit/chimes"), defaultSize: [1.014, 1.979, 0.784] },
    { id: 12214, ...PIT, label: "drum set", key: "drumSet", ...pitModel("pit/drum-set-cage"), defaultSize: [2.004, 1.427, 1.56] },
    // A whole front ensemble as one prop, along the front sideline
    { id: 12220, ...PIT, label: "whole front ensemble (small)", key: "frontEnsembleSmall", ...pitBlock, defaultSize: [12.343, 1.455, 2.004] },
    { id: 12221, ...PIT, label: "whole front ensemble (medium)", key: "frontEnsembleMedium", ...pitBlock, defaultSize: [16.825, 1.461, 2.006] },
    { id: 12222, ...PIT, label: "whole front ensemble (large)", key: "frontEnsembleLarge", ...pitBlock, defaultSize: [19.091, 1.461, 2.563] },
    { id: 12223, ...PIT, label: "whole front ensemble (large, deep)", key: "frontEnsembleLargeDeep", ...pitBlock, defaultSize: [19.111, 1.466, 3.483] },
    { id: 12224, ...PIT, label: "grand piano", key: "grandPiano", ...pitBlock, defaultSize: [3.63, 2.435, 4.171] },
    // Structure props: resizable, rarely pictured. The ramp and the stairs are generated, and
    // the four- and six-foot podiums are built-in podiums with their decks at that height; the
    // rest are blocks for now. No built-in podium has tiers
    { id: 12401, ...STRUCTURE, label: "square arch", key: "squareArch", ...shapeBlock, defaultSize: [0.913, 0.917, 0.211] },
    { id: 12402, ...STRUCTURE, label: "tube arch", key: "tubeArch", ...shapeBlock, defaultSize: [1.034, 0.912, 0.119] },
    { id: 12403, ...STRUCTURE, label: "arch", key: "arch", ...shapeBlock, defaultSize: [0.901, 0.926, 0.151] },
    { id: 12404, ...STRUCTURE, label: "ramp", key: "ramp", ...made("ramp", "faces"), defaultSize: [1.003, 1.003, 1.014] },
    { id: 12405, ...STRUCTURE, label: "interior room", key: "interiorRoom", ...shapeBlock, defaultSize: [0.914, 0.914, 0.914] },
    { id: 12406, ...STRUCTURE, label: "four-foot podium", key: "podium4ft", ...shapeBlock, defaultSize: [0.941, 2.053, 1.104], podium: "pit/podium-tower-4ft" },
    { id: 12407, ...STRUCTURE, label: "tunnel", key: "tunnel", ...shapeBlock, defaultSize: [2.5, 1.25, 3.943] },
    { id: 12408, ...STRUCTURE, label: "metal bleachers", key: "bleachers", ...shapeBlock, defaultSize: [9.29, 3.601, 4.342] },
    { id: 12409, ...STRUCTURE, label: "stairs", key: "stairs", ...made("stairs", "faces"), defaultSize: [1.5, 1.2, 1.2] },
    { id: 12410, ...STRUCTURE, label: "two-tier podium", key: "podium2Tier", ...shapeBlock, defaultSize: [1.535, 0.606, 0.894] },
    { id: 12411, ...STRUCTURE, label: "three-tier podium", key: "podium3Tier", ...shapeBlock, defaultSize: [2.4, 0.998, 0.981] },
    { id: 12412, ...STRUCTURE, label: "four-tier podium", key: "podium4Tier", ...shapeBlock, defaultSize: [3, 1.2, 1.2] },
    { id: 12413, ...STRUCTURE, label: "quarter pipe", key: "quarterPipe", ...shapeBlock, defaultSize: [1.002, 0.993, 1.188] },
    { id: 12414, ...STRUCTURE, label: "wagon", key: "wagon", ...shapeBlock, defaultSize: [1.935, 1.872, 4.504] },
    { id: 12415, ...STRUCTURE, label: "covered wagon", key: "coveredWagon", ...shapeBlock, defaultSize: [1.935, 3.995, 5.207] },
    { id: 12416, ...STRUCTURE, label: "bench with a back", key: "benchWithBack", ...shapeBlock, defaultSize: [1.593, 0.998, 0.829] },
    { id: 12417, ...STRUCTURE, label: "bench without a back", key: "benchWithoutBack", ...shapeBlock, defaultSize: [1.593, 0.541, 0.861] },
    { id: 12418, ...STRUCTURE, label: "six-foot podium", key: "podium6ft", ...shapeBlock, defaultSize: [2.695, 2.008, 1.66], podium: "pit/podium-rolling-6ft" },
    { id: 12419, ...STRUCTURE, label: "ramp with a rail on the right", key: "rampRailRight", ...shapeBlock, defaultSize: null },
    { id: 12421, ...STRUCTURE, label: "ramp with a rail on the left", key: "rampRailLeft", ...shapeBlock, defaultSize: null },
    { id: 12422, ...STRUCTURE, label: "ramp bridge", key: "rampBridge", ...shapeBlock, defaultSize: null },
    { id: 12423, ...STRUCTURE, label: "large ramp bridge", key: "largeRampBridge", ...shapeBlock, defaultSize: null },
];

const BY_ID: ReadonlyMap<number, DrillPropCatalogRow> = new Map(
    DRILL_PROP_CATALOG.map((row) => [row.id, row]),
);

/** A prop's catalog row, and where it came from: its own row, its band's fallback or the last one */
export interface DrillPropKind extends DrillPropCatalogRow {
    from: "catalog" | "band" | "default";
}

/** The source's prop type of a shape id by its band, or null outside every band */
export function propTypeOfId(id: number): DrillPropType | null {
    const band = Math.floor(id / 100);
    if (band === 120) return "shape";
    if (band === 122) return "pit";
    if (band === 124) return "structure";
    if (band === 130) return "custom";
    return null;
}

/** What an id with no row is called by its band (or `default`, outside every band) */
export const PROP_BAND_FALLBACKS: Readonly<
    Record<DrillPropType | "default", Pick<Row, "label" | "key" | "picture">>
> = {
    shape: { label: "unknown shape", key: "unknownShape", picture: "faces" },
    pit: {
        label: "unknown front ensemble piece",
        key: "unknownPitPiece",
        picture: "none",
    },
    structure: {
        label: "unknown structure piece",
        key: "unknownStructurePiece",
        picture: "faces",
    },
    custom: { label: "custom prop", key: "customProp", picture: "faces" },
    default: { label: "unknown shape", key: "unknownShape", picture: "faces" },
};

/**
 * What prop `p` is drawn as: its shape id's row; an id with no row falls back by band (120xx a
 * box wearing any picture, 122xx a block with no picture, 124xx and 130xx a box wearing any
 * picture), and any other id is a box. Null for a prop the file gives no shape id (a `.drl`
 * prop, or one an older reader read), which is a box and no stand-in.
 */
export function propKindOf(
    p: Pick<DrillPerformer, "propModel">,
): DrillPropKind | null {
    const id = p.propModel;
    if (id === undefined) return null;
    const row = BY_ID.get(id);
    if (row) return { ...row, from: "catalog" };
    const type = propTypeOfId(id);
    return {
        id,
        type: type ?? "shape",
        ...PROP_BAND_FALLBACKS[type ?? "default"],
        base: "box",
        size: "file",
        identityConfirmed: false,
        drawsRealShape: false,
        defaultSize: null,
        from: type === null ? "default" : "band",
    };
}

/** The shape a prop's model is built as: a cylinder for a round prop, a generated shape, else a box */
export type DrillPropShape = "box" | "cylinder" | GeneratedPropShape;

/** The shape `p` is drawn as: its catalog row's, else a box */
export function propShapeOf(
    p: Pick<DrillPerformer, "propModel">,
): DrillPropShape {
    const base = propKindOf(p)?.base ?? "box";
    if (base === "panel" || base === "floor" || base.startsWith("pit/"))
        return "box";
    return base as DrillPropShape;
}

/** Shapes round from above: their footprint's outline is a circle */
const ROUND_SHAPES: ReadonlySet<DrillPropShape> = new Set([
    "cylinder",
    "sphere",
    "dome",
    "cone",
    "tube",
]);

/** The outline of `p`'s footprint, as its item draws it: a circle for a round prop, else a rectangle */
export const propOutlineOf = (
    p: Pick<DrillPerformer, "propModel">,
): "circle" | "rectangle" =>
    ROUND_SHAPES.has(propShapeOf(p)) ? "circle" : "rectangle";

/** Whether `shape` is one the import generates a model of even with no picture to wear */
export const isGeneratedShape = (
    shape: DrillPropShape,
): shape is GeneratedPropShape => shape !== "box" && shape !== "cylinder";

/** Structure props with a flat top someone could stand on; the rest slope or are walked through */
const STRUCTURES_TO_STAND_ON: ReadonlySet<number> = new Set([
    // podiums
    12406, 12410, 12411, 12412, 12418,
    // bleachers, the open wagon and the bench without a back
    12408, 12414, 12417,
]);

/** Shapes with a flat top; the others slope, are round on top or are open */
const FLAT_TOPPED: ReadonlySet<DrillPropShape> = new Set([
    "box",
    "cylinder",
    "prism",
]);

/** Shape props drawn as a block in place of something with no flat top: tori, the pi, the knot */
const NO_FLAT_TOP: ReadonlySet<number> = new Set([12013, 12014, 12015, 12016]);

/**
 * Whether something can stand on `p`, so it can be a Platform: a flat-topped shape, a structure
 * meant to be stood on, or a prop whose identity isn't known. Never a front ensemble piece, an
 * arch, a tunnel or a room, which hold what is at their middle inside or under them, nor a ramp
 * or anything else that slopes: a Platform lifts everyone on it to one height.
 */
export function canStandOnProp(p: Pick<DrillPerformer, "propModel">): boolean {
    const kind = propKindOf(p);
    if (!kind) return true;
    if (kind.type === "pit" || NO_FLAT_TOP.has(kind.id)) return false;
    if (kind.type === "structure" && kind.from === "catalog")
        return STRUCTURES_TO_STAND_ON.has(kind.id);
    return FLAT_TOPPED.has(propShapeOf(p));
}

/** The built-in model `p` wears (`pit/<name>`, for `items.model`), or null for a block */
export function propBuiltInModelOf(
    p: Pick<DrillPerformer, "propModel">,
): string | null {
    const base = propKindOf(p)?.base;
    return base?.startsWith("pit/") ? base : null;
}

/** Whether a picture `p` names is put on it: every prop but those the source never pictures */
export const propTakesPicture = (p: Pick<DrillPerformer, "propModel">) =>
    propKindOf(p)?.picture !== "none";

/**
 * Whether `p` comes in as a stand-in: a shape id that isn't drawn as its real shape (still a
 * block, or a built-in model of something else), or one with no row, whose identity is a guess.
 * A prop with no shape id is not one.
 */
export function isStandInProp(p: Pick<DrillPerformer, "propModel">): boolean {
    const kind = propKindOf(p);
    return kind !== null && !(kind.identityConfirmed && kind.drawsRealShape);
}

/** A prop's thinnest depth, in meters, and a round prop's thinnest diameter, so it always draws */
export const MIN_PROP_DEPTH_M = 0.01;

/**
 * What shows through the see-through parts of a round prop's picture. `"solid"`: the cylinder is
 * a solid body under its picture, so its own color shows there (`drillPropPictures.ts` fills the
 * picture with it before it is wrapped). `"hollow"`: the picture is cut out and its side drawn from
 * both sides, a tube seen through, with no lid. Solid is inferred, for the owner to confirm; to
 * make round props hollow, change this line. Generated shapes are always solid.
 */
export const ROUND_PROP_BODY: "solid" | "hollow" = "solid";

/**
 * Which way a ramp and stairs rise, as the prop faces at angle 0 (its front toward the audience):
 * `"back"`, low at the front and high at the back, away from the audience. Inferred, not known:
 * the file doesn't say which way the source's ramp rises. To make them rise toward the audience,
 * change this line.
 */
export const SLOPE_RISES_TOWARD: "back" | "front" = "back";

/**
 * Which way stairs wider than they are deep rise along their width, as the prop faces at angle 0
 * (its front toward the audience): `"right"`, toward the audience's right. Inferred from one file
 * (file 34): two 9 ft wide stairs sit end to end, turned 135 and -45 degrees, with a performer at
 * the seam between them, and only a rise toward the right (the prop's local +x) lifts both toward
 * that seam. Stairs deeper than wide rise toward {@link SLOPE_RISES_TOWARD}. To rise toward the
 * left instead, change this line.
 */
export const STAIRS_RISE_TOWARD: "left" | "right" = "right";
