/**
 * An upload never fails because of the parts the phone app learned last (owner, 2026-12-09):
 * props, Facing and Visible tracks, and exact paths. The export checks the show strictly
 * (`safeValidateOpenMarchData`, as a writer should); when only those parts break a rule, it
 * leaves out what broke (a prop, one of its tracks or exact paths, a performer's track or exact
 * paths) and uploads the rest, and the user is told which props won't show on phones and whose
 * drill will look simpler there. Anything else that breaks a rule still stops the upload, as
 * before.
 *
 * Who is named comes from comparing the show before and after (`leftOutOf`), not from why each
 * part was skipped, so nothing left out can go unmentioned.
 *
 * Pure: no React or database.
 */
import { TICKS_PER_BEAT } from "@openmarch/core";
import {
    formatValidationErrors,
    safeValidateOpenMarchData,
    skipBrokenParts,
    type OpenMarchShowData,
} from "@openmarch/schema";

/** Who a part left out belongs to. */
export interface SimplifiedPart {
    kind: "prop" | "performer";
    /** The prop's or performer's id in the file */
    id: string;
    /** What the user calls it: the prop's name, or the drill number */
    name: string;
    /** The whole prop was left out, so it won't show on phones (not just look simpler) */
    removed?: boolean;
}

/** The show to upload, and what was left out of it. */
export interface FitShow {
    show: OpenMarchShowData;
    /** Props that won't show on phones, and props and performers that will look simpler */
    simplified: SimplifiedPart[];
    /**
     * Something was left out that can't be said to be any one prop's or performer's (a part
     * too malformed to tell whose it is): the user is still told, without names.
     */
    partLeftOut: boolean;
    /** Why each part was left out, for the console */
    reasons: string[];
}

export type Names = {
    props: ReadonlyMap<string, string>;
    performers: ReadonlyMap<string, string>;
};

/** The new parts, as top-level fields: each can be left out whole as a last resort */
const NEW_PARTS = ["props", "facing", "visible", "exactPaths"] as const;
const isNewPart = (key: PropertyKey | undefined): key is string =>
    (NEW_PARTS as readonly (PropertyKey | undefined)[]).includes(key);

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json =>
    typeof v === "object" && v !== null && !Array.isArray(v);
const listOf = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : []);

const withoutFields = (show: Json, fields: readonly string[]): Json => {
    const rest = { ...show };
    for (const field of fields) delete rest[field];
    return rest;
};

/**
 * Performers' exact paths that break a rule, by the issues' paths (`["exactPaths", i, ...]`):
 * every path of those performers is left out, so they walk straight lines between sets rather
 * than standing still through the move that broke (EP-R2). Null when an issue names an entry
 * with no performer, which the later steps handle.
 */
function withoutBrokenExactPaths(
    show: Json,
    issuePaths: readonly (readonly PropertyKey[])[],
): Json | null {
    const entries = show.exactPaths;
    if (!Array.isArray(entries)) return null;
    const broken = new Set<string>();
    for (const path of issuePaths) {
        if (path[0] !== "exactPaths") continue;
        const entry: unknown =
            typeof path[1] === "number" ? entries[path[1]] : undefined;
        const id = isObject(entry) ? entry.marcherId : undefined;
        if (typeof id !== "string") return null;
        broken.add(id);
    }
    if (broken.size === 0) return null;
    const kept = entries.filter(
        (e) => !(isObject(e) && broken.has(e.marcherId as string)),
    );
    return kept.length > 0
        ? { ...show, exactPaths: kept }
        : withoutFields(show, ["exactPaths"]);
}

/** JSON text with keys in order, to compare two parts however their keys were written */
function canonical(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
    if (isObject(value))
        return `{${Object.keys(value)
            .sort()
            .map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`)
            .join(",")}}`;
    return JSON.stringify(value) ?? "null";
}

/** A list's entries as text, grouped by the string id in `key`, and how many had none */
function byOwner(list: unknown, key: string) {
    const owned = new Map<string, string[]>();
    let unowned = 0;
    for (const entry of listOf(list)) {
        const id = isObject(entry) ? entry[key] : undefined;
        if (typeof id !== "string") {
            unowned++;
            continue;
        }
        const texts = owned.get(id) ?? [];
        texts.push(canonical(entry));
        owned.set(id, texts);
    }
    return { owned, unowned };
}

/**
 * The ids, among `known`, whose entries in `before` aren't all in `after` (lists of entries
 * naming their owner in `key`). An entry naming no one the show has is an orphan, which no
 * reader draws, so leaving it out changes nothing. `unnamed` is set when an entry that names no
 * one by a string id was left out, or the list wasn't a list.
 */
function ownersChanged(
    before: unknown,
    after: unknown,
    key: string,
    known: ReadonlySet<string>,
): { ids: string[]; unnamed: boolean } {
    if (before === undefined) return { ids: [], unnamed: false };
    if (!Array.isArray(before))
        // Not a list: what it held, and whose, can't be told
        return { ids: [], unnamed: after === undefined };
    const a = byOwner(before, key);
    const b = byOwner(after, key);
    const ids: string[] = [];
    for (const [id, texts] of a.owned) {
        if (!known.has(id)) continue;
        if (canonical(texts) !== canonical(b.owned.get(id) ?? [])) ids.push(id);
    }
    return { ids, unnamed: a.unowned > b.unowned };
}

/** Props that are gone (`removed`), and props whose tracks, places or exact paths changed */
function propsLeftOut(
    rawProps: unknown,
    keptProps: unknown,
    names: Names,
): { parts: SimplifiedPart[]; unnamed: boolean } {
    if (rawProps === undefined) return { parts: [], unnamed: false };
    if (!isObject(rawProps) || !Array.isArray(rawProps.items))
        return { parts: [], unnamed: keptProps === undefined };
    const after = isObject(keptProps) ? keptProps : {};
    const keptItems = new Map<string, string>();
    for (const item of listOf(after.items))
        if (isObject(item) && typeof item.id === "string")
            keptItems.set(item.id, canonical(item));
    let unnamed = false;
    const known = new Set<string>();
    const labels = new Map<string, string>();
    const removed: string[] = [];
    const changed = new Set<string>();
    for (const item of rawProps.items) {
        if (!isObject(item) || typeof item.id !== "string") {
            unnamed = true;
            continue;
        }
        if (known.has(item.id)) {
            // A second prop with the same id: only the first is kept (PR-1)
            changed.add(item.id);
            continue;
        }
        known.add(item.id);
        if (typeof item.label === "string") labels.set(item.id, item.label);
        const kept = keptItems.get(item.id);
        if (kept === undefined) removed.push(item.id);
        else if (kept !== canonical(item)) changed.add(item.id);
    }
    const kept = new Set(keptItems.keys());
    // A malformed place leaves its prop without one, so the prop goes and is named
    const places = ownersChanged(
        rawProps.coordinates,
        after.coordinates,
        "propId",
        kept,
    );
    const paths = ownersChanged(
        rawProps.exactPaths,
        after.exactPaths,
        "marcherId",
        kept,
    );
    for (const id of [...places.ids, ...paths.ids]) changed.add(id);
    const nameOf = (id: string) => names.props.get(id) ?? labels.get(id) ?? id;
    return {
        parts: [
            ...removed.map(
                (id): SimplifiedPart => ({
                    kind: "prop",
                    id,
                    name: nameOf(id),
                    removed: true,
                }),
            ),
            ...[...changed]
                .filter((id) => kept.has(id))
                .map(
                    (id): SimplifiedPart => ({
                        kind: "prop",
                        id,
                        name: nameOf(id),
                    }),
                ),
        ],
        unnamed: unnamed || paths.unnamed,
    };
}

/**
 * What was left out between the show as built (`before`) and as uploaded (`after`): props
 * that are gone (`removed`), props whose tracks, places or exact paths changed, and performers
 * whose Facing, Visible or exact paths changed. `unnamed` when something left out can't be
 * said to be any one prop's or performer's.
 */
export function leftOutOf(
    before: Json,
    after: Json,
    names: Names,
): { parts: SimplifiedPart[]; unnamed: boolean } {
    const props = propsLeftOut(before.props, after.props, names);
    const parts = [...props.parts];
    let unnamed = props.unnamed;

    const performers = new Set<string>();
    for (const p of listOf(before.performers))
        if (
            isObject(p) &&
            (typeof p.id === "number" || typeof p.id === "string")
        )
            performers.add(String(p.id));
    const touched = new Set<string>();
    for (const list of ["facing", "visible", "exactPaths"] as const) {
        const diff = ownersChanged(
            before[list],
            after[list],
            "marcherId",
            performers,
        );
        for (const id of diff.ids) touched.add(id);
        unnamed ||= diff.unnamed;
    }
    for (const id of touched)
        parts.push({
            kind: "performer",
            id,
            name: names.performers.get(id) ?? id,
        });
    return { parts, unnamed };
}

/** A list of places as `id@page` → [x, y], each owner named in `idKey` */
function placesOf(list: unknown, idKey: string) {
    const out = new Map<string, [number, number]>();
    for (const raw of listOf(list)) {
        if (!isObject(raw)) continue;
        const { pageId, xSteps, ySteps } = raw;
        const id = raw[idKey];
        if (
            typeof id !== "string" ||
            typeof pageId !== "string" ||
            typeof xSteps !== "number" ||
            typeof ySteps !== "number"
        )
            continue;
        const key = `${id}@${pageId}`;
        if (!out.has(key)) out.set(key, [xSteps, ySteps]);
    }
    return out;
}

/** Ids with an exact path in `list` that runs past `tick` */
function walkingAfter(list: unknown, tick: number): Set<string> {
    const ids = new Set<string>();
    for (const e of listOf(list))
        if (
            isObject(e) &&
            typeof e.marcherId === "string" &&
            typeof e.endTick === "number" &&
            e.endTick > tick
        )
            ids.add(e.marcherId);
    return ids;
}

/** Where the walk into the last set starts and ends, and the two pages it runs between */
interface LastWalk {
    previousPage: string;
    lastPage: string;
    startTick: number;
    endTick: number;
}

/**
 * Straight paths into the last set for those in `ids` who had an exact path there in
 * `rawPaths` and have none in `keptPaths`, and who move.
 */
function straightLastPaths(
    walk: LastWalk,
    rawPaths: unknown,
    keptPaths: unknown,
    places: ReadonlyMap<string, [number, number]>,
    ids: ReadonlySet<string>,
): unknown[] {
    const has = walkingAfter(keptPaths, walk.startTick);
    const out: unknown[] = [];
    for (const id of walkingAfter(rawPaths, walk.startTick)) {
        if (has.has(id) || !ids.has(id)) continue;
        const from = places.get(`${id}@${walk.previousPage}`);
        const to = places.get(`${id}@${walk.lastPage}`);
        if (!from || !to || (from[0] === to[0] && from[1] === to[1])) continue;
        out.push({
            marcherId: id,
            startTick: walk.startTick,
            endTick: walk.endTick,
            path: {
                v: 1,
                from,
                shapes: [{ kind: "points", points: [to] }],
                keys: [
                    { tick: 0, u: 0 },
                    { tick: walk.endTick - walk.startTick, u: 1 },
                ],
            },
        });
    }
    return out;
}

/** The walk into the last set, or null when there is none to walk */
function lastWalkOf(show: Json, endTick: number): LastWalk | null {
    const pages = listOf(show.pages);
    const last = pages[pages.length - 1];
    const previous = pages[pages.length - 2];
    if (!isObject(last) || !isObject(previous)) return null;
    if (typeof last.id !== "string" || typeof previous.id !== "string")
        return null;
    if (typeof last.startBeatIndex !== "number") return null;
    const startTick = last.startBeatIndex * TICKS_PER_BEAT;
    if (!Number.isInteger(endTick) || endTick <= startTick) return null;
    return {
        previousPage: previous.id,
        lastPage: last.id,
        startTick,
        endTick,
    };
}

/**
 * Straight exact paths for the walk into the last set, for performers and props whose exact
 * paths there were left out. A reader walks a mover with no path over the last page's
 * `duration`, which OpenMarch writes to the end of the music, while OpenMarch walks it in the
 * last page's counts, ending on `lastWalkEndTick`. A straight path that ends there keeps such
 * a mover in step with everyone else (council finding last-page-walk-length).
 */
function withStraightLastWalks(
    before: Json,
    after: Json,
    lastWalkEndTick: number,
): Json {
    const walk = lastWalkOf(after, lastWalkEndTick);
    if (!walk) return after;
    let show = after;
    const performerIds = new Set<string>();
    for (const p of listOf(after.performers))
        if (isObject(p)) performerIds.add(String(p.id));
    const performerPaths = straightLastPaths(
        walk,
        before.exactPaths,
        after.exactPaths,
        placesOf(after.coordinates, "marcherId"),
        performerIds,
    );
    if (performerPaths.length > 0)
        show = {
            ...show,
            exactPaths: [...listOf(after.exactPaths), ...performerPaths],
        };

    const rawProps = isObject(before.props) ? before.props : undefined;
    const keptProps = isObject(after.props) ? after.props : undefined;
    if (!rawProps || !keptProps) return show;
    const propIds = new Set<string>();
    for (const item of listOf(keptProps.items))
        if (isObject(item) && typeof item.id === "string") propIds.add(item.id);
    const propPaths = straightLastPaths(
        walk,
        rawProps.exactPaths,
        keptProps.exactPaths,
        placesOf(keptProps.coordinates, "propId"),
        propIds,
    );
    if (propPaths.length === 0) return show;
    return {
        ...show,
        props: {
            ...keptProps,
            exactPaths: [...listOf(keptProps.exactPaths), ...propPaths],
        },
    };
}

/**
 * The show as it can be uploaded. Strictly valid: as it is. Otherwise, step by step until it
 * is valid:
 *
 * 1. What a reader would skip (`skipBrokenParts`): a prop, a prop's track or exact path, a
 *    performer's track, or every exact path of a performer one of whose paths breaks a rule.
 * 2. Every exact path of performers whose paths still break a rule.
 * 3. Only the new parts the remaining problems are in (every exact path, say, when only they
 *    still break a rule), so props, Facing and Visible that are fine are kept.
 * 4. Every new part.
 *
 * When even the show without any of them breaks a rule, it throws as the export always has.
 * When `lastWalkEndTick` is given (where OpenMarch's walk into the last set ends), a mover whose
 * exact path into the last set was left out gets a straight one that ends there.
 *
 * `names` gives each prop's and performer's name by their id in the file, for the message.
 */
export function fitShowForUpload(
    show: OpenMarchShowData,
    names: Names,
    lastWalkEndTick?: number,
): FitShow {
    const first = safeValidateOpenMarchData(show);
    if (first.success)
        return {
            show: first.data,
            simplified: [],
            partLeftOut: false,
            reasons: [],
        };

    const reasons: string[] = [];
    const raw = show as unknown as Json;

    // 1. What a reader would skip
    const { data, skipped } = skipBrokenParts(raw);
    let candidate = data as Json;
    for (const part of skipped)
        reasons.push(`${part.path.join(".")}: ${part.message}`);
    let result = safeValidateOpenMarchData(candidate);

    // 2. Performers' exact paths that still break a rule
    if (!result.success) {
        const fixed = withoutBrokenExactPaths(
            candidate,
            result.error.issues.map((i) => i.path),
        );
        if (fixed) {
            reasons.push(...formatValidationErrors(result.error));
            candidate = fixed;
            result = safeValidateOpenMarchData(candidate);
        }
    }

    // 3. Only the new parts the problems are in
    if (!result.success) {
        const where = new Set(result.error.issues.map((i) => i.path[0]));
        if ([...where].every(isNewPart)) {
            reasons.push(...formatValidationErrors(result.error));
            candidate = withoutFields(candidate, [...where] as string[]);
            result = safeValidateOpenMarchData(candidate);
        }
    }

    // 4. Every new part, last resort
    if (!result.success) {
        reasons.push(...formatValidationErrors(result.error));
        candidate = withoutFields(candidate, NEW_PARTS);
        result = safeValidateOpenMarchData(candidate);
    }

    if (!result.success) {
        // The parts every phone reads break a rule: refuse as the export always has
        const msgs = formatValidationErrors(result.error);
        throw new Error(
            `OpenMarch schema validation failed:\n${msgs.join("\n")}`,
        );
    }

    // Straight walks into the last set where the exact paths there were left out
    if (lastWalkEndTick !== undefined) {
        const walked = withStraightLastWalks(raw, candidate, lastWalkEndTick);
        if (walked !== candidate) {
            const checked = safeValidateOpenMarchData(walked);
            if (checked.success) {
                candidate = walked;
                result = checked;
            }
        }
    }

    const { parts, unnamed } = leftOutOf(raw, candidate, names);
    return {
        show: result.data,
        simplified: parts,
        partLeftOut: unnamed,
        reasons,
    };
}
