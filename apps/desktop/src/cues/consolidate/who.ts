/**
 * Who, said naturally: a set of people in a row as a structured name the UI words. It follows
 * the app's one naming rule (`whoName.ts`: a whole section by its name, then a saved group by
 * its name) and adds what a row of a big band needs, preferring in order:
 *
 * 1. everyone in the row;
 * 2. whole sections, a whole family said as the family ("Brass"), up to three names;
 * 3. exactly a saved group (tag);
 * 4. all of the row, or of one section, but a few ("all but F3, F9");
 * 5. the odd or the even drill numbers of one section;
 * 6. up to three runs of drill numbers ("F1–14, F20");
 * 7. a count, with the list beside it.
 *
 * Pure: no words are made here.
 */
import type { LabelMarcher } from "../cueLabel";
import type { WhoTag } from "../whoName";
import { fewOf } from "./types";

/** A performer as the namer reads them: a marchers row, with their section's family. */
export interface RosterMarcher extends LabelMarcher {
    /** The section's family ("Brass"), from `Sections.ts` (`rosterOf`). */
    readonly family?: string;
}

/** Everyone in the show, in the app's own order, and its saved groups. */
export interface Roster {
    readonly marchers: readonly RosterMarcher[];
    readonly tags?: readonly WhoTag[];
}

/** A run of one prefix's drill numbers, `from` to `to` ("F1–14"); one person when they match. */
export interface DrillRange {
    readonly prefix: string;
    readonly from: number;
    readonly to: number;
    readonly count: number;
}

interface WhoBase {
    /** The people, as they were given. */
    readonly ids: readonly number[];
    readonly count: number;
}

export type Who =
    | (WhoBase & { readonly kind: "everyone" })
    | (WhoBase & {
          readonly kind: "sections";
          /** Whole families, each standing for all its sections. */
          readonly families: readonly string[];
          /** Whole sections outside those families. */
          readonly sections: readonly string[];
      })
    | (WhoBase & {
          readonly kind: "tag";
          readonly id: number;
          readonly name: string;
      })
    | (WhoBase & {
          readonly kind: "allBut";
          /** Everyone in the row, or one whole section. */
          readonly of: Who;
          readonly except: Who;
      })
    | (WhoBase & {
          readonly kind: "alternate";
          readonly parity: "odd" | "even";
          readonly section: string;
      })
    | (WhoBase & {
          readonly kind: "ranges";
          readonly ranges: readonly DrillRange[];
      })
    | (WhoBase & { readonly kind: "count" });

/** Names a set of a row's people. */
export type WhoNamer = (ids: readonly number[]) => Who;

/** At most this many sections and families, or runs of drill numbers, are named. */
export const MAX_NAMED = 3;

interface RosterIndex {
    readonly byId: ReadonlyMap<number, RosterMarcher>;
    readonly sections: ReadonlyMap<string, readonly number[]>;
    /** Each family's sections, for families with more than one. */
    readonly families: ReadonlyMap<string, readonly string[]>;
    /** Each person's place among their prefix's drill numbers, in order. */
    readonly place: ReadonlyMap<number, number>;
    readonly tags: readonly { tag: WhoTag; ids: ReadonlySet<number> }[];
}

const INDEXES = new WeakMap<Roster, RosterIndex>();

function indexOf(roster: Roster): RosterIndex {
    const known = INDEXES.get(roster);
    if (known) return known;
    const byId = new Map<number, RosterMarcher>();
    const sections = new Map<string, number[]>();
    const familySections = new Map<string, string[]>();
    const prefixes = new Map<string, RosterMarcher[]>();
    for (const m of roster.marchers) {
        byId.set(m.id, m);
        const members = sections.get(m.section);
        if (members) members.push(m.id);
        else {
            sections.set(m.section, [m.id]);
            if (m.family !== undefined) {
                const list = familySections.get(m.family);
                if (list) list.push(m.section);
                else familySections.set(m.family, [m.section]);
            }
        }
        const same = prefixes.get(m.drill_prefix);
        if (same) same.push(m);
        else prefixes.set(m.drill_prefix, [m]);
    }
    const place = new Map<number, number>();
    for (const list of prefixes.values()) {
        list.sort((a, b) => a.drill_order - b.drill_order);
        list.forEach((m, i) => place.set(m.id, i));
    }
    const families = new Map(
        [...familySections].filter(([, list]) => list.length > 1),
    );
    const index: RosterIndex = {
        byId,
        sections,
        families,
        place,
        tags: (roster.tags ?? [])
            .filter((tag) => tag.ids.length > 0)
            .map((tag) => ({ tag, ids: new Set(tag.ids) })),
    };
    INDEXES.set(roster, index);
    return index;
}

/**
 * A row's natural parts, each in row order: its families when it spans several, else its
 * sections, else the saved groups that lie wholly inside it (the biggest first, none sharing a
 * person) with whoever is left. Null when the row is one part.
 */
export function naturalParts(
    roster: Roster,
    row: readonly number[],
): number[][] | null {
    const index = indexOf(roster);
    for (const by of ["family", "section"] as const) {
        const parts = new Map<string, number[]>();
        for (const id of row) {
            const m = index.byId.get(id);
            const key =
                (by === "family" ? m?.family : undefined) ??
                `section:${m?.section ?? ""}`;
            const part = parts.get(key);
            if (part) part.push(id);
            else parts.set(key, [id]);
        }
        if (parts.size > 1) return [...parts.values()];
    }
    const inRow = new Set(row);
    const taken = new Set<number>();
    const picked: ReadonlySet<number>[] = [];
    const inside = index.tags
        .filter(
            ({ ids }) =>
                ids.size < row.length && [...ids].every((id) => inRow.has(id)),
        )
        .sort((a, b) => b.ids.size - a.ids.size || a.tag.id - b.tag.id);
    for (const { ids } of inside) {
        if ([...ids].some((id) => taken.has(id))) continue;
        for (const id of ids) taken.add(id);
        picked.push(ids);
    }
    if (picked.length === 0) return null;
    const parts = picked.map((ids) => row.filter((id) => ids.has(id)));
    const rest = row.filter((id) => !taken.has(id));
    if (rest.length > 0) parts.push(rest);
    return parts.length > 1
        ? parts.sort((a, b) => row.indexOf(a[0]!) - row.indexOf(b[0]!))
        : null;
}

/**
 * A namer for one row: `row` is everyone the row is about. Names are kept, so asking for the
 * same people again costs a lookup.
 */
export function createWhoNamer(
    roster: Roster,
    row: readonly number[],
): WhoNamer {
    const index = indexOf(roster);
    const rowSet = new Set(row);
    const everyone: Who = { kind: "everyone", ids: row, count: row.length };
    const names = new Map<string, Who>();

    /** Every name but "everyone" and, unless `few`, "all but". */
    function basic(ids: readonly number[], few: boolean): Who {
        const count = ids.length;
        const bySection = new Map<string, number>();
        let known = true;
        for (const id of ids) {
            const m = index.byId.get(id);
            if (!m) {
                known = false;
                break;
            }
            bySection.set(m.section, (bySection.get(m.section) ?? 0) + 1);
        }
        if (!known || count === 0) return { kind: "count", ids, count };

        // Whole sections, a whole family said as the family
        let whole = true;
        for (const [section, n] of bySection)
            if (index.sections.get(section)!.length !== n) {
                whole = false;
                break;
            }
        if (whole) {
            const families: string[] = [];
            const inFamily = new Set<string>();
            for (const [family, list] of index.families)
                if (list.every((section) => bySection.has(section))) {
                    families.push(family);
                    for (const section of list) inFamily.add(section);
                }
            const sections: string[] = [];
            for (const section of index.sections.keys())
                if (bySection.has(section) && !inFamily.has(section))
                    sections.push(section);
            if (families.length + sections.length <= MAX_NAMED)
                return { kind: "sections", families, sections, ids, count };
        }

        for (const { tag, ids: members } of index.tags)
            if (
                members.size === count &&
                ids.every((id: number) => members.has(id))
            )
                return { kind: "tag", id: tag.id, name: tag.name, ids, count };

        const [onlySection] = bySection.size === 1 ? [...bySection.keys()] : [];
        if (few) {
            // All of the row but a few, then all of one section but a few
            const bases: [Who, readonly number[]][] = [[everyone, row]];
            if (onlySection !== undefined) {
                const members = index.sections.get(onlySection)!;
                bases.push([
                    {
                        kind: "sections",
                        families: [],
                        sections: [onlySection],
                        ids: members,
                        count: members.length,
                    },
                    members,
                ]);
            }
            for (const [of, base] of bases) {
                const missing = base.length - count;
                if (missing <= 0 || missing > fewOf(base.length)) continue;
                const has = new Set(ids);
                if (has.size !== count) continue;
                const out = base.filter((id) => !has.has(id));
                if (out.length !== missing) continue;
                return {
                    kind: "allBut",
                    of,
                    except: basic(out, false),
                    ids,
                    count,
                };
            }
        }

        if (onlySection !== undefined) {
            const members = index.sections.get(onlySection)!;
            if (members.length >= 4) {
                const parity = index.byId.get(ids[0]!)!.drill_order % 2;
                if (
                    ids.every(
                        (id) => index.byId.get(id)!.drill_order % 2 === parity,
                    ) &&
                    members.filter(
                        (id) => index.byId.get(id)!.drill_order % 2 === parity,
                    ).length === count
                )
                    return {
                        kind: "alternate",
                        parity: parity === 1 ? "odd" : "even",
                        section: onlySection,
                        ids,
                        count,
                    };
            }
        }

        // Runs of drill numbers, each prefix's in order
        const sorted = ids
            .map((id) => index.byId.get(id)!)
            .sort(
                (a, b) =>
                    (a.drill_prefix < b.drill_prefix
                        ? -1
                        : a.drill_prefix > b.drill_prefix
                          ? 1
                          : 0) || a.drill_order - b.drill_order,
            );
        const ranges: DrillRange[] = [];
        let start = 0;
        for (let i = 1; i <= sorted.length && ranges.length <= MAX_NAMED; i++) {
            const m = sorted[i];
            const before = sorted[i - 1]!;
            if (
                m &&
                m.drill_prefix === before.drill_prefix &&
                index.place.get(m.id) === index.place.get(before.id)! + 1
            )
                continue;
            ranges.push({
                prefix: before.drill_prefix,
                from: sorted[start]!.drill_order,
                to: before.drill_order,
                count: i - start,
            });
            start = i;
        }
        if (ranges.length <= MAX_NAMED)
            return { kind: "ranges", ranges, ids, count };
        return { kind: "count", ids, count };
    }

    return (ids) => {
        const key = ids.join(",");
        const known = names.get(key);
        if (known) return known;
        const who =
            ids.length === row.length &&
            ids.length > 0 &&
            ids.every((id) => rowSet.has(id))
                ? { ...everyone, ids }
                : basic(ids, true);
        names.set(key, who);
        return who;
    };
}
