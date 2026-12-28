import { useMemo } from "react";
import { useQueries, type UseQueryResult } from "@tanstack/react-query";
import { useShallow } from "zustand/react/shallow";
import {
    allItemsQueryOptions,
    itemGeometryQueryOptions,
} from "@/hooks/queries";
import { allCuesQueryOptions } from "@/hooks/queries/useCues";
import { showAssetsQueryOptions } from "@/hooks/queries/useShowAssets";
import type { DatabaseCue } from "@/db-functions/cues";
import type { DatabaseItemGeometry, getItems } from "@/db-functions/items";
import type { ShowAsset } from "@/db-functions/showAssets";
import { libraryModels } from "@/showAssets/libraryModels";
import {
    beatIndexesById,
    itemOutlineChanges,
} from "@/items/itemOutlineTimeline";
import type { CompileInput } from "@openmarch/core";
import { useTravelHeadings } from "@/cues/useTravelHeadings";
import { propColorsByMarcher } from "@/items/propColor";
import { isPropHidden, propViewKey } from "@/items/propViewSettings";
import { propTurns, type PropTurnBeat } from "@/items/propTurns";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import type { FieldItemsData } from "@/field/three/fieldItems";

type ItemRow = Awaited<ReturnType<typeof getItems>>[number];

/** The reads the field's items are made from, as `_combineShowFieldItemsQueries` combines them. */
export type ShowFieldItemsQueries = {
    itemRows: readonly ItemRow[];
    geometry: readonly DatabaseItemGeometry[];
    /** The cues the props' Facing comes from; none when they couldn't be read */
    cues: readonly DatabaseCue[];
    assets: readonly ShowAsset[] | undefined;
    /** Some read hasn't answered yet. */
    isLoading: boolean;
    /** The items or their Outlines couldn't be read, and there's nothing read before to use. */
    hasError: boolean;
};

const NO_ITEMS: readonly ItemRow[] = [];
const NO_GEOMETRY: readonly DatabaseItemGeometry[] = [];
const NO_CUES: readonly DatabaseCue[] = [];

/** Whether a read is still waiting for its first answer. */
const pending = (result: UseQueryResult<unknown>) =>
    result.data === undefined && !result.isError;

/**
 * The items, their Outlines, the cues and the show's imported models, as one read. It only picks
 * the data and says whether it's ready; `showFieldItemsFrom` builds what the field draws from it, so
 * the data keeps its identity while only a read's status changes.
 *
 * Errors differ from the multi-query hooks guide's "any read failed" on purpose:
 * - Data already read is used even when a later refetch fails (TanStack keeps it), so one failed
 *   refetch never takes the props away.
 * - Only the items and their Outlines are needed. A failed cues read means no Facing cues, as
 *   everywhere else (`useShowCues`, `usePropTurns`); a failed assets read means no imported models
 *   (props drawn as their Outlines).
 */
export const _combineShowFieldItemsQueries = (
    results: [
        UseQueryResult<ItemRow[]>,
        UseQueryResult<DatabaseItemGeometry[]>,
        UseQueryResult<DatabaseCue[]>,
        UseQueryResult<ShowAsset[]>,
    ],
): ShowFieldItemsQueries => {
    const [items, geometry, cues, assets] = results;
    const missing = (result: UseQueryResult<unknown>) =>
        result.isError && result.data === undefined;
    return {
        itemRows: items.data ?? NO_ITEMS,
        geometry: geometry.data ?? NO_GEOMETRY,
        cues: cues.data ?? NO_CUES,
        assets: assets.data,
        isLoading: results.some(pending),
        hasError: missing(items) || missing(geometry),
    };
};

/** The show's items for a field to draw, and each one's label. */
export interface ShowFieldItems {
    data: FieldItemsData;
    /**
     * Each item's label by marcher id: its name (or drill number) when names are shown, else
     * nothing. It takes the place of the drill number a marcher is labelled with.
     */
    labels: ReadonlyMap<number, string>;
    /** Some read hasn't answered yet, or the beats aren't known yet. */
    isLoading: boolean;
    /** The items or their Outlines couldn't be read (`_combineShowFieldItemsQueries`). */
    hasError: boolean;
}

/** The view settings `showFieldItemsFrom` reads: which props are hidden and which show their names. */
export interface ShowFieldItemsSettings {
    hiddenPropIds: Readonly<Record<string, boolean>>;
    showPropNames: boolean;
    propNameOverrides: Readonly<Record<string, boolean>>;
}

/**
 * What a field draws of the show's items (`FieldItems.set`), from the reads and the props hidden
 * in the Props panel. Pure.
 *
 * @param beats the show's spec beats in order, beat 0 included
 * @param travelHeadings the props' paths (`headingsFor`), for Direction of travel
 */
export function showFieldItemsData(
    reads: Pick<
        ShowFieldItemsQueries,
        "itemRows" | "geometry" | "cues" | "assets"
    >,
    beats: readonly (PropTurnBeat & { index: number })[],
    hiddenPropIds: ShowFieldItemsSettings["hiddenPropIds"],
    travelHeadings?: CompileInput["travelHeadings"],
): FieldItemsData {
    const { itemRows, geometry, cues, assets } = reads;
    return {
        itemIds: new Set(itemRows.map((item) => item.marcher_id)),
        changes: itemOutlineChanges({
            items: itemRows,
            geometry,
            beatIndexes: beatIndexesById(beats),
        }),
        // A prop's turn is its Facing (ADR 0015, 2026-12-05)
        turns: propTurns(
            beats,
            cues,
            itemRows
                .filter((item) => item.kind === "prop")
                .map((item) => item.marcher_id),
            travelHeadings,
        ),
        hidden: new Set(
            itemRows
                .filter((item) => isPropHidden(hiddenPropIds, item))
                .map((item) => item.marcher_id),
        ),
        colors: propColorsByMarcher(itemRows),
        locked: new Set(
            itemRows.filter((item) => item.locked).map((i) => i.marcher_id),
        ),
        models: new Map(
            itemRows.flatMap((item) =>
                item.model ? [[item.marcher_id, item.model] as const] : [],
            ),
        ),
        library: libraryModels(assets),
    };
}

/** Each item's label by marcher id: its name (or drill number) when names are shown, else "". */
export function showFieldItemLabels(
    itemRows: readonly ItemRow[],
    settings: Pick<
        ShowFieldItemsSettings,
        "showPropNames" | "propNameOverrides"
    >,
): ReadonlyMap<number, string> {
    const { showPropNames, propNameOverrides } = settings;
    return new Map(
        itemRows.map((item) => [
            item.marcher_id,
            (propNameOverrides[propViewKey(item)] ?? showPropNames)
                ? item.marcher.name ||
                  `${item.marcher.drill_prefix}${item.marcher.drill_order}`
                : "",
        ]),
    );
}

/**
 * What a field draws of the show's items and each one's label, from the reads and the view
 * settings (`showFieldItemsData`, `showFieldItemLabels`), for reads made outside React.
 *
 * @param beats the show's spec beats in order, beat 0 included
 * @param travelHeadings the props' paths (`headingsFor`), for Direction of travel
 */
export function showFieldItemsFrom(
    reads: Pick<
        ShowFieldItemsQueries,
        "itemRows" | "geometry" | "cues" | "assets"
    >,
    beats: readonly (PropTurnBeat & { index: number })[],
    settings: ShowFieldItemsSettings,
    travelHeadings?: CompileInput["travelHeadings"],
): Pick<ShowFieldItems, "data" | "labels"> {
    return {
        data: showFieldItemsData(
            reads,
            beats,
            settings.hiddenPropIds,
            travelHeadings,
        ),
        labels: showFieldItemLabels(reads.itemRows, settings),
    };
}

/**
 * The show's items (C2.1) as a field draws them, for the editor's field and the video export's
 * (#1265): which marchers rows are items, their Outline changes by beat, their turns (Facing),
 * colors, models and labels. A prop the user hid (the Props panel's eye, `hiddenPropIds`) is left
 * out of both, as it is from the 3D View (owner, 2026-12-10).
 */
export function useShowFieldItems(
    beats: readonly (PropTurnBeat & { index: number })[] | undefined,
): ShowFieldItems {
    const reads = useQueries({
        queries: [
            allItemsQueryOptions(),
            itemGeometryQueryOptions(),
            allCuesQueryOptions(),
            showAssetsQueryOptions(),
        ],
        combine: _combineShowFieldItemsQueries,
    });
    const { itemRows, geometry, cues, assets } = reads;
    const { hiddenPropIds, showPropNames, propNameOverrides } =
        useUiSettingsStore(
            useShallow((s) => ({
                hiddenPropIds: s.uiSettings.hiddenPropIds,
                showPropNames: s.uiSettings.showPropNames,
                propNameOverrides: s.uiSettings.propNameOverrides,
            })),
        );
    const travel = useTravelHeadings(beats, cues);
    // Apart, so showing or hiding names doesn't rebuild what the field draws
    const data = useMemo(
        () =>
            showFieldItemsData(
                { itemRows, geometry, cues, assets },
                beats ?? [],
                hiddenPropIds,
                travel,
            ),
        [itemRows, geometry, cues, assets, beats, hiddenPropIds, travel],
    );
    const labels = useMemo(
        () =>
            showFieldItemLabels(itemRows, { showPropNames, propNameOverrides }),
        [itemRows, showPropNames, propNameOverrides],
    );
    return {
        data,
        labels,
        isLoading: reads.isLoading || beats === undefined,
        hasError: reads.hasError,
    };
}
