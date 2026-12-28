import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTimingObjects } from "@/hooks";
import {
    allItemsQueryOptions,
    fieldPropertiesQueryOptions,
} from "@/hooks/queries";
import { allMarchersQueryOptions } from "@/hooks/queries/useMarchers";

/**
 * Every text of the show an export can print but its file name: the performers', pages', props' and
 * field's. Undefined until they've loaded.
 */
export function useShowTexts(): string[] | undefined {
    const { pages } = useTimingObjects();
    const { data: marchers } = useQuery(allMarchersQueryOptions());
    const { data: items } = useQuery(allItemsQueryOptions());
    const { data: fieldProperties } = useQuery(fieldPropertiesQueryOptions());
    return useMemo(() => {
        if (!marchers || !items || !fieldProperties) return undefined;
        return [
            ...marchers.flatMap(({ name, drill_number, section }) => [
                name ?? "",
                drill_number,
                section,
            ]),
            ...items.flatMap(({ marcher: { name, drill_prefix } }) => [
                name ?? "",
                drill_prefix,
            ]),
            ...pages.flatMap(({ name, notes }) => [name, notes ?? ""]),
            // Its checkpoints' and yard lines' names, wherever they are in it
            JSON.stringify(fieldProperties),
        ];
    }, [marchers, items, fieldProperties, pages]);
}
