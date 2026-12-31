/**
 * Adds a third-party drill after an existing show's last page, as one undo step.
 *
 * - The drill's first set becomes a new page after the show's last one: everyone in the drill
 *   moves from where the show leaves them to the drill's first spots over `leadInCounts` counts.
 *   Every later set follows, as in a new show.
 * - Marchers are matched by drill number, and props by name. A performer the show doesn't have
 *   is created, standing on the drill's first spot from the start; a marcher the drill doesn't
 *   have holds. Each of these is a notice. A prop the show doesn't have is created the same way.
 * - The new counts are inserted straight after the show's last page; counts already stored past
 *   it move later, with nothing on them.
 * - A drill that opens on the number the show ends on, with a letter or without (45A or 45 after
 *   45), opens on a lettered page here, so the numbers after it stay the drill's own
 *   ({@link letteredOpening}).
 * - The drill's cues come too. Its performers' state at the first set (facing, equipment) is cued
 *   on the lead-in's first count, since the show may leave them otherwise.
 *
 * Refused, before anything is written, when a move runs past the show's last page (new counts
 * would cut it) or when a drill number the drill uses names two marchers in the show.
 */
import type { CastPicks } from "./castMapping";
import { asc, eq, sql } from "drizzle-orm";
import {
    createResolver,
    generatePageNames,
    getLastPageNumber,
    type FieldProperties,
    type Resolver,
} from "@openmarch/core";
import {
    backSidelineUnits,
    frontSidelineUnits,
    type DrillGrid,
    type DrillShow,
} from "@openmarch/drill-interop";
import { schema } from "@/global/database/db";
import { createBeatsInTransaction } from "@/db-functions/beat";
import { PROP_DRILL_PREFIX } from "@/db-functions/items";
import {
    createPagesInTransaction,
    updateLastPageCounts,
} from "@/db-functions/page";
import { getFieldPropertiesInTransaction } from "@/db-functions/fieldEdits";
import {
    pageNumberingInTransaction,
    readPageGrid,
    withTimelinePageRipple,
} from "@/db-functions/timelineRipple";
import { showEndBeat } from "@/db-functions/timelinePageGrid";
import { fileVersionInTransaction } from "@/db-functions/timelineLanes";
import type { DbConnection, DbTransaction } from "@/db-functions/types";
import { transactionWithHistory } from "@/db-functions/history";
import { isPodiumModel } from "@/view3d/core/pit/pitModels";
import { propKindOf } from "./drillPropShapes";
import { readTimelineTables } from "@/timeline/timelineRows";
import {
    makePropPictureModels,
    type PropPictureModelDeps,
} from "./drillPropPictures";
import { pageNumberingOf } from "./importDrill";
import {
    SOURCE_STEP_INCHES,
    pictureNotices,
    planDrillImport,
    withPropModels,
    sizeInferredNotices,
    propTurnNotices,
    shapeNotMadeNotices,
    onPodium,
    plannedPodiums,
    standInNotices,
    type DrillImportNotice,
    type DrillImportField,
    type DrillImportPlan,
    type PlannedPage,
    type XY,
} from "./planDrillImport";
import {
    writeCastInTransaction,
    writeCuesInTransaction,
    newerVersionNotices,
    writeItemTurnsInTransaction,
    writeMovesInTransaction,
    type DrillImportResult,
} from "./writeDrillImport";

export interface DrillAppendOptions {
    /** Counts to walk from the show's last page to the drill's first set */
    leadInCounts: number;
    /**
     * Prop id -> the model its picture was made into (`drillPropPictures.ts`), for the props
     * the drill adds; a prop matched to the show's own keeps its model
     */
    propModels?: ReadonlyMap<string, string>;
    /** The props in `propModels` whose picture couldn't be put on their model */
    withoutPicture?: ReadonlySet<string>;
    /** The sections and starting equipment picked for the drill's labels */
    castPicks?: CastPicks;
}

export interface DrillAppendPlan {
    /** The drill's pages where they land in the show: its first set first */
    plan: DrillImportPlan;
    /** Source performer or prop id -> the show's marcher with that drill number, or prop by name */
    matched: Map<string, number>;
    notices: DrillImportNotice[];
    /** Why the drill can't be added; nothing is written while there are any */
    refusals: string[];
    /** The name of the new page the drill's first set lands on */
    firstPage: string;
    /**
     * Drill numbers of the performers who stand on the drill's own field but off the show's in
     * any of its sets, as when a football field drill is added to a show on an indoor floor
     */
    offField: string[];
}

/**
 * Which of the drill's opening pages become lettered ones after a show whose last page's number is
 * `lastNumber`, so the drill's next number is the show's next number too. A drill that opens on
 * that same number repeats it, whether its first set has a letter (45A after 45) or not (45 after
 * 45), so its first page is lettered. When the opening page is one the reader added, the first set
 * of the file's own comes after it: if that is the one that repeats the number, both are lettered.
 * The letter is the next free one, so it is a later one than the file's where the show already has
 * the file's.
 */
function letteredOpening(
    show: DrillShow,
    lastNumber: number,
): { firstPage: boolean; ownFirstSet: boolean } {
    const { pageNumberOffset } = pageNumberingOf(show);
    const [first, second] = show.sets;
    const ownFirstSet =
        first?.added === true &&
        second !== undefined &&
        !second.isSubset &&
        pageNumberOffset + 1 === lastNumber;
    return {
        firstPage: ownFirstSet || pageNumberOffset === lastNumber,
        ownFirstSet,
    };
}

const drillNumber = (prefix: string, order: number) => `${prefix}${order}`;

/** Plans adding `drillShow` after the last page of the show in `tx`. Reads only. */
export async function planDrillAppendInTransaction(
    tx: DbConnection | DbTransaction,
    drillShow: DrillShow,
    { leadInCounts, propModels, withoutPicture, castPicks }: DrillAppendOptions,
): Promise<DrillAppendPlan> {
    if (!Number.isInteger(leadInCounts) || leadInCounts < 1)
        throw new Error("The drill needs at least one count to walk in");
    const t = tx as DbTransaction;
    const field = await getFieldPropertiesInTransaction({ tx: t });
    const grid = await readPageGrid(t);
    const pageRows = await t
        .select({ id: schema.pages.id, isSubset: schema.pages.is_subset })
        .from(schema.pages)
        .all();
    const subsetOf = new Map(pageRows.map((p) => [p.id, !!p.isSubset]));
    const end = showEndBeat(grid);
    const pagesBefore = grid.pages.map((p) => subsetOf.get(p.id) ?? false);
    const numbering = await pageNumberingInTransaction(t);
    const nextPageName = (isSubset: boolean) =>
        generatePageNames(
            [...pagesBefore, isSubset],
            numbering.pageNumberOffset,
            numbering.firstPageLetter,
        )[pagesBefore.length] ?? "";
    const { firstPage: firstPageIsSubset, ownFirstSet } = letteredOpening(
        drillShow,
        getLastPageNumber(pagesBefore, numbering.pageNumberOffset),
    );
    const show: DrillShow = ownFirstSet
        ? {
              ...drillShow,
              sets: drillShow.sets.map((set, i) =>
                  i === 1 ? { ...set, isSubset: true } : set,
              ),
          }
        : drillShow;
    const pageName = nextPageName(firstPageIsSubset);
    const lastProp = await t
        .select({
            max: sql<number>`coalesce(max(${schema.marchers.drill_order}), 0)`,
        })
        .from(schema.marchers)
        .where(eq(schema.marchers.drill_prefix, PROP_DRILL_PREFIX))
        .get();
    const firstPropNumber = (lastProp?.max ?? 0) + 1;
    const planWith = (
        choices: Pick<
            DrillImportField,
            "castPicks" | "castPicksFor" | "blockPodiums"
        >,
    ) =>
        planDrillImport(show, {
            centerFront: [
                field.centerFrontPoint.xPixels,
                field.centerFrontPoint.yPixels,
            ],
            pixelsPerStep: field.pixelsPerStep,
            stepSizeInches: field.stepSizeInches,
            pageNumberOffset: numbering.pageNumberOffset,
            firstPageLetter: numbering.firstPageLetter,
            pagesBefore,
            firstPageIsSubset,
            firstPropNumber,
            ...choices,
        });
    const resolver = createResolver((await readTimelineTables(t)).snapshot);
    const match = (drill: DrillImportPlan) =>
        matchByDrillNumber(t, drill, pageName, {
            podiums: new Set(
                show.props
                    .filter((p) => propKindOf(p)?.podium)
                    .map((p) => p.id),
            ),
            standsAt: (marcherId, at) => {
                const [x, y] = resolver.positionAt(marcherId, end);
                return (
                    Math.hypot(x - at[0], y - at[1]) <=
                    LOCKED_SLACK_STEPS * field.pixelsPerStep
                );
            },
        });
    // The picks are for the performers the show doesn't have, so who it has is found first
    const pickedFor = async () => {
        const { matched } = await match(planWith({}));
        return new Set(
            show.performers.map((p) => p.id).filter((id) => !matched.has(id)),
        );
    };
    const picks =
        castPicks && Object.keys(castPicks).length > 0
            ? { castPicks, castPicksFor: await pickedFor() }
            : {};
    let planned = planWith(picks);
    if (planned.items.some((i) => i.kind === "equipment")) {
        const blockPodiums = podiumsInTheWay(
            planned,
            (await match(planned)).matched,
            resolver,
            {
                end,
                items: await itemMarchersOf(t),
                pixelsPerMeter:
                    field.pixelsPerStep / (field.stepSizeInches * 0.0254),
            },
        );
        if (blockPodiums.size > 0)
            planned = planWith({ ...picks, blockPodiums });
    }
    const drill = withPropModels(
        planned,
        show,
        propModels ?? new Map(),
        firstPropNumber,
        withoutPicture,
    );
    const plan = landAfter(drill, {
        end,
        leadInCounts,
        firstPageIsSubset,
    });

    const matching = await match(drill);
    const { matched, refusals } = matching;
    const podiums = plannedPodiums(drill);
    // A prop the show already has keeps its own size and look: only the props it adds count
    const adds = show.props.filter((p) => !matched.has(p.id));
    const notices = [
        ...matching.notices.filter(
            (n) =>
                n.kind !== "sizeInferred" &&
                n.kind !== "propsStandIn" &&
                n.kind !== "propTurnNotApplied" &&
                n.kind !== "shapeNotMade" &&
                !n.kind.startsWith("picture"),
        ),
        ...sizeInferredNotices(adds),
        ...standInNotices(adds, podiums),
        ...propTurnNotices(adds),
        // Made only once the drill is really added, so the dialog's plan can't say yet
        ...(propModels ? shapeNotMadeNotices(adds, propModels) : []),
        ...pictureNotices(
            show,
            firstPropNumber,
            podiums,
            new Set([
                ...matched.keys(),
                ...[...(propModels?.keys() ?? [])].filter(
                    (id) => !withoutPicture?.has(id),
                ),
            ]),
        ),
    ];
    if (await movesPastEnd(t, end)) {
        refusals.push(
            "A move runs past the show's last page; shorten it or add a page for it first",
        );
    }
    // The landed plan's pages start with the drill's first set, where the performers walk in to
    const offField = offFieldPerformers(plan, show.grid, field);
    return { plan, matched, notices, refusals, firstPage: pageName, offField };
}

/** Whether a move in the show runs past beat `end`, where the drill's new counts go */
async function movesPastEnd(t: DbTransaction, end: number): Promise<boolean> {
    const moves = await t
        .select({ endBeat: schema.timelines.end_beat })
        .from(schema.timelines)
        .all();
    return moves.some((m) => m.endBeat > end);
}

/** How far past an edge, in steps, a performer still counts as on the field. */
const OWN_EDGE_STEPS = 0.5;
const SHOW_EDGE_STEPS = 1;

/**
 * Drill numbers of the performers who, in any of the drill's sets, stand on the field the drill
 * was written on but off the show's. Someone off both, such as a front ensemble in front of the
 * sideline, is where the drill means them to be. A drill that doesn't say how big its field is
 * is held to the show's alone.
 */
export function offFieldPerformers(
    drill: Pick<DrillImportPlan, "marchers" | "pages">,
    grid: DrillGrid,
    field: Pick<
        FieldProperties,
        | "width"
        | "height"
        | "centerFrontPoint"
        | "pixelsPerStep"
        | "stepSizeInches"
    >,
): string[] {
    const { xPixels: centerX, yPixels: frontY } = field.centerFrontPoint;
    const pixels = (units: number, stepsPerUnit: number) =>
        ((units * stepsPerUnit * SOURCE_STEP_INCHES) / field.stepSizeInches) *
        field.pixelsPerStep;
    const { minX, maxX } = grid.border;
    const depth = frontSidelineUnits(grid) - backSidelineUnits(grid);
    const sizeKnown = maxX > minX && depth > 0;
    const within = (
        [x, y]: XY,
        [left, right, back, front]: readonly [number, number, number, number],
        steps: number,
    ) => {
        const slack = steps * field.pixelsPerStep;
        return (
            x >= left - slack &&
            x <= right + slack &&
            y >= back - slack &&
            y <= front + slack
        );
    };
    const own = [
        centerX + pixels(minX, grid.stepsPerUnitX),
        centerX + pixels(maxX, grid.stepsPerUnitX),
        frontY - pixels(depth, grid.stepsPerUnitY),
        frontY,
    ] as const;
    const shows = [0, field.width, 0, field.height] as const;
    return drill.marchers
        .filter((m) =>
            drill.pages.some((page) => {
                const spot = page.spots.get(m.key);
                return (
                    spot !== undefined &&
                    !within(spot, shows, SHOW_EDGE_STEPS) &&
                    (!sizeKnown || within(spot, own, OWN_EDGE_STEPS))
                );
            }),
        )
        .map((m) => drillNumber(m.drill_prefix, m.drill_order));
}

/** Where `key` is at the drill's start and at the end of each page; a page without it keeps it */
function spotsByPage(
    pages: readonly PlannedPage[],
    key: string,
    home: XY,
): XY[] {
    const spots = [home];
    for (const page of pages) spots.push(page.spots.get(key) ?? spots.at(-1)!);
    return spots;
}

/** A locked podium this near where the drill has it, in steps, is the drill's own */
const LOCKED_SLACK_STEPS = 0.1;
/** How closely the show's moves, and the walk in, are looked at for people in a podium's way */
const LOOKS_PER_COUNT = 2;
const LEAD_IN_LOOKS = 64;

/** The marchers that stand for the show's props and equipment, not for people */
async function itemMarchersOf(t: DbTransaction): Promise<Set<number>> {
    const rows = await t
        .select({ marcherId: schema.items.marcher_id })
        .from(schema.items)
        .all();
    return new Set(rows.map((r) => r.marcherId));
}

/**
 * The podiums the drill adds (prop ids) that would lift someone who isn't on them: a new podium
 * stands at its first spot from the start of the whole show, so the show's own marchers count too.
 * That is anyone but the performer the drill stands on it, who comes near in the show before the
 * drill, on the walk to the drill's first set, or by holding where the show leaves them. The
 * drill's own sets are checked as it is planned (`podiumModels`).
 */
function podiumsInTheWay(
    drill: DrillImportPlan,
    matched: ReadonlyMap<string, number>,
    resolver: Resolver,
    {
        end,
        items,
        pixelsPerMeter,
    }: { end: number; items: ReadonlySet<number>; pixelsPerMeter: number },
): Set<string> {
    const podiums = drill.items.filter(
        (i) => i.kind === "equipment" && !matched.has(i.key),
    );
    const blocked = new Set<string>();
    if (podiums.length === 0) return blocked;
    const people = resolver.marcherIds().filter((id) => !items.has(id));
    const inDrill = new Set(matched.values());
    const holding = people.filter((id) => !inDrill.has(id));
    const spotsOf = (key: string, home: XY) =>
        spotsByPage(drill.pages, key, home);
    // The one performer the drill stands on each podium may come near it before that too
    const owners = new Map(
        podiums.map((podium) => {
            const centers = spotsOf(podium.key, podium.home);
            const owner = drill.marchers.find((m) =>
                spotsOf(m.key, m.home).some((at, i) =>
                    onPodium(podium, centers[i]!, at, pixelsPerMeter),
                ),
            );
            return [podium.key, owner && matched.get(owner.key)] as const;
        }),
    );
    const look = (id: number, at: XY) => {
        for (const podium of podiums)
            if (
                owners.get(podium.key) !== id &&
                onPodium(podium, podium.home, at, pixelsPerMeter)
            )
                blocked.add(podium.key);
    };
    const placeOf = (id: number, beat: number): XY => {
        const [x, y] = resolver.positionAt(id, beat);
        return [x, y];
    };
    for (let i = 0; i <= end * LOOKS_PER_COUNT; i++)
        for (const id of people) look(id, placeOf(id, i / LOOKS_PER_COUNT));
    for (const m of drill.marchers) {
        const id = matched.get(m.key);
        if (id === undefined) continue;
        const from = placeOf(id, end);
        for (let k = 1; k < LEAD_IN_LOOKS; k++) {
            const t = k / LEAD_IN_LOOKS;
            look(id, [
                from[0] + (m.home[0] - from[0]) * t,
                from[1] + (m.home[1] - from[1]) * t,
            ]);
        }
    }
    // A podium the drill moves can come to someone who holds
    for (const podium of podiums)
        for (const center of spotsOf(podium.key, podium.home))
            for (const id of holding)
                if (onPodium(podium, center, placeOf(id, end), pixelsPerMeter))
                    blocked.add(podium.key);
    return blocked;
}

/**
 * The show's marcher for each of the drill's performers, by drill number, and notices for who's
 * new and who isn't in the drill. Props' own marchers aren't performers. `podiums` are the props
 * that are podiums in the drill, drawn as one or not; `standsAt` says whether an item is at a spot
 * where the show ends.
 */
async function matchByDrillNumber(
    t: DbTransaction,
    drill: DrillImportPlan,
    pageName: string,
    {
        podiums,
        standsAt,
    }: {
        podiums: ReadonlySet<string>;
        standsAt: (marcherId: number, at: XY) => boolean;
    },
): Promise<Pick<DrillAppendPlan, "matched" | "notices" | "refusals">> {
    const items = await t
        .select({
            marcherId: schema.items.marcher_id,
            kind: schema.items.kind,
            locked: schema.items.locked,
            model: schema.items.model,
        })
        .from(schema.items)
        .all();
    const itemMarchers = new Set(items.map((i) => i.marcherId));
    const everyone = await t.select().from(schema.marchers).all();
    const marchers = everyone.filter((m) => !itemMarchers.has(m.id));
    const byNumber = new Map<string, typeof marchers>();
    for (const m of marchers) {
        const k = drillNumber(m.drill_prefix, m.drill_order);
        byNumber.set(k, [...(byNumber.get(k) ?? []), m]);
    }
    const refusals: string[] = [];
    const matched = new Map<string, number>();
    const notices = [...drill.notices];
    for (const m of drill.marchers) {
        const k = drillNumber(m.drill_prefix, m.drill_order);
        const same = byNumber.get(k) ?? [];
        if (same.length > 1) {
            refusals.push(
                `Two marchers in this show are ${k}, so the drill's ${k} can't be matched`,
            );
        } else if (same.length === 1) {
            // A locked marcher is matched too and takes the drill's moves on the new pages: the
            // person asked for them, and leaving them out would leave holes in its forms
            matched.set(m.key, same[0]!.id);
        } else {
            notices.push({
                kind: "added",
                page: pageName,
                label: k,
                amount: 0,
            });
        }
    }
    // Props by name, where the name is the show's and the drill's only one of it, and podiums,
    // which an earlier drill's import adds as equipment. Only a podium is matched to a podium,
    // and to a locked one only when the drill leaves it where it stands
    const nameOf = new Map(everyone.map((m) => [m.id, m.name]));
    const propsNamed = new Map<
        string,
        { marcherId: number; podium: boolean; locked: boolean }[]
    >();
    for (const i of items) {
        const name = nameOf.get(i.marcherId);
        const podium = i.kind !== "prop" && isPodiumModel(i.model);
        const locked = !!i.locked;
        if (!name || !(podium || (i.kind === "prop" && !locked))) continue;
        propsNamed.set(name, [
            ...(propsNamed.get(name) ?? []),
            { marcherId: i.marcherId, podium, locked },
        ]);
    }
    const drillNames = drill.items.map((i) => i.name);
    for (const item of drill.items) {
        const [own, another] = propsNamed.get(item.name) ?? [];
        if (!own || another) continue;
        if (drillNames.filter((n) => n === item.name).length !== 1) continue;
        if (own.podium && !podiums.has(item.key)) continue;
        const spots = spotsByPage(drill.pages, item.key, item.home);
        if (own.locked && !spots.every((at) => standsAt(own.marcherId, at)))
            continue;
        matched.set(item.key, own.marcherId);
    }
    const inDrill = new Set(
        drill.marchers.map((m) => drillNumber(m.drill_prefix, m.drill_order)),
    );
    for (const m of marchers) {
        const k = drillNumber(m.drill_prefix, m.drill_order);
        if (!inDrill.has(k))
            notices.push({
                kind: "absent",
                page: pageName,
                label: k,
                amount: 0,
            });
    }

    return { matched, notices, refusals };
}

/** The drill's pages moved to start at `end`, after a new page for its first set. */
function landAfter(
    drill: DrillImportPlan,
    {
        end,
        leadInCounts,
        firstPageIsSubset,
    }: { end: number; leadInCounts: number; firstPageIsSubset: boolean },
): DrillImportPlan {
    const shift = end + leadInCounts - 1;
    const first: PlannedPage = {
        setIndex: 0,
        name: drill.firstPageName,
        startBeat: end,
        endBeat: end + leadInCounts,
        isSubset: firstPageIsSubset,
        notes: drill.firstPageNotes,
        spots: new Map<string, XY>([
            ...drill.marchers.map((m) => [m.key, m.home] as const),
            ...drill.items.map((m) => [m.key, m.home] as const),
        ]),
    };
    const later = <T extends { pageIndex: number }>(rows: T[]) =>
        rows.map((r) => ({ ...r, pageIndex: r.pageIndex + 1 }));
    return {
        ...drill,
        beatDurations: [
            ...Array<number>(leadInCounts).fill(drill.beatDurations[0] ?? 0.5),
            ...drill.beatDurations,
        ],
        pages: [
            first,
            ...drill.pages.map((p) => ({
                ...p,
                startBeat: p.startBeat + shift,
                endBeat: p.endBeat + shift,
            })),
        ],
        items: drill.items.map((i) => ({
            ...i,
            turns: i.turns.map(([page, turn]): [number, number] => [
                page + 1,
                turn,
            ]),
        })),
        routes: later(drill.routes),
        trails: later(drill.trails),
        exactPaths: later(drill.exactPaths),
        // The state at the first set from the lead-in's start, so performers turn as they walk in
        cues: drill.cues.map((c) => ({
            ...c,
            beat: c.beat === 0 ? end : c.beat + shift,
        })),
    };
}

/**
 * Adds `show` after the last page of the show in `tx`. Call it inside a `transactionWithHistory`.
 * Throws with every refusal, before writing anything, when the drill can't be added.
 */
export async function appendDrillInTransaction(
    tx: DbTransaction,
    show: DrillShow,
    options: DrillAppendOptions,
): Promise<DrillImportResult & DrillAppendPlan> {
    const append = await planDrillAppendInTransaction(tx, show, options);
    if (append.refusals.length > 0) throw new Error(append.refusals.join("\n"));
    const { plan, matched } = append;
    const end = plan.pages[0]!.startBeat;
    const versionBefore = await fileVersionInTransaction(tx);

    // Where everyone stands when the show's last page ends
    const resolver = createResolver((await readTimelineTables(tx)).snapshot);
    const start = new Map<string, XY>();
    for (const [key, id] of matched) {
        const at = resolver.positionAt(id, end);
        start.set(key, [at[0], at[1]]);
    }

    await withTimelinePageRipple(tx, async () => {
        const beats = await tx
            .select({ position: schema.beats.position })
            .from(schema.beats)
            .orderBy(asc(schema.beats.position), asc(schema.beats.id))
            .all();
        await createBeatsInTransaction({
            tx,
            newBeats: plan.beatDurations.map((duration) => ({
                duration,
                include_in_measure: true,
            })),
            startingPosition: beats[end - 1]!.position,
        });
        const ordered = await tx
            .select({ id: schema.beats.id })
            .from(schema.beats)
            .orderBy(asc(schema.beats.position), asc(schema.beats.id))
            .all();
        await createPagesInTransaction({
            tx,
            newPages: plan.pages.map((p) => ({
                start_beat: ordered[p.startBeat]!.id,
                is_subset: p.isSubset,
                notes: p.notes,
            })),
        });
        await updateLastPageCounts({ tx, lastPageCounts: plan.lastPageCounts });
    });

    // New performers stand on the drill's first spots from the start, so they don't move into it
    const marcherIds = new Map(matched);
    const fresh = plan.marchers.filter((m) => !matched.has(m.key));
    const freshItems = plan.items.filter((i) => !matched.has(i.key));
    await writeCastInTransaction(tx, fresh, freshItems, marcherIds);
    // Only the new props turn: the show's own keep their Outline. Section colors stay the show's
    await writeItemTurnsInTransaction(tx, freshItems, plan.pages, marcherIds);
    for (const m of [...fresh, ...freshItems]) start.set(m.key, m.home);
    const moves = await writeMovesInTransaction(tx, plan, start, marcherIds);
    const cueCount = await writeCuesInTransaction(tx, plan.cues, marcherIds);
    return {
        ...append,
        marcherIds,
        ...moves,
        cueCount,
        notices: [
            ...append.notices,
            ...newerVersionNotices(versionBefore, moves.exactPathCount),
        ],
    };
}

/**
 * Adds `show` after the last page of the show in `db` as one undo step, the props it adds wearing
 * their pictures. It is planned first, reading only, and refused with every refusal before
 * anything is stored; the pictures are then made into models and stored (outside undo history)
 * for the props the drill adds, never for one matched to the show's own, and the drill is added.
 * Models stored before a failure in the adding itself stay in the show, unused.
 */
export async function addDrillToShow(
    db: DbConnection,
    show: DrillShow,
    {
        leadInCounts,
        pictureDeps,
        castPicks,
    }: {
        leadInCounts: number;
        pictureDeps?: PropPictureModelDeps;
        castPicks?: CastPicks;
    },
): Promise<DrillImportResult & DrillAppendPlan> {
    const planned = await planDrillAppendInTransaction(db, show, {
        leadInCounts,
        castPicks,
    });
    if (planned.refusals.length > 0)
        throw new Error(planned.refusals.join("\n"));
    const { models, withoutPicture } = await makePropPictureModels(show, {
        skip: new Set(planned.matched.keys()),
        podiums: plannedPodiums(planned.plan),
        deps: pictureDeps,
    });
    return transactionWithHistory(db, "importDrill", (tx) =>
        appendDrillInTransaction(tx, show, {
            leadInCounts,
            propModels: models,
            withoutPicture,
            castPicks,
        }),
    );
}
