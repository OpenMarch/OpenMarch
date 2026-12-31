/**
 * Writes a {@link DrillImportPlan} into an empty show, inside one transaction (one undo step):
 * beats and pages, the cast, each page's move with its paths, exact paths and trails, then the
 * cues.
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
import {
    createSectionAppearancesInTransaction,
    updateSectionAppearancesInTransaction,
    type ModifiedSectionAppearanceArgs,
    type NewSectionAppearanceArgs,
} from "@/db-functions/sectionAppearance";
import { parsePropColor } from "@/items/propColor";
import { createTimelinesInTransaction } from "@/db-functions/timelines";
import { createTimelineTransitionsInTransaction } from "@/db-functions/timelineTransitionsInTransaction";
import { insertTimelineAssignmentsBulkInTransaction } from "@/db-functions/timelineAssignments";
import { drawRouteInTransaction } from "@/db-functions/timelineRoutes";
import { setExactPathInTransaction } from "@/db-functions/timelineExactPaths";
import { fileVersionInTransaction } from "@/db-functions/timelineLanes";
import { EXACT_PATH_USER_VERSION } from "@om-electron/database/fileVersion";
import { followTrailInTransaction } from "@/db-functions/timelineTrails";
import { createCuesInTransaction, type NewCueArgs } from "@/db-functions/cues";
import { facingOfRotation } from "@/items/propTurns";
import type { DbTransaction } from "@/db-functions/types";
import type {
    DrillImportNotice,
    DrillImportPlan,
    PlannedItem,
    PlannedMarcher,
    PlannedPage,
    XY,
} from "./planDrillImport";
import type { PlannedCue } from "./planDrillCues";

export interface DrillImportResult {
    /** Source performer id -> marcher id (props too, through their item's marcher) */
    marcherIds: Map<string, number>;
    /** Page index in the plan -> timeline id, for pages with a move */
    timelineIds: Map<number, number>;
    routeCount: number;
    /** Walks stored as exact paths (ADR 0018) */
    exactPathCount: number;
    trailCount: number;
    cueCount: number;
    /** What writing it found, beyond the plan's own notices */
    notices: DrillImportNotice[];
}

/**
 * The notice that older versions can't open the show any more: only when this import's exact paths
 * are the show's first, judged by the file version from before the import wrote anything.
 */
export const newerVersionNotices = (
    versionBefore: number,
    exactPathCount: number,
): DrillImportNotice[] =>
    exactPathCount > 0 && versionBefore < EXACT_PATH_USER_VERSION
        ? [
              {
                  kind: "newerVersionNeeded",
                  page: "",
                  label: "exact paths",
                  amount: exactPathCount,
              },
          ]
        : [];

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
    const versionBefore = await fileVersionInTransaction(tx);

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
    await writeItemTurnsInTransaction(tx, plan.items, plan.pages, marcherIds);
    await writeSectionColorsInTransaction(tx, plan.sectionColors);
    const homes = new Map<string, XY>([
        ...plan.marchers.map((m) => [m.key, m.home] as const),
        ...plan.items.map((m) => [m.key, m.home] as const),
    ]);
    const moves = await writeMovesInTransaction(tx, plan, homes, marcherIds);
    const cueCount = await writeCuesInTransaction(tx, plan.cues, marcherIds);
    return {
        marcherIds,
        ...moves,
        cueCount,
        notices: newerVersionNotices(versionBefore, moves.exactPathCount),
    };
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
            notes: m.notes,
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
            kind: item.kind,
            // The drill places and moves it, as it does its props: not locked as equipment is
            locked: false,
            name: item.name,
            surfaceType: item.surfaceType,
            home: item.home,
            ...(item.model ? { model: item.model } : {}),
            beatId: FIRST_BEAT_ID,
            geometry: {
                outlineType: item.outline,
                width: item.width,
                depth: item.depth,
                height: item.height,
                rotation: item.rotation,
            },
        })),
    });
    createdItems.forEach((item, i) =>
        marcherIds.set(items[i]!.key, item.marcher_id),
    );
    const colored = createdItems.flatMap((item, i) =>
        item.kind === "prop" && items[i]!.color
            ? [{ itemId: item.id, color: items[i]!.color! }]
            : [],
    );
    if (colored.length > 0) {
        await updateItemsInTransaction({ tx, modifiedItems: colored });
    }
}

/**
 * Each of `items`' turns, as a Facing Angle cue on its page's end beat (where the move arrives):
 * a prop's turn is its Facing (ADR 0015, 2026-12-05 amendment), and its Outline never turns. The
 * cue's transition is one longer than the page's counts, counted inclusively as every cue's is, so
 * the prop starts turning as the move starts and finishes as it arrives. Pages are beat positions.
 */
export async function writeItemTurnsInTransaction(
    tx: DbTransaction,
    items: readonly PlannedItem[],
    pages: readonly Pick<PlannedPage, "startBeat" | "endBeat">[],
    marcherIds: Map<string, number>,
): Promise<void> {
    const turning = items.filter((i) => i.turns.length > 0);
    if (turning.length === 0) return;
    const beats = await tx
        .select({ id: schema.beats.id })
        .from(schema.beats)
        .orderBy(asc(schema.beats.position), asc(schema.beats.id))
        .all();
    const newCues: NewCueArgs[] = [];
    for (const item of turning) {
        const marcherId = marcherIds.get(item.key);
        if (marcherId === undefined) continue;
        for (const [pageIndex, rotation] of item.turns) {
            const page = pages[pageIndex];
            const counts = page ? page.endBeat - page.startBeat : 0;
            if (!page || counts < 1) continue;
            // The last page's end beat is past the show's end, which no beat may be: one stored
            // there belongs to no page and a later add-a-drill pushes it, and the turn with it, to
            // the end of the new drill. There the turn finishes on the page's last beat, a count
            // early.
            const end =
                pageIndex < pages.length - 1 ? beats[page.endBeat] : undefined;
            const beat = end ?? beats[page.endBeat - 1];
            if (!beat) continue;
            newCues.push({
                type: "facing",
                beatId: beat.id,
                value: "builtin:facing.angle",
                settings: { degrees: facingOfRotation(rotation) },
                transition: end ? counts + 1 : counts,
                marcherIds: [marcherId],
            });
        }
    }
    if (newCues.length > 0) await createCuesInTransaction({ tx, newCues });
}

/** Each section's fill: the show's appearance for it updated, or a new one. */
async function writeSectionColorsInTransaction(
    tx: DbTransaction,
    colors: ReadonlyMap<string, string>,
): Promise<void> {
    if (colors.size === 0) return;
    const existing = await tx
        .select({
            id: schema.section_appearances.id,
            section: schema.section_appearances.section,
            visible: schema.section_appearances.visible,
            label_visible: schema.section_appearances.label_visible,
        })
        .from(schema.section_appearances)
        .all();
    const modified: ModifiedSectionAppearanceArgs[] = [];
    const created: NewSectionAppearanceArgs[] = [];
    for (const [section, text] of colors) {
        const fill_color = parsePropColor(text);
        if (!fill_color) continue;
        const rows = existing.filter((r) => r.section === section);
        if (rows.length > 0)
            modified.push(
                ...rows.map((r) => ({
                    id: r.id,
                    fill_color,
                    // Kept as they are
                    visible: Boolean(r.visible),
                    label_visible: Boolean(r.label_visible),
                })),
            );
        else
            created.push({
                section,
                fill_color,
                visible: true,
                label_visible: true,
            });
    }
    if (modified.length > 0)
        await updateSectionAppearancesInTransaction({
            tx,
            modifiedItems: modified,
        });
    if (created.length > 0)
        await createSectionAppearancesInTransaction({ tx, newItems: created });
}

/**
 * One move per page of `plan`, from where everyone stands at its start (`start`, by source key):
 * whoever changes spot, walks a drawn path or an exact path, or follows a trail.
 */
// eslint-disable-next-line max-lines-per-function -- moves, then the paths and trails drawn into them
export async function writeMovesInTransaction(
    tx: DbTransaction,
    plan: Pick<DrillImportPlan, "pages" | "routes" | "exactPaths" | "trails">,
    start: Map<string, XY>,
    marcherIds: Map<string, number>,
): Promise<Omit<DrillImportResult, "marcherIds" | "cueCount" | "notices">> {
    // One move per page: whoever changes spot, walks a drawn path or follows a trail
    const drawn = new Map<number, Set<string>>();
    for (const r of [...plan.routes, ...plan.exactPaths]) {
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
    // Walks a route can't reproduce, as drawn: each its marcher's own path, ends on its spots
    let exactPathCount = 0;
    for (const exact of plan.exactPaths) {
        const timelineId = timelineIds.get(exact.pageIndex);
        const marcherId = marcherIds.get(exact.key);
        if (timelineId === undefined || marcherId === undefined) continue;
        await setExactPathInTransaction({
            tx,
            timelineId,
            marcherId,
            path: exact.path,
        });
        exactPathCount++;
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

    return { timelineIds, routeCount, exactPathCount, trailCount };
}
