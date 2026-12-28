import type { CompileInput } from "@openmarch/core";
import { db } from "@/global/database/db";
import { queryClient } from "@/global/queryClient";
import {
    allItemsQueryOptions,
    itemGeometryQueryOptions,
} from "@/hooks/queries/useItems";
import { allCuesQueryOptions } from "@/hooks/queries/useCues";
import { showAssetsQueryOptions } from "@/hooks/queries/useShowAssets";
import type { DatabaseCue } from "@/db-functions/cues";
import type { DatabaseItemGeometry, getItems } from "@/db-functions/items";
import type { ShowAsset } from "@/db-functions/showAssets";
import type Beat from "@/global/classes/Beat";
import type Marcher from "@/global/classes/Marcher";
import {
    showFieldItemsFrom,
    type ShowFieldItemsSettings,
} from "@/hooks/useShowFieldItems";
import { compileShowCues } from "@/cues/showCues";
import { followsTravel, headingsFor } from "@/cues/travelPaths";
import { acquireExportResolver } from "@/timeline/timelineExport";
import { offFieldAt, type OffFieldAt } from "@/cues/offField";
import { flagCueValues, showFlags } from "@/showAssets/flags";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";
import type { DrillChartItems } from "./drillChartProps";

type ItemRow = Awaited<ReturnType<typeof getItems>>[number];

/** The reads a chart's props come from, each as it settled. */
export type DrillChartPropReads = [
    PromiseSettledResult<ItemRow[]>,
    PromiseSettledResult<DatabaseItemGeometry[]>,
    PromiseSettledResult<DatabaseCue[]>,
    PromiseSettledResult<ShowAsset[]>,
];

const value = <T>(read: PromiseSettledResult<T>): T | undefined =>
    read.status === "fulfilled" ? read.value : undefined;

/**
 * A chart's props and who's off the field, from reads made outside React (the agents' page
 * preview), with a failed read handled as `useShowFieldItems` handles it: without the items or
 * their Outlines there are no props (the performers are still drawn); a failed cues read means no
 * Facing or Visible cues, and a failed assets read means no imported models. Pure, for its tests.
 */
export function drillChartPropsFrom(
    reads: DrillChartPropReads,
    beats: readonly Beat[],
    performers: readonly Marcher[],
    settings: ShowFieldItemsSettings,
    /** The props' paths, for Direction of travel */
    travelHeadings?: CompileInput["travelHeadings"],
): { items: DrillChartItems | undefined; offFieldAt: OffFieldAt | null } {
    const [itemRows, geometry] = [value(reads[0]), value(reads[1])];
    const cues = value(reads[2]) ?? [];
    const assets = value(reads[3]);
    const items =
        itemRows && geometry
            ? showFieldItemsFrom(
                  { itemRows, geometry, cues, assets },
                  beats,
                  settings,
                  travelHeadings,
              )
            : undefined;
    const propIds = new Set(
        (itemRows ?? [])
            .filter((item) => item.kind === "prop")
            .map((item) => item.marcher_id),
    );
    const show = {
        ...compileShowCues(
            performers,
            beats,
            cues,
            flagCueValues(showFlags(assets)),
            propIds,
        ),
        cues,
        marchers: performers,
        propIds,
    };
    return { items, offFieldAt: offFieldAt(show, beats) };
}

/** `drillChartPropsFrom` over the open show's reads and the view settings in use now. */
export async function readDrillChartProps(
    beats: readonly Beat[],
    performers: readonly Marcher[],
) {
    const reads = (await Promise.allSettled([
        queryClient.fetchQuery(allItemsQueryOptions()),
        queryClient.fetchQuery(itemGeometryQueryOptions()),
        queryClient.fetchQuery(allCuesQueryOptions()),
        queryClient.fetchQuery(showAssetsQueryOptions()),
    ])) as DrillChartPropReads;
    const cues = value(reads[2]);
    const travel = followsTravel(cues)
        ? headingsFor(await acquireExportResolver(db), beats)
        : undefined;
    return drillChartPropsFrom(
        reads,
        beats,
        performers,
        useUiSettingsStore.getState().uiSettings,
        travel,
    );
}
