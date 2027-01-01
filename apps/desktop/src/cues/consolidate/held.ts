/**
 * The held layer of a consolidated row (`types.ts`): what the row's people hold.
 *
 * A lasting value has no length of its own: it lasts until that person's next lasting cue. So the
 * layer is built from change points. The row is cut wherever anyone in it changes what they hold;
 * between two cuts nobody changes, and the people are grouped by what they hold (a block). A
 * block therefore ends exactly where its groups stop being the same, never because some other
 * part of the show is busy, and a show-long value is one block.
 *
 * Blocks are then described, strongest rule first:
 *
 * - **ripple**: three or more cuts in a row at each of which the only change is people moving
 *   from one value to one other. Nobody can move back without a different kind of cut, so the
 *   run is people going over a few at a time. The last cut closes it and starts whatever follows.
 * - **all**, **all but a few** (two groups, one small), **groups** (two or three).
 * - **many**: four or more groups. Neighbors that are both many are one description, so a show
 *   where everyone changes on every count is one block per row, not one per count.
 */
import {
    ALL_RULES,
    DEFAULT_KEY,
    MIN_RIPPLE_STEPS,
    fewOf,
    type ConsolidateOptions,
    type HeldBlock,
    type HeldDescription,
    type HeldGroup,
    type HeldJoin,
    type HeldSpan,
    type HeldStep,
    type KindHistory,
    type What,
} from "./types";
import type { WhoNamer } from "./who";

export interface BuiltBlocks {
    readonly blocks: readonly HeldBlock[];
    /**
     * For each block, the one change that starts it, when everyone who changes there makes that
     * same change; else null.
     */
    readonly moved: readonly (Transfer | null)[];
}

/** People going from holding one thing to holding another. */
export interface Transfer {
    /** The two keys as one string, to compare transfers by. */
    readonly id: string;
    readonly source: string;
    readonly target: string;
}

interface GroupDraft {
    what: What;
    /** Whether every default in the group is the same value */
    mixed: boolean;
    people: number[];
    joins: Map<string, { people: number[]; lead: number; cueIds: number[] }>;
    /** What those who join by a cue hold: undefined with none yet, null when it differs */
    joined?: What | null;
}

/** The row's blocks: one per stretch over which nobody in it changes what they hold. */
export function heldBlocks(
    people: readonly number[],
    history: KindHistory,
    name: WhoNamer,
): BuiltBlocks {
    const spans: (readonly HeldSpan[])[] = people.map(
        (id) => history.get(id)?.held ?? [],
    );
    const cutSet = new Set<number>([0]);
    let end = 0;
    for (const list of spans)
        for (const span of list) {
            cutSet.add(span.from);
            if (span.to > end) end = span.to;
        }
    const cuts = [...cutSet].sort((a, b) => a - b);
    const at = new Int32Array(people.length);
    const before: (string | undefined)[] = new Array(people.length);
    const blocks: HeldBlock[] = [];
    const moved: (Transfer | null)[] = [];
    const last = new Map<string, HeldGroup>();

    for (let c = 0; c < cuts.length; c++) {
        const from = cuts[c]!;
        const to = cuts[c + 1] ?? end;
        if (to <= from) continue;
        const drafts = new Map<string, GroupDraft>();
        let change: Transfer | null | undefined;
        for (let i = 0; i < people.length; i++) {
            const list = spans[i]!;
            let k = at[i]!;
            while (k < list.length - 1 && list[k]!.to <= from) k++;
            at[i] = k;
            const span = list[k];
            if (!span) continue;
            const { key } = span.what;
            let draft = drafts.get(key);
            if (!draft) {
                draft = {
                    what: span.what,
                    mixed: false,
                    people: [],
                    joins: new Map(),
                };
                drafts.set(key, draft);
            } else if (span.what.value !== draft.what.value) draft.mixed = true;
            draft.people.push(people[i]!);
            if (span.from === from) {
                if (span.cueIds.length > 0)
                    draft.joined =
                        draft.joined === undefined ||
                        draft.joined?.value === span.what.value
                            ? (draft.joined ?? span.what)
                            : null;
                const joinKey = `${span.lead}|${span.cueIds.join(",")}`;
                const join = draft.joins.get(joinKey);
                if (join) join.people.push(people[i]!);
                else
                    draft.joins.set(joinKey, {
                        people: [people[i]!],
                        lead: span.lead,
                        cueIds: [...span.cueIds],
                    });
                if (blocks.length > 0) {
                    const id = `${before[i]}\u0000${key}`;
                    if (change === undefined)
                        change = { id, source: before[i]!, target: key };
                    else if (change !== null && change.id !== id) change = null;
                }
            }
            before[i] = key;
        }
        const groups: HeldGroup[] = [];
        for (const draft of drafts.values()) {
            // Mostly a group is who it was a block ago: then it is named the same
            const was = last.get(draft.what.key);
            const same =
                was !== undefined &&
                was.people.length === draft.people.length &&
                was.people.every((id, i) => id === draft.people[i]);
            const mixed = draft.what.key === DEFAULT_KEY && draft.mixed;
            groups.push({
                what: mixed
                    ? { key: DEFAULT_KEY, value: null, isDefault: true }
                    : draft.what,
                people: same ? was.people : draft.people,
                who: same ? was.who : name(draft.people),
                joins: [...draft.joins.values()],
                ...(mixed && draft.joined ? { joined: draft.joined } : {}),
            });
        }
        last.clear();
        for (const group of groups) last.set(group.what.key, group);
        blocks.push({ from, to, groups });
        moved.push(change ?? null);
    }
    return { blocks, moved };
}

const cuesOf = (groups: Iterable<{ joins: readonly HeldJoin[] }>): number[] => {
    const ids = new Set<number>();
    for (const group of groups)
        for (const join of group.joins)
            for (const id of join.cueIds) ids.add(id);
    return [...ids].sort((a, b) => a - b);
};

/** How many different sequences of held values the people of `blocks` have. */
function partsOf(blocks: readonly HeldBlock[]): number {
    const keyed = new Map<number, string>();
    for (const block of blocks)
        for (const group of block.groups)
            for (const id of group.people)
                keyed.set(id, `${keyed.get(id) ?? ""}${group.what.key};`);
    return new Set(keyed.values()).size;
}

function rippleOf(
    blocks: readonly HeldBlock[],
    first: number,
    closing: number,
    placeOf: ReadonlyMap<number, number>,
    name: WhoNamer,
    { source: sourceKey, target: targetKey }: Transfer,
): HeldDescription {
    const start = blocks[first]!;
    const close = blocks[closing]!;
    const steps: HeldStep[] = [];
    const movers = new Set<number>();
    for (let b = first; b < closing; b++) {
        const block = blocks[b]!;
        const joins = block.groups.flatMap((group) => group.joins);
        const who = joins
            .flatMap((join) => join.people)
            .sort((x, y) => placeOf.get(x)! - placeOf.get(y)!);
        for (const id of who) movers.add(id);
        steps.push({ at: block.from, people: who, joins });
    }
    const last = close.groups
        .flatMap((group) => group.joins)
        .flatMap((join) => join.people)
        .sort((x, y) => placeOf.get(x)! - placeOf.get(y)!);
    for (const id of last) movers.add(id);

    const still: HeldGroup[] = [];
    for (const group of start.groups) {
        const stay = group.people.filter((id) => !movers.has(id));
        if (stay.length > 0)
            still.push({
                what: group.what,
                people: stay,
                who: name(stay),
                joins: [],
            });
    }
    const times = [...steps.map((step) => step.at), close.from];
    const gap = times[1]! - times[0]!;
    const inOrder = [...steps.map((step) => step.people), last];
    const span = (ids: readonly number[]) => {
        const places = ids.map((id) => placeOf.get(id)!);
        return [Math.min(...places), Math.max(...places)] as const;
    };
    const spans = inOrder.map(span);
    const ascending = spans.every((s, i) => i === 0 || spans[i - 1]![1] < s[0]);
    const descending = spans.every(
        (s, i) => i === 0 || spans[i - 1]![0] > s[1],
    );
    const everyone = [...movers].sort(
        (x, y) => placeOf.get(x)! - placeOf.get(y)!,
    );
    return {
        layer: "held",
        kind: "ripple",
        from: start.from,
        to: close.from,
        cueIds: cuesOf(steps),
        source: start.groups.find((g) => g.what.key === sourceKey)!.what,
        target: start.groups.find((g) => g.what.key === targetKey)!.what,
        steps,
        closing: { at: close.from, people: last },
        people: everyone,
        who: name(everyone),
        still,
        even: times.every((t, i) => i === 0 || t - times[i - 1]! === gap),
        inRowOrder: ascending ? "ascending" : descending ? "descending" : null,
    };
}

/** The held layer's descriptions for a row's blocks, in order, covering the whole show. */
export function describeHeld(
    { blocks, moved }: BuiltBlocks,
    people: readonly number[],
    name: WhoNamer,
    options: ConsolidateOptions = {},
): HeldDescription[] {
    const rules = { ...ALL_RULES, ...options.rules };
    const maxStep = options.maxStep ?? 16;
    const few = fewOf(people.length);
    const placeOf = new Map(people.map((id, i) => [id, i]));
    /** The ripples, by the block each starts on, with the block that closes it */
    const ripple = new Map<number, { closing: number; transfer: Transfer }>();
    const inRipple = new Uint8Array(blocks.length);

    if (rules.ripple)
        for (let i = 1; i < blocks.length; i++) {
            const transfer = moved[i];
            if (!transfer) continue;
            let j = i;
            while (
                j + 1 < blocks.length &&
                moved[j + 1]?.id === transfer.id &&
                blocks[j + 1]!.from - blocks[j]!.from <= maxStep
            )
                j++;
            if (j - i + 1 >= MIN_RIPPLE_STEPS) {
                ripple.set(i, { closing: j, transfer });
                for (let b = i; b < j; b++) inRipple[b] = 1;
            }
            i = j;
        }

    const many = new Uint8Array(blocks.length);
    for (let i = 0; i < blocks.length; i++) {
        if (inRipple[i]) continue;
        if (blocks[i]!.groups.length > 3) many[i] = 1;
    }

    const out: HeldDescription[] = [];
    for (let i = 0; i < blocks.length; i++) {
        const block = blocks[i]!;
        const run = ripple.get(i);
        if (run) {
            out.push(
                rippleOf(blocks, i, run.closing, placeOf, name, run.transfer),
            );
            i = run.closing - 1;
            continue;
        }
        if (many[i]) {
            let j = i;
            while (j + 1 < blocks.length && many[j + 1] && !inRipple[j + 1])
                j++;
            const run = blocks.slice(i, j + 1);
            out.push({
                layer: "held",
                kind: "many",
                from: block.from,
                to: blocks[j]!.to,
                cueIds: cuesOf(run.flatMap((b) => b.groups)),
                parts: partsOf(run),
                blocks: run,
            });
            i = j;
            continue;
        }
        const base = {
            layer: "held",
            from: block.from,
            to: block.to,
            cueIds: cuesOf(block.groups),
        } as const;
        const [a, b] = block.groups;
        if (block.groups.length === 1) {
            out.push({ ...base, kind: "all", group: a! });
            continue;
        }
        if (rules.allBut && block.groups.length === 2) {
            const [most, rest] =
                a!.people.length >= b!.people.length ? [a!, b!] : [b!, a!];
            if (rest.people.length <= few) {
                out.push({
                    ...base,
                    kind: "allBut",
                    group: most,
                    except: rest,
                });
                continue;
            }
        }
        out.push({ ...base, kind: "groups", groups: block.groups });
    }
    return out;
}
