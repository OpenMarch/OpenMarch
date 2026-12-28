/**
 * Props in the `.om` export (schema 0.4.0, README "Props" and "Writing from OpenMarch"): each
 * item the 2D field draws (props and placed equipment), as the field draws it at every tick.
 *
 * - **Footprint** (`rings`): the same points the field draws. An Outline (rectangle, ellipse,
 *   arc filled to its chord, polygon, freehand line) is `outlineShape` at a unit size; an item
 *   drawn as a model is the model's silhouette from above (`plan.json` for a built-in, the
 *   import's plan for an imported one), in a box around the model's middle.
 * - **Size** (`size`): the Outline's width and depth as its changes give them; a built-in model
 *   at its real size, an imported one at the scale the field draws it.
 * - **Facing** (`facing`): a prop's Facing cues as the field turns it (`itemGeometryWithTurn`,
 *   which also holds the turn it was made with); equipment its stored turn.
 * - **Visible** (`visible`): a prop's Visible cues. Equipment takes none.
 *
 * Ring points have y up the field and size-free (README "The footprint"); the field's points
 * have y down the screen, so y is negated, as for the coordinates. A Facing angle and an
 * Outline's rotation are the same number, negated (`rotationOfFacing`).
 */
import {
    itemGeometryAt,
    visibleAt,
    type RgbaColor,
    type CompiledCues,
    type GeometryChange,
    type ItemGeometry,
} from "@openmarch/core";
import type { OpenMarchShowData } from "@openmarch/schema";
import type { DatabaseItem } from "@/db-functions/items";
import { outlineShape, PIXELS_PER_METER } from "@/items/itemOutlines";
import {
    facingOfRotation,
    itemGeometryWithTurn,
    type PropTurns,
} from "@/items/propTurns";
import { parsePropColor } from "@/items/propColor";
import { cueClockAtBeat } from "@/cues/fieldFacing";
import { pitPlanOf, type PitPlan } from "@/view3d/core/pit/pitPlan";
import { modelScale, type LibraryModel } from "@/showAssets/libraryModels";
import {
    COLORED_ITEM_FILL_ALPHA,
    EQUIPMENT_FILL_ALPHA,
    ITEM_FILL_ALPHA,
} from "@/field/three/itemsPlan";
import {
    TRAVEL_TOLERANCE,
    heldFromShowEnd,
    joinedKeys,
    linearKeys,
    stepKeys,
} from "./track-keys";
import type { StepAxes } from "./exact-paths-export";

type OmProp = NonNullable<OpenMarchShowData["props"]>["items"][number];
type PropRing = OmProp["rings"][number];

/** What the export reads of an item: its row and its marchers row's drill number and name. */
export interface PropExportItem {
    marcherId: number;
    kind: DatabaseItem["kind"];
    color: string | null;
    model: string | null;
    /** What the phone shows on it: the item's name, else its drill number, such as "P1" */
    label: string;
    /** The item's name, when it has one */
    name: string | null;
}

/** Everything the props are built from, read with the rest of the show. */
export interface PropExportSource {
    items: readonly PropExportItem[];
    /** Each item's Outline changes by marcher id, beats as indexes (`itemOutlineChanges`) */
    changes: ReadonlyMap<number, readonly GeometryChange[]>;
    /** Each prop's turn (`propTurns`) */
    turns: PropTurns;
    /** The show's cues compiled (`compileShowCues`), props included, for Visible */
    compiled: CompiledCues;
    /** The props' marcher ids, which take Visible cues */
    propIds: ReadonlySet<number>;
    /** Who faces their direction of travel somewhere in the show */
    travelers?: ReadonlySet<number>;
    /** Spec beats in order, beat 0 included, and each timed beat's count */
    beats: readonly { readonly id: number }[];
    countOfBeat: ReadonlyMap<number, number>;
    /** Imported models by `items.model` value */
    library: ReadonlyMap<string, LibraryModel>;
    /** The last beat position a value can change on */
    lastBeat: number;
    /** The show's end beat (the last page's end): every value holds from there on */
    showEndBeat?: number;
    /**
     * The field theme's line color (`theme.primaryStroke`): a prop with no color of its own is
     * filled with it, faintly, as the field fills it. Left out, such a prop has no `fillRgba`.
     */
    lineColor?: RgbaColor;
}

/** A model's silhouette in its own box: points as shares of the box, y up */
interface ModelFootprint {
    rings: PropRing[];
    /** The box in meters at the model's real size */
    widthM: number;
    depthM: number;
    /** The real size the import draws at scale 1, for an imported model */
    sizeM?: { width: number; depth: number };
}

/**
 * A model plan's outline (millimeters, x across, z toward the audience) as rings in a box
 * centered on the model's origin, which is where the field places it: the box is twice the
 * farthest point each way, so every point is within -0.5 to 0.5 and the prop's center stays
 * the origin. Null for a plan with no outline (the field then has nothing to fill).
 */
function modelFootprint(plan: PitPlan): ModelFootprint | null {
    let halfX = 0;
    let halfZ = 0;
    for (const ring of plan.outline)
        for (let i = 0; i + 1 < ring.length; i += 2) {
            halfX = Math.max(halfX, Math.abs(ring[i]!));
            halfZ = Math.max(halfZ, Math.abs(ring[i + 1]!));
        }
    if (!(halfX > 0 && halfZ > 0)) return null;
    const rings: PropRing[] = [];
    for (const ring of plan.outline) {
        const points: [number, number][] = [];
        for (let i = 0; i + 1 < ring.length; i += 2)
            points.push([ring[i]! / (2 * halfX), -ring[i + 1]! / (2 * halfZ)]);
        if (points.length >= 3) rings.push({ points, closed: true });
    }
    if (rings.length === 0) return null;
    return { rings, widthM: (2 * halfX) / 1000, depthM: (2 * halfZ) / 1000 };
}

/** The model item `model` is drawn as, as the field finds it (`FieldItems.planOf`), or null. */
function modelOf(
    model: string | null,
    library: ReadonlyMap<string, LibraryModel>,
): ModelFootprint | null {
    if (!model) return null;
    const imported = library.get(model);
    if (imported) {
        const footprint = modelFootprint(imported.sidecar.plan as PitPlan);
        return footprint && { ...footprint, sizeM: imported.sidecar.sizeM };
    }
    const builtIn = pitPlanOf(model);
    return builtIn ? modelFootprint(builtIn) : null;
}

/** An Outline's rings: its shape at a unit size, so its points are shares of the box, y up. */
function outlineRings(geometry: ItemGeometry): PropRing[] {
    const shape = outlineShape(
        geometry.outlineType,
        geometry.customOutline,
        1,
        1,
    );
    const points = shape.points.map((p): [number, number] => [p.x, -p.y]);
    // A ring of 2 points can only be written open (PR-2)
    return [{ points, closed: shape.closed && points.length >= 3 }];
}

const rgbaText = (color: RgbaColor, alpha: number) => {
    const channel = (v: number) => Math.min(255, Math.max(0, Math.round(v)));
    const a = Math.round(Math.min(1, Math.max(0, alpha)) * 1000) / 1000;
    return `rgba(${channel(color.r)}, ${channel(color.g)}, ${channel(color.b)}, ${a})`;
};

/**
 * `rgba(r, g, b, a)` as the field fills a prop (`planItems`): in its own color, else faintly in
 * the theme's line color (fainter for a model's silhouette), or undefined with neither.
 */
function fillOf(
    color: string | null,
    isModel: boolean,
    lineColor: RgbaColor | undefined,
): string | undefined {
    const parsed = parsePropColor(color);
    if (parsed) return rgbaText(parsed, parsed.a * COLORED_ITEM_FILL_ALPHA);
    if (!lineColor) return undefined;
    const share = isModel ? EQUIPMENT_FILL_ALPHA : ITEM_FILL_ALPHA;
    return rgbaText(lineColor, lineColor.a * share);
}

/** Whether every change draws the same Outline (type and points), which the file needs */
function oneOutline(changes: readonly GeometryChange[]): boolean {
    const first = changes[0]!;
    const key = (c: GeometryChange) =>
        `${c.outlineType}|${JSON.stringify(c.customOutline ?? null)}`;
    return changes.every((c) => key(c) === key(first));
}

/** A degree count with no negative zero */
const plain = (degrees: number) => (degrees === 0 ? 0 : degrees);

/** A prop's Visible keys, held from the show's end; none for equipment, which takes no cue */
function visibleKeys(source: PropExportSource, marcherId: number) {
    if (!source.propIds.has(marcherId)) return [];
    const shownAt = heldFromShowEnd(
        (beat: number) =>
            visibleAt(
                source.compiled,
                marcherId,
                cueClockAtBeat(source.beats, source.countOfBeat, beat),
            ),
        source.showEndBeat,
    );
    return stepKeys(shownAt, source.lastBeat, true).map((k) => ({
        tick: k.tick,
        easeTicks: k.easeTicks,
        visible: k.value,
    }));
}

/** What a prop is written as, and anything about it a reader won't see as the field draws it. */
export interface PropExportResult {
    items: OmProp[];
    /** Items whose Outline changes type during the show: written with their first Outline */
    outlineChanges: number[];
}

/**
 * Every item with an Outline as a `.om` prop, in the items' order. An item with no Outline
 * change at all isn't drawn by the field and is left out.
 */
export function buildPropItems(
    source: PropExportSource,
    axes: StepAxes,
): PropExportResult {
    const steps = (meters: number) =>
        (meters * PIXELS_PER_METER) / axes.pixelsPerStep;
    const items: OmProp[] = [];
    const outlineChanges: number[] = [];
    for (const item of source.items) {
        const changes = source.changes.get(item.marcherId) ?? [];
        if (changes.length === 0) continue;
        const sorted = [...changes].sort((a, b) => a.beat - b.beat);
        const turnAt = source.turns.get(item.marcherId);
        const geometryAt = heldFromShowEnd(
            (beat: number) =>
                (turnAt
                    ? itemGeometryWithTurn(sorted, beat, turnAt)
                    : itemGeometryAt(sorted, beat))!,
            source.showEndBeat,
        );
        const model = modelOf(item.model, source.library);
        if (!model && !oneOutline(sorted)) outlineChanges.push(item.marcherId);

        const sizeAt = (beat: number): number[] => {
            const g = geometryAt(beat);
            if (!model) return [steps(g.width), steps(g.depth)];
            const scale = model.sizeM ? modelScale(g, model.sizeM) : 1;
            return [steps(model.widthM * scale), steps(model.depthM * scale)];
        };
        const size = linearKeys(sizeAt, source.lastBeat, undefined).map(
            (k) => ({
                tick: k.tick,
                easeTicks: k.easeTicks,
                widthSteps: k.value[0]!,
                depthSteps: k.value[1]!,
            }),
        );
        const turn = linearKeys(
            (beat) => [plain(facingOfRotation(geometryAt(beat).rotation))],
            source.lastBeat,
            [0],
        );
        const facing = (
            source.travelers?.has(item.marcherId)
                ? joinedKeys(turn, TRAVEL_TOLERANCE)
                : turn
        ).map((k) => ({
            tick: k.tick,
            easeTicks: k.easeTicks,
            degrees: plain(k.value[0]!),
        }));
        const visible = visibleKeys(source, item.marcherId);
        const fillRgba = fillOf(item.color, model !== null, source.lineColor);
        items.push({
            id: String(item.marcherId),
            label: item.label,
            ...(fillRgba !== undefined && { fillRgba }),
            rings: model?.rings ?? outlineRings(geometryAt(0)),
            size,
            ...(facing.length > 0 && { facing }),
            ...(visible.length > 0 && { visible }),
        });
    }
    return { items, outlineChanges };
}
