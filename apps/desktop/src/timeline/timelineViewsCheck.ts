import { useEffect, useMemo } from "react";
import { replaceEqualDeep, useQueryClient } from "@tanstack/react-query";
import type { QueryClient } from "@tanstack/react-query";
import { createResolver, type Resolver, type SpanInfo } from "@openmarch/core";
import { withTimelineWriteLock } from "@/db-functions/history";
import { readBasicRows } from "@/db-functions/basicRows";
import type { DbConnection } from "@/db-functions/types";
import { currentBasicRowsKey } from "@/hooks/queries/useBasicRows";
import { committedResolverIn } from "./committedResolver";
import { readTimelineTables } from "./timelineRows";
import { useTimelineResolverStore } from "./timelineStore";
import {
    currentTimelineViewTables,
    readTimelineViewTables,
} from "./useTimelineTracks";
import { useTimelineViewVersions } from "./useTimelineViewVersions";

/**
 * The development-only check of what the timeline's views keep across edits: rows that no change
 * log batch named since they were read, and what they worked out from spans `spansVersion` says
 * are the same. It reads everything again and compares.
 */

/** How long the timeline must be left alone before it's checked (ms) */
const QUIET_MS = 1000;

/** The spans last seen at a `spansVersion` */
interface SeenSpans {
    readonly resolver: Resolver;
    readonly spansVersion: number;
    readonly spans: ReadonlyMap<number, readonly SpanInfo[]>;
}

const equal = (a: unknown, b: unknown) => replaceEqualDeep(a, b) === a;

const spansOf = (resolver: Pick<Resolver, "marcherIds" | "spanInfos">) =>
    resolver.marcherIds().map((id) => [id, resolver.spanInfos(id)] as const);

/** A checker that remembers the spans it saw, for one mounted view. */
export function createTimelineViewsCheck(
    database: DbConnection,
    queryClient: QueryClient,
): () => Promise<string[]> {
    let seen: SeenSpans | null = null;
    /** What is kept and no longer true; empty too when a write is still waiting to be told */
    return () =>
        withTimelineWriteLock(async () => {
            if (!(await committedResolverIn(database))) return [];
            const { resolver, spansVersion } =
                useTimelineResolverStore.getState();
            if (!resolver) return [];
            const wrong: string[] = [];
            const tables = currentTimelineViewTables(database);
            if (
                tables &&
                !equal(tables, await readTimelineViewTables(database))
            )
                wrong.push("the rows the tracks are built from");
            const basic = queryClient.getQueryData(currentBasicRowsKey());
            if (basic && !equal(basic, await readBasicRows(database)))
                wrong.push("Basic's rows");
            const { snapshot } = await readTimelineTables(database);
            const spans = spansOf(createResolver(snapshot));
            if (!equal(spansOf(resolver), spans)) wrong.push("the spans");
            if (
                seen?.resolver === resolver &&
                seen.spansVersion === spansVersion &&
                !equal([...seen.spans], spans)
            )
                wrong.push("what was worked out from the spans");
            seen = { resolver, spansVersion, spans: new Map(spans) };
            return wrong;
        });
}

/** Runs the check once edits stop, and logs what it finds as an error. */
export function useTimelineViewsCheck(database: DbConnection): void {
    const queryClient = useQueryClient();
    const { version, displayVersion } = useTimelineViewVersions();
    const check = useMemo(
        () => createTimelineViewsCheck(database, queryClient),
        [database, queryClient],
    );
    useEffect(() => {
        // Again from each edit, so a run of them is checked once
        const timer = setTimeout(() => {
            check().then(
                (wrong) => {
                    if (wrong.length > 0)
                        console.error(
                            `The timeline's views are behind the show: ${wrong.join(", ")}`,
                        );
                },
                (error: unknown) =>
                    console.error("Couldn't check the timeline's views", error),
            );
        }, QUIET_MS);
        return () => clearTimeout(timer);
    }, [check, version, displayVersion]);
}
