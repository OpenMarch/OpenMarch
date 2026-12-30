/**
 * `.dots` file-format version, stored in SQLite's `PRAGMA user_version`.
 *
 * See ADR 0012 §6 (docs/adr/0012-timeline-motion-model.md). The app reads the
 * version before it changes anything in a file, and refuses a file written by a
 * newer release instead of rewriting its version and migrating it.
 *
 * - 7: page model. 7 is left over from the pre-Drizzle migration system; every
 *   Drizzle-era file before timelines is at 7. The app converts it to 8 when it
 *   opens it, once the person confirms (`convertOnOpen.ts`).
 * - 8: timeline model. New files start here.
 * - 9: a fork-only floor model (the field image as an embedded Base floor), since parked. No
 *   release wrote it. Such a file opens as the timeline file it is and is written back as 8,
 *   with its floor's image put back as the field image (`parkedFloor.ts`).
 * - 10: route model (ADR 0016, pathways steps 1 to 15, fork lab builds only). A move could follow
 *   a drawn path, stored in `timeline_routes` and walked by one-slot `route` transitions. Such a
 *   file opens here: migration 0025 moves its paths to lanes, and it is then written as 11.
 * - 11: lane model (ADR 0017 §9, pathways step 24). A slot walks a route through a lane
 *   (`timeline_lanes`), so a path no longer moves a marcher out of its move. A build that doesn't
 *   know lanes would play such a file wrong and edit it wrong (compact, split or recast a laned
 *   show and leave lanes on the wrong spot), so a file is written as 11 with its first lane (drawing
 *   a path), or when it opens with lanes (a migrated version-10 file). A file without a lane stays
 *   at the version it had. ADR 0017 §9: each later step that stores a fact an older build would
 *   play or edit wrong takes the next number; a number a lab build wrote is never reused.
 * - 12: Adjust (pathways step 3b, spec J.1 and J.2): a lane has its own displacement profile. A
 *   build that doesn't know it would walk that spot on the plain lane, so a file is written as 12
 *   with its first Adjust. A file without one stays at the version it had. The number is not
 *   lowered when an Adjust is reset or undone, as 11 isn't when the last path goes.
 * - 13: trails (pathways step 4, spec Appendix K): a follow-the-leader move follows a drawn trail
 *   (`timeline_transitions.route_id`), may have no destination shape (I-T5′, R-13′) and may be
 *   reversed (`path_params.reverse`, R-12′). A build that doesn't know trails would fail to resolve
 *   such a move, or walk it straight, so a file is written as 13 with its first Follow. A file
 *   without one stays at the version it had, and the number is not lowered when the trail goes.
 * - 14: arc legs (pathways step 10a, spec Appendix L, R-14″): a route point may carry `bulge` and
 *   a route `toBulge`, so a leg of a path or trail is a circular arc. A build that doesn't know
 *   them would walk the leg straight, or refuse the route, so a file is written as 14 when a route
 *   first gets a bulge. A file without one stays at the version it had, and the number is not
 *   lowered when the last arc goes.
 * - 15 to 18 are taken by pathways steps on branches not merged here: 5 (pins), 26 (sub-group
 *   Adjust), 10 (outlines) and 4g (order marks, #1099). Lab builds wrote them, so they are never
 *   reused. This build doesn't know them and refuses such a file as written by a newer build
 *   (`UNKNOWN_USER_VERSIONS`). A step that merges after 19 writes a new number above the newest,
 *   because a file's version only goes up: a file with pins and an exact path would otherwise be 19
 *   and open, pins unplayed, in this build. It may still open its lab number by taking it out of
 *   that list.
 * - 19: exact paths (ADR 0018 step 3, spec Appendix M): a route holds one marcher's walk as fixed
 *   shapes plus timing keys (`timeline_routes.exact_path`, migration 0029), walked through its own
 *   lane. A build that doesn't know it would walk that marcher on the route's plain `geometry`, a
 *   straight line between the ends, and edit it as a drawn path, so a file is written as 19 with its
 *   first exact path. A file without one stays at the version it had, and the number is not
 *   lowered when the last one goes.
 * - 20 is taken by shapes at a count (`shape-count/host`, not merged here), whose lab builds write
 *   it on every file. This build refuses it as unknown (`UNKNOWN_USER_VERSIONS`).
 * - 21: order marks (pathways step 4g, #1099): a line's order set or cleared by hand (Set order,
 *   Reverse, Clear order) is a shape recipe of kind `order` or `orderClear` in no move
 *   (`timeline_id` NULL, `marcherOrder.ts`). 0.2.0-beta.6 and later read them; 0.2.0-beta.5 and
 *   older (which open up to 8) read such a recipe as a shape placed at the starting spots: its
 *   marchers get no Held hold, move cuts count them as in a shape, and placing a shape there takes
 *   them out of the mark and deletes it. So a file is written as 21 with its first order mark. A
 *   file that opens holding a mark saved before #1099 is written as 21 only when it is at 8 or
 *   below (`markOrderModelIfOrdered`), the only versions those builds open: a file at 10 to 19
 *   is already refused by them, and raising it would only lock out 0.2.0-beta.6 and beta.7, which
 *   read its marks. A file without one stays at the version it had, and the number is not lowered
 *   when the last mark goes. 18 was this step's lab number, but a lab file at 18 may also hold outlines (17), so it
 *   stays refused. v0.1.7 opens only version 7, so it refuses these files as it does every
 *   timeline file.
 * - 22: a prop turns by its Facing cues (ADR 0015, 2026-12-05 amendment; fork #1094), and its
 *   Outline's `rotation` stays 0. A build that doesn't know it ignores Facing cues on props and
 *   would draw every prop facing front, so a file is written as 22 with its first Facing cue on a
 *   prop (`createCuesInTransaction`, `updateCuesInTransaction`), or when it opens holding a prop
 *   turned the old way, whose turns move into Facing cues (`movePropTurnsToFacing`). A file
 *   without one stays at the version it had, and the number is not lowered when the last one goes.
 * - 23 is taken by shapes at a count (`shape-count/host`, not merged here), whose lab builds write
 *   it. This build refuses it as unknown (`UNKNOWN_USER_VERSIONS`).
 * - 24: Visible cues (fork #1245, ADR 0015): a marcher or prop goes off the field and comes back
 *   on at a count, and Visible replaces the appearance eye. A build that doesn't know Visible cues
 *   draws everyone on the field all show, so a file is written as 24 with its first Visible cue
 *   (`createCuesInTransaction`), or when it opens holding a section style or tag appearance that
 *   hides its marchers, which move into Visible cues (`moveHiddenAppearancesToVisible`). A file
 *   without one stays at the version it had, and the number is not lowered when the last one goes.
 * - 25: a camera lane cut (ADR 0021 D-10, fork #1519): a shot on a camera sequence, anchored to a
 *   beat (`cinema_shots`, migration 0031). A build without these tables would lose the cuts on
 *   deleted beats through the cascade, and its undo doesn't manage their triggers, so a file is
 *   written as 25 with its first shot (`addCameraCut`). Sequences without shots don't raise it. A
 *   file without a shot stays at the version it had, and the number is not lowered when the last
 *   one goes.
 * - 26 is taken by shapes at a count and 27 by sticky notes, both on branches not merged here. This
 *   build refuses them as unknown (`UNKNOWN_USER_VERSIONS`).
 * - 28: a trail that keeps a corner of an earlier one (ADR 0030, #1400): `path_params.lineUp` on a
 *   follow-the-leader move. A build that doesn't know it refuses the show's trail as invalid, or
 *   would walk the line across the corner and off the end spots stored round it, so a file is
 *   written as 28 with its first one, when a trail is drawn (`followTrailInTransaction`) or drawn
 *   again (`redrawTrailInTransaction`). A trail with no corner to keep doesn't raise it, and the
 *   number is not lowered when the last one goes.
 */
import type { DatabaseSync } from "node:sqlite";
import { recoverParkedFloorInTransaction } from "./parkedFloor";
import { propTurnsPending } from "./propTurnsToFacing";
import { hiddenAppearancesPending } from "./hiddenAppearancesToVisible";
import { movesBeforeShowStartPending } from "./movesBeforeShowStart";

/** Version of a page-model file. */
export const PAGE_MODEL_USER_VERSION = 7;
/** Version of a timeline-model file (new files, and files the conversion wrote). */
export const TIMELINE_MODEL_USER_VERSION = 8;

/** Version of a fork-internal file from the parked floor model. Opened, then written as 8. */
export const PARKED_FLOOR_USER_VERSION = 9;
/** Version a fork lab build (pathways steps 1 to 15) wrote with a file's first route (ADR 0016). */
export const ROUTE_MODEL_USER_VERSION = 10;
/** Version of a file that has a lane, a drawn path (ADR 0017 §9, pathways step 24). */
export const LANE_MODEL_USER_VERSION = 11;

/** Version of a file with an Adjust on a lane (ADR 0017 §9, pathways step 3b). */
export const ADJUST_MODEL_USER_VERSION = 12;

/** Version of a file with a follow-the-leader trail (pathways step 4, spec Appendix K). */
export const TRAIL_MODEL_USER_VERSION = 13;

/** Version of a file with an arc leg on a route (pathways step 10a, spec Appendix L). */
export const ARC_MODEL_USER_VERSION = 14;

/** Version of a file with an exact path (ADR 0018 step 3, spec Appendix M). */
export const EXACT_PATH_USER_VERSION = 19;

/** Version of a file with an order mark: a line's order set or cleared by hand (step 4g, #1099). */
export const ORDER_MODEL_USER_VERSION = 21;

/** Version of a file where a prop turns by its Facing cues (ADR 0015, 2026-12-05; fork #1094). */
export const PROP_FACING_USER_VERSION = 22;

/** Version of a file with a Visible cue, which replaces the appearance eye (fork #1245). */
export const VISIBLE_USER_VERSION = 24;
/** Version of a file with a camera lane cut: a shot on a camera sequence (ADR 0021 D-10, #1519). */
export const CAMERA_SHOT_USER_VERSION = 25;
/** Version of a file with a trail that keeps an earlier trail's corner (ADR 0030, #1400). */
export const KEPT_CORNER_USER_VERSION = 28;

/** Oldest version this build opens. Older files must go through 0.0.10 first. */
export const MIN_SUPPORTED_USER_VERSION = PAGE_MODEL_USER_VERSION;
/**
 * Versions below the newest that this build doesn't know (pathways steps 5, 26, 10 and 4g's lab
 * number, shapes at a count's lab number, its 23 and its 26, and sticky notes' 27, none merged
 * here): refused as too new, never played wrong. The Visible cue's 24 is merged and opens. A step
 * that merges writes a number above the newest, and may take its lab number out of this list to
 * open its lab files.
 */
export const UNKNOWN_USER_VERSIONS: readonly number[] = [
    15, 16, 17, 18, 20, 23, 26, 27,
];
/** Newest version this build opens. Anything higher was written by a newer release. */
export const MAX_SUPPORTED_USER_VERSION = KEPT_CORNER_USER_VERSION;

/** Whether a newer build wrote `userVersion`: above the newest, or a number this build skips */
export const isTooNewUserVersion = (userVersion: number): boolean =>
    userVersion > MAX_SUPPORTED_USER_VERSION ||
    UNKNOWN_USER_VERSIONS.includes(userVersion);
/** Version written into a brand-new file: a new show is a timeline show. */
export const NEW_FILE_USER_VERSION = TIMELINE_MODEL_USER_VERSION;

/**
 * Status code that `setDbPath` returns for a file from a newer release.
 * 426 is HTTP "Upgrade Required"; the renderer maps it to an "update OpenMarch" dialog.
 */
export const FILE_TOO_NEW_STATUS = 426;

export type FileVersionDecision =
    /** Open the file as it is. Its version is not written. */
    | { action: "accept"; version: number }
    /** A new, empty file: set its version to `version` before migrating. */
    | { action: "initialize"; version: number }
    /** A parked floor-model file (9): write `version` (8) and open it as a timeline file. */
    | { action: "downgrade"; version: number }
    /** Written by a newer release. Don't write anything to the file. */
    | { action: "refuse-too-new"; version: number }
    /**
     * Older than this build supports (from 0.0.9 or earlier, or not an
     * OpenMarch file). Its version is not written; the migration service rejects
     * it with instructions to open it in 0.0.10 first, as before.
     */
    | { action: "refuse-too-old"; version: number };

/**
 * Decides what to do with a file, given its `user_version`, before anything
 * writes to it.
 *
 * @param userVersion the file's `PRAGMA user_version`
 * @param isNewFile true when the app just created the file (it is empty, so its version is 0)
 */
export function decideFileVersion(
    userVersion: number,
    isNewFile: boolean,
): FileVersionDecision {
    if (!Number.isInteger(userVersion)) {
        throw new Error(`Invalid user_version: ${userVersion}`);
    }
    if (userVersion === PARKED_FLOOR_USER_VERSION) {
        return { action: "downgrade", version: TIMELINE_MODEL_USER_VERSION };
    }
    if (isTooNewUserVersion(userVersion)) {
        return { action: "refuse-too-new", version: userVersion };
    }
    if (isNewFile && userVersion === 0) {
        return { action: "initialize", version: NEW_FILE_USER_VERSION };
    }
    if (userVersion >= MIN_SUPPORTED_USER_VERSION) {
        return { action: "accept", version: userVersion };
    }
    return { action: "refuse-too-old", version: userVersion };
}

/**
 * True when this build can open (and migrate) a file at `userVersion` as it is. A parked
 * floor-model file (9) isn't: it is written back as 8 first (`decideFileVersion`).
 */
export function isSupportedUserVersion(userVersion: number): boolean {
    return (
        userVersion >= MIN_SUPPORTED_USER_VERSION &&
        userVersion <= MAX_SUPPORTED_USER_VERSION &&
        userVersion !== PARKED_FLOOR_USER_VERSION &&
        !UNKNOWN_USER_VERSIONS.includes(userVersion)
    );
}

/** Reads `PRAGMA user_version`. Reading never writes to the file. */
export function readUserVersion(db: DatabaseSync): number {
    return (
        db.prepare("PRAGMA user_version").get() as {
            user_version: number;
        }
    ).user_version;
}

/**
 * Sets the version of a new file, or of a parked floor-model file, when `decideFileVersion` says
 * to, and never otherwise. Returns the decision so callers can act on a refusal.
 */
export function applyFileVersionDecision(
    db: DatabaseSync,
    isNewFile: boolean,
): FileVersionDecision {
    const decision = decideFileVersion(readUserVersion(db), isNewFile);
    if (decision.action === "initialize") {
        db.prepare(`PRAGMA user_version = ${decision.version}`).run();
    } else if (decision.action === "downgrade") {
        // The floor's image goes back in the same transaction as the version, so a failure
        // leaves the file at 9 to try again
        db.exec("BEGIN IMMEDIATE");
        try {
            recoverParkedFloorInTransaction(db);
            db.prepare(`PRAGMA user_version = ${decision.version}`).run();
            db.exec("COMMIT");
        } catch (error) {
            db.exec("ROLLBACK");
            throw error;
        }
    }
    return decision;
}

/** Message for a file from a newer release. The renderer shows a translated one. */
export function fileTooNewMessage(userVersion: number): string {
    const known = UNKNOWN_USER_VERSIONS.includes(userVersion)
        ? ", which this version doesn't know"
        : `; this version supports up to ${MAX_SUPPORTED_USER_VERSION}`;
    return `This file was saved by a newer version of OpenMarch (file format ${userVersion}${known}). Update OpenMarch to open it.`;
}

/** Whether `table` exists in the file (an older file may not have it before its migrations). */
const hasTable = (db: DatabaseSync, table: string): boolean =>
    db
        .prepare(
            "SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = ?",
        )
        .get(table) !== undefined;

/** Whether `markLaneModelIfLaned` would raise the file's version. */
function laneMarkPending(db: DatabaseSync): boolean {
    if (!hasTable(db, "timeline_lanes")) return false;
    if (!db.prepare("SELECT 1 FROM timeline_lanes LIMIT 1").get()) return false;
    return readUserVersion(db) < LANE_MODEL_USER_VERSION;
}

/**
 * Writes the lane-model version (11) when the file has a lane and an older version: a version-10
 * file whose paths migration 0025 moved to lanes. Run after the migrations, on every open; a file
 * without lanes, or already at 11, is left as it is (ADR 0017 §9, QA-FV-L1).
 */
export function markLaneModelIfLaned(db: DatabaseSync): void {
    if (laneMarkPending(db))
        db.prepare(`PRAGMA user_version = ${LANE_MODEL_USER_VERSION}`).run();
}

/** Whether `markOrderModelIfOrdered` would raise the file's version. */
function orderMarkPending(db: DatabaseSync): boolean {
    if (readUserVersion(db) > TIMELINE_MODEL_USER_VERSION) return false;
    if (!hasTable(db, "timeline_shape_recipes")) return false;
    // The kinds are ORDER_RECIPE_KIND and ORDER_CLEAR_RECIPE_KIND (`src/db-functions/shapeRecipes.ts`),
    // written out here because importing them would make an import cycle
    return (
        db
            .prepare(
                "SELECT 1 FROM timeline_shape_recipes WHERE kind IN ('order', 'orderClear') LIMIT 1",
            )
            .get() !== undefined
    );
}

/**
 * Writes the order-mark version (21) when the file holds an order mark saved before #1099 and is
 * at 8 or below, the newest version 0.2.0-beta.5 and older open. A file at 10 to 19 is left as it
 * is: those builds already refuse it, and 0.2.0-beta.6 and beta.7 (which open up to 14) read its
 * marks. Run after the migrations, on every open.
 */
export function markOrderModelIfOrdered(db: DatabaseSync): void {
    if (orderMarkPending(db))
        db.prepare(`PRAGMA user_version = ${ORDER_MODEL_USER_VERSION}`).run();
}

/**
 * Whether opening the file would raise its version (`markLaneModelIfLaned`,
 * `markOrderModelIfOrdered`), or change its rows (`movePropTurnsToFacing`,
 * `moveHiddenAppearancesToVisible`, `dropMovesBeforeShowStart`), although no migration is pending:
 * the open backs it up first, as it does before migrating, so the person keeps a copy as it was.
 */
export function versionMarkPending(db: DatabaseSync): boolean {
    return (
        laneMarkPending(db) ||
        orderMarkPending(db) ||
        propTurnsPending(db) ||
        hiddenAppearancesPending(db) ||
        movesBeforeShowStartPending(db)
    );
}
