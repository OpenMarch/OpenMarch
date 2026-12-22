import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const BLANK_DB = path.resolve(
    __dirname,
    "../../electron/database/migrations/_blank.dots",
);

/**
 * Direct SQLite + config.json reader for real-model eval checkers.
 * Checkers grade the persisted show state rather than the model's transcript.
 */

export interface FieldMetrics {
    readonly centerX: number;
    readonly frontY: number;
    readonly pixelsPerStep: number;
}

export interface StepPoint {
    readonly x: number;
    readonly y: number;
    readonly xSteps: number;
    readonly ySteps: number;
}

export interface PageState {
    readonly id: number;
    readonly order: number;
    readonly startBeatId: number;
    readonly startBeatPos: number;
    readonly counts: number;
    /** Spec beat position where this page ends (1 for Home/page 0). */
    readonly endBeatPos: number;
}

export interface BeatState {
    readonly id: number;
    readonly position: number;
    readonly duration: number;
}

export interface MarcherState {
    readonly id: number;
    readonly section: string;
    readonly drillPrefix: string;
    readonly drillOrder: number;
    readonly drillNumber: string;
    readonly homeX: number;
    readonly homeY: number;
}

export interface CueState {
    readonly id: number;
    readonly type: string;
    readonly value: string;
    readonly settings: Record<string, unknown>;
    readonly beatId: number;
    readonly beatPosition: number;
    readonly length: number | null;
    readonly transition: number | null;
    readonly marcherIds: readonly number[];
}

export interface RoutePointState {
    readonly xSteps: number;
    readonly ySteps: number;
    readonly tension: number;
}

export interface RouteState {
    readonly routeId: number;
    readonly marcherIds: readonly number[];
    readonly startBeat: number;
    readonly endBeat: number;
    readonly points: readonly RoutePointState[];
}

export interface HeldMarkState {
    readonly marcherId: number;
    readonly startBeat: number;
    readonly endBeat: number;
    readonly style: string | null;
}

export interface ShapeRecipeState {
    readonly id: number;
    readonly kind: string;
    readonly timelineId: number | null;
    readonly marcherIds: readonly number[];
}

export interface ShowState {
    readonly field: FieldMetrics;
    readonly beats: readonly BeatState[];
    readonly pages: readonly PageState[];
    readonly marchers: readonly MarcherState[];
    readonly cues: readonly CueState[];
    readonly routes: readonly RouteState[];
    readonly heldMarks: readonly HeldMarkState[];
    readonly shapeRecipes: readonly ShapeRecipeState[];
    readonly appSettings: Readonly<Record<string, unknown>>;
    positionsAtPage(pageOrder: number): Map<number, StepPoint>;
}

const PIXELS_PER_INCH = 0.5;

function toStepPoint(field: FieldMetrics, x: number, y: number): StepPoint {
    return {
        x,
        y,
        xSteps: (x - field.centerX) / field.pixelsPerStep,
        ySteps: (field.frontY - y) / field.pixelsPerStep,
    };
}

function readAppSettings(userDataDir?: string): Record<string, unknown> {
    if (!userDataDir) return {};
    const configPath = path.join(userDataDir, "config.json");
    if (!fs.existsSync(configPath)) return {};
    try {
        const raw = JSON.parse(fs.readFileSync(configPath, "utf8")) as unknown;
        return raw && typeof raw === "object" && !Array.isArray(raw)
            ? (raw as Record<string, unknown>)
            : {};
    } catch {
        return {};
    }
}

function readFieldMetrics(db: DatabaseSync): FieldMetrics {
    const fpRow = db
        .prepare("SELECT json_data FROM field_properties WHERE id = 1")
        .get() as { json_data: string } | undefined;
    if (!fpRow) {
        throw new Error("field_properties row id=1 missing");
    }
    const fp = JSON.parse(fpRow.json_data) as {
        centerFrontPoint: { xPixels: number; yPixels: number };
        stepSizeInches: number;
    };
    return {
        centerX: fp.centerFrontPoint.xPixels,
        frontY: fp.centerFrontPoint.yPixels,
        pixelsPerStep: fp.stepSizeInches * PIXELS_PER_INCH,
    };
}

function readPages(db: DatabaseSync): PageState[] {
    const utilityRow = db
        .prepare("SELECT last_page_counts FROM utility WHERE id = 0")
        .get() as { last_page_counts: number } | undefined;
    const lastPageCounts = utilityRow?.last_page_counts ?? 8;

    const rawPages = db
        .prepare(
            `SELECT p.id, p.start_beat AS startBeatId, b.position AS startBeatPos
             FROM pages p
             JOIN beats b ON b.id = p.start_beat
             ORDER BY b.position ASC`,
        )
        .all() as unknown as {
        id: number;
        startBeatId: number;
        startBeatPos: number;
    }[];

    return rawPages.map((p, index) => {
        if (index === 0) {
            return {
                id: p.id,
                order: 0,
                startBeatId: p.startBeatId,
                startBeatPos: p.startBeatPos,
                counts: 0,
                endBeatPos: 1,
            };
        }
        const next = rawPages[index + 1];
        const counts = next
            ? next.startBeatPos - p.startBeatPos
            : lastPageCounts;
        return {
            id: p.id,
            order: index,
            startBeatId: p.startBeatId,
            startBeatPos: p.startBeatPos,
            counts,
            endBeatPos: p.startBeatPos + counts,
        };
    });
}

function readCues(db: DatabaseSync): CueState[] {
    const rawCues = db
        .prepare(
            `SELECT c.id, c.type, c.value, c.settings_json AS settingsJson,
                    c.beat_id AS beatId, b.position AS beatPosition,
                    c.length, c.transition
             FROM cues c
             JOIN beats b ON b.id = c.beat_id
             ORDER BY b.position ASC, c.id ASC`,
        )
        .all() as unknown as {
        id: number;
        type: string;
        value: string;
        settingsJson: string;
        beatId: number;
        beatPosition: number;
        length: number | null;
        transition: number | null;
    }[];

    const cueMembers = db
        .prepare(
            "SELECT cue_id AS cueId, marcher_id AS marcherId FROM cue_marchers ORDER BY marcher_id ASC",
        )
        .all() as unknown as { cueId: number; marcherId: number }[];

    const membersByCue = new Map<number, number[]>();
    for (const row of cueMembers) {
        const list = membersByCue.get(row.cueId) ?? [];
        list.push(row.marcherId);
        membersByCue.set(row.cueId, list);
    }

    return rawCues.map((c) => ({
        id: c.id,
        type: c.type,
        value: c.value,
        settings: JSON.parse(c.settingsJson) as Record<string, unknown>,
        beatId: c.beatId,
        beatPosition: c.beatPosition,
        length: c.length,
        transition: c.transition,
        marcherIds: membersByCue.get(c.id) ?? [],
    }));
}

function readRoutes(db: DatabaseSync, field: FieldMetrics): RouteState[] {
    const routeRows = db
        .prepare(
            `SELECT r.id AS routeId, r.geometry AS geometry,
                    l.transition_id AS transitionId,
                    a.marcher_id AS marcherId,
                    t.start_beat AS startBeat,
                    t.end_beat AS endBeat
             FROM timeline_routes r
             JOIN timeline_lanes l ON l.route_id = r.id
             JOIN timeline_transitions t ON t.id = l.transition_id
             JOIN timeline_assignments a
               ON a.transition_id = l.transition_id
              AND a.slot_index = l.slot_index
             ORDER BY r.id ASC, a.marcher_id ASC`,
        )
        .all() as unknown as {
        routeId: number;
        geometry: string;
        transitionId: number;
        marcherId: number;
        startBeat: number;
        endBeat: number;
    }[];

    const routesById = new Map<
        number,
        {
            marcherIds: Set<number>;
            startBeat: number;
            endBeat: number;
            points: RoutePointState[];
        }
    >();
    for (const row of routeRows) {
        let entry = routesById.get(row.routeId);
        if (!entry) {
            const geom = JSON.parse(row.geometry) as {
                points?: { at: [number, number]; tension?: number }[];
            };
            const points = (geom.points ?? []).map((pt) => {
                const converted = toStepPoint(field, pt.at[0], pt.at[1]);
                return {
                    xSteps: converted.xSteps,
                    ySteps: converted.ySteps,
                    tension: pt.tension ?? 0,
                };
            });
            entry = {
                marcherIds: new Set<number>(),
                startBeat: row.startBeat,
                endBeat: row.endBeat,
                points,
            };
            routesById.set(row.routeId, entry);
        }
        entry.marcherIds.add(row.marcherId);
    }
    return [...routesById.entries()].map(([routeId, data]) => ({
        routeId,
        marcherIds: [...data.marcherIds].sort((a, b) => a - b),
        startBeat: data.startBeat,
        endBeat: data.endBeat,
        points: data.points,
    }));
}

function readShapeRecipes(db: DatabaseSync): ShapeRecipeState[] {
    const recipeRows = db
        .prepare(
            `SELECT id, kind, timeline_id AS timelineId
             FROM timeline_shape_recipes
             ORDER BY id ASC`,
        )
        .all() as unknown as {
        id: number;
        kind: string;
        timelineId: number | null;
    }[];
    const recipeMemberRows = db
        .prepare(
            `SELECT recipe_id AS recipeId, marcher_id AS marcherId
             FROM timeline_shape_recipe_marchers
             ORDER BY marcher_id ASC`,
        )
        .all() as unknown as { recipeId: number; marcherId: number }[];
    const membersByRecipe = new Map<number, number[]>();
    for (const row of recipeMemberRows) {
        const list = membersByRecipe.get(row.recipeId) ?? [];
        list.push(row.marcherId);
        membersByRecipe.set(row.recipeId, list);
    }
    return recipeRows.map((r) => ({
        id: r.id,
        kind: r.kind,
        timelineId: r.timelineId,
        marcherIds: membersByRecipe.get(r.id) ?? [],
    }));
}

function buildPositionsLookup(
    db: DatabaseSync,
    field: FieldMetrics,
    pages: readonly PageState[],
    marchers: readonly MarcherState[],
): (pageOrder: number) => Map<number, StepPoint> {
    const assignments = db
        .prepare(
            `SELECT a.marcher_id AS marcherId,
                    a.start_beat AS startBeat,
                    a.end_beat AS endBeat,
                    d.x AS x,
                    d.y AS y
             FROM timeline_assignments a
             JOIN timeline_slot_destinations d
               ON d.transition_id = a.transition_id
              AND d.slot_index = a.slot_index
             ORDER BY a.end_beat ASC, a.start_beat ASC`,
        )
        .all() as unknown as {
        marcherId: number;
        startBeat: number;
        endBeat: number;
        x: number;
        y: number;
    }[];

    const assignmentsByMarcher = new Map<number, typeof assignments>();
    for (const row of assignments) {
        const list = assignmentsByMarcher.get(row.marcherId) ?? [];
        list.push(row);
        assignmentsByMarcher.set(row.marcherId, list);
    }

    return (pageOrder: number): Map<number, StepPoint> => {
        const result = new Map<number, StepPoint>();
        const page = pages[pageOrder];
        if (!page) return result;
        for (const m of marchers) {
            if (pageOrder === 0) {
                result.set(m.id, toStepPoint(field, m.homeX, m.homeY));
                continue;
            }
            const endBeat = page.endBeatPos;
            const list = assignmentsByMarcher.get(m.id) ?? [];
            let posX = m.homeX;
            let posY = m.homeY;
            for (const a of list) {
                if (a.endBeat <= endBeat) {
                    posX = a.x;
                    posY = a.y;
                }
            }
            result.set(m.id, toStepPoint(field, posX, posY));
        }
        return result;
    };
}

export function readShowState(
    databasePath: string,
    userDataDir?: string,
): ShowState {
    const db = new DatabaseSync(databasePath, { readOnly: true });
    try {
        const field = readFieldMetrics(db);
        const beats = db
            .prepare(
                "SELECT id, position, duration FROM beats ORDER BY position ASC",
            )
            .all() as unknown as BeatState[];
        const pages = readPages(db);
        const marchers = (
            db
                .prepare(
                    `SELECT id, section, drill_prefix AS drillPrefix, drill_order AS drillOrder,
                            home_x AS homeX, home_y AS homeY
                     FROM marchers
                     WHERE type = 'marcher'
                     ORDER BY id ASC`,
                )
                .all() as unknown as Omit<MarcherState, "drillNumber">[]
        ).map((m) => ({
            ...m,
            drillNumber: `${m.drillPrefix}${m.drillOrder}`,
        }));

        return {
            field,
            beats,
            pages,
            marchers,
            cues: readCues(db),
            routes: readRoutes(db, field),
            heldMarks: db
                .prepare(
                    `SELECT marcher_id AS marcherId, start_beat AS startBeat,
                            end_beat AS endBeat, style
                     FROM timeline_held_marks
                     ORDER BY marcher_id ASC, start_beat ASC`,
                )
                .all() as unknown as HeldMarkState[],
            shapeRecipes: readShapeRecipes(db),
            appSettings: readAppSettings(userDataDir),
            positionsAtPage: buildPositionsLookup(db, field, pages, marchers),
        };
    } finally {
        db.close();
    }
}

/** Electron window/session bookkeeping keys that OpenMarch writes on launch/close. */
const IGNORED_APP_SETTING_KEYS = new Set([
    "databasePath",
    "rendererStorageMovedTo",
    "view3dWindowState",
    "editorWindowState",
    "recentFiles",
    "lastOpenedFile",
    "windowBounds",
]);

export interface AllowedPositionChange {
    readonly pageOrder: number;
    readonly marcherIds: readonly number[];
}

export interface AllowedChanges {
    /** Marchers allowed to move on specific page orders (0 = Home, 1 = Page 1, ...). */
    readonly positions?: readonly AllowedPositionChange[];
    /** Allow new pages appended after the baseline's last page (existing pages must stay unchanged). */
    readonly allowAppendedPages?: boolean;
    /** Allow new beats appended past the baseline's last beat (keeping default beat duration). */
    readonly allowAppendedBeats?: boolean;
    /** Allow beat duration changes within `[minPosition, maxPosition]` (inclusive). */
    readonly allowedBeatDurationRange?: {
        readonly minPosition: number;
        readonly maxPosition?: number;
    };
    /** Predicate returning true if a newly added cue is permitted by the task. */
    readonly allowAddedCue?: (cue: CueState, actual: ShowState) => boolean;
    /** Predicate returning true if removing a baseline cue is permitted by the task. */
    readonly allowRemovedCue?: (cue: CueState, actual: ShowState) => boolean;
    /** Predicate returning true if a newly added route is permitted by the task. */
    readonly allowAddedRoute?: (
        route: RouteState,
        actual: ShowState,
    ) => boolean;
    /** Predicate returning true if a newly added held mark is permitted by the task. */
    readonly allowAddedHeldMark?: (
        mark: HeldMarkState,
        actual: ShowState,
    ) => boolean;
    /** Predicate returning true if a newly added shape recipe is permitted by the task. */
    readonly allowAddedShapeRecipe?: (
        recipe: ShapeRecipeState,
        actual: ShowState,
    ) => boolean;
    /** App setting keys allowed to change in `config.json`. */
    readonly allowedSettings?: readonly string[];
}

function stableJson(value: unknown): string {
    if (Array.isArray(value)) {
        return `[${value.map(stableJson).join(",")}]`;
    }
    if (value && typeof value === "object") {
        const entries = Object.entries(value as Record<string, unknown>).sort(
            ([a], [b]) => a.localeCompare(b),
        );
        return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(",")}}`;
    }
    return JSON.stringify(value);
}

function formatCue(cue: CueState): string {
    return `${cue.type}:${cue.value}@b${cue.beatPosition}[${cue.marcherIds.join(",")}]`;
}

function cueSignature(cue: CueState): string {
    return stableJson({
        type: cue.type,
        value: cue.value,
        beatPosition: cue.beatPosition,
        length: cue.length,
        transition: cue.transition,
        marcherIds: [...cue.marcherIds].sort((a, b) => a - b),
        settings: cue.settings,
    });
}

function routeSignature(route: RouteState): string {
    return stableJson({
        startBeat: route.startBeat,
        endBeat: route.endBeat,
        marcherIds: [...route.marcherIds].sort((a, b) => a - b),
        points: route.points.map((pt) => ({
            x: Number(pt.xSteps.toFixed(3)),
            y: Number(pt.ySteps.toFixed(3)),
            t: Number(pt.tension.toFixed(3)),
        })),
    });
}

function heldMarkSignature(mark: HeldMarkState): string {
    return `${mark.marcherId}:${mark.startBeat}:${mark.endBeat}:${mark.style ?? ""}`;
}

function shapeRecipeSignature(recipe: ShapeRecipeState): string {
    return `${recipe.kind}:[${[...recipe.marcherIds].sort((a, b) => a - b).join(",")}]`;
}

function diffCollection<T>(
    baselineItems: readonly T[],
    actualItems: readonly T[],
    signature: (item: T) => string,
): { removed: T[]; added: T[] } {
    const actualBuckets = new Map<string, T[]>();
    for (const item of actualItems) {
        const key = signature(item);
        const list = actualBuckets.get(key) ?? [];
        list.push(item);
        actualBuckets.set(key, list);
    }
    const removed: T[] = [];
    for (const item of baselineItems) {
        const key = signature(item);
        const bucket = actualBuckets.get(key);
        if (bucket && bucket.length > 0) {
            bucket.shift();
        } else {
            removed.push(item);
        }
    }
    const added: T[] = [];
    for (const bucket of actualBuckets.values()) {
        added.push(...bucket);
    }
    return { removed, added };
}

function diffMarchers(baseline: ShowState, actual: ShowState): string[] {
    const diffs: string[] = [];
    const baseById = new Map(baseline.marchers.map((m) => [m.id, m]));
    const actById = new Map(actual.marchers.map((m) => [m.id, m]));
    for (const [id, base] of baseById) {
        const act = actById.get(id);
        if (!act) {
            diffs.push(
                `Marcher deleted: ${base.drillNumber} (${base.section}, id=${id})`,
            );
            continue;
        }
        if (
            act.section !== base.section ||
            act.drillNumber !== base.drillNumber
        ) {
            diffs.push(
                `Marcher metadata changed (id=${id}): ${base.drillNumber}/${base.section} -> ${act.drillNumber}/${act.section}`,
            );
        }
    }
    for (const [id, act] of actById) {
        if (!baseById.has(id)) {
            diffs.push(
                `Marcher added: ${act.drillNumber} (${act.section}, id=${id})`,
            );
        }
    }
    return diffs;
}

function diffPages(
    baseline: ShowState,
    actual: ShowState,
    allow: AllowedChanges,
): string[] {
    const diffs: string[] = [];
    for (let i = 0; i < baseline.pages.length; i += 1) {
        const base = baseline.pages[i]!;
        const act = actual.pages[i];
        if (!act) {
            diffs.push(`Page ${i} removed`);
            continue;
        }
        if (
            act.startBeatPos !== base.startBeatPos ||
            act.counts !== base.counts
        ) {
            diffs.push(
                `Page ${i} changed: startBeat ${base.startBeatPos}->${act.startBeatPos}, counts ${base.counts}->${act.counts}`,
            );
        }
    }
    if (
        actual.pages.length > baseline.pages.length &&
        !allow.allowAppendedPages
    ) {
        diffs.push(
            `Unexpected pages added: baseline had ${baseline.pages.length}, actual has ${actual.pages.length}`,
        );
    }
    return diffs;
}

function diffBeats(
    baseline: ShowState,
    actual: ShowState,
    allow: AllowedChanges,
): string[] {
    const diffs: string[] = [];
    const baseByPos = new Map(baseline.beats.map((b) => [b.position, b]));
    const actByPos = new Map(actual.beats.map((b) => [b.position, b]));
    const maxBasePos = baseline.beats.reduce(
        (max, b) => Math.max(max, b.position),
        0,
    );
    const defaultDuration =
        baseline.beats[baseline.beats.length - 1]?.duration ?? 0.5;
    const durRange = allow.allowedBeatDurationRange;
    const isDurationChangeAllowed = (pos: number): boolean =>
        Boolean(
            durRange &&
            pos >= durRange.minPosition &&
            pos <= (durRange.maxPosition ?? Infinity),
        );

    for (const [pos, base] of baseByPos) {
        const act = actByPos.get(pos);
        if (!act) {
            diffs.push(`Beat ${pos} removed`);
            continue;
        }
        if (
            Math.abs(act.duration - base.duration) > 0.001 &&
            !isDurationChangeAllowed(pos)
        ) {
            diffs.push(
                `Beat ${pos} duration changed: ${base.duration.toFixed(4)}s -> ${act.duration.toFixed(4)}s`,
            );
        }
    }
    for (const [pos, act] of actByPos) {
        if (baseByPos.has(pos)) continue;
        if (!allow.allowAppendedBeats || pos <= maxBasePos) {
            diffs.push(`Unexpected beat added at position ${pos}`);
        } else if (
            Math.abs(act.duration - defaultDuration) > 0.001 &&
            !isDurationChangeAllowed(pos)
        ) {
            diffs.push(
                `Appended beat ${pos} has unexpected duration ${act.duration.toFixed(4)}s (expected ${defaultDuration.toFixed(4)}s)`,
            );
        }
    }
    return diffs;
}

function diffPositions(
    baseline: ShowState,
    actual: ShowState,
    allow: AllowedChanges,
): string[] {
    const diffs: string[] = [];
    const allowedSet = new Set<string>();
    for (const entry of allow.positions ?? []) {
        for (const id of entry.marcherIds) {
            allowedSet.add(`${entry.pageOrder}:${id}`);
        }
    }

    const totalPages = Math.min(
        actual.pages.length,
        allow.allowAppendedPages ? actual.pages.length : baseline.pages.length,
    );
    const lastBaselineOrder = baseline.pages.length - 1;

    for (let pageOrder = 0; pageOrder < totalPages; pageOrder += 1) {
        const basePos = baseline.positionsAtPage(
            Math.min(pageOrder, lastBaselineOrder),
        );
        const actPos = actual.positionsAtPage(pageOrder);
        for (const m of baseline.marchers) {
            const b = basePos.get(m.id);
            const a = actPos.get(m.id);
            if (!b || !a) continue;
            if (
                Math.abs(a.xSteps - b.xSteps) > 0.1 ||
                Math.abs(a.ySteps - b.ySteps) > 0.1
            ) {
                if (!allowedSet.has(`${pageOrder}:${m.id}`)) {
                    diffs.push(
                        `Position changed on page ${pageOrder} for ${m.drillNumber} (${m.section}): (${b.xSteps.toFixed(1)}, ${b.ySteps.toFixed(1)}) -> (${a.xSteps.toFixed(1)}, ${a.ySteps.toFixed(1)})`,
                    );
                }
            }
        }
    }
    return diffs;
}

function diffCuesRoutesHoldsRecipes(
    baseline: ShowState,
    actual: ShowState,
    allow: AllowedChanges,
): string[] {
    const diffs: string[] = [];

    const cueDiff = diffCollection(baseline.cues, actual.cues, cueSignature);
    for (const cue of cueDiff.removed) {
        if (!allow.allowRemovedCue?.(cue, actual)) {
            diffs.push(`Cue removed: ${formatCue(cue)}`);
        }
    }
    for (const cue of cueDiff.added) {
        if (!allow.allowAddedCue?.(cue, actual)) {
            diffs.push(`Cue added: ${formatCue(cue)}`);
        }
    }

    const routeDiff = diffCollection(
        baseline.routes,
        actual.routes,
        routeSignature,
    );
    for (const route of routeDiff.removed) {
        diffs.push(
            `Route removed: marchers=[${route.marcherIds.join(",")}] beats ${route.startBeat}..${route.endBeat}`,
        );
    }
    for (const route of routeDiff.added) {
        if (!allow.allowAddedRoute?.(route, actual)) {
            diffs.push(
                `Route added: marchers=[${route.marcherIds.join(",")}] beats ${route.startBeat}..${route.endBeat}`,
            );
        }
    }

    const holdDiff = diffCollection(
        baseline.heldMarks,
        actual.heldMarks,
        heldMarkSignature,
    );
    for (const mark of holdDiff.removed) {
        diffs.push(
            `Held mark removed: marcher=${mark.marcherId} beats ${mark.startBeat}..${mark.endBeat}`,
        );
    }
    for (const mark of holdDiff.added) {
        if (!allow.allowAddedHeldMark?.(mark, actual)) {
            diffs.push(
                `Held mark added: marcher=${mark.marcherId} beats ${mark.startBeat}..${mark.endBeat}`,
            );
        }
    }

    const recipeDiff = diffCollection(
        baseline.shapeRecipes,
        actual.shapeRecipes,
        shapeRecipeSignature,
    );
    for (const recipe of recipeDiff.removed) {
        diffs.push(
            `Shape recipe removed: ${recipe.kind} [${recipe.marcherIds.join(",")}]`,
        );
    }
    for (const recipe of recipeDiff.added) {
        if (!allow.allowAddedShapeRecipe?.(recipe, actual)) {
            diffs.push(
                `Shape recipe added: ${recipe.kind} [${recipe.marcherIds.join(",")}]`,
            );
        }
    }

    return diffs;
}

function diffSettings(
    baseline: ShowState,
    actual: ShowState,
    allow: AllowedChanges,
): string[] {
    if (
        Object.keys(baseline.appSettings).length === 0 &&
        Object.keys(actual.appSettings).length === 0
    ) {
        return [];
    }
    const diffs: string[] = [];
    const allowedKeys = new Set(allow.allowedSettings ?? []);
    const allKeys = new Set([
        ...Object.keys(baseline.appSettings),
        ...Object.keys(actual.appSettings),
    ]);
    for (const key of [...allKeys].sort()) {
        if (IGNORED_APP_SETTING_KEYS.has(key) || allowedKeys.has(key)) {
            continue;
        }
        const baseVal = baseline.appSettings[key];
        const actVal = actual.appSettings[key];
        if (stableJson(baseVal) !== stableJson(actVal)) {
            diffs.push(
                `Setting "${key}" changed: ${JSON.stringify(baseVal)} -> ${JSON.stringify(actVal)}`,
            );
        }
    }
    return diffs;
}

/**
 * Compares `actual` against `baseline` and returns human-readable descriptions
 * of every change outside what `allow` permits. An empty array means the edit
 * stayed strictly within the task's allowed scope.
 */
export function diffShowState(
    baseline: ShowState,
    actual: ShowState,
    allow: AllowedChanges = {},
): string[] {
    return [
        ...diffMarchers(baseline, actual),
        ...diffPages(baseline, actual, allow),
        ...diffBeats(baseline, actual, allow),
        ...diffPositions(baseline, actual, allow),
        ...diffCuesRoutesHoldsRecipes(baseline, actual, allow),
        ...diffSettings(baseline, actual, allow),
    ];
}

const baselineCache = new Map<string, ShowState>();

/**
 * Materializes and caches the starting `ShowState` for a `(seedSql, initialSettings)`
 * pair so checkers can diff against the exact starting show even when invoked
 * standalone in unit tests without a pre-captured `baseline`.
 */
export function readBaselineShowState(
    seedSql: readonly string[],
    initialSettings?: Readonly<Record<string, unknown>>,
): ShowState {
    const cacheKey = `${seedSql.join("\n;\n")}::${stableJson(initialSettings ?? {})}`;
    const cached = baselineCache.get(cacheKey);
    if (cached) return cached;

    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "om-eval-base-"));
    try {
        const databasePath = path.join(dir, "show.dots");
        fs.copyFileSync(BLANK_DB, databasePath);
        if (seedSql.length > 0) {
            const db = new DatabaseSync(databasePath);
            try {
                db.exec("PRAGMA foreign_keys = ON");
                for (const stmt of seedSql) db.exec(stmt);
            } finally {
                db.close();
            }
        }
        if (initialSettings) {
            fs.writeFileSync(
                path.join(dir, "config.json"),
                JSON.stringify(initialSettings),
                "utf8",
            );
        }
        const state = readShowState(
            databasePath,
            initialSettings ? dir : undefined,
        );
        baselineCache.set(cacheKey, state);
        return state;
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}
