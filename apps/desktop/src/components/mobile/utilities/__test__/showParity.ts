/**
 * Plays an exported `.om` show the way every reader is told to (`showStateAt` from
 * `@openmarch/schema`) and compares it with what the app itself shows at the same beat, worked
 * out with the app's own functions, not the export's: the resolver's positions, `facingAt` and
 * `visibleAt` on the editor's compile, `itemGeometryWithTurn` for props, and the field's
 * Outline and model drawing (`outlineShape` + `placeOutline`, `placePitPlan`). For the export's
 * tests and the corpus run.
 */
import {
    facingAt,
    TICKS_PER_BEAT,
    visibleAt,
    type GeometryChange,
} from "@openmarch/core";
import {
    createShowStateReader,
    type OpenMarchShowData,
} from "@openmarch/schema";
import type { DbConnection } from "@/test/base";
import { getCues } from "@/db-functions/cues";
import { getItemGeometry, getItems } from "@/db-functions/items";
import { getShowAssets } from "@/db-functions/showAssets";
import { followsTravel, headingsFor } from "@/cues/travelPaths";
import { compileShowCues } from "@/cues/showCues";
import { cueClockAtBeat } from "@/cues/fieldFacing";
import { itemOutlineChanges } from "@/items/itemOutlineTimeline";
import {
    itemGeometryWithTurn,
    propTurns,
    facingOfRotation,
} from "@/items/propTurns";
import {
    outlineShape,
    placeOutline,
    PIXELS_PER_METER,
    type Pt,
} from "@/items/itemOutlines";
import {
    loadPitPlans,
    pitPlanOf,
    placePitPlan,
} from "@/view3d/core/pit/pitPlan";
import { libraryModels, modelScale } from "@/showAssets/libraryModels";
import { performersOnly } from "@/global/classes/Marcher";
import { readShowTiming } from "@/timeline/showTiming";
import { pageEndBeat } from "@/timeline/pageEndBeat";
import { acquireExportResolver } from "@/timeline/timelineExport";
import { schema } from "@/global/database/db";
import { asc } from "drizzle-orm";
import { toSteps, type StepAxes } from "../exact-paths-export";

/** The worst gap of each kind, and where it was */
export interface ParityReport {
    ticks: number;
    performerPosition: Worst;
    performerFacing: Worst;
    performerVisible: Worst;
    propCenter: Worst;
    propFacing: Worst;
    propSize: Worst;
    propFootprint: Worst;
    propVisible: Worst;
}

interface Worst {
    /** Steps, degrees, or mismatches for visible */
    value: number;
    at: string;
}

const none = (): Worst => ({ value: 0, at: "" });

const note = (w: Worst, value: number, at: () => string) => {
    if (value > w.value) {
        w.value = value;
        w.at = at();
    }
};

/**
 * Compares `show` (as exported and read back) with the open show at `ticks` (default: every
 * `step` ticks from 0 to the last page's end, plus every page start).
 */
export async function compareWithApp({
    db,
    show,
    axes,
    step = 40,
}: {
    db: DbConnection;
    show: OpenMarchShowData;
    axes: StepAxes;
    step?: number;
}): Promise<ParityReport> {
    const resolver = await acquireExportResolver(db);
    const { pages } = await readShowTiming(db);
    const endTick = Math.max(...pages.map(pageEndBeat)) * TICKS_PER_BEAT;
    const beatRows = await db
        .select({
            id: schema.beats.id,
            position: schema.beats.position,
            duration: schema.beats.duration,
        })
        .from(schema.beats)
        .orderBy(asc(schema.beats.position))
        .all();
    const marchers = performersOnly(await db.query.marchers.findMany());
    const cues = await getCues({ db });
    const items = await getItems({ db });
    const geometry = await getItemGeometry({ db });
    const library = libraryModels(await getShowAssets({ db }));
    await loadPitPlans();
    const propIds = new Set(
        items.filter((i) => i.kind === "prop").map((i) => i.marcher_id),
    );
    const travel = followsTravel(cues)
        ? headingsFor(resolver, beatRows)
        : undefined;
    const { compiled, countOfBeat } = compileShowCues(
        marchers,
        beatRows,
        cues,
        [],
        propIds,
        travel,
    );
    const changes = itemOutlineChanges({
        items,
        geometry,
        beatIndexes: new Map(beatRows.map((b, i) => [b.id, i])),
    });
    const turns = propTurns(beatRows, cues, [...propIds], travel);
    const clock = (beat: number) => cueClockAtBeat(beatRows, countOfBeat, beat);
    // Every performer faces as the desktop has them, a bass drum's side 2 included
    const facingOf = (id: number, beat: number) =>
        facingAt(compiled, id, clock(beat));

    const ids = resolver.marcherIds();
    const index = new Map(ids.map((id, i) => [id, i]));
    const buffer = new Float64Array(2 * ids.length);
    const reader = createShowStateReader(show);

    const ticks = new Set<number>();
    for (let t = 0; t <= endTick; t += step) ticks.add(t);
    for (const p of show.pages) ticks.add(p.startBeatIndex * TICKS_PER_BEAT);
    ticks.add(endTick);

    const report: ParityReport = {
        ticks: ticks.size,
        performerPosition: none(),
        performerFacing: none(),
        performerVisible: none(),
        propCenter: none(),
        propFacing: none(),
        propSize: none(),
        propFootprint: none(),
        propVisible: none(),
    };
    const itemById = new Map(items.map((i) => [String(i.marcher_id), i]));
    const steps = (meters: number) =>
        (meters * PIXELS_PER_METER) / axes.pixelsPerStep;

    for (const tick of [...ticks].sort((a, b) => a - b)) {
        const beat = tick / TICKS_PER_BEAT;
        const where = (what: string) => () => `${what} at beat ${beat}`;
        resolver.positionsAt(beat, buffer);
        const state = reader.stateAt(tick);
        for (const p of state.performers) {
            const i = index.get(p.id)!;
            const [x, y] = toSteps(axes, buffer[2 * i]!, buffer[2 * i + 1]!);
            note(
                report.performerPosition,
                Math.hypot(p.xSteps - x, p.ySteps - y),
                where(`performer ${p.id}`),
            );
            note(
                report.performerFacing,
                Math.abs(p.facingDegrees - facingOf(p.id, beat)),
                where(`performer ${p.id}`),
            );
            note(
                report.performerVisible,
                p.visible === visibleAt(compiled, p.id, clock(beat)) ? 0 : 1,
                where(`performer ${p.id}`),
            );
        }
        for (const prop of state.props) {
            const item = itemById.get(prop.id)!;
            const id = item.marcher_id;
            const i = index.get(id)!;
            const centerPx: Pt = { x: buffer[2 * i]!, y: buffer[2 * i + 1]! };
            const [cx, cy] = toSteps(axes, centerPx.x, centerPx.y);
            const at = where(`prop ${prop.id}`);
            note(
                report.propCenter,
                Math.hypot(prop.xSteps - cx, prop.ySteps - cy),
                at,
            );
            const list = (changes.get(id) ?? []) as GeometryChange[];
            const g = itemGeometryWithTurn(list, beat, turns.get(id))!;
            note(
                report.propFacing,
                Math.abs(prop.facingDegrees - facingOfRotation(g.rotation)),
                at,
            );
            const shownApp = propIds.has(id)
                ? visibleAt(compiled, id, clock(beat))
                : true;
            note(report.propVisible, prop.visible === shownApp ? 0 : 1, at);

            // The footprint as the field draws it, in steps
            const imported = item.model ? library.get(item.model) : undefined;
            const plan = imported
                ? imported.sidecar.plan
                : item.model
                  ? pitPlanOf(item.model)
                  : null;
            let rings: Pt[][];
            if (plan && plan.outline.length > 0) {
                const scale = imported
                    ? modelScale(g, imported.sidecar.sizeM)
                    : 1;
                rings = placePitPlan(
                    plan,
                    centerPx,
                    g.rotation,
                    PIXELS_PER_METER * scale,
                ).outlines.map((r) => [...r]);
            } else {
                note(
                    report.propSize,
                    Math.max(
                        Math.abs(prop.widthSteps - steps(g.width)),
                        Math.abs(prop.depthSteps - steps(g.depth)),
                    ),
                    at,
                );
                const shape = outlineShape(
                    g.outlineType,
                    g.customOutline,
                    g.width * PIXELS_PER_METER,
                    g.depth * PIXELS_PER_METER,
                );
                rings = [placeOutline(shape, centerPx, g.rotation)];
            }
            let gap = rings.length === prop.rings.length ? 0 : Infinity;
            rings.forEach((ring, r) => {
                const out = prop.rings[r];
                if (!out || out.points.length !== ring.length) {
                    gap = Infinity;
                    return;
                }
                ring.forEach((p, k) => {
                    const [x, y] = toSteps(axes, p.x, p.y);
                    const [ox, oy] = out.points[k]!;
                    gap = Math.max(gap, Math.hypot(ox - x, oy - y));
                });
            });
            note(report.propFootprint, gap, at);
        }
    }
    return report;
}
