import React, { useCallback, useEffect, useMemo, useRef } from "react";
import {
    generateDrillChartExportSVGs,
    getFieldImageForExport,
} from "@/components/exporting/utils/svg-generator";
import { buildMarcherAppearancesByPageId } from "@/components/exporting/utils/exportAppearances";
import {
    allMarchersQueryOptions,
    allSectionAppearancesQueryOptions,
    allTagAppearancesQueryOptions,
    fieldPropertiesQueryOptions,
    marcherIdsForAllTagIdsQueryOptions,
    tagAppearanceByPageIdMapQueryOptions,
} from "@/hooks/queries";
import type { PagePositionMap } from "@/components/exporting/utils/exportPagePositions";
import type Page from "@/global/classes/Page";
import type Marcher from "@/global/classes/Marcher";
import type { FieldProperties } from "@openmarch/core";
import { useTimingObjects } from "@/hooks";
import { useQuery } from "@tanstack/react-query";
import { useTimelineResolverStore } from "@/timeline/timelineStore";
import { timelinePreviewPositions } from "./svgPreviewPositions";
import { useShowFieldItems } from "@/hooks/useShowFieldItems";
import type { DrillChartItems } from "@/components/exporting/utils/drillChartProps";
import { savePendingTyping } from "@/db-functions";
import { useOffFieldAt } from "@/cues/useFieldPresence";
import type { OffFieldAt } from "@/cues/offField";

const SVG_GENERATION_ERROR = "ERROR: Failed to generate SVG";

/**
 * Handler for generating canvas preview SVGs on app close for launch page. It also saves what is
 * still being typed, as main waits for its answer before closing the show.
 */
const SvgPreviewHandler: React.FC = () => {
    const handlerRegisteredRef = useRef(false);

    const { data: fieldProperties } = useQuery(fieldPropertiesQueryOptions());
    const { pages = [], beats } = useTimingObjects() ?? {};
    // The props, drawn on the thumbnail as on the drill charts (#1589)
    const showItems = useShowFieldItems(beats);
    // Who a Visible cue takes off the field, left off the thumbnail as off the drill charts
    const offFieldAt = useOffFieldAt();
    const { data: marchers } = useQuery(allMarchersQueryOptions());
    const { data: sectionAppearances } = useQuery(
        allSectionAppearancesQueryOptions(),
    );
    const { data: marcherIdsByTagId } = useQuery(
        marcherIdsForAllTagIdsQueryOptions(),
    );
    const { data: allTagAppearances } = useQuery(
        allTagAppearancesQueryOptions(),
    );
    const { data: tagAppearanceIdsByPageId } = useQuery(
        tagAppearanceByPageIdMapQueryOptions(),
    );

    const marcherAppearancesByPageId = useMemo(() => {
        if (
            !fieldProperties ||
            !marchers?.length ||
            !sectionAppearances ||
            !marcherIdsByTagId ||
            !allTagAppearances ||
            !tagAppearanceIdsByPageId ||
            pages.length === 0
        ) {
            return undefined;
        }

        return buildMarcherAppearancesByPageId({
            sortedPages: pages,
            marchers,
            sectionAppearances,
            marcherIdsByTagId,
            allTagAppearances,
            tagAppearanceIdsByPageId,
            fieldProperties,
        });
    }, [
        fieldProperties,
        marchers,
        sectionAppearances,
        marcherIdsByTagId,
        allTagAppearances,
        tagAppearanceIdsByPageId,
        pages,
    ]);

    const fieldPropertiesRef = useRef(fieldProperties);
    const marchersRef = useRef(Array.isArray(marchers) ? marchers : []);
    const pagesRef = useRef(pages);
    const marcherAppearancesByPageIdRef = useRef(marcherAppearancesByPageId);
    const itemsRef = useRef<DrillChartItems | undefined>(undefined);
    const offFieldAtRef = useRef<OffFieldAt | null | undefined>(undefined);

    const { isLoading, hasError, data: itemsData, labels } = showItems;
    useEffect(() => {
        itemsRef.current =
            isLoading || hasError ? undefined : { data: itemsData, labels };
    }, [isLoading, hasError, itemsData, labels]);

    useEffect(() => {
        offFieldAtRef.current = offFieldAt;
    }, [offFieldAt]);

    useEffect(() => {
        fieldPropertiesRef.current = fieldProperties;
    }, [fieldProperties]);

    useEffect(() => {
        marchersRef.current = Array.isArray(marchers) ? marchers : [];
    }, [marchers]);

    useEffect(() => {
        pagesRef.current = Array.isArray(pages) ? pages : [];
    }, [pages]);

    useEffect(() => {
        marcherAppearancesByPageIdRef.current = marcherAppearancesByPageId;
    }, [marcherAppearancesByPageId]);

    const generateSvgPreview = useCallback(
        async (
            fieldProps: FieldProperties,
            page: Page,
            marcherPagesMap: PagePositionMap | undefined,
            allMarchers: Marcher[],
        ): Promise<string> => {
            try {
                if (!fieldProps || !page) {
                    throw new Error("Missing field properties or page");
                }

                if (!marcherPagesMap || allMarchers.length === 0) {
                    throw new Error("Missing marcher data for SVG generation");
                }

                if (!marcherPagesMap.marcherPagesByPage?.[page.id]) {
                    throw new Error(
                        "No marcher page mapping available for the selected page",
                    );
                }

                const backgroundImage = await getFieldImageForExport();
                const { SVGs } = await generateDrillChartExportSVGs({
                    fieldProperties: fieldProps,
                    sortedPages: [page],
                    marchers: allMarchers,
                    marcherPagesMap,
                    sectionAppearances,
                    marcherAppearancesByPageId:
                        marcherAppearancesByPageIdRef.current,
                    backgroundImage,
                    gridLines: true,
                    halfLines: true,
                    individualCharts: false,
                    useImagePlaceholder: false,
                    items: itemsRef.current,
                    offFieldAt: offFieldAtRef.current,
                });

                const svg = SVGs?.[0]?.[0];
                if (!svg) {
                    throw new Error("SVG output was empty");
                }
                return svg;
            } catch (err) {
                console.error("Error generating SVG preview:", err);
                return SVG_GENERATION_ERROR;
            }
        },
        [sectionAppearances],
    );

    useEffect(() => {
        if (!window.electron || handlerRegisteredRef.current) return;

        window.electron.onGetSvgForClose(async () => {
            // The show closes after this answer, and a quit doesn't take the focus from the page
            // notes first. What is saved here is published with the show
            await savePendingTyping();

            const currentFieldProps = fieldPropertiesRef.current;
            const currentPages = pagesRef.current;
            const currentMarchers = marchersRef.current;

            const firstPage =
                currentPages && currentPages.length > 0
                    ? currentPages[0]
                    : null;

            if (!currentFieldProps || !firstPage) {
                console.error(
                    "Missing required data for SVG generation. Field properties or first page not available.",
                );
                return SVG_GENERATION_ERROR;
            }

            // Sample the live resolver, only when it is ready and without the write lock (P7.7)
            const currentMarcherPages = await timelinePreviewPositions(
                useTimelineResolverStore.getState(),
                firstPage,
            );
            if (!currentMarcherPages) return SVG_GENERATION_ERROR;

            const svg = await generateSvgPreview(
                currentFieldProps,
                firstPage,
                currentMarcherPages,
                currentMarchers,
            );

            console.debug(
                "SVG generated successfully for first page on app close",
            );
            return svg;
        });

        handlerRegisteredRef.current = true;
        console.debug("SVG preview handler registered");
    }, [generateSvgPreview, pages]);

    return null;
};

export default SvgPreviewHandler;
