/**
 * Writes a {@link DrillImportPlan} into an empty show, inside one transaction (one undo step):
 * beats and pages, the cast, each page's move with its paths and trails, then the cues.
 * Uses the same checked write functions the app's tools use, so every timeline rule is checked
 * at commit like any other edit.
 */
import { asc } from "drizzle-orm";
import { schema } from "@/global/database/db";
import { createBeatsInTransaction, FIRST_BEAT_ID } from "@/db-functions/beat";
import {
    createPagesInTransaction,
    FIRST_PAGE_ID,
    updateLastPageCounts,
    updatePagesInTransaction,
} from "@/db-functions/page";
import { createMarchersInTransaction } from "@/db-functions/marcher";
import { updateMarcherHomesInTransaction } from "@/db-functions/marcherHome";
import {
    createItemsInTransaction,
    updateItemsInTransaction,
} from "@/db-functions/items";
import { createTimelinesInTransaction } from "@/db-functions/timelines";
import { createTimelineTransitionsInTransaction } from "@/db-functions/timelineTransitionsInTransaction";
import { insertTimelineAssignmentsBulkInTransaction } from "@/db-functions/timelineAssignments";
import { drawRouteInTransaction } from "@/db-functions/timelineRoutes";
import { followTrailInTransaction } from "@/db-functions/timelineTrails";
import { createCuesInTransaction } from "@/db-functions/cues";
import type { DbTransaction } from "@/db-functions/types";
import type {
    DrillImportPlan,
    PlannedItem,
    PlannedMarcher,
    XY,
} from "./planDrillImport";
import type { PlannedCue } from "./planDrillCues";

export interface DrillImportResult {
    /** Source performer id -> marcher id (props too, through their item's marcher) */
    marcherIds: Map<string, number>;
    /** Page index in the plan -> timeline id, for pages with a move */
    timelineIds: Map<number, number>;
    routeCount: number;
    trailCount: number;
    cueCount: number;
}

const same = (a: XY | undefined, b: XY | undefined) =>
    !!a && !!b && Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;

// One import, written in the order the timeline rules need: beats and pages, the cast, each
// page's move, the paths and trails drawn into those moves, then the cues
// eslint-disable-next-line max-lines-per-function
export async function writeDrillImportInTransaction(
    tx: DbTransaction,
    plan: DrillImportPlan,
): Promise<DrillImportResult> {
    const existingMarchers = await tx.select().from(schema.marchers).all();
    const existingPages = await tx.select().from(schema.pages).all();
    if (existingMarchers.length > 0 || existingPages.length > 1) {
        throw new Error("A drill can only be imported into an empty show");
    }

    // Beats: position p (1…) is count p-1 → p
    const beatsNow = await tx
        .select()
        .from(schema.beats)
        .orderBy(asc(schema.beats.position))
        .all();
    const have = beatsNow.length - 1; // beat 0 is page 0's
    if (have < plan.beatDurations.length) {
        await createBeatsInTransaction({
            tx,
            newBeats: plan.beatDurations.slice(have).map((duration) => ({
                duration,
                include_in_measure: true,
            })),
        });
    }
    const beats = await tx
        .select()
        .from(schema.beats)
        .orderBy(asc(schema.beats.position))
        .all();
    const beatIdAt = (position: number) => {
        const beat = beats[position];
        if (!beat) throw new Error(`No beat at position ${position}`);
        return beat.id;
    };

    // Pages
    if (plan.firstPageNotes) {
        await updatePagesInTransaction({
            tx,
            modifiedPages: [{ id: FIRST_PAGE_ID, notes: plan.firstPageNotes }],
        });
    }
    if (plan.pages.length > 0) {
        await createPagesInTransaction({
            tx,
            newPages: plan.pages.map((p) => ({
                start_beat: beatIdAt(p.startBeat),
                is_subset: p.isSubset,
                notes: p.notes,
            })),
        });
    }
    await updateLastPageCounts({ tx, lastPageCounts: plan.lastPageCounts });

    const marcherIds = await writeCastInTransaction(
        tx,
        plan.marchers,
        plan.items,
    );
    const homes = new Map<string, XY>([
        ...plan.marchers.map((m) => [m.key, m.home] as const),
        ...plan.items.map((m) => [m.key, m.home] as const),
    ]);
    const moves = await writeMovesInTransaction(tx, plan, homes, marcherIds);
    const cueCount = await writeCuesInTransaction(tx, plan.cues, marcherIds);
    return { marcherIds, ...moves, cueCount };
}

/** Writes planned cues on their beats; returns how many. Cues for no written marcher are left out. */
export async function writeCuesInTransaction(
    tx: DbTransaction,
    cues: readonly PlannedCue[],
    marcherIds: ReadonlyMap<string, number>,
): Promise<number> {
    if (cues.length === 0) return 0;
    const beats = await tx
        .select({ id: schema.beats.id })
        .from(schema.beats)
        .orderBy(asc(schema.beats.position), asc(schema.beats.id))
        .all();
    const newCues = cues.flatMap((cue) => {
        const ids = cue.keys.flatMap((k) => {
            const id = marcherIds.get(k);
            return id === undefined ? [] : [id];
        });
        const beat = beats[cue.beat];
        if (ids.length === 0 || !beat) return [];
        return [
            {
                type: cue.type,
                beatId: beat.id,
                value: cue.value,
                marcherIds: ids,
                settings: cue.settings,
                length: cue.length ?? null,
                transition: cue.transition ?? null,
            },
        ];
    });
    await createCuesInTransaction({ tx, newCues });
    return newCues.length;
}

/** Creates `marchers` on their homes and `items` (props) at their size and color. */
export async function writeCastInTransaction(
    tx: DbTransaction,
    marchers: PlannedMarcher[],
    items: PlannedItem[],
    marcherIds = new Map<string, number>(),
): Promise<Map<string, number>> {
    if (marchers.length > 0) await writeMarchers(tx, marchers, marcherIds);
    if (items.length > 0) await writeItems(tx, items, marcherIds);
    return marcherIds;
}

async function writeMarchers(
    tx: DbTransaction,
    marchers: PlannedMarcher[],
    marcherIds: Map<string, number>,
) {
    const created = await createMarchersInTransaction({
        tx,
        newMarchers: marchers.map((m) => ({
            name: m.name,
            section: m.section,
            drill_prefix: m.drill_prefix,
            drill_order: m.drill_order,
        })),
    });
    created.forEach((m, i) => marcherIds.set(marchers[i]!.key, m.id));
    await updateMarcherHomesInTransaction({
        tx,
        modifiedHomes: created.map((m, i) => ({
            marcherId: m.id,
            home: marchers[i]!.home,
        })),
    });
}

async function writeItems(
    tx: DbTransaction,
    items: PlannedItem[],
    marcherIds: Map<string, number>,
) {
    const createdItems = await createItemsInTransaction({
        tx,
        newItems: items.map((item) => ({
            kind: "prop" as const,
            name: item.name,
            surfaceType: item.surfaceType,
            home: item.home,
            beatId: FIRST_BEAT_ID,
            geometry: {
                outlineType: "rectangle" as const,
                width: item.width,
                depth: item.depth,
                height: item.height,
            },
        })),
    });
    createdItems.forEach((item, i) =>
        marcherIds.set(items[i]!.key, item.marcher_id),
    );
    const colored = createdItems.flatMap((item, i) =>
        items[i]!.color ? [{ itemId: item.id, color: items[i]!.color! }] : [],
    );
    if (colored.length > 0) {
        await updateItemsInTransaction({ tx, modifiedItems: colored });
    }
}

/**
 * One move per page of `plan`, from where everyone stands at its start (`start`, by source key):
 * whoever changes spot, walks a drawn path or follows a trail.
 */
// eslint-disable-next-line max-lines-per-function -- moves, then the paths and trails drawn into them
export async function writeMovesInTransaction(
    tx: DbTransaction,
    plan: Pick<DrillImportPlan, "pages" | "routes" | "trails">,
    start: Map<string, XY>,
    marcherIds: Map<string, number>,
): Promise<Omit<DrillImportResult, "marcherIds" | "cueCount">> {
    // One move per page: whoever changes spot, walks a drawn path or follows a trail
    const drawn = new Map<number, Set<string>>();
    for (const r of plan.routes) {
        drawn.set(
            r.pageIndex,
            (drawn.get(r.pageIndex) ?? new Set()).add(r.key),
        );
    }
    for (const t of plan.trails) {
        const set = drawn.get(t.pageIndex) ?? new Set();
        t.keys.forEach((k) => set.add(k));
        drawn.set(t.pageIndex, set);
    }
    const timelineIds = new Map<number, number>();
    let previous = start;
    for (const [pageIndex, page] of plan.pages.entries()) {
        const moving: { key: string; to: XY }[] = [];
        for (const [key, to] of page.spots) {
            if (!marcherIds.has(key)) continue;
            if (
                !same(previous.get(key), to) ||
                drawn.get(pageIndex)?.has(key)
            ) {
                moving.push({ key, to });
            }
        }
        previous = new Map([...previous, ...page.spots]);
        if (moving.length === 0 || page.endBeat <= page.startBeat) continue;
        const [timeline] = await createTimelinesInTransaction({
            tx,
            newTimelines: [
                { startBeat: page.startBeat, endBeat: page.endBeat },
            ],
        });
        const [transition] = await createTimelineTransitionsInTransaction({
            tx,
            newTransitions: [
                {
                    timelineId: timeline!.id,
                    slotCount: moving.length,
                    destination: {
                        kind: "individual",
                        points: moving.map((m) => m.to),
                    },
                    pathStyle: "direct",
                    pathParams: null,
                },
            ],
        });
        await insertTimelineAssignmentsBulkInTransaction({
            tx,
            newAssignments: moving.map((m, slotIndex) => ({
                marcherId: marcherIds.get(m.key)!,
                transitionId: transition!.id,
                slotIndex,
                startBeat: page.startBeat,
                endBeat: page.endBeat,
                layer: 0,
            })),
        });
        timelineIds.set(pageIndex, timeline!.id);
    }

    // Drawn paths, then follow-the-leader trails
    let routeCount = 0;
    for (const route of plan.routes) {
        const timelineId = timelineIds.get(route.pageIndex);
        const marcherId = marcherIds.get(route.key);
        if (timelineId === undefined || marcherId === undefined) continue;
        await drawRouteInTransaction({
            tx,
            timelineId,
            marcherId,
            points: route.points.map((p) => ({ at: p.at, tension: p.tension })),
        });
        routeCount++;
    }
    let trailCount = 0;
    for (const trail of plan.trails) {
        const timelineId = timelineIds.get(trail.pageIndex);
        if (timelineId === undefined) continue;
        const ids = trail.keys.map((k) => marcherIds.get(k)!);
        await followTrailInTransaction({
            tx,
            timelineId,
            marcherIds: ids,
            line: ids,
            along: true,
            points: trail.points.map((p) => ({ at: p.at, tension: p.tension })),
        });
        trailCount++;
    }

    return { timelineIds, routeCount, trailCount };
}
