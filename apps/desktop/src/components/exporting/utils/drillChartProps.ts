import type { RgbaColor } from "@openmarch/core";
import { itemGeometryWithTurn } from "@/items/propTurns";
import {
    outlineShape,
    PIXELS_PER_METER,
    placeOutline,
    type Pt,
} from "@/items/itemOutlines";
import { placeItemPlan, type FieldItemsData } from "@/field/three/fieldItems";

/** The show's props for the drill charts: what the field draws, and their labels (#1589). */
export interface DrillChartItems {
    data: FieldItemsData;
    /** Each prop's label by marcher id, as on the field: its name when names are shown, else "" */
    labels: ReadonlyMap<number, string>;
}

/** A prop on a chart: its Outline (or its model from above) where the chart draws it. */
export interface DrillChartProp {
    marcherId: number;
    /** The Outline's corners, seen from the chart's side */
    points: readonly Pt[];
    /** False for an open path (a line or arc prop drawn as its stroke) */
    closed: boolean;
    /** For an item drawn as its model: the model's silhouette rings instead of the Outline */
    silhouettes: readonly (readonly Pt[])[] | null;
    /** The prop's own color, or null for the theme's line color */
    color: RgbaColor | null;
    /** Its name when names are shown, else "" */
    label: string;
    /** Where its label goes: its center, seen from the chart's side */
    center: Pt;
}

/**
 * The props on one page's chart, as the field draws them at `beat` (the page's end, where its
 * positions are sampled): each at its size, shape and turn (its Facing, held before its made
 * count), around where the timeline has it. A prop hidden in the Props panel, off the field on a
 * Visible cue, without a position or without an Outline there is left out.
 */
export function drillChartProps({
    items,
    positions,
    beat,
    seen,
    offField,
}: {
    items: DrillChartItems;
    /** The page's positions by marcher id (props included) */
    positions: Readonly<Record<number, { x: number; y: number }>>;
    beat: number;
    /** A field point as the chart shows it (`pointSeenFrom`) */
    seen: (point: Pt) => Pt;
    offField: (marcherId: number) => boolean;
}): DrillChartProp[] {
    const { data, labels } = items;
    const props: DrillChartProp[] = [];
    for (const id of data.itemIds) {
        const position = positions[id];
        if (!position || data.hidden.has(id) || offField(id)) continue;
        const geometry = itemGeometryWithTurn(
            data.changes.get(id) ?? [],
            beat,
            data.turns?.get(id),
        );
        if (!geometry) continue;
        const center = { x: position.x, y: position.y };
        const shape = outlineShape(
            geometry.outlineType,
            geometry.customOutline,
            geometry.width * PIXELS_PER_METER,
            geometry.depth * PIXELS_PER_METER,
        );
        const plan = placeItemPlan(
            data.models?.get(id),
            data.library ?? new Map(),
            center,
            geometry,
        );
        props.push({
            marcherId: id,
            points: placeOutline(shape, center, geometry.rotation).map(seen),
            closed: shape.closed,
            silhouettes: plan?.outlines.length
                ? plan.outlines.map((ring) => ring.map(seen))
                : null,
            color: data.colors?.get(id) ?? null,
            label: labels.get(id) ?? "",
            center: seen(center),
        });
    }
    return props;
}
