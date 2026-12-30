/**
 * What is left of the cue lanes' first row model, for the Facing lane and the cue commands:
 *
 * - the Facing lane's one row of keyframes about the selection (`keyRow`, docs/timeline/ui.md
 *   UI-31), folded to eight rows where it unfolds (`foldRows`, UI-33) and worded by how its cues
 *   split who the row is about (`partsOf`);
 * - Previous change and Next change (`changeCounts`, `changeFrom`);
 * - a value's color (`LaneTone`, `equipmentToneOf`, `valueTone`) and a count's place on the
 *   timeline (`countToSpecBeat`).
 *
 * The four value lanes (Position, Posture, Equipment, Visible) no longer read their rows from
 * here: they draw consolidated rows about people (`consolidate/`, `rows/`, UI-39).
 *
 * Pure, so the lanes and their tests read the same answers.
 */
import { cueValueLookup, type PerformerCarry } from "@openmarch/core";
import type { DatabaseCue } from "@/db-functions/cues";

const lookup = cueValueLookup();

/**
 * A Position or Posture value's color (docs/timeline/ui.md, UI-36): its place in its group of
 * values, `pose0` the group's home value (`poseToneOf`).
 */
export type PoseTone =
    | "pose0"
    | "pose1"
    | "pose2"
    | "pose3"
    | "pose4"
    | "pose5";

/**
 * What a bar shows, as its color: what's held (Equipment), on or off the field (Visible), or
 * which of its group's values it is (Position, Posture).
 */
export type LaneTone = PerformerCarry | "on" | "off" | PoseTone;

/** A thin mark under the Facing row: changes for part of the subject land on `count`. */
export interface RowMark {
    readonly count: number;
    /** In the order they were made */
    readonly cueIds: readonly number[];
}

/**
 * An Equipment value's tone: what kind of thing it is (a flag, a rifle, a horn), or `usual`, the
 * performer's own, for a value without one. The lanes' bars, the cue tab's legend dots and the
 * field's pips all color by it (docs/timeline/ui.md, UI-35).
 */
export const equipmentToneOf = (
    value: string | null,
    usual: LaneTone,
): LaneTone => valueTone(value) ?? usual;

/** An Equipment value's own tone, or undefined for one without (a show's flag, a fallback) */
export const valueTone = (value: string | null): LaneTone | undefined =>
    value !== null ? lookup(value)?.holds : undefined;

const keyOf = (ids: readonly number[]) =>
    [...ids].sort((a, b) => a - b).join(",");

/**
 * How a cue's performers meet the subject: made for exactly them (`exact`), for all of them and
 * others too (`wider`), for only some of them (`part`), or for none of them (null). `ids` are the
 * cue's performers who take the kind, each once.
 */
export type CueReach = "exact" | "wider" | "part";
export function cueReach(
    ids: readonly number[],
    subject: ReadonlySet<number>,
): CueReach | null {
    let hits = 0;
    for (const id of ids) if (subject.has(id)) hits++;
    if (hits === 0) return null;
    if (hits < subject.size) return "part";
    return ids.length === subject.size ? "exact" : "wider";
}

/** The most rows a lane unfolds under its one row (UI-33): past it the last row sums up the rest */
export const MAX_PART_ROWS = 8;

/** A count where cues start, and how many */
export interface RowChange {
    readonly count: number;
    readonly cues: number;
}

/** The rows past the ones a lane draws, as one: how many, and where their cues start */
export interface MoreRows {
    readonly rows: number;
    /** In count order */
    readonly changes: readonly RowChange[];
}

/**
 * The rows a lane unfolds (UI-33): all of them up to `max`; with more, the first `max - 1` and
 * the rest summed into one (`more`), so a lane is never taller than `max` rows whatever the show
 * holds. `startsOf` gives the counts a row's cues start on.
 */
export function foldRows<T>(
    rows: readonly T[],
    startsOf: (row: T) => Iterable<number>,
    max: number = MAX_PART_ROWS,
): { readonly shown: readonly T[]; readonly more: MoreRows | null } {
    if (rows.length <= max) return { shown: rows, more: null };
    const shown = rows.slice(0, max - 1);
    const cues = new Map<number, number>();
    for (let i = max - 1; i < rows.length; i++)
        for (const count of startsOf(rows[i]!))
            cues.set(count, (cues.get(count) ?? 0) + 1);
    return {
        shown,
        more: {
            rows: rows.length - shown.length,
            changes: [...cues]
                .sort(([a], [b]) => a - b)
                .map(([count, n]) => ({ count, cues: n })),
        },
    };
}

/**
 * How the cues `cueIds` split who a row is about (a busy band's words, UI-33): `parts` is how
 * many different sets of them the cues were made for, and `each` whether every one of them has
 * cues of their own. `idsOf` gives a cue's performers.
 */
export function partsOf(
    cueIds: Iterable<number>,
    idsOf: (cueId: number) => readonly number[] | undefined,
    subject: ReadonlySet<number>,
): { readonly parts: number; readonly each: boolean } {
    const parts = new Set<string>();
    const alone = new Set<number>();
    let onlyAlone = true;
    for (const cueId of cueIds) {
        const ids = (idsOf(cueId) ?? []).filter((id) => subject.has(id));
        // A cue for everyone the row is about splits nobody off
        if (ids.length === 0 || ids.length === subject.size) continue;
        if (ids.length === 1) {
            alone.add(ids[0]!);
            parts.add(String(ids[0]));
            continue;
        }
        onlyAlone = false;
        parts.add(keyOf(ids));
    }
    return {
        parts: parts.size,
        each: onlyAlone && alone.size > 1 && alone.size === subject.size,
    };
}

/**
 * A keyframe on a lane's one row: the cues on one count that together change everyone the row is
 * about.
 */
export interface RowKey {
    readonly count: number;
    /** In the order they were made */
    readonly cueIds: readonly number[];
    /** Who those cues change, in id order */
    readonly marcherIds: readonly number[];
    /** They change more performers than the row is about: drawn outlined, with the owner's name */
    readonly quiet: boolean;
}

export interface KeyRow {
    /** Who the row is about: the selected performers, or with nobody selected everyone who changes */
    readonly subject: readonly number[];
    /** Whether the subject is a selection */
    readonly selected: boolean;
    readonly keys: readonly RowKey[];
    /** The counts where only part of the subject changes */
    readonly marks: readonly RowMark[];
}

/**
 * A lane's one row as keyframes (the Facing lane, UI-31): `keys` are the kind's keyframes, each
 * the cues that land on one count, whoever they are for. The rule is `kindRows`', asked of a
 * count instead of a cue, since the cues on one count share one diamond:
 *
 * - **Someone selected.** A count where everyone selected changes keeps a keyframe, of the cues
 *   there that reach them: quiet when those cues change others too. A count where only part of
 *   them changes is a mark, and the cues for nobody selected aren't drawn.
 * - **Nobody selected.** The subject is everyone who changes, and each keyframe is about who
 *   changes on its count: every one is kept as it is, none quiet, with no marks. A mark can't be
 *   pressed, so read as "part of everyone" the row would leave no way to reach those cues.
 */
export function keyRow({
    keys,
    cues,
    takers,
    selectedIds,
}: {
    /** The kind's keyframes, in count order (`facingLane`'s) */
    keys: readonly {
        readonly count: number;
        readonly cueIds: readonly number[];
    }[];
    /** The show's cues, for who each keyframe's cues were made for */
    cues: readonly Pick<DatabaseCue, "id" | "marcherIds">[];
    /** Everyone who can take this kind of cue */
    takers: Iterable<number>;
    /** Who is selected; those who take no cue of this kind are left out. None: everyone */
    selectedIds: readonly number[];
}): KeyRow {
    const takes = new Set(takers);
    const idsOf = new Map(
        cues.map((cue) => [
            cue.id,
            [...new Set(cue.marcherIds)].filter((id) => takes.has(id)),
        ]),
    );
    const whoOf = (cueIds: readonly number[]) =>
        [...new Set(cueIds.flatMap((id) => idsOf.get(id) ?? []))].sort(
            (a, b) => a - b,
        );
    const picked = [...new Set(selectedIds)]
        .filter((id) => takes.has(id))
        .sort((a, b) => a - b);
    if (picked.length === 0)
        return {
            subject: whoOf(keys.flatMap((key) => key.cueIds)),
            selected: false,
            keys: keys.map((key) => ({
                count: key.count,
                cueIds: key.cueIds,
                marcherIds: whoOf(key.cueIds),
                quiet: false,
            })),
            marks: [],
        };
    const subject = new Set(picked);
    const shown: RowKey[] = [];
    const marks: RowMark[] = [];
    for (const key of keys) {
        const reaching = key.cueIds.filter(
            (cueId) => cueReach(idsOf.get(cueId) ?? [], subject) !== null,
        );
        if (reaching.length === 0) continue;
        const who = whoOf(reaching);
        // The cues on a count, taken together, as one cue's reach
        const reach = cueReach(who, subject);
        if (reach === "part")
            marks.push({ count: key.count, cueIds: reaching });
        else
            shown.push({
                count: key.count,
                cueIds: reaching,
                marcherIds: who,
                quiet: reach === "wider",
            });
    }
    return { subject: picked, selected: true, keys: shown, marks };
}

/**
 * The counts where the subject's cues start, in order, each once (Previous change and Next change,
 * UI-31): every cue that reaches anyone selected, of any kind; with nobody selected, every cue.
 */
export function changeCounts({
    cues,
    countOfBeat,
    selectedIds,
}: {
    cues: readonly Pick<DatabaseCue, "beatId" | "marcherIds">[];
    countOfBeat: ReadonlyMap<number, number>;
    selectedIds: readonly number[];
}): number[] {
    const selected = new Set(selectedIds);
    const counts = new Set<number>();
    for (const cue of cues) {
        if (selected.size > 0 && !cue.marcherIds.some((id) => selected.has(id)))
            continue;
        const count = countOfBeat.get(cue.beatId);
        if (count !== undefined) counts.add(count);
    }
    return [...counts].sort((a, b) => a - b);
}

/**
 * The change before (`-1`) or after (`1`) count `from` among `counts` (`changeCounts`), or null
 * at that end: the first change has none before it, the last none after.
 */
export function changeFrom(
    counts: readonly number[],
    from: number,
    direction: -1 | 1,
): number | null {
    if (direction === 1) return counts.find((count) => count > from) ?? null;
    for (let i = counts.length - 1; i >= 0; i--)
        if (counts[i]! < from) return counts[i]!;
    return null;
}

/**
 * The spec beat a compile count starts on (`beats` is the timeline's beats in order, `beatIds`
 * the compile's): count `c` is `beatIds[c]`'s click, and the count after the last ends one beat
 * after it.
 */
export function countToSpecBeat(
    count: number,
    beatIds: readonly number[],
    specOf: ReadonlyMap<number, number>,
): number {
    if (beatIds.length === 0) return 0;
    const whole = Math.floor(count);
    const at = (c: number) =>
        c < beatIds.length
            ? (specOf.get(beatIds[c]!) ?? 0)
            : (specOf.get(beatIds[beatIds.length - 1]!) ?? 0) +
              (c - beatIds.length + 1);
    return at(whole) + (count - whole) * (at(whole + 1) - at(whole));
}
