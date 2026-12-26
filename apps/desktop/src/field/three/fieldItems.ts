import { type ItemGeometry, type RgbaColor } from "@openmarch/core";
import { itemGeometryWithTurn, type PropTurns } from "@/items/propTurns";
import {
    insideOutline,
    nearOutline,
    outlineShape,
    PIXELS_PER_METER,
    placeOutline,
    type Pt,
} from "@/items/itemOutlines";
import type {
    DrawnItemGeometry,
    ItemOutlineChanges,
} from "@/items/itemOutlineTimeline";
import type { ItemFrame } from "@/field/editor/itemTransform";
import { playingSpotOf, type PlayingSpot } from "@/view3d/core/pit/playingSpot";
import {
    pitPlanOf,
    placePitPlan,
    subscribePitPlans,
    type PlacedPitPlan,
} from "@/view3d/core/pit/pitPlan";
import {
    hasModelHeight,
    modelScale,
    type LibraryModel,
} from "@/showAssets/libraryModels";
import type { FieldItemSource, FieldMarchers } from "./fieldMarchers";

/** An item's Outline where the field draws it. */
export type DrawnItemOutline = {
    /** The item's marcher id */
    readonly id: number;
    /** Field units, turned and placed */
    readonly points: readonly Pt[];
    readonly closed: boolean;
    /** Its geometry at the beat drawn, with any size or turn being dragged */
    readonly geometry: ItemGeometry;
    /** Where the timeline (or a drag) has it */
    readonly center: Pt;
    /** The prop's own color (`items.color`), or null for the theme's line color */
    readonly color: RgbaColor | null;
    /** Locked (`items.locked`): not selected or moved on the field until it's unlocked */
    readonly locked: boolean;
    /** Where a player stands to play it, for a pit instrument (`playingSpotOf`), else null */
    readonly playingSpot: PlayingSpot | null;
    /**
     * For an item with a model, the model from above (its silhouette and the edges seen from
     * above), placed where the item is: a built-in at real size, an imported model sized to the
     * Outline as the 3D View draws it. Null draws the Outline.
     */
    readonly plan: PlacedPitPlan | null;
};

/** What {@link FieldItems.set} takes: the show's items as the field draws them. */
export type FieldItemsData = Parameters<FieldItems["set"]>[0];

/**
 * The show's items on the field (C2.1, ADR 0010 D-10): each one's Outline at
 * the beat the marchers are drawn at, around where the timeline (or a drag)
 * has it, outside React like {@link FieldMarchers}. The items layer draws
 * {@link outlines}, and the editor hits items anywhere inside their Outline
 * ({@link itemAt}).
 *
 * It tells the marchers which rows are items, and hides an item that has no
 * Outline to draw or is hidden by the user (`UiSettingsStore.hiddenPropIds`):
 * neither drawn nor hit. Leaving the field is a Visible cue's job (#1245).
 */
export class FieldItems implements FieldItemSource {
    ids: ReadonlySet<number> = new Set();
    /** Goes up whenever the items, their Outlines or a preview change. */
    version = 0;
    private changes: ItemOutlineChanges = new Map();
    private turns: PropTurns = new Map();
    private hidden: ReadonlySet<number> = new Set();
    private colors: ReadonlyMap<number, RgbaColor> = new Map();
    private locked: ReadonlySet<number> = new Set();
    private lockedMarchers: ReadonlySet<number> = new Set();
    private models: ReadonlyMap<number, string> = new Map();
    private library: ReadonlyMap<string, LibraryModel> = new Map();
    private previews = new Map<number, DrawnItemGeometry>();
    private drawn: {
        version: number;
        itemsVersion: number;
        appearanceVersion: number;
        outlines: readonly DrawnItemOutline[];
    } | null = null;
    /** Each item's geometry at one beat: the marks and the outlines ask at the same beat. */
    private geometries: {
        beat: number;
        byId: Map<number, ItemGeometry | null>;
    } | null = null;
    /** Each item's placed plan, kept while it stands still (a locked pit doesn't move) */
    private placedPlans = new Map<
        number,
        { key: string; plan: PlacedPitPlan | null }
    >();
    private readonly listeners = new Set<() => void>();
    private readonly unsubscribePlans: () => void;

    /**
     * @param viewTurn degrees every Outline is drawn turned by, on top of its own turn: 180 for an
     * export seen from the performers' side, whose positions are turned half a turn about the
     * field's center (`turnedPositionSource`), so each Outline turns with the field.
     */
    constructor(
        private readonly marchers: FieldMarchers,
        private readonly viewTurn = 0,
    ) {
        // The models' plans load on their own: draw them once they're here
        this.unsubscribePlans = subscribePitPlans(() => {
            this.placedPlans.clear();
            this.changed();
        });
    }

    /**
     * The items by marcher id, their Outline changes, the props' turns (their Facing), those the
     * user hid, the
     * colors of those that have one, those locked, the models
     * of those that name one, and the show's imported models by `items.model`
     * value.
     */
    set({
        itemIds,
        changes,
        turns = new Map(),
        hidden,
        colors = new Map(),
        locked = new Set(),
        models = new Map(),
        library = new Map(),
    }: {
        itemIds: ReadonlySet<number>;
        changes: ItemOutlineChanges;
        turns?: PropTurns;
        hidden: ReadonlySet<number>;
        colors?: ReadonlyMap<number, RgbaColor>;
        locked?: ReadonlySet<number>;
        models?: ReadonlyMap<number, string>;
        library?: ReadonlyMap<string, LibraryModel>;
    }) {
        this.ids = itemIds;
        this.changes = changes;
        this.turns = turns;
        this.hidden = hidden;
        this.colors = colors;
        this.locked = locked;
        this.models = models;
        this.library = library;
        this.geometries = null;
        this.placedPlans.clear();
        // The marchers' marks first, so a listener reads the items as they now are
        this.version++;
        this.marchers.setItems(this);
        this.emit();
    }

    /**
     * The performers who are locked. They aren't items, but the field asks one question, who is
     * locked (`isLocked`), whichever it is.
     */
    setLockedMarchers(ids: ReadonlySet<number>) {
        this.lockedMarchers = ids;
        this.changed();
    }

    isItem(id: number): boolean {
        return this.ids.has(id);
    }

    /**
     * Whether item or performer `id` is locked: not selected or moved on the field until it's
     * unlocked.
     */
    isLocked(id: number): boolean {
        return this.locked.has(id) || this.lockedMarchers.has(id);
    }

    /** Whether item `id` is drawn at `beat`: on field there and not hidden. */
    drawnAt(id: number, beat: number): boolean {
        return !this.hidden.has(id) && this.geometryAt(id, beat) !== null;
    }

    /**
     * Draws item `id` at this size and turn instead of its stored one, while
     * a handle drags it; null draws the stored one again.
     */
    setPreview(id: number, geometry: DrawnItemGeometry | null) {
        if (geometry) this.previews.set(id, geometry);
        else if (!this.previews.delete(id)) return;
        this.changed();
    }

    /** Every item drawn now, in the marchers' order. */
    outlines(): readonly DrawnItemOutline[] {
        const { marchers } = this;
        const cached = this.drawn;
        if (
            cached &&
            cached.version === marchers.version &&
            cached.itemsVersion === this.version &&
            cached.appearanceVersion === marchers.appearanceVersion
        )
            return cached.outlines;
        const beat = marchers.drawnBeat;
        const outlines: DrawnItemOutline[] = [];
        if (beat !== null) {
            const { ids, positions, isItem, hidden } = marchers;
            for (let i = 0; i < ids.length; i++) {
                if (!isItem[i] || hidden[i]) continue;
                const id = ids[i];
                const stored = this.geometryAt(id, beat);
                if (!stored) continue;
                const shown = { ...stored, ...this.previews.get(id) };
                const geometry = this.viewTurn
                    ? { ...shown, rotation: shown.rotation + this.viewTurn }
                    : shown;
                const center = { x: positions[i * 2], y: positions[i * 2 + 1] };
                const shape = outlineShape(
                    geometry.outlineType,
                    geometry.customOutline,
                    geometry.width * PIXELS_PER_METER,
                    geometry.depth * PIXELS_PER_METER,
                );
                outlines.push({
                    id,
                    points: placeOutline(shape, center, geometry.rotation),
                    closed: shape.closed,
                    geometry,
                    center,
                    color: this.colors.get(id) ?? null,
                    locked: this.locked.has(id),
                    plan: this.planOf(id, center, geometry),
                    playingSpot: playingSpotOf(
                        this.models.get(id),
                        {
                            center,
                            depth: geometry.depth,
                            rotation: geometry.rotation,
                        },
                        PIXELS_PER_METER,
                    ),
                });
            }
        }
        this.drawn = {
            version: marchers.version,
            itemsVersion: this.version,
            appearanceVersion: marchers.appearanceVersion,
            outlines,
        };
        return outlines;
    }

    /**
     * The topmost item drawn under `point`, or null. An item drawn as a model is hit on the
     * model's silhouette, not on the rest of its footprint; any other item anywhere inside its
     * Outline. With a `reach`, an item none holds whose silhouette is that near: so thin parts
     * stay easy to press, without taking a press that lands on another item.
     */
    itemAt(
        point: Pt,
        accept?: (id: number) => boolean,
        reach?: number,
    ): number | null {
        return this.itemsAt(point, accept, reach)[0] ?? null;
    }

    /**
     * Every item drawn under `point`, the topmost first (#870), hit as {@link itemAt} says: the
     * ones that hold the point or, only when none does, those within `reach` of it.
     */
    itemsAt(
        point: Pt,
        accept: (id: number) => boolean = () => true,
        reach = 0,
    ): readonly number[] {
        const under = (within: number) =>
            this.outlines()
                .filter(
                    (outline) =>
                        accept(outline.id) && hits(outline, point, within),
                )
                .map((outline) => outline.id)
                .reverse();
        const holding = under(0);
        return holding.length > 0 || reach <= 0 ? holding : under(reach);
    }

    /** The Outline of item `id` as drawn now, or null when it isn't drawn. */
    outlineOf(id: number): DrawnItemOutline | null {
        return this.outlines().find((outline) => outline.id === id) ?? null;
    }

    /** Item `id`'s Outline as the editor's handles see it, in field units, or null when it isn't drawn. */
    frameOf(id: number): ItemFrame | null {
        const outline = this.outlineOf(id);
        if (!outline) return null;
        const { geometry, center } = outline;
        return {
            center,
            width: geometry.width * PIXELS_PER_METER,
            depth: geometry.depth * PIXELS_PER_METER,
            rotation: geometry.rotation,
            ...(this.keepsProportions(id) ? { keepsProportions: true } : {}),
        };
    }

    /**
     * Item `id`'s stored Outline where the field is drawn, without a handle's preview: what a
     * resize or turn being saved started from. Null when it isn't on field there.
     */
    storedGeometryOf(id: number): ItemGeometry | null {
        const beat = this.marchers.drawnBeat;
        return beat === null ? null : this.geometryAt(id, beat);
    }

    /** Whether item `id` is drawn as an imported model, which resizes evenly (fork #1078). */
    keepsProportions(id: number): boolean {
        return this.modelSizeOf(id) !== undefined;
    }

    /** The real size of the imported model item `id` is drawn as, if it's drawn as one. */
    modelSizeOf(
        id: number,
    ): { width: number; depth: number; height: number } | undefined {
        const model = this.models.get(id);
        return model === undefined
            ? undefined
            : this.library.get(model)?.sidecar.sizeM;
    }

    /**
     * For an imported model that stands up, its stored width at the beat drawn, which a resize
     * scales its height from (`fieldOutlineWrite`); undefined for anything else. Stored, not
     * drawn: a handle's preview is drawn until its save settles.
     */
    heightScalesFrom(id: number): number | undefined {
        const sizeM = this.modelSizeOf(id);
        const beat = this.marchers.drawnBeat;
        if (!sizeM || !hasModelHeight(sizeM) || beat === null) return undefined;
        return this.geometryAt(id, beat)?.width;
    }

    /** Calls `listener` whenever the items, their Outlines or a preview change. */
    subscribe(listener: () => void): () => void {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    private geometryAt(id: number, beat: number): ItemGeometry | null {
        if (this.geometries?.beat !== beat)
            this.geometries = { beat, byId: new Map() };
        const { byId } = this.geometries;
        let geometry = byId.get(id);
        if (geometry === undefined) {
            geometry = itemGeometryWithTurn(
                this.changes.get(id) ?? [],
                beat,
                this.turns.get(id),
            );
            byId.set(id, geometry);
        }
        return geometry;
    }

    /**
     * Item `id`'s model from above, placed at `center` turned as `geometry` is, or null: an
     * imported model scaled to the Outline as the 3D View scales it (`modelScale`).
     */
    private planOf(
        id: number,
        center: Pt,
        geometry: Pick<ItemGeometry, "width" | "depth" | "rotation">,
    ): PlacedPitPlan | null {
        const model = this.models.get(id);
        if (!model) return null;
        const { rotation, width, depth } = geometry;
        const key = `${model}|${center.x}|${center.y}|${rotation}|${width}|${depth}`;
        const cached = this.placedPlans.get(id);
        if (cached?.key === key) return cached.plan;
        const placed = placeItemPlan(model, this.library, center, geometry);
        this.placedPlans.set(id, { key, plan: placed });
        return placed;
    }

    /**
     * Stops waiting for the models' plans. Until they load, the wait holds on to these items, so
     * a field that goes before they do (the video export's, made for each preview) lets go here.
     */
    dispose() {
        this.unsubscribePlans();
        this.listeners.clear();
    }

    private changed() {
        this.version++;
        this.emit();
    }

    private emit() {
        for (const listener of this.listeners) listener();
    }
}

/**
 * An item's model from above, placed at `center` turned as `geometry` is, or null for an item
 * without a model, or a built-in one whose plans haven't loaded (`loadPitPlans`): a built-in at
 * real size, an imported model scaled to the Outline as the 3D View scales it (`modelScale`).
 */
export function placeItemPlan(
    model: string | null | undefined,
    library: ReadonlyMap<string, LibraryModel>,
    center: Pt,
    geometry: Pick<ItemGeometry, "width" | "depth" | "rotation">,
): PlacedPitPlan | null {
    if (!model) return null;
    const imported = library.get(model);
    const plan = imported ? imported.sidecar.plan : pitPlanOf(model);
    if (!plan) return null;
    const scale = imported ? modelScale(geometry, imported.sidecar.sizeM) : 1;
    return placePitPlan(
        plan,
        center,
        geometry.rotation,
        PIXELS_PER_METER * scale,
    );
}

/** Whether `point` lands on `outline`: on its model's silhouette when it's drawn as one. */
function hits(outline: DrawnItemOutline, point: Pt, reach: number): boolean {
    const silhouette = outline.plan?.outlines;
    if (!silhouette?.length) return insideOutline(outline.points, point);
    return silhouette.some(
        (ring) =>
            insideOutline(ring, point) ||
            (reach > 0 && nearOutline(ring, point, reach)),
    );
}
