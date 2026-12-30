/**
 * The moves layer of a consolidated row (`types.ts`): what the row's people do that ends.
 *
 * 1. **Moments.** Moves that overlap in time are one moment (two that only touch are two), so
 *    moments never overlap and each owns its counts.
 * 2. **Passed along.** From each moment, the longest run of neighboring moments (rests of at most
 *    `maxRest` between them, `maxSpan` in all) in which every person does the same run of moves
 *    from their own start is one description: a **ripple** when the run is one move and three or
 *    more starts, a **canon** when it is two or more moves and two or more starts. Whether the
 *    moves overlap makes no difference, so a toss every four counts and a toss on every count
 *    are both found. Someone who does it twice, or whose spacing is off by a count, has a
 *    different run of moves, and no ripple or canon is claimed for those moments.
 * 3. **One moment.** What is left is named by how many different parts its people have: one
 *    (**all**, **all but a few**, or one group with the rest doing nothing), two or three
 *    (**groups**), or more (**many**).
 * 4. **Repeats.** The same description by the same people again and again at one spacing, the
 *    rest between no longer than the description itself, is one **repeat**.
 * 5. **Parts.** A row of several natural parts (the band's families, a family's sections, a
 *    section's saved groups: `naturalParts`) is also worked out part by part, each part as a row
 *    of its own. Where the parts' descriptions and the row's cover the same counts, whichever
 *    says it in fewer things is kept (groups counting one each, many parts as that many): so the
 *    flags' canon over the rifles' tosses is two parts and not a moment-by-moment tangle, and a
 *    toss by the whole row is still one block.
 *
 * Every step reads only neighbors, so an edit changes descriptions only near it.
 */
import { moveEventsOf } from "./expand";
import {
    ALL_RULES,
    MIN_RIPPLE_STEPS,
    fewOf,
    type ConsolidateOptions,
    type CueRefs,
    type KindHistory,
    type MoveDescription,
    type MoveEvent,
    type MoveGroup,
    type MovePart,
    type MovePartRow,
    type MoveVoice,
    type PhraseStep,
    type What,
} from "./types";
import {
    createWhoNamer,
    naturalParts,
    type Roster,
    type WhoNamer,
} from "./who";

interface Ev {
    /** The person's place in the row */
    readonly p: number;
    readonly from: number;
    readonly to: number;
    readonly what: What;
    readonly lead: number;
    readonly cueId: number;
    /** What kind of move it is: its value, length and lead-in, as a number */
    readonly sig: number;
}

/** One id when they are all the same, else all of them. */
const packed = (ids: number[]): CueRefs =>
    ids.every((id) => id === ids[0]) ? [ids[0]!] : ids;

const sortedCues = (events: readonly Ev[]): number[] =>
    [...new Set(events.map((e) => e.cueId))].sort((a, b) => a - b);

/** Whether `places` (per step, ascending within one) run down the row, or up it. */
function rowOrder(
    steps: readonly (readonly number[])[],
): "ascending" | "descending" | null {
    let ascending = true;
    let descending = true;
    for (let i = 1; i < steps.length; i++) {
        const before = steps[i - 1]!;
        const now = steps[i]!;
        if (before[before.length - 1]! >= now[0]!) ascending = false;
        if (before[0]! <= now[now.length - 1]!) descending = false;
    }
    return ascending ? "ascending" : descending ? "descending" : null;
}

const lastEnd = (events: readonly Ev[]) => {
    let end = events[0]!.to;
    for (const e of events) if (e.to > end) end = e.to;
    return end;
};

const evenlySpaced = (times: readonly number[]) =>
    times.every((t, i) => i < 2 || t - times[i - 1]! === times[1]! - times[0]!);

/**
 * Keeps each set of people's moves layer, so a row and the rows it is a part of work it out
 * once: `people`, then how to work it out.
 */
export type MovesCache = (
    people: readonly number[],
    make: () => MoveDescription[],
) => MoveDescription[];

/** The moves layer's descriptions for a row, in order, none overlapping. */
export function describeMoves(
    people: readonly number[],
    history: KindHistory,
    roster: Roster,
    name: WhoNamer,
    options: ConsolidateOptions = {},
    cache?: MovesCache,
): MoveDescription[] {
    const own = describeRow(people, history, name, options);
    if (options.rules?.parts === false || own.length === 0) return own;
    const parts = naturalParts(roster, people);
    if (!parts) return own;
    const byPart = parts.map((part) => {
        const make = () =>
            describeMoves(
                part,
                history,
                roster,
                createWhoNamer(roster, part),
                options,
                cache,
            );
        return cache ? cache(part, make) : make();
    });
    return inParts(own, parts, byPart, people, name);
}

/**
 * How many things a description says: one for everyone together, a ripple or a canon, one per
 * group, one per part of many, and a repeat what it repeats.
 */
function saysOf(d: MoveDescription): number {
    if (d.kind === "many") return d.parts;
    if (d.kind === "groups") return d.groups.length;
    if (d.kind === "repeat") return saysOf(d.each[0]!);
    if (d.kind === "parts")
        return d.parts.reduce(
            (sum, part) =>
                sum + part.moves.reduce((n, move) => n + saysOf(move), 0),
            0,
        );
    return 1;
}

/**
 * The row's own descriptions, with each stretch that its parts say in fewer things given to
 * them. A stretch is counts that the row's descriptions and the parts' cover between them
 * without a break, so both say exactly the same moves there.
 */
function inParts(
    own: readonly MoveDescription[],
    parts: readonly (readonly number[])[],
    byPart: readonly (readonly MoveDescription[])[],
    people: readonly number[],
    name: WhoNamer,
): MoveDescription[] {
    const spans: { d: MoveDescription; part: number }[] = [
        ...own.map((d) => ({ d, part: -1 })),
        ...byPart.flatMap((list, part) => list.map((d) => ({ d, part }))),
    ].sort((a, b) => a.d.from - b.d.from || a.d.to - b.d.to || a.part - b.part);
    const placeOf = new Map(people.map((id, i) => [id, i]));
    const out: MoveDescription[] = [];
    for (let i = 0; i < spans.length; ) {
        let j = i;
        let end = spans[i]!.d.to;
        while (j + 1 < spans.length && spans[j + 1]!.d.from < end) {
            j++;
            if (spans[j]!.d.to > end) end = spans[j]!.d.to;
        }
        const stretch = spans.slice(i, j + 1);
        i = j + 1;
        const rows = stretch.filter((s) => s.part < 0).map((s) => s.d);
        const theirs = stretch.filter((s) => s.part >= 0);
        const rowSays = rows.reduce((n, d) => n + saysOf(d), 0);
        const partsSay = theirs.reduce((n, s) => n + saysOf(s.d), 0);
        const better =
            partsSay < rowSays ||
            (partsSay === rowSays &&
                rows.some((d) => d.kind === "many") &&
                theirs.some((s) => s.d.kind !== "many"));
        if (!better) {
            out.push(...rows);
            continue;
        }
        // One entry per part; a part that is itself in parts gives its own
        const entries = new Map<
            string,
            { people: readonly number[]; moves: MoveDescription[] }
        >();
        const give = (who: readonly number[], d: MoveDescription) => {
            const key = who.join(",");
            const entry = entries.get(key);
            if (entry) entry.moves.push(d);
            else entries.set(key, { people: who, moves: [d] });
        };
        for (const { d, part } of theirs)
            if (d.kind === "parts")
                for (const inner of d.parts)
                    for (const move of inner.moves) give(inner.people, move);
            else give(parts[part]!, d);
        const partRows: MovePartRow[] = [...entries.values()]
            .sort(
                (a, b) =>
                    placeOf.get(a.people[0]!)! - placeOf.get(b.people[0]!)!,
            )
            .map((entry) => ({
                people: entry.people,
                who: name(entry.people),
                moves: entry.moves.sort((a, b) => a.from - b.from),
            }));
        const doing = new Set(theirs.flatMap((s) => s.d.people));
        const ids = people.filter((id) => doing.has(id));
        out.push({
            layer: "moves",
            kind: "parts",
            from: stretch[0]!.d.from,
            to: end,
            people: ids,
            who: name(ids),
            cueIds: [...new Set(theirs.flatMap((s) => s.d.cueIds))].sort(
                (a, b) => a - b,
            ),
            parts: partRows,
        });
    }
    return out;
}

/** A row said as one: steps 1 to 4. */
function describeRow(
    people: readonly number[],
    history: KindHistory,
    name: WhoNamer,
    options: ConsolidateOptions = {},
): MoveDescription[] {
    const rules = { ...ALL_RULES, ...options.rules };
    const maxRest = options.maxRest ?? 8;
    const maxSpan = options.maxSpan ?? 64;
    const few = fewOf(people.length);

    // Every move, by when it starts, then by the person's place in the row
    const sigs = new Map<string, number>();
    const events: Ev[] = [];
    people.forEach((id, p) => {
        for (const move of history.get(id)?.moves ?? []) {
            const key = `${move.what.key}|${move.to - move.from}|${move.lead}`;
            let sig = sigs.get(key);
            if (sig === undefined) {
                sig = sigs.size;
                sigs.set(key, sig);
            }
            events.push({ p, ...move, sig });
        }
    });
    if (events.length === 0) return [];
    events.sort((a, b) => a.from - b.from || a.p - b.p);

    // Moments: moves that overlap in time. `starts[a]` is a moment's first event
    const starts: number[] = [];
    const momentFrom: number[] = [];
    const momentTo: number[] = [];
    const momentOf = new Int32Array(events.length);
    for (let i = 0; i < events.length; i++) {
        const e = events[i]!;
        const last = momentTo.length - 1;
        if (last < 0 || e.from >= momentTo[last]!) {
            starts.push(i);
            momentFrom.push(e.from);
            momentTo.push(e.to);
        } else if (e.to > momentTo[last]!) momentTo[last] = e.to;
        momentOf[i] = momentTo.length - 1;
    }
    starts.push(events.length);
    const moments = momentFrom.length;

    // Each person's events in order, to read one person's run of moves from any event
    const byPerson: number[][] = people.map(() => []);
    const placeInPerson = new Int32Array(events.length);
    events.forEach((e, i) => {
        placeInPerson[i] = byPerson[e.p]!.length;
        byPerson[e.p]!.push(i);
    });

    const stamp = new Int32Array(people.length);
    const seen = new Int32Array(people.length);
    const first = new Float64Array(people.length);
    let check = 0;
    /** What `sameRun` found when it returns `SAME` */
    let runSteps = 0;
    let runStarts = 0;
    // The run to match from one moment: the first person's moves from there on
    const offsets: number[] = [];
    const kinds: number[] = [];
    const eventOf: number[] = [];

    /** Sets the run to match to the moves of whoever starts moment `a`, up to event `hi`. */
    function leadRun(a: number, hi: number) {
        const lo = starts[a]!;
        const lead = events[lo]!;
        const own = byPerson[lead.p]!;
        offsets.length = 0;
        kinds.length = 0;
        eventOf.length = 0;
        for (let k = placeInPerson[lo]!; k < own.length && own[k]! < hi; k++) {
            const e = events[own[k]!]!;
            offsets.push(e.from - lead.from);
            kinds.push(e.sig);
            eventOf.push(own[k]!);
        }
    }

    /**
     * Whether everyone with a move in moments `a` to `b` does the same run of moves from their
     * own start (`leadRun(a, …)` first). `SAME`, with the run's length and how many different
     * starts in `runSteps` and `runStarts`; `SHORT` when someone's run is cut off by the end;
     * else the event that doesn't fit, which no shorter stretch holding it can fit either.
     */
    function sameRun(a: number, b: number): number {
        const lo = starts[a]!;
        const hi = starts[b + 1]!;
        // How much of the lead's run lies in these moments
        let steps = 0;
        while (steps < eventOf.length && eventOf[steps]! < hi) steps++;
        check++;
        let done = 0;
        let who = 0;
        let begun = 0;
        let lastStart = -1;
        for (let i = lo; i < hi; i++) {
            const e = events[i]!;
            if (stamp[e.p] !== check) {
                stamp[e.p] = check;
                seen[e.p] = 0;
                first[e.p] = e.from;
                who++;
                // Events are in order of start, so each new start is a later one
                if (e.from !== lastStart) {
                    begun++;
                    lastStart = e.from;
                }
            }
            const k = seen[e.p]!;
            if (
                k >= steps ||
                kinds[k] !== e.sig ||
                offsets[k] !== e.from - first[e.p]!
            )
                return i;
            seen[e.p] = k + 1;
            if (k + 1 === steps) done++;
        }
        if (done !== who) return SHORT;
        runSteps = steps;
        runStarts = begun;
        return SAME;
    }

    const idsOf = (places: readonly number[]) => places.map((p) => people[p]!);

    /** A ripple or a canon over events that `sameRun` passed. */
    function passedAlong(lo: number, hi: number): MoveDescription {
        const slice = events.slice(lo, hi);
        const lead = slice[0]!;
        const own = byPerson[lead.p]!;
        const phrase: PhraseStep[] = [];
        for (let k = placeInPerson[lo]!; k < own.length && own[k]! < hi; k++) {
            const e = events[own[k]!]!;
            phrase.push({
                offset: e.from - lead.from,
                length: e.to - e.from,
                what: e.what,
                lead: e.lead,
            });
        }
        // Voices by where they start; each person's events are already in order
        const perPerson = new Map<number, Ev[]>();
        for (const e of slice) {
            const list = perPerson.get(e.p);
            if (list) list.push(e);
            else perPerson.set(e.p, [e]);
        }
        const byStart = new Map<number, number[]>();
        for (const [p, list] of perPerson) {
            const at = list[0]!.from;
            const voice = byStart.get(at);
            if (voice) voice.push(p);
            else byStart.set(at, [p]);
        }
        const voicePlaces = [...byStart]
            .sort((x, y) => x[0] - y[0])
            .map(([at, places]) => ({
                at,
                places: places.sort((x, y) => x - y),
            }));
        const voices: MoveVoice[] = voicePlaces.map(({ at, places }) => ({
            at,
            people: idsOf(places),
            cues: phrase.map((_, s) =>
                packed(places.map((p) => perPerson.get(p)![s]!.cueId)),
            ),
        }));
        const all = [...perPerson.keys()].sort((x, y) => x - y);
        const ids = idsOf(all);
        const base = {
            layer: "moves",
            from: lead.from,
            to: lastEnd(slice),
            people: ids,
            who: name(ids),
            cueIds: sortedCues(slice),
            even: evenlySpaced(voices.map((voice) => voice.at)),
            inRowOrder: rowOrder(voicePlaces.map((voice) => voice.places)),
        } as const;
        const one = phrase[0]!;
        return phrase.length === 1
            ? {
                  ...base,
                  kind: "ripple",
                  what: one.what,
                  length: one.length,
                  lead: one.lead,
                  steps: voices,
              }
            : { ...base, kind: "canon", phrase, voices };
    }

    /** One moment, by how many different parts its people have. */
    function moment(lo: number, hi: number): MoveDescription {
        const slice = events.slice(lo, hi);
        const perPerson = new Map<number, Ev[]>();
        for (const e of slice) {
            const list = perPerson.get(e.p);
            if (list) list.push(e);
            else perPerson.set(e.p, [e]);
        }
        const parts = new Map<string, number[]>();
        for (const [p, list] of perPerson) {
            const key = list.map((e) => `${e.from}:${e.sig}`).join(",");
            const same = parts.get(key);
            if (same) same.push(p);
            else parts.set(key, [p]);
        }
        const all = [...perPerson.keys()].sort((x, y) => x - y);
        const ids = idsOf(all);
        const base = {
            layer: "moves",
            from: slice[0]!.from,
            to: lastEnd(slice),
            people: ids,
            who: name(ids),
            cueIds: sortedCues(slice),
        } as const;
        if (parts.size > 3) {
            const raw: MoveEvent[] = slice.map((e) => ({
                person: people[e.p]!,
                from: e.from,
                to: e.to,
                what: e.what,
                lead: e.lead,
                cueId: e.cueId,
            }));
            return { ...base, kind: "many", parts: parts.size, events: raw };
        }
        const groups: MoveGroup[] = [...parts.values()]
            .map((places) => places.sort((x, y) => x - y))
            .sort((x, y) => x[0]! - y[0]!)
            .map((places) => {
                const groupIds = idsOf(places);
                const moves: MovePart[] = perPerson
                    .get(places[0]!)!
                    .map((e, s) => ({
                        from: e.from,
                        to: e.to,
                        what: e.what,
                        lead: e.lead,
                        cues: packed(
                            places.map((p) => perPerson.get(p)![s]!.cueId),
                        ),
                    }));
                return { people: groupIds, who: name(groupIds), moves };
            });
        const [only] = groups;
        if (groups.length === 1 && only!.moves.length === 1) {
            const move = only!.moves[0]!;
            const missing = people.length - ids.length;
            if (missing === 0) return { ...base, kind: "all", move };
            if (rules.allBut && missing <= few) {
                const doing = new Set(ids);
                const except = people.filter((id) => !doing.has(id));
                return {
                    ...base,
                    kind: "allBut",
                    move,
                    except,
                    exceptWho: name(except),
                };
            }
        }
        return { ...base, kind: "groups", groups };
    }

    const out: MoveDescription[] = [];
    for (let a = 0; a < moments; a++) {
        // The furthest moment a ripple or canon starting here may reach
        let reach = a;
        if (rules.ripple || rules.canon)
            while (
                reach + 1 < moments &&
                momentFrom[reach + 1]! - momentTo[reach]! <= maxRest &&
                momentTo[reach + 1]! - momentFrom[a]! <= maxSpan
            )
                reach++;
        let taken = -1;
        leadRun(a, starts[reach + 1]!);
        for (let b = reach; b >= a; b--) {
            const found = sameRun(a, b);
            if (found === SHORT) continue;
            if (found !== SAME) {
                // Try next the longest stretch that leaves the misfit out
                b = momentOf[found]!;
                continue;
            }
            // Everyone together: every shorter stretch is too, so nothing is passed along
            if (runStarts === 1) break;
            if (
                runSteps === 1
                    ? rules.ripple && runStarts >= MIN_RIPPLE_STEPS
                    : rules.canon && runStarts >= 2
            ) {
                taken = b;
                break;
            }
        }
        if (taken >= 0) {
            out.push(passedAlong(starts[a]!, starts[taken + 1]!));
            a = taken;
        } else out.push(moment(starts[a]!, starts[a + 1]!));
    }
    return rules.repeat ? repeats(out, maxRest) : out;
}

const SAME = -2;
const SHORT = -1;

/** A description's moves from its own start, for telling whether two are alike. */
function shapeOf(d: MoveDescription): string {
    return moveEventsOf(d)
        .sort((a, b) => a.person - b.person || a.from - b.from)
        .map(
            (e) =>
                `${e.person}:${e.from - d.from}:${e.to - e.from}:${e.lead}:${e.what.key}`,
        )
        .join(";");
}

/** Wraps runs of alike descriptions at one spacing as repeats. */
function repeats(
    list: readonly MoveDescription[],
    maxRest: number,
): MoveDescription[] {
    const out: MoveDescription[] = [];
    const shapes = new Map<number, string>();
    const shape = (i: number) => {
        let known = shapes.get(i);
        if (known === undefined) {
            known = `${list[i]!.kind}|${shapeOf(list[i]!)}`;
            shapes.set(i, known);
        }
        return known;
    };
    for (let i = 0; i < list.length; i++) {
        const d = list[i]!;
        const length = d.to - d.from;
        let j = i;
        let period = 0;
        while (j + 1 < list.length) {
            const next = list[j + 1]!;
            const gap = next.from - list[j]!.from;
            const rest = gap - length;
            if (
                next.to - next.from !== length ||
                next.people.length !== d.people.length ||
                (j === i
                    ? rest < 0 || rest > Math.min(maxRest, length)
                    : gap !== period) ||
                shape(j + 1) !== shape(i)
            )
                break;
            period = gap;
            j++;
        }
        if (j === i) {
            out.push(d);
            continue;
        }
        const each = list.slice(i, j + 1);
        out.push({
            layer: "moves",
            kind: "repeat",
            from: d.from,
            to: each[each.length - 1]!.to,
            people: d.people,
            who: d.who,
            cueIds: [...new Set(each.flatMap((e) => e.cueIds))].sort(
                (a, b) => a - b,
            ),
            times: each.length,
            period,
            each,
        });
        i = j;
    }
    return out;
}
