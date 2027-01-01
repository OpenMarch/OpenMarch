/**
 * The exact-moves list (`index.ts`): lines by count saying what is done and who does it, read
 * from a row's descriptions so the list and the row cannot disagree.
 *
 * - For the row itself, one line per thing the row draws: a move with everyone, each group's
 *   move, a ripple, a canon or many parts as one line each; and for what is held, one line per
 *   change, naming who makes it.
 * - For some of the row's people, one line per different move or change of theirs, naming which
 *   of them do it.
 * - For one person, every move and change of theirs, and who in the row does it with them.
 */
import { expandRow } from "./expand";
import type {
    Description,
    HeldDescription,
    HeldGroup,
    MoveDescription,
    PersonHistory,
    What,
} from "./types";
import type { Who, WhoNamer } from "./who";

/** Who in the row does a line with the one person a list is about. */
export type ExactWith =
    | { readonly kind: "everyone" }
    | {
          readonly kind: "others";
          readonly count: number;
          readonly ids: readonly number[];
      }
    | { readonly kind: "alone" };

export interface ExactLine {
    readonly layer: "held" | "moves";
    /** The count it happens on: a move's start, or where a held change lands. */
    readonly from: number;
    /**
     * A move's end. For a change, where its people next change; null when that differs between
     * them.
     */
    readonly to: number | null;
    /**
     * A plain move or held change, or, in a row's own list, a ripple, a canon or many parts
     * said as one line.
     */
    readonly kind: "move" | "change" | "ripple" | "canon" | "many";
    /** What is done or held; a ripple's value (the one moved to, when held); null otherwise. */
    readonly what: What | null;
    readonly lead: number;
    /** Who does it, of the people the list is about, in row order. */
    readonly people: readonly number[];
    readonly who: Who;
    /** Whether that is every one of the people the list is about. */
    readonly allOfThem: boolean;
    /** A list about one person: who in the row does it with them. */
    readonly with?: ExactWith;
    /** A repeat: how many times, and the counts from one start to the next. */
    readonly times?: number;
    readonly period?: number;
    /** Many parts: how many. */
    readonly parts?: number;
    /** A row's own list: the description the line was read from. */
    readonly description?: Description;
    /**
     * A row's own list: the part of the row the line is said within (`MoveParts`), which is who
     * "everyone" and "all but" mean in `who`.
     */
    readonly within?: Who;
    readonly cueIds: readonly number[];
}

interface RowLike {
    readonly people: readonly number[];
    readonly held: readonly HeldDescription[];
    readonly moves: readonly MoveDescription[];
    readonly name: WhoNamer;
}

interface RowIndex {
    readonly expanded: Map<number, PersonHistory>;
    /** Who in the row does each move, and makes each change */
    readonly doing: Map<string, number[]>;
}

const INDEXES = new WeakMap<object, RowIndex>();

const moveKey = (m: { from: number; to: number; what: What; lead: number }) =>
    `m|${m.from}|${m.to}|${m.lead}|${m.what.key}`;
const changeKey = (s: { from: number; what: What; lead: number }) =>
    `h|${s.from}|${s.lead}|${s.what.key}`;

function indexOf(row: RowLike): RowIndex {
    const known = INDEXES.get(row);
    if (known) return known;
    const expanded = expandRow(row);
    const doing = new Map<string, number[]>();
    const add = (key: string, id: number) => {
        const list = doing.get(key);
        if (list) list.push(id);
        else doing.set(key, [id]);
    };
    for (const id of row.people) {
        const own = expanded.get(id)!;
        for (const move of own.moves) add(moveKey(move), id);
        for (const span of own.held) add(changeKey(span), id);
    }
    const index = { expanded, doing };
    INDEXES.set(row, index);
    return index;
}

const byCount = (a: ExactLine, b: ExactLine) =>
    a.from - b.from ||
    (a.layer === b.layer ? 0 : a.layer === "held" ? -1 : 1) ||
    (a.to ?? Infinity) - (b.to ?? Infinity);

/** Where the people who change on `from` next change, when they all do so together. */
function commonEnd(
    index: RowIndex,
    people: readonly number[],
    from: number,
): number | null {
    let end: number | null | undefined;
    for (const id of people) {
        const span = index.expanded.get(id)!.held.find((s) => s.from === from);
        if (!span) continue;
        if (end === undefined) end = span.to;
        else if (end !== span.to) return null;
    }
    return end ?? null;
}

/**
 * The lines of one moves description. `top` is the row's description it belongs to, `size` how
 * many people "all of them" is, and `within` the part it is said within, if any.
 */
function moveLines(
    d: MoveDescription,
    top: MoveDescription,
    size: number,
    within?: Who,
): ExactLine[] {
    const whole = d.kind === "repeat" ? d.each[0]! : d;
    const extra =
        d.kind === "repeat" ? { times: d.times, period: d.period } : {};
    const base = {
        layer: "moves",
        lead: 0,
        description: top,
        cueIds: d.cueIds,
        ...(within && { within }),
        ...extra,
    } as const;
    switch (whole.kind) {
        case "all":
        case "allBut":
            return [
                {
                    ...base,
                    kind: "move",
                    from: whole.move.from,
                    to: whole.move.to,
                    what: whole.move.what,
                    lead: whole.move.lead,
                    people: whole.people,
                    who: whole.who,
                    allOfThem: whole.kind === "all",
                },
            ];
        case "groups":
            return whole.groups.flatMap((group) =>
                group.moves.map(
                    (move): ExactLine => ({
                        ...base,
                        kind: "move",
                        from: move.from,
                        to: move.to,
                        what: move.what,
                        lead: move.lead,
                        people: group.people,
                        who: group.who,
                        allOfThem: group.people.length === size,
                    }),
                ),
            );
        case "ripple":
            return [
                {
                    ...base,
                    kind: "ripple",
                    from: whole.from,
                    to: whole.to,
                    what: whole.what,
                    lead: whole.lead,
                    people: whole.people,
                    who: whole.who,
                    allOfThem: whole.people.length === size,
                },
            ];
        case "canon":
        case "many":
            return [
                {
                    ...base,
                    kind: whole.kind,
                    from: whole.from,
                    to: whole.to,
                    what: null,
                    people: whole.people,
                    who: whole.who,
                    allOfThem: whole.people.length === size,
                    ...(whole.kind === "many" && { parts: whole.parts }),
                },
            ];
        case "parts":
            return whole.parts.flatMap((part) =>
                part.moves.flatMap((move) =>
                    moveLines(move, top, part.people.length, part.who),
                ),
            );
        case "repeat":
            return [];
    }
}

/** The lines of a row as it is drawn. */
function rowLines(row: RowLike): ExactLine[] {
    const index = indexOf(row);
    const lines: ExactLine[] = [];
    for (const d of row.moves)
        lines.push(...moveLines(d, d, row.people.length));
    const change = (
        d: Description,
        group: HeldGroup,
        from: number,
    ): ExactLine[] => {
        if (group.joins.length === 0) return [];
        const joining = new Set(group.joins.flatMap((join) => join.people));
        const people = group.people.filter((id) => joining.has(id));
        const leads = new Set(group.joins.map((join) => join.lead));
        return [
            {
                layer: "held",
                kind: "change",
                from,
                to: commonEnd(index, people, from),
                what: group.joined ?? group.what,
                lead: leads.size === 1 ? group.joins[0]!.lead : 0,
                people,
                who: row.name(people),
                allOfThem: people.length === row.people.length,
                description: d,
                cueIds: [
                    ...new Set(group.joins.flatMap((join) => join.cueIds)),
                ].sort((a, b) => a - b),
            },
        ];
    };
    for (const d of row.held) {
        switch (d.kind) {
            case "all":
                lines.push(...change(d, d.group, d.from));
                break;
            case "allBut":
                lines.push(...change(d, d.group, d.from));
                lines.push(...change(d, d.except, d.from));
                break;
            case "groups":
                for (const group of d.groups)
                    lines.push(...change(d, group, d.from));
                break;
            case "ripple":
                lines.push({
                    layer: "held",
                    kind: "ripple",
                    from: d.from,
                    to: d.to,
                    what: d.target,
                    lead: 0,
                    people: d.people,
                    who: d.who,
                    allOfThem: d.people.length === row.people.length,
                    description: d,
                    cueIds: d.cueIds,
                });
                break;
            case "many":
                lines.push({
                    layer: "held",
                    kind: "many",
                    from: d.from,
                    to: d.to,
                    what: null,
                    lead: 0,
                    people: row.people,
                    who: row.name(row.people),
                    allOfThem: true,
                    parts: d.parts,
                    description: d,
                    cueIds: d.cueIds,
                });
                break;
        }
    }
    return lines.sort(byCount);
}

/**
 * The exact-moves list of a consolidated row. With no `people`, the row as it is drawn. With
 * some of its people, their own moves and changes; with one, who does each with them (`with`).
 * People who are not in the row are ignored.
 */
export function exactMoves(
    row: RowLike,
    people?: readonly number[],
): ExactLine[] {
    if (!people) return rowLines(row);
    const index = indexOf(row);
    const asked = row.people.filter((id) => people.includes(id));
    const found = new Map<
        string,
        {
            layer: "held" | "moves";
            from: number;
            to: number | null;
            what: What;
            lead: number;
            people: number[];
            cueIds: Set<number>;
        }
    >();
    for (const id of asked) {
        const own = index.expanded.get(id)!;
        for (const move of own.moves) {
            const key = moveKey(move);
            const line = found.get(key);
            if (line) {
                line.people.push(id);
                line.cueIds.add(move.cueId);
            } else
                found.set(key, {
                    layer: "moves",
                    from: move.from,
                    to: move.to,
                    what: move.what,
                    lead: move.lead,
                    people: [id],
                    cueIds: new Set([move.cueId]),
                });
        }
        for (const span of own.held) {
            const key = changeKey(span);
            const line = found.get(key);
            if (line) {
                line.people.push(id);
                if (line.to !== span.to) line.to = null;
                for (const cue of span.cueIds) line.cueIds.add(cue);
            } else
                found.set(key, {
                    layer: "held",
                    from: span.from,
                    to: span.to,
                    what: span.what,
                    lead: span.lead,
                    people: [id],
                    cueIds: new Set(span.cueIds),
                });
        }
    }
    const lines: ExactLine[] = [];
    for (const [key, line] of found) {
        let together: ExactWith | undefined;
        if (asked.length === 1) {
            const doing = index.doing.get(key) ?? [];
            const others = doing.filter((id) => id !== asked[0]);
            together =
                others.length === 0
                    ? { kind: "alone" }
                    : doing.length === row.people.length
                      ? { kind: "everyone" }
                      : { kind: "others", count: others.length, ids: others };
        }
        lines.push({
            layer: line.layer,
            kind: line.layer === "held" ? "change" : "move",
            from: line.from,
            to: line.to,
            what: line.what,
            lead: line.lead,
            people: line.people,
            who: row.name(line.people),
            allOfThem: line.people.length === asked.length,
            ...(together && { with: together }),
            cueIds: [...line.cueIds].sort((a, b) => a - b),
        });
    }
    return lines.sort(byCount);
}
