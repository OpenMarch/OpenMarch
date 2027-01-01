/**
 * The exact-moves list (docs/timeline/ui.md, UI-39): the lines `exactMoves` reads from a row
 * (`consolidate/list.ts`) laid out by page, and the find box that narrows them to some people.
 * Pure.
 */
import { exactMoves, type ExactLine, type Roster } from "../consolidate";
import { spanAt, type CountSpan } from "./map";

/** A line with the lane it is from: one person's list covers every kind of cue */
export interface KindLine<K extends string = string> {
    readonly kind: K;
    readonly line: ExactLine;
    /**
     * A line under a ripple, a phrase ripple or many parts: one of the moves it is made of. The
     * count of the line it is under, which is where the list puts it.
     */
    readonly under?: number;
}

/** A row's line and, for one of the moves a line above it is made of, that line's count */
export interface RowLine {
    readonly line: ExactLine;
    readonly under?: number;
}

type ExactRow = Parameters<typeof exactMoves>[0];

/** A line that says several people's different moves as one thing */
const saysMany = (line: ExactLine) =>
    line.kind === "ripple" || line.kind === "canon" || line.kind === "many";

/** The first of `lines` (sorted by count) that starts at or after `count` */
function firstFrom(lines: readonly ExactLine[], count: number): number {
    let low = 0;
    let high = lines.length;
    while (low < high) {
        const mid = (low + high) >> 1;
        if (lines[mid]!.from < count) low = mid + 1;
        else high = mid;
    }
    return low;
}

/** Each cue's own count and people, for the cues that change nothing (`onOwnCounts`) */
export interface OwnCues {
    readonly start: (cueId: number) => number | undefined;
    readonly people: (cueId: number) => readonly number[] | undefined;
}

/**
 * A lasting cue that sets what its people already hold changes nothing, so no line starts on its
 * count: it rides on the change before it (`consolidate/history.ts`), which for the home value
 * is the start of the show. The list still owes it a line (UI-41): on its own count, for its
 * own people, so it can be seen, gone to and picked where it was put. What is left of the line
 * it rode on keeps the cues that did start it; the home value nothing set is then left out as
 * ever (`isStartingHome`).
 */
function onOwnCounts(
    lines: readonly ExactLine[],
    row: ExactRow,
    cues: OwnCues | undefined,
): ExactLine[] {
    if (!cues) return [...lines];
    const out: ExactLine[] = [];
    for (const line of lines) {
        if (line.layer !== "held" || line.kind !== "change") {
            out.push(line);
            continue;
        }
        const later = new Map<number, number[]>();
        const started: number[] = [];
        for (const id of line.cueIds) {
            const at = cues.start(id);
            if (at === undefined || at <= line.from) started.push(id);
            else later.set(at, [...(later.get(at) ?? []), id]);
        }
        if (later.size === 0) {
            out.push(line);
            continue;
        }
        // With no cue of its own left, a value that isn't the home one still began here (a
        // change that landed under a move): its line stays whole
        if (started.length === 0 && line.what?.isDefault !== true) {
            out.push(line);
            continue;
        }
        out.push({ ...line, cueIds: started });
        for (const [at, ids] of later) {
            const theirs = new Set(ids.flatMap((id) => cues.people(id) ?? []));
            const people = line.people.filter((id) => theirs.has(id));
            const whole =
                people.length === 0 || people.length === line.people.length;
            out.push({
                ...line,
                from: at,
                lead: 0,
                cueIds: ids,
                ...(whole
                    ? {}
                    : {
                          people,
                          who: row.name(people),
                          allOfThem: false,
                      }),
            });
        }
    }
    return out.sort(
        (a, b) =>
            a.from - b.from ||
            (a.layer === b.layer ? 0 : a.layer === "held" ? -1 : 1),
    );
}

/**
 * The exact-moves list of a row, or of some of its people (`exactMoves`), as the list shows it:
 *
 * - a repeat is a line for each time through (`eachTime`);
 * - in the row's own list, a ripple, a phrase ripple or many parts is still one line, as the
 *   row draws one block, and under it is every move it is made of, each with who does it and
 *   the cue to pick. That is what makes the list exact: the row says "Toss ripple", the list
 *   says who tosses on which count.
 */
export function rowLines(
    row: ExactRow,
    people?: readonly number[],
    cues?: OwnCues,
): RowLine[] {
    const lines = onOwnCounts(
        exactMoves(row, people).flatMap(eachTime),
        row,
        cues,
    );
    if (people || !lines.some(saysMany)) return lines.map((line) => ({ line }));
    // Everyone's own moves, once: most blocks are read off it
    const all = exactMoves(row, row.people);
    const out: RowLine[] = [];
    // The steps that ended the ripples so far, which are listed under them and not again
    const closed: { at: number; what: string; people: Set<number> }[] = [];
    for (const line of lines) {
        if (
            line.kind === "change" &&
            closed.some(
                (step) =>
                    step.at === line.from &&
                    step.what === line.what?.key &&
                    line.people.every((id) => step.people.has(id)),
            )
        )
            continue;
        out.push({ line });
        if (!saysMany(line)) continue;
        const among = new Set(line.people);
        const to = line.to ?? Infinity;
        // A held ripple ends on the count its last people move, which the block after it owns:
        // that step is still one of the ripple's, and is listed under it
        const closing =
            line.description?.layer === "held" &&
            line.description.kind === "ripple"
                ? line.description.closing.at
                : undefined;
        const end = closing === undefined ? to : Math.max(to, closing + 1);
        if (
            closing !== undefined &&
            line.what &&
            line.description?.kind === "ripple" &&
            line.description.layer === "held"
        )
            closed.push({
                at: closing,
                what: line.what.key,
                people: new Set(line.description.closing.people),
            });
        const inside = (own: ExactLine) =>
            own.layer === line.layer &&
            !isStartingHome(own) &&
            (own.from < to || own.what?.key === line.what?.key);
        let made: ExactLine[] = [];
        let shared = false;
        for (let i = firstFrom(all, line.from); i < all.length; i++) {
            const own = all[i]!;
            if (own.from >= end) break;
            if (!inside(own)) continue;
            const theirs = own.people.filter((id) => among.has(id)).length;
            if (theirs === 0) continue;
            // Someone outside the block does the same thing on the same counts
            if (theirs !== own.people.length) {
                shared = true;
                break;
            }
            made.push(own);
        }
        if (shared)
            made = exactMoves(row, line.people).filter(
                (own) => own.from >= line.from && own.from < end && inside(own),
            );
        for (const own of made) out.push({ line: own, under: line.from });
    }
    return out;
}

export type ListItem<K extends string = string> =
    | {
          readonly type: "mark";
          readonly key: string;
          /** A rehearsal mark's name ("A", "Ballad") */
          readonly name: string;
      }
    | {
          readonly type: "page";
          readonly key: string;
          /** The page's name; undefined for counts no page names */
          readonly name: string | undefined;
          /** The count it starts on */
          readonly count: number;
      }
    | {
          readonly type: "line";
          readonly key: string;
          readonly kind: K;
          readonly line: ExactLine;
          /** The line's first count within its page, from 1 */
          readonly from: number;
          /**
           * Its last count within the same page; null when it ends on a later page or, for a
           * lasting change, lasts until they next change
           */
          readonly to: number | null;
          /** Where the list puts it: its own first count, or that of the line it is under */
          readonly at: number;
          /** Whether it is one of the moves the line above it is made of */
          readonly inside: boolean;
      };

const listedAt = (line: KindLine) => line.under ?? line.line.from;
const byCount = (a: KindLine, b: KindLine) => listedAt(a) - listedAt(b);

/**
 * The home value a person starts the show on: nothing set it, so it is not a move and the list
 * leaves it out.
 */
export const isStartingHome = (line: ExactLine) =>
    line.layer === "held" &&
    line.cueIds.length === 0 &&
    line.what?.isDefault === true;

/**
 * A repeat's line as a line for each time through: in a row "Drop spin ×4" is one block, and
 * the list is where each of the four has a line of its own, with its own cue, to go to and
 * pick. A line that is no repeat comes back as it is.
 */
export function eachTime(line: ExactLine): ExactLine[] {
    const { times, period, ...once } = line;
    if (times === undefined || period === undefined || times < 2) return [line];
    const d = line.description;
    const each = d?.kind === "repeat" ? d.each : undefined;
    // Where groups repeat together, which group's which move the line is
    const first = each?.[0];
    let at: readonly [number, number] | undefined;
    if (first?.kind === "groups")
        first.groups.forEach((group, g) =>
            group.moves.forEach((move, m) => {
                if (
                    group.people === line.people &&
                    move.from === line.from &&
                    move.what.key === line.what?.key
                )
                    at = [g, m];
            }),
        );
    return Array.from({ length: times }, (_, k) => {
        const time = each?.[k];
        const own =
            at && time?.kind === "groups"
                ? time.groups[at[0]]?.moves[at[1]]?.cues
                : undefined;
        return {
            ...once,
            from: line.from + k * period,
            to: line.to === null ? null : line.to + k * period,
            cueIds: own ? [...new Set(own)] : (time?.cueIds ?? line.cueIds),
        };
    });
}

/**
 * The list's items, top to bottom: each page that has a line as a heading, then its lines in
 * count order; a rehearsal mark is a heading above the first page that starts at or after it,
 * once.
 * The home value people start the show on is left out (`isStartingHome`), a repeat is a line
 * for each time through (`eachTime`), and a line under another (`under`) stays under it.
 */
export function listItems<K extends string>(
    lines: readonly KindLine<K>[],
    pages: readonly CountSpan[],
    marks: readonly { readonly count: number; readonly name: string }[] = [],
): ListItem<K>[] {
    const sorted = lines
        .filter(({ line }) => !isStartingHome(line))
        .flatMap(({ kind, line, under }): KindLine<K>[] =>
            eachTime(line).map((one) => ({ kind, line: one, under })),
        )
        .sort(byCount);
    const pending = [...marks].sort((a, b) => a.count - b.count);
    const out: ListItem<K>[] = [];
    let page = -1;
    sorted.forEach((listed, i) => {
        const { kind, line } = listed;
        // Each line is under the page its own counts are on. A move of a ripple that runs on
        // into the next page has that page's heading above it, and a line after the ripple
        // that starts back on the earlier page has that page's heading again
        const found = spanAt(pages, line.from);
        // Counts no page names read as one stretch, however the map cuts them up
        let at = found;
        let end = found;
        if (pages[found] && pages[found]!.name === undefined) {
            while (at > 0 && pages[at - 1]!.name === undefined) at--;
            while (end < pages.length - 1 && pages[end + 1]!.name === undefined)
                end++;
        }
        const span = pages[at] && {
            from: pages[at]!.from,
            to: pages[end]!.to,
            name: pages[at]!.name,
        };
        if (at !== page) {
            page = at;
            // The latest mark this page has reached; earlier ones had no lines of their own
            let mark: { count: number; name: string } | undefined;
            while (
                pending.length > 0 &&
                pending[0]!.count < (span?.to ?? Infinity)
            )
                mark = pending.shift();
            if (mark)
                out.push({
                    type: "mark",
                    key: `mark:${mark.count}`,
                    name: mark.name,
                });
            out.push({
                type: "page",
                key: `page:${at}:${i}`,
                name: span?.name,
                count: span?.from ?? 0,
            });
        }
        const start = span?.from ?? 0;
        const last = line.to === null ? null : line.to - 1;
        out.push({
            type: "line",
            key: `line:${i}`,
            kind,
            line,
            at: listedAt(listed),
            inside: listed.under !== undefined,
            from: line.from - start + 1,
            to:
                line.layer === "held" ||
                last === null ||
                (span !== undefined && last >= span.to)
                    ? null
                    : last - start + 1,
        });
    });
    return out;
}

/**
 * The headings pinned over the top of a scrolled list, and how far up the next heading has
 * pushed them (`y`, zero or below).
 *
 * They are the headings of the first item still showing at `top`: its page, and with it the
 * rehearsal mark that page is the first of. The next heading down does not slide under them:
 * as it reaches their lower edge it pushes them up and out, and is pinned itself once it is
 * at the top. So what is pinned is always the heading of the line right under it.
 *
 * `shown` is the items laid out around the view, in order, and `height` a heading's height.
 */
export function pinnedHeadings<K extends string>(
    items: readonly ListItem<K>[],
    shown: readonly { index: number; start: number; end: number }[],
    top: number,
    height: number,
): { headings: ListItem<K>[]; y: number } {
    const first = shown.find((item) => item.end > top) ?? shown[0];
    if (!first || !items[first.index]) return { headings: [], y: 0 };
    let page = first.index;
    // A mark at the top is pinned with its page, the heading right under it
    if (items[page]!.type === "mark" && items[page + 1]?.type === "page")
        page++;
    else while (page >= 0 && items[page]!.type === "line") page--;
    if (page < 0) return { headings: [], y: 0 };
    const headings =
        items[page - 1]?.type === "mark" && items[page]!.type === "page"
            ? [items[page - 1]!, items[page]!]
            : [items[page]!];
    const next = shown.find(
        (item) => item.index > page && items[item.index]?.type !== "line",
    );
    const y = next
        ? Math.min(0, next.start - top - headings.length * height)
        : 0;
    return { headings, y };
}

/** The first item at or after `count`: where a list opened from a block scrolls to */
export function itemAtCount(items: readonly ListItem[], count: number): number {
    let found = -1;
    for (let i = 0; i < items.length; i++) {
        const item = items[i]!;
        if (item.type !== "line") continue;
        found = i;
        if (item.at >= count) return i;
    }
    return Math.max(found, 0);
}

/** A drill number or a run of them: "F7", "f1-6", "F1–F6", and with no letter "7", "1-6" */
const DRILL = /^([a-z]*)\s*(\d+)(?:\s*[-–]\s*[a-z]*\s*(\d+))?$/;

/**
 * Who the find box names, of `among` and in their order: drill numbers ("F7", "F1-6"), a
 * section's name, a family's, or a saved group's, several split by commas. A name may be typed
 * in part ("trump"). Null for an empty box (everyone); an empty list when nobody matches.
 */
export function findPeople(
    query: string,
    roster: Roster,
    among: readonly number[],
    familyName: (family: string) => string = (name) => name,
): number[] | null {
    const terms = query
        .split(",")
        .map((term) => term.trim().toLowerCase())
        .filter((term) => term !== "");
    if (terms.length === 0) return null;
    const found = new Set<number>();
    for (const term of terms) {
        const named = (matches: (name: string) => boolean) => {
            let any = false;
            for (const tag of roster.tags ?? [])
                if (matches(tag.name.toLowerCase())) {
                    for (const id of tag.ids) found.add(id);
                    any = true;
                }
            for (const m of roster.marchers)
                if (
                    matches(m.section.toLowerCase()) ||
                    (m.family !== undefined &&
                        (matches(m.family.toLowerCase()) ||
                            matches(familyName(m.family).toLowerCase())))
                ) {
                    found.add(m.id);
                    any = true;
                }
            return any;
        };
        if (named((name) => name === term)) continue;
        const drill = DRILL.exec(term);
        if (drill) {
            const prefix = drill[1]!;
            const first = Number(drill[2]);
            const last = drill[3] === undefined ? first : Number(drill[3]);
            const [low, high] = first <= last ? [first, last] : [last, first];
            for (const m of roster.marchers)
                if (
                    (prefix === "" ||
                        m.drill_prefix.toLowerCase() === prefix) &&
                    m.drill_order >= low &&
                    m.drill_order <= high
                )
                    found.add(m.id);
            continue;
        }
        named((name) => name.startsWith(term));
    }
    return among.filter((id) => found.has(id));
}
