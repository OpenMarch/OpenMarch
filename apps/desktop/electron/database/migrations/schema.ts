import {
    sqliteTable,
    integer,
    text,
    real,
    index,
    blob,
    check,
    unique,
    customType,
    sqliteView,
    primaryKey,
} from "drizzle-orm/sqlite-core";
import { sql } from "drizzle-orm";

/*************** COMMON COLUMNS ***************/

export const timestamps = {
    created_at: text()
        .notNull()
        .default(sql`(CURRENT_TIMESTAMP)`),
    updated_at: text()
        .notNull()
        .default(sql`(CURRENT_TIMESTAMP)`)
        .$onUpdate(() => sql`(CURRENT_TIMESTAMP)`),
};

// APPEARANCE

/** Columns that define how a marcher looks */
export const appearance_columns = {
    fill_color: text(),
    outline_color: text(),
    shape_type: text(),
    visible: integer().default(1).notNull(),
    label_visible: integer().default(1).notNull(),
    equipment_name: text(),
    equipment_state: text(),
};

/*************** TABLES ***************/

// Drizzle defaults to using Buffer for "blob", which does not exist in the browser
// Uint8Array is available on both Node and the browser
const browserSafeBinaryBlob = customType<{
    data: Uint8Array;
    driverData: Uint8Array;
}>({
    dataType: () => "blob",
    fromDriver: (value) => new Uint8Array(value),
    toDriver: (value) => value,
});

export const history_undo = sqliteTable("history_undo", {
    sequence: integer().primaryKey(),
    history_group: integer().notNull(),
    sql: text().notNull(),
});

export const history_redo = sqliteTable("history_redo", {
    sequence: integer().primaryKey(),
    history_group: integer().notNull(),
    sql: text().notNull(),
});

export const history_stats = sqliteTable(
    "history_stats",
    {
        id: integer().primaryKey(),
        cur_undo_group: integer().notNull(),
        cur_redo_group: integer().notNull(),
        group_limit: integer().notNull(),
    },
    (_table) => [check("history_stats_id_check", sql`id = 1`)],
);

export const beats = sqliteTable(
    "beats",
    {
        id: integer().primaryKey(),
        /** Duration from this beat to the next in second. */
        duration: real().notNull(),
        /** The position of this beat in the show. Integer and unique */
        position: integer().notNull(),
        /** Whether this beat is included in a measure. 0 = false, 1 = true. */
        include_in_measure: integer().default(1).notNull(),
        /** Human readable notes. */
        notes: text(),
        /** Tempo mode: 1 when this beat is a hold (a fermata: one count, its own length) */
        tempo_hold: integer().default(0).notNull(),
        /** Tempo mode: 1 when a tempo change starts on this beat (the tempo lane's points) */
        tempo_change: integer().default(0).notNull(),
        ...timestamps,
    },
    (_table) => [
        check("beats_duration_check", sql`duration >= 0`),
        check("beats_position_check", sql`position >= 0`),
        check("beats_include_in_measure", sql`include_in_measure IN (0, 1)`),
    ],
);

export const measures = sqliteTable("measures", {
    id: integer().primaryKey(),
    start_beat: integer()
        .notNull()
        .references(() => beats.id),
    rehearsal_mark: text(),
    notes: text(),
    /** Tempo mode: the number this measure gets; the ones after count on from it */
    number_override: integer(),
    /** Tempo mode: the time signature written here, as "7/8"; null = the one before carries on (ADR 0007) */
    meter: text(),
    /** Tempo mode: how the time signature is counted, in eighths, as "2+2+3"; null = its usual counting */
    grouping: text(),
    created_at: text()
        .default(sql`(CURRENT_TIMESTAMP)`)
        .notNull(),
    updated_at: text()
        .default(sql`(CURRENT_TIMESTAMP)`)
        .notNull()
        .$onUpdate(() => sql`(CURRENT_TIMESTAMP)`),
});

export const pages = sqliteTable(
    "pages",
    {
        id: integer().primaryKey(),
        /** Indicates if this page is a subset of another page */
        is_subset: integer().default(0).notNull(),
        /** Optional notes or description for the page */
        notes: text(),
        ...timestamps,
        /** The ID of the beat this page starts on */
        start_beat: integer()
            .notNull()
            .references(() => beats.id),
    },
    (table) => [
        check("pages_is_subset_check", sql`is_subset IN (0, 1)`),
        unique().on(table.start_beat),
    ],
);

/** CHECKs that a coordinate column holds a number within the authored bound (I-N2, I-D2). */
const coordinateChecks = (tableName: string, column: string) => [
    check(
        `${tableName}_${column}_type_check`,
        sql.raw(`typeof(${column}) IN ('integer', 'real')`),
    ),
    check(`${tableName}_${column}_check`, sql.raw(`abs(${column}) <= 1e6`)),
];

export const marchers = sqliteTable(
    "marchers",
    {
        id: integer().primaryKey(),
        /** The name of the marcher. Optional */
        name: text(),
        /** The section the marcher is in. E.g. "Color Guard" */
        section: text().notNull(),
        /** The year of the marcher. First year, freshman, etc.. Optional */
        year: text(),
        /** Any notes about the marcher. Optional */
        notes: text(),
        /** The drill prefix of the marcher's drill number. E.g. "BD" if the drill number is "BD1" */
        drill_prefix: text().notNull(),
        /** The drill order of the marcher's drill number. E.g. 12 if the drill number is "T12" */
        drill_order: integer().notNull(),
        ...timestamps,
        /**
         * Where the marcher stands before its first timeline assignment (spec §5.1, C-5).
         * Migration 0017 adds these with `ALTER TABLE … ADD COLUMN`; see the note there.
         */
        home_x: real().notNull().default(0),
        home_y: real().notNull().default(0),
        /**
         * `marcher` for a performer, `item` for a prop or piece of equipment with an `items` row
         * (props-spec section 4). Every all-marchers loop filters on it. Migration 0024 adds it
         * with `ALTER TABLE … ADD COLUMN`; see the note there.
         */
        type: text().notNull().default("marcher"),
        /**
         * A performer kept from being selected or moved on the field until it's unlocked, as
         * `items.locked` is for a prop or equipment (whose lock is read from there, never here).
         * It keeps its moves either way. A front ensemble preset's players are created locked.
         */
        locked: integer({ mode: "boolean" }).notNull().default(false),
    },
    (table) => [
        unique().on(table.drill_prefix, table.drill_order),
        ...coordinateChecks("marchers", "home_x"),
        ...coordinateChecks("marchers", "home_y"),
        check("marchers_type_check", sql`type IN ('marcher', 'item')`),
    ],
);

export const field_properties = sqliteTable(
    "field_properties",
    {
        id: integer().primaryKey(),
        json_data: text().notNull(),
        image: browserSafeBinaryBlob(),
    },
    (_table) => [check("field_properties_id_check", sql`id = 1`)],
);

export const audio_files = sqliteTable("audio_files", {
    id: integer().primaryKey(),
    path: text().notNull(),
    nickname: text(),
    data: blob(),
    selected: integer().default(0).notNull(),
    ...timestamps,
});

export const section_appearances = sqliteTable("section_appearances", {
    id: integer().primaryKey(),
    section: text().notNull(),
    ...appearance_columns,
    ...timestamps,
});

export const tags = sqliteTable("tags", {
    id: integer().primaryKey(),
    name: text(),
    description: text(),
    icon: text(),
    color_hex: text(),
    ...timestamps,
});

/**
 * What a tag looks like on a page and onward.
 */
export const tag_appearances = sqliteTable(
    "tag_appearances",
    {
        id: integer().primaryKey(),
        tag_id: integer()
            .notNull()
            .references(() => tags.id, { onDelete: "cascade" }),
        start_page_id: integer()
            .notNull()
            // Every page delete moves these to the next page first (`moveTagAppearancesOffPagesInTransaction`);
            // the cascade only clears what that drops
            .references(() => pages.id, { onDelete: "cascade" }),
        priority: integer().default(0).notNull(),
        ...appearance_columns,
        ...timestamps,
    },
    (table) => [unique().on(table.tag_id, table.start_page_id)],
);

export const marcher_tags = sqliteTable(
    "marcher_tags",
    {
        id: integer().primaryKey(),
        marcher_id: integer()
            .notNull()
            .references(() => marchers.id, { onDelete: "cascade" }),
        tag_id: integer()
            .notNull()
            .references(() => tags.id, { onDelete: "cascade" }),
        ...timestamps,
    },
    (table) => [unique().on(table.marcher_id, table.tag_id)],
);

export const utility = sqliteTable(
    "utility",
    {
        id: integer().primaryKey(),
        last_page_counts: integer().notNull().default(8),
        default_beat_duration: real().notNull().default(0.5), // 120 bpm
        updated_at: text()
            .default(sql`(CURRENT_TIMESTAMP)`)
            .notNull()
            .$onUpdate(() => sql`(CURRENT_TIMESTAMP)`),
    },
    (_table) => [
        check("utility_last_page_counts_check", sql`last_page_counts > 0`),
        check("utility_id_check", sql`id = 0`),
        check(
            "utility_default_beat_duration_check",
            sql`default_beat_duration > 0`,
        ),
    ],
);

/**
 * Tempo mode: show settings that are part of the show's history, so tempo edits that
 * change them undo with the rest. One row (id 0).
 */
export const tempo_settings = sqliteTable(
    "tempo_settings",
    {
        id: integer().primaryKey(),
        /** Seconds the music is moved by (positive: later); null = the workspace setting's */
        audio_offset_seconds: real(),
    },
    (_table) => [check("tempo_settings_id_check", sql`id = 0`)],
);

export const workspace_settings = sqliteTable(
    "workspace_settings",
    {
        id: integer().primaryKey(),
        json_data: text().notNull(),
        ...timestamps,
    },
    (_table) => [check("workspace_settings_id_check", sql`id = 1`)],
);

/**
 * The show's 3D View venue (ADR 0010 D-5). A single row with `id = 1` whose
 * `json_data` is validated by `venueSettingsSchema` in
 * `src/view3d/core/venueSettings.ts`. No row means "use the default for the
 * field"; the row is created on the first change.
 */
export const view3d_venue = sqliteTable(
    "view3d_venue",
    {
        id: integer().primaryKey(),
        json_data: text().notNull(),
    },
    (_table) => [check("view3d_venue_id_check", sql`id = 1`)],
);

/**
 * Silk Artwork the show imported (fork #973, ADR 0010 amendment 2026-11-15):
 * a painted silk template, as the PNG's own bytes. Rows are referenced by
 * id: the venue settings' `silkArtwork` names the one the guard's flags
 * start the show with, and Silk cues can name others later. In the undo
 * history, so an import or a removal is one undo step.
 */
export const view3d_silk_artwork = sqliteTable("view3d_silk_artwork", {
    id: integer().primaryKey(),
    /** The imported file's name, shown beside the picture. */
    name: text().notNull(),
    /** The PNG file, as imported. */
    data: browserSafeBinaryBlob().notNull(),
    /** Its size in pixels. */
    width: integer().notNull(),
    height: integer().notNull(),
    ...timestamps,
});

/**
 * How the show's groups look in the 3D View, apart from its venue (ADR 0010
 * amendment 2026-12-22): each group's hair. A single row with `id = 1`, whose
 * `json_data` is read by `parseGroupLooksJson` in
 * `src/view3d/core/marchers/groupLooks.ts`; no row means nothing was picked.
 * In the undo history.
 */
export const view3d_looks = sqliteTable(
    "view3d_looks",
    {
        id: integer().primaryKey(),
        json_data: text().notNull(),
    },
    () => [
        check("view3d_looks_id_check", sql`id = 1`),
        check("view3d_looks_json_data_check", isJsonObject("json_data")),
    ],
);

/**
 * What the show picked by hand for a performer's own looks in the 3D View
 * (ADR 0010 amendment 2026-12-22): hair, skin tone, body, height. `json_data`
 * is read by `parsePersonJson` in `src/view3d/core/marchers/person.ts`. A
 * performer with no row, and anything a row leaves out, is automatic. In the
 * undo history.
 */
export const view3d_people = sqliteTable(
    "view3d_people",
    {
        marcher_id: integer()
            .primaryKey()
            .references(() => marchers.id, { onDelete: "cascade" }),
        json_data: text().notNull(),
    },
    () => [check("view3d_people_json_data_check", isJsonObject("json_data"))],
);

/* ======================== SHOW ASSETS ======================== */

/** A sha256 as 64 lowercase hex digits. */
const isSha256Hex = (column: string) =>
    sql.raw(`length(${column}) = 64 AND ${column} NOT GLOB '*[^0-9a-f]*'`);

/** A JSON object (not an array, string or number). */
const isJsonObject = (column: string) =>
    sql.raw(`json_valid(${column}) AND json_type(${column}) = 'object'`);

/**
 * The bytes of the show's assets (ADR 0010 amendment 2026-11-15, fork #997),
 * stored once by their sha256 however many assets name them. Not in the undo
 * history, and nothing removes a row automatically.
 */
export const show_asset_blobs = sqliteTable(
    "show_asset_blobs",
    {
        /** sha256 of `data`, lowercase hex */
        hash: text().primaryKey(),
        data: browserSafeBinaryBlob().notNull(),
    },
    (_table) => [
        check("show_asset_blobs_hash_check", isSha256Hex("hash")),
        check("show_asset_blobs_data_check", sql`typeof(data) = 'blob'`),
    ],
);

/**
 * The show's assets, one row per Version (ADR 0010 amendment 2026-11-15, fork
 * #997): imported prop models first, flags and artwork (fork #985) next. An
 * item names one as `library:<id>@<version_hash>` in `items.model`.
 *
 * - `version_hash` covers the parts and the sidecar (`src/showAssets/hash.ts`),
 *   never the name or credits, so a Version's bytes never change.
 * - `kind` has no CHECK: a build that doesn't know a kind keeps its rows and
 *   ignores them, and a new kind needs no table rebuild.
 * - Not in the undo history, and nothing removes a row automatically.
 */
export const show_assets = sqliteTable(
    "show_assets",
    {
        /** Stable for the asset's life, across its Versions: a UUID */
        id: text().notNull(),
        /** Names this Version's parts and sidecar; lowercase hex sha256 */
        version_hash: text().notNull(),
        /** What it is, such as `model`; read by the code that uses that kind */
        kind: text().notNull(),
        /** What people call it */
        name: text().notNull(),
        /** JSON object, part role (`model`, `distant`, `thumbnail`…) to `show_asset_blobs.hash` */
        parts: text().notNull(),
        /**
         * JSON object of what the kind's code reads without the bytes (for a model: real size,
         * facing, top-down outline, stand point, triangle count, import notes), stored as the
         * canonical text the Version hash covers
         */
        sidecar: text().notNull().default("{}"),
        /** JSON object: license, author, source. Outside the Version hash. */
        credits: text().notNull().default("{}"),
        created_at: text()
            .notNull()
            .default(sql`(CURRENT_TIMESTAMP)`),
    },
    (table) => [
        primaryKey({ columns: [table.id, table.version_hash] }),
        index("show_assets_version_hash_idx").on(table.version_hash),
        check("show_assets_id_check", sql`length(id) > 0`),
        check("show_assets_version_hash_check", isSha256Hex("version_hash")),
        check("show_assets_parts_check", isJsonObject("parts")),
        check("show_assets_sidecar_check", isJsonObject("sidecar")),
        check("show_assets_credits_check", isJsonObject("credits")),
    ],
);

/**
 * Performer figures (ADR 0019, fork #1319): each look the show uses, seen from straight above,
 * as the 2D field draws it. A cache the app bakes from the 3D View's models, kept in the file so
 * another device draws the figures at once.
 *
 * - One row per look: `fingerprint` hashes everything that shapes the figure (carried model and
 *   options, finish, hold, the bake's body and uniform, the app's model version).
 * - A row no look uses is ignored, and dropped when the figures are next written; one that can't
 *   be decoded is ignored and baked again. Nothing else depends on a row.
 * - Not in the undo history, and writing it isn't an edit (the working copy doesn't publish for
 *   it alone).
 */
export const performer_figures = sqliteTable(
    "performer_figures",
    {
        /** lowercase hex sha256 of the look */
        fingerprint: text().primaryKey(),
        /** The picture: WebP, straight above, front of the performer down */
        image: blob({ mode: "buffer" }).notNull(),
        /**
         * JSON object: the picture's size in pixels, pixels per meter, and the performer's spot in
         * it (`{ w, h, pxPerMeter, cx, cy }`)
         */
        layout: text().notNull(),
        created_at: text()
            .notNull()
            .default(sql`(CURRENT_TIMESTAMP)`),
    },
    () => [
        check(
            "performer_figures_fingerprint_check",
            isSha256Hex("fingerprint"),
        ),
        check("performer_figures_layout_check", isJsonObject("layout")),
    ],
);

/**
 * The show's 3D View cameras (ADR 0010 D-5, amended 2026-10-16). A single
 * row with `id = 1` whose `json_data` is validated by `showCamerasSchema` in
 * `src/view3d/core/cameraList.ts`: the show's own camera list for each venue
 * it changed, and the camera profile each one came from. No row means every
 * venue uses its default cameras. Not in the undo history: camera lists are
 * view setup, not drill.
 */
export const view3d_cameras = sqliteTable(
    "view3d_cameras",
    {
        id: integer().primaryKey(),
        json_data: text().notNull(),
    },
    (_table) => [check("view3d_cameras_id_check", sql`id = 1`)],
);

/* ========================= TIMELINES ========================= */
/*
 * The timeline motion model (docs/timeline/spec.md §5.1, ADR 0012). Column names follow the
 * spec; tables carry a `timeline_` prefix (C-4). Drizzle can't declare STRICT tables, so every
 * column the spec's I-N1 covers has a `typeof` CHECK instead (C-3). Invariant triggers, the
 * `timeline_commit_violations` view and the change-log triggers live in `triggers.ts`.
 *
 * Foreign keys from a timeline to its transitions, and from a transition to its assignments and
 * destinations, are ON DELETE RESTRICT (C-1): delete children explicitly first.
 */

/** Largest beat a timeline row may hold (2^31 - 1, spec I-N2). */
const TIMELINE_MAX_BEAT = 2147483647;

/** CHECK that an integer column holds an integer (spec I-N1, C-3). */
const integerTypeCheck = (tableName: string, column: string) =>
    check(
        `${tableName}_${column}_type_check`,
        sql.raw(`typeof(${column}) = 'integer'`),
    );

/** CHECKs on a `start_beat`/`end_beat` pair: integers, in range, positive length (I-N1, I-N2, I-A6). */
const beatRangeChecks = (tableName: string) => [
    integerTypeCheck(tableName, "start_beat"),
    integerTypeCheck(tableName, "end_beat"),
    check(
        `${tableName}_start_beat_check`,
        sql.raw(`start_beat BETWEEN 0 AND ${TIMELINE_MAX_BEAT}`),
    ),
    check(
        `${tableName}_end_beat_check`,
        sql.raw(`end_beat BETWEEN 0 AND ${TIMELINE_MAX_BEAT}`),
    ),
    check(`${tableName}_range_check`, sql`end_beat > start_beat`),
];

/** A track that groups transitions over a beat range (spec §5.1 `timelines`). */
export const timelines = sqliteTable(
    "timelines",
    {
        id: integer().primaryKey(),
        name: text(),
        start_beat: integer().notNull(),
        end_beat: integer().notNull(),
    },
    (_table) => [...beatRangeChecks("timelines")],
);

/** A formation that transitions move marchers into (spec §5.1 `shapes`, §5.2 geometry). */
export const timeline_shapes = sqliteTable(
    "timeline_shapes",
    {
        id: integer().primaryKey(),
        name: text(),
        /** line, freehand, circle, box or block */
        kind: text().notNull(),
        /** JSON geometry, by kind (spec §5.2) */
        geometry: text().notNull(),
    },
    (_table) => [
        check(
            "timeline_shapes_kind_check",
            sql`kind IN ('line', 'freehand', 'circle', 'box', 'block')`,
        ),
        check("timeline_shapes_geometry_check", sql`json_valid(geometry)`),
        // I-S1 (partial): a numeric circle radius in (0, 1e6] and start_angle in [0, 2π)
        check(
            "timeline_shapes_circle_check",
            sql`kind <> 'circle' OR (coalesce(json_type(geometry, '$.radius'), '') IN ('integer', 'real') AND json_extract(geometry, '$.radius') > 0 AND json_extract(geometry, '$.radius') <= 1e6 AND coalesce(json_type(geometry, '$.start_angle'), '') IN ('integer', 'real') AND json_extract(geometry, '$.start_angle') >= 0 AND json_extract(geometry, '$.start_angle') < 6.283185307179586)`,
        ),
    ],
);

/**
 * A drawn path (spec v0.9 §5.1 `routes`, ADR 0016, D-19): corner and smooth points in absolute
 * field coordinates, between the `from` and `to` it was drawn against. No owner column, like
 * shapes. Since v0.10 (ADR 0017, plan step 24) a slot walks it through a lane
 * (`timeline_lanes`); every route has a lane whose slot holds a marcher (I-R3′, at commit).
 */
export const timeline_routes = sqliteTable(
    "timeline_routes",
    {
        id: integer().primaryKey(),
        /**
         * JSON geometry `{v, from, to, points}` (spec §5.2, I-R1). For an exact path, no points
         * and the path's ends, so a build or reader that doesn't know exact paths sees a plain
         * own path
         */
        geometry: text().notNull(),
        /**
         * An exact path (ADR 0018 step 3, spec Appendix M): one marcher's walk as fixed shapes
         * plus timing keys, JSON `{v, from, shapes, keys}` in field units with y down, walked in
         * place of `geometry` through the route's own lane. NULL for a drawn path. Migration
         * 0029; a file is written as version 19 with its first one (`fileVersion.ts`).
         */
        exact_path: text(),
    },
    (_table) => [
        check("timeline_routes_geometry_check", sql`json_valid(geometry)`),
        check(
            "timeline_routes_exact_path_check",
            sql`exact_path IS NULL OR json_valid(exact_path)`,
        ),
    ],
);

/** Motion into a destination over a beat range (spec §5.1 `transitions`). */
export const timeline_transitions = sqliteTable(
    "timeline_transitions",
    {
        id: integer().primaryKey(),
        timeline_id: integer()
            .notNull()
            .references(() => timelines.id, { onDelete: "restrict" }),
        /** NULL: slots are placed individually in `timeline_slot_destinations` (D-16) */
        dest_shape_id: integer().references(() => timeline_shapes.id, {
            onDelete: "restrict",
        }),
        /**
         * direct, arc or follow_the_leader. `route` (v0.9) is retired since v0.10 (I-R2′): no
         * transition has it, and the CHECK keeps it only so the table isn't rebuilt
         */
        path_style: text().notNull().default("direct"),
        /** JSON path parameters, by path_style (spec §5.2) */
        path_params: text(),
        /**
         * A follow-the-leader transition's trail route (I-R2′, R-9′, pathways step 4), else NULL;
         * a slot walks a route through a lane instead
         */
        route_id: integer().references(() => timeline_routes.id, {
            onDelete: "restrict",
        }),
        /** inherit or slot */
        order_mode: text().notNull().default("inherit"),
        slot_count: integer().notNull(),
        start_beat: integer().notNull(),
        end_beat: integer().notNull(),
    },
    (table) => [
        integerTypeCheck("timeline_transitions", "timeline_id"),
        check(
            "timeline_transitions_dest_shape_id_type_check",
            sql`dest_shape_id IS NULL OR typeof(dest_shape_id) = 'integer'`,
        ),
        check(
            "timeline_transitions_path_style_check",
            sql`path_style IN ('direct', 'arc', 'follow_the_leader', 'route')`,
        ),
        check(
            "timeline_transitions_path_params_check",
            sql`path_params IS NULL OR json_valid(path_params)`,
        ),
        check(
            "timeline_transitions_order_mode_check",
            sql`order_mode IN ('inherit', 'slot')`,
        ),
        integerTypeCheck("timeline_transitions", "slot_count"),
        check(
            "timeline_transitions_slot_count_check",
            sql`slot_count BETWEEN 1 AND 10000`,
        ),
        ...beatRangeChecks("timeline_transitions"),
        // I-T5′ (pathways step 4): follow-the-leader follows a path, so it needs a destination
        // shape or a trail route (then the line through its slots' destinations, R-13′)
        check(
            "timeline_transitions_ftl_shape_check",
            sql`dest_shape_id IS NOT NULL OR route_id IS NOT NULL OR path_style <> 'follow_the_leader'`,
        ),
        // I-T2 (partial): an arc carries a numeric bulge with |bulge| <= 0.5 (minor arcs only)
        check(
            "timeline_transitions_arc_bulge_check",
            sql`path_style <> 'arc' OR (coalesce(json_type(path_params, '$.bulge'), '') IN ('integer', 'real') AND abs(json_extract(path_params, '$.bulge')) <= 0.5)`,
        ),
        check(
            "timeline_transitions_route_id_type_check",
            sql`route_id IS NULL OR typeof(route_id) = 'integer'`,
        ),
        // I-R2 (v0.9): a route transition walks a route, has no shape and exactly one slot.
        // Vacuous since v0.10 (no transition is `route`, I-R2′, checked at commit as E-R2); kept
        // so the table isn't rebuilt.
        check(
            "timeline_transitions_route_check",
            sql`path_style <> 'route' OR (route_id IS NOT NULL AND dest_shape_id IS NULL AND slot_count = 1)`,
        ),
        index("timeline_idx_tr_shape").on(table.dest_shape_id),
        index("timeline_idx_tr_route").on(table.route_id),
        index("timeline_idx_tr_timeline").on(table.timeline_id),
    ],
);

/**
 * A lane (spec v0.10 J.1, D-20, ADR 0017; plan step 24): slot `slot_index` of transition
 * `transition_id` walks route `route_id`. Whoever occupies the slot walks it, so drawing a path
 * never moves a marcher out of its move. `offset_x`/`offset_y` are the start offset `o_s` from the
 * route's `from`: a group path's lane; both NULL for an own lane (one marcher's own path, walked
 * alone, I-LN4). At most one lane per slot (I-LN3); the slot is one of the transition's (I-LN1,
 * triggers). `adjust` is this spot's own Adjust profile as JSON (spec J.2, plan step 3b).
 * `group_adjust_id` comes with step 26, as `ADD COLUMN`.
 */
export const timeline_lanes = sqliteTable(
    "timeline_lanes",
    {
        id: integer().primaryKey(),
        transition_id: integer()
            .notNull()
            .references(() => timeline_transitions.id, {
                onDelete: "restrict",
            }),
        slot_index: integer().notNull(),
        route_id: integer()
            .notNull()
            .references(() => timeline_routes.id, { onDelete: "restrict" }),
        offset_x: real(),
        offset_y: real(),
        adjust: text(),
    },
    (table) => [
        integerTypeCheck("timeline_lanes", "transition_id"),
        integerTypeCheck("timeline_lanes", "slot_index"),
        integerTypeCheck("timeline_lanes", "route_id"),
        check("timeline_lanes_slot_index_check", sql`slot_index >= 0`),
        check(
            "timeline_lanes_offset_x_check",
            sql`offset_x IS NULL OR (typeof(offset_x) IN ('integer', 'real') AND offset_x BETWEEN -2000000 AND 2000000)`,
        ),
        check(
            "timeline_lanes_offset_y_check",
            sql`offset_y IS NULL OR (typeof(offset_y) IN ('integer', 'real') AND offset_y BETWEEN -2000000 AND 2000000)`,
        ),
        check(
            "timeline_lanes_offset_check",
            sql`(offset_x IS NULL) = (offset_y IS NULL)`,
        ),
        check(
            "timeline_lanes_adjust_check",
            sql`adjust IS NULL OR json_valid(adjust)`,
        ),
        unique("timeline_lanes_transition_slot_unique").on(
            table.transition_id,
            table.slot_index,
        ),
        index("timeline_idx_lane_route").on(table.route_id),
    ],
);

/**
 * Where a route came from (spec v0.10 J.1, K6): app data beside the routes, never read by the
 * resolver and outside the change log. Pathways step 3c writes `detached_from` (AP-R9 Detach), so
 * Rejoin (AP-R10) knows the group path a copy came back from; the other kinds are for later steps
 * (paste, mirror, split). Both route columns cascade, so a build that doesn't know this table and
 * deletes a route leaves no link naming it; this build deletes the links itself first (AP-H3).
 */
export const timeline_route_sources = sqliteTable(
    "timeline_route_sources",
    {
        id: integer().primaryKey(),
        route_id: integer()
            .notNull()
            .references(() => timeline_routes.id, { onDelete: "cascade" }),
        kind: text().notNull(),
        source_route_id: integer().references(() => timeline_routes.id, {
            onDelete: "cascade",
        }),
        data: text(),
    },
    (table) => [
        integerTypeCheck("timeline_route_sources", "route_id"),
        check(
            "timeline_route_sources_source_route_id_type_check",
            sql`source_route_id IS NULL OR typeof(source_route_id) = 'integer'`,
        ),
        check(
            "timeline_route_sources_kind_check",
            sql`kind IN ('detached_from', 'recipe', 'mirror_of', 'pasted_from', 'split_from', 'continues')`,
        ),
        check(
            "timeline_route_sources_data_check",
            sql`data IS NULL OR json_valid(data)`,
        ),
        index("timeline_idx_route_sources_route").on(table.route_id),
        index("timeline_idx_route_sources_source").on(table.source_route_id),
    ],
);

/** A marcher filling one slot of a transition over a beat range, at a layer (spec §5.1 `assignments`). */
export const timeline_assignments = sqliteTable(
    "timeline_assignments",
    {
        id: integer().primaryKey(),
        marcher_id: integer()
            .notNull()
            .references(() => marchers.id, { onDelete: "cascade" }),
        transition_id: integer()
            .notNull()
            .references(() => timeline_transitions.id, {
                onDelete: "restrict",
            }),
        slot_index: integer().notNull(),
        start_beat: integer().notNull(),
        end_beat: integer().notNull(),
        layer: integer().notNull().default(0),
    },
    (table) => [
        integerTypeCheck("timeline_assignments", "marcher_id"),
        integerTypeCheck("timeline_assignments", "transition_id"),
        integerTypeCheck("timeline_assignments", "slot_index"),
        check("timeline_assignments_slot_index_check", sql`slot_index >= 0`),
        ...beatRangeChecks("timeline_assignments"),
        integerTypeCheck("timeline_assignments", "layer"),
        check(
            "timeline_assignments_layer_check",
            sql`layer BETWEEN -1000 AND 1000`,
        ),
        unique("timeline_assignments_transition_slot_unique").on(
            table.transition_id,
            table.slot_index,
        ),
        unique("timeline_assignments_transition_marcher_unique").on(
            table.transition_id,
            table.marcher_id,
        ),
        index("timeline_idx_asn_marcher").on(
            table.marcher_id,
            table.start_beat,
        ),
    ],
);

/**
 * An individually placed destination for one slot of a shapeless transition (spec §5.1
 * `slot_destinations`, D-16). Has a surrogate `id` so undo restores the same rowid (C-2).
 */
export const timeline_slot_destinations = sqliteTable(
    "timeline_slot_destinations",
    {
        id: integer().primaryKey(),
        transition_id: integer()
            .notNull()
            .references(() => timeline_transitions.id, {
                onDelete: "restrict",
            }),
        slot_index: integer().notNull(),
        x: real().notNull(),
        y: real().notNull(),
    },
    (table) => [
        integerTypeCheck("timeline_slot_destinations", "transition_id"),
        integerTypeCheck("timeline_slot_destinations", "slot_index"),
        check(
            "timeline_slot_destinations_slot_index_check",
            sql`slot_index >= 0`,
        ),
        ...coordinateChecks("timeline_slot_destinations", "x"),
        ...coordinateChecks("timeline_slot_destinations", "y"),
        unique("timeline_slot_destinations_transition_slot_unique").on(
            table.transition_id,
            table.slot_index,
        ),
    ],
);

/**
 * A **Held** hold (holds README decision 2; ADR 0012 amendment 2026-10-30): one marcher stands
 * still on purpose over `[start_beat, end_beat)`, where it has no move. Editing a count inside
 * it edits the move that arrives at `start_beat`, so the whole hold moves. App data, kept apart
 * from the motion tables: not in `timeline_change_log`, never read by the
 * resolver (the marcher holds there anyway, spec R-6). No move of the marcher overlaps a mark
 * (H-1) and one marcher's marks don't overlap (H-3), checked at commit
 * (`timeline_held_violations`). A rowid key, so undo restores the same row (C-2).
 */
export const timeline_held_marks = sqliteTable(
    "timeline_held_marks",
    {
        id: integer().primaryKey(),
        marcher_id: integer()
            .notNull()
            .references(() => marchers.id, { onDelete: "cascade" }),
        start_beat: integer().notNull(),
        end_beat: integer().notNull(),
        /**
         * What the marcher's feet do over the hold (ADR 0015 D-5): `stand`, `markTime` or
         * `highMarkTime`. `NULL` uses the show setting. Checked in code (`holdStyleOf`): a value
         * this build doesn't know reads as `NULL`.
         */
        style: text(),
    },
    (table) => [
        unique().on(table.marcher_id, table.start_beat),
        check(
            "timeline_held_marks_start_beat_check",
            sql`typeof(start_beat) = 'integer' AND start_beat >= 0`,
        ),
        check(
            "timeline_held_marks_end_beat_check",
            sql`typeof(end_beat) = 'integer' AND end_beat > start_beat`,
        ),
    ],
);

/**
 * A placed shape's **recipe** (ADR 0006): the Shape tool kind and parameters that laid out its
 * marchers at the end of a move (`timeline_id`), or their homes (`NULL`), so the shape can be
 * reopened and edited. The positions themselves are ordinary destinations; this row only
 * remembers how they were made. App data: not in `timeline_change_log`, never read by the
 * resolver. Deleted with its move.
 */
export const timeline_shape_recipes = sqliteTable(
    "timeline_shape_recipes",
    {
        id: integer().primaryKey(),
        timeline_id: integer().references(() => timelines.id, {
            onDelete: "cascade",
        }),
        /** The Shape tool kind's id: line, arc, circle, curve, block, ... */
        kind: text().notNull(),
        /** The kind's generator version when placed */
        kind_version: integer().notNull(),
        /** The kind's parameters, JSON, in field units */
        params: text().notNull(),
        /** Who goes where: keep, nearest or drill */
        order_mode: text().notNull(),
        reverse: integer({ mode: "boolean" }).notNull().default(false),
        created_at: text()
            .notNull()
            .default(sql`(CURRENT_TIMESTAMP)`),
    },
    (_table) => [
        check("timeline_shape_recipes_params_check", sql`json_valid(params)`),
    ],
);

/**
 * A marcher placed by a recipe: its spot in the recipe's slot order and where the recipe put it
 * when last placed (ADR 0006). Where the marcher stands now, less this point, is its override.
 * A surrogate id, so undo restores the same row (ADR 0012 C-2).
 */
export const timeline_shape_recipe_marchers = sqliteTable(
    "timeline_shape_recipe_marchers",
    {
        id: integer().primaryKey(),
        recipe_id: integer()
            .notNull()
            .references(() => timeline_shape_recipes.id, {
                onDelete: "cascade",
            }),
        marcher_id: integer()
            .notNull()
            .references(() => marchers.id, { onDelete: "cascade" }),
        slot: integer().notNull(),
        x: real().notNull(),
        y: real().notNull(),
    },
    (table) => [
        unique().on(table.recipe_id, table.marcher_id),
        index("timeline_shape_recipe_marchers_marcher").on(table.marcher_id),
    ],
);

/**
 * Bookkeeping, not data: one row per changed timeline row, written by triggers and drained by
 * the write wrapper inside each transaction (spec §10.2). Has no history triggers.
 */
export const timeline_change_log = sqliteTable("timeline_change_log", {
    seq: integer().primaryKey(),
    /** The spec's logical table name: marchers, shapes, transitions, assignments or slot_destinations */
    tbl: text().notNull(),
    row_id: integer().notNull(),
    /** JSON row image; NULL on insert */
    before: text(),
    /** JSON row image; NULL on delete */
    after: text(),
});

/* =========================== ITEMS =========================== */

export const ITEM_KINDS = ["prop", "equipment"] as const;
export const SURFACE_TYPES = ["floor", "platform", "obstacle"] as const;
export const OUTLINE_TYPES = [
    "rectangle",
    "circle",
    "arc",
    "polygon",
    "freehand",
] as const;
/** The Floor prop edge a roll-out reveals its Artwork from, in the item's own frame */
export const LEADING_EDGES = ["front", "back", "left", "right"] as const;

const sqlList = (values: readonly string[]) =>
    values.map((v) => `'${v}'`).join(", ");

/**
 * A prop or piece of equipment with its own identity in the show (ADR 0010 D-9, props-spec
 * section 4). Backed by a `marchers` row of type `item`, so its positions come from the timeline
 * resolver and its motion and undo are inherited.
 */
export const items = sqliteTable(
    "items",
    {
        id: integer().primaryKey(),
        marcher_id: integer()
            .notNull()
            .unique()
            .references(() => marchers.id, { onDelete: "cascade" }),
        /** prop or equipment */
        kind: text().$type<(typeof ITEM_KINDS)[number]>().notNull(),
        /** floor, platform or obstacle. Props only. */
        surface_type: text().$type<(typeof SURFACE_TYPES)[number]>(),
        /**
         * The prop's color, as `rgba(r, g, b, a)`, on the field and in the 3D View; null draws
         * it in the field theme's line color (2D) and neutral grey (3D).
         */
        color: text(),
        /**
         * A built-in 3D model the item is drawn as, such as `pit/marimba-5.0`: its path under
         * `apps/desktop/src/view3d/assets/pit/` without `.glb`. Null draws the item as a block.
         * An imported model is `library:<id>@<version hash>`, naming a row of `show_assets`
         * (`src/showAssets/ref.ts`; ADR 0010, amendments 2026-11-11 and 2026-11-15); an app that
         * doesn't know a value draws the block.
         */
        model: text(),
        /**
         * Kept from being selected or moved on the field until it's unlocked (props epic step 2,
         * fork #1239). It keeps its moves either way. Equipment is created locked.
         */
        locked: integer({ mode: "boolean" }).notNull().default(false),
        /**
         * Placed by a front ensemble preset. Re-applying a preset replaces only these items, so
         * hand-added ones stay. Renaming or moving the item keeps it; copies don't take it.
         */
        from_preset: integer({ mode: "boolean" }).notNull().default(false),
        ...timestamps,
    },
    (_table) => [
        check("items_kind_check", sql.raw(`kind IN (${sqlList(ITEM_KINDS)})`)),
        check(
            "items_surface_type_check",
            sql.raw(
                `(kind = 'prop' AND surface_type IS NOT NULL AND surface_type IN (${sqlList(SURFACE_TYPES)})) OR (kind = 'equipment' AND surface_type IS NULL)`,
            ),
        ),
    ],
);

/**
 * An item's Outline from a beat on (ADR 0010 D-10, props-spec section 5). Latest wins: the row
 * on beat B is fully in place on B's click and eases in from the click of B - L + 1, so a
 * transition of 1 is instant (ADR 0004's state counting). Independent of moves. Sizes are meters,
 * rotation degrees.
 */
export const item_geometry = sqliteTable(
    "item_geometry",
    {
        id: integer().primaryKey(),
        item_id: integer()
            .notNull()
            .references(() => items.id, { onDelete: "cascade" }),
        beat_id: integer()
            .notNull()
            .references(() => beats.id, { onDelete: "cascade" }),
        outline_type: text().$type<(typeof OUTLINE_TYPES)[number]>().notNull(),
        /** Footprint across, in meters */
        width: real().notNull(),
        /** Footprint front to back, in meters */
        depth: real().notNull(),
        /** Vertical size in meters; 0 for a flat Floor prop */
        height: real().notNull().default(0),
        /** Yaw on the field plane, in degrees */
        rotation: real().notNull().default(0),
        /** JSON points backing a polygon, freehand or arc Outline */
        custom_outline: text(),
        /** In counts, at least 1; 1 is instant */
        transition_length: integer().notNull().default(1),
        /** Floor props: reveal the Artwork from `leading_edge` instead of stretching it */
        rolls_out: integer().notNull().default(0),
        leading_edge: text().$type<(typeof LEADING_EDGES)[number]>(),
        ...timestamps,
    },
    (table) => [
        unique("item_geometry_item_beat_unique").on(
            table.item_id,
            table.beat_id,
        ),
        index("item_geometry_beat_id_idx").on(table.beat_id),
        check(
            "item_geometry_outline_type_check",
            sql.raw(`outline_type IN (${sqlList(OUTLINE_TYPES)})`),
        ),
        check(
            "item_geometry_size_check",
            sql`width > 0 AND depth > 0 AND height >= 0`,
        ),
        check(
            "item_geometry_transition_check",
            sql`typeof(transition_length) = 'integer' AND transition_length >= 1`,
        ),
        check(
            "item_geometry_custom_outline_check",
            sql`custom_outline IS NULL OR json_valid(custom_outline)`,
        ),
        check(
            "item_geometry_rolls_out_check",
            sql.raw(
                `(rolls_out = 0 AND leading_edge IS NULL) OR (rolls_out = 1 AND leading_edge IS NOT NULL AND leading_edge IN (${sqlList(LEADING_EDGES)}))`,
            ),
        ),
    ],
);

/* =========================== CUES =========================== */

/**
 * A performer cue (ADR 0015 D-9): one parameter of the performers in `cue_marchers`, set at a
 * beat. The cue's moment is the beat's click.
 *
 * `type` and `value` are checked in code, not by a CHECK constraint (`@openmarch/core`'s cue
 * library): a build that doesn't know a type keeps its cues and ignores them, so a new type
 * needs no migration.
 */
export const cues = sqliteTable(
    "cues",
    {
        id: integer().primaryKey(),
        /** The cue type: equipment, position, silk, look, facing, posture, or a later build's */
        type: text().notNull(),
        /**
         * The write paths carry a cue past a deleted beat first (`carryCuesPastDeletedBeats`);
         * the cascade is the backstop.
         */
        beat_id: integer()
            .notNull()
            .references(() => beats.id, { onDelete: "cascade" }),
        /** A value of the type: a built-in id (`builtin:...`) or one the show adds */
        value: text().notNull(),
        /** The value's settings, a JSON object */
        settings_json: text().notNull().default("{}"),
        /** `NULL` for a lasting cue; a momentary cue's length in counts, at least 1 */
        length: integer(),
        /** Counts the change takes, at least 1 (a snap); `NULL` for the value's default */
        transition: integer(),
        /** Display only: how the performers were picked, such as "Trumpets" */
        label: text(),
        notes: text(),
        ...timestamps,
    },
    (table) => [
        index("cues_beat_id_idx").on(table.beat_id),
        index("cues_type_beat_id_idx").on(table.type, table.beat_id),
        check("cues_settings_json_check", sql`json_valid(settings_json)`),
        check(
            "cues_length_check",
            sql`length IS NULL OR (typeof(length) = 'integer' AND length >= 1)`,
        ),
        check(
            "cues_transition_check",
            sql`transition IS NULL OR (typeof(transition) = 'integer' AND transition >= 1)`,
        ),
    ],
);

/**
 * The performers a cue applies to (ADR 0015 D-4): the ones selected when it was made. Every cue
 * has its performers here; the marcher deletion write path deletes a cue left with none.
 *
 * A surrogate `id`, unique on (cue, marcher): history replays by rowid, so undo has to restore
 * the same rowid (as `marcher_tags` does).
 */
export const cue_marchers = sqliteTable(
    "cue_marchers",
    {
        id: integer().primaryKey(),
        cue_id: integer()
            .notNull()
            .references(() => cues.id, { onDelete: "cascade" }),
        marcher_id: integer()
            .notNull()
            .references(() => marchers.id, { onDelete: "cascade" }),
    },
    (table) => [
        unique("cue_marchers_cue_marcher_unique").on(
            table.cue_id,
            table.marcher_id,
        ),
        index("cue_marchers_marcher_id_idx").on(table.marcher_id),
    ],
);

/* ========================== DIRECTOR ========================== */
/*
 * Camera sequences and their shots (ADR 0021, amended 2026-12-07). Both are in the undo history
 * (D-5) and written only by the editor's history transactions (D-6). A shot names one of the 3D
 * View's own cameras by its id in the venue's camera list (`view3d_cameras`, ADR 0010), which is
 * outside the undo history, so the name is not a foreign key: the app guards removing a camera
 * that shots use.
 */

/** A camera sequence (ADR 0021 D-2). One per show for now, made with its first cut, unnamed. */
export const cinema_sequences = sqliteTable("cinema_sequences", {
    id: integer().primaryKey(),
    name: text().notNull(),
    /** Order in the list of sequences */
    sort: real().notNull().default(0),
    notes: text(),
    ...timestamps,
});

/**
 * A shot on a camera sequence (ADR 0021 D-2, D-3): it starts on a beat and shows one of the
 * venue's 3D View cameras (`camera_id`), or carries its own rig in `shot_json` when that is null.
 * A cut on the camera lane is a shot with a camera, the `cut` transition and `shot_json` `{}`.
 */
export const cinema_shots = sqliteTable(
    "cinema_shots",
    {
        id: integer().primaryKey(),
        sequence_id: integer()
            .notNull()
            .references(() => cinema_sequences.id, { onDelete: "cascade" }),
        /**
         * The count the shot starts on. The write paths carry a shot past a deleted beat first;
         * the cascade is the backstop.
         */
        beat_id: integer()
            .notNull()
            .references(() => beats.id, { onDelete: "cascade" }),
        /** A camera's id in the venue's 3D View camera list; not a foreign key (the list is JSON) */
        camera_id: text(),
        /** cut, smooth, crossfade, dip; later whip, craneThrough; checked in code (a later build's plays a cut) */
        transition: text().notNull().default("cut"),
        /** Whole counts, at least 1; `NULL` for the transition's default */
        transition_counts: integer(),
        /** JSON object `{ subject?, tightness?, move?, moveSettings?, rig?, rigSettings? }` */
        shot_json: text().notNull().default("{}"),
        ...timestamps,
    },
    (table) => [
        unique("cinema_shots_sequence_beat_unique").on(
            table.sequence_id,
            table.beat_id,
        ),
        index("cinema_shots_beat_id_idx").on(table.beat_id),
        check("cinema_shots_shot_json_check", isJsonObject("shot_json")),
        check(
            "cinema_shots_transition_counts_check",
            sql`transition_counts IS NULL OR (typeof(transition_counts) = 'integer' AND transition_counts >= 1)`,
        ),
    ],
);

/* =========================== VIEWS =========================== */
/**
 * An ordered list of the beats, pages, and measures in the app.
 *
 * This view should be used when needing to sort by page order.
 */
export const timing_objects = sqliteView("timing_objects", {
    position: integer("position").notNull(),
    duration: real("duration").notNull(),
    timestamp: real("timestamp").notNull(),
    beat_id: integer("beat_id").notNull(),
    page_id: integer("page_id"),
    measure_id: integer("measure_id"),
}).as(
    sql`
    SELECT
        beats.position AS position,
        beats.duration AS duration,
        SUM(duration) OVER (
            ORDER BY position
            ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING
        ) AS timestamp,
        beats.id AS beat_id,
        pages.id AS page_id,
        measures.id AS measure_id
    FROM beats
    LEFT JOIN pages
        ON beats.id = pages.start_beat
    LEFT JOIN measures
        ON beats.id = measures.start_beat
    ORDER BY beats.position ASC`,
);
