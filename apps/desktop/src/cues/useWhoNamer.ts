import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useTranslate } from "@tolgee/react";
import { tagDisplayName } from "@/components/tags/tagDisplayName";
import {
    allMarcherRowsQueryOptions,
    allTagsQueryOptions,
    marcherIdsForAllTagIdsQueryOptions,
} from "@/hooks/queries";
import { useDatabaseReady } from "@/hooks/useDatabaseReady";
import { whoName, type WhoName, type WhoTag } from "./whoName";

const NO_TAGS: readonly WhoTag[] = [];

/** The show's saved groups (tags) with their names on screen and who is in each; none until loaded */
export function useWhoTags(): readonly WhoTag[] {
    const { t } = useTranslate();
    const ready = useDatabaseReady();
    const { data: tags } = useQuery({
        ...allTagsQueryOptions(),
        enabled: ready,
    });
    const { data: members } = useQuery({
        ...marcherIdsForAllTagIdsQueryOptions(),
        enabled: ready,
    });
    return useMemo(() => {
        if (!tags || !members) return NO_TAGS;
        return tags.flatMap((tag): WhoTag[] => {
            const ids = members.get(tag.id) ?? [];
            return ids.length === 0
                ? []
                : [
                      {
                          id: tag.id,
                          name: tagDisplayName(
                              { tag_id: tag.id, name: tag.name },
                              t,
                          ),
                          ids: [...ids],
                      },
                  ];
        });
    }, [tags, members, t]);
}

/** Names performers (`whoName`), with the count worded by `countKey` */
export type WhoNamer = (
    ids: readonly number[],
    label?: string | null,
) => WhoName;

/**
 * The app's one way of naming who something is for (`whoName`), over every marchers row (props
 * too) and the show's saved groups. A set with no name of its own reads as its count, worded by
 * `countKey`: "12 performers", or the who button's "12 selected".
 */
export function useWhoNamer(
    countKey:
        | "cues.label.performers"
        | "toolbar.who.selectedCount" = "cues.label.performers",
): WhoNamer {
    const { t } = useTranslate();
    const ready = useDatabaseReady();
    const { data: rows } = useQuery({
        ...allMarcherRowsQueryOptions(),
        enabled: ready,
    });
    const tags = useWhoTags();
    return useMemo(() => {
        const marchers = rows ?? [];
        const words = { performers: (count: number) => t(countKey, { count }) };
        return (ids, label) => whoName({ ids, marchers, tags, words, label });
    }, [rows, tags, t, countKey]);
}
