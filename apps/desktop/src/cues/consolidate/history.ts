/**
 * Each person's cues of one kind as the consolidated rows read them (`types.ts`): what they hold
 * (lasting values and the default) and what they do that ends (momentary cues), from the cue
 * compile's segments.
 *
 * - A change under way (a transition segment) is the lead-in of the change it lands in.
 * - A lasting cue that sets what the person already holds changes nothing: it is listed on the
 *   span (`cueIds`) and cuts nothing.
 * - A lasting cue that sets the person's own default (horns up again, "their own instrument") is
 *   them going home: it is the default, with the cue that sent them there. A person is known to
 *   have a default only where the compile shows one, so someone under a cue from count 0 to the
 *   end has none to go back to, unless the kind has one default for everyone (`home`: on the
 *   field for Visible).
 * - A value that shows only while standing still (a kneel) is still the person's cue while they
 *   travel, so the default that stands in for it there is read as the cue.
 * - A momentary cue covers what is held under it. A held change that lands under one is put on
 *   its cue's own count when `cueStart` knows it, else where the new value first shows.
 */
import type { CompiledCues, CueSegment, CueType } from "@openmarch/core";
import {
    DEFAULT_KEY,
    type HeldSpan,
    type KindHistory,
    type Move,
    type PersonHistory,
    type What,
} from "./types";

/** Each cue's own count, for a held change that lands under a move. */
export type CueStart = (cueId: number) => number | undefined;

/** A segment's value and settings as one string. */
function keyOf(seg: CueSegment): string {
    const names = Object.keys(seg.settings);
    if (names.length === 0) return seg.value ?? "none";
    names.sort();
    const settings = names.map((name) => [name, seg.settings[name]]);
    return `${seg.value ?? "none"}|${JSON.stringify(settings)}`;
}

function whatOf(seg: CueSegment): What {
    const key = keyOf(seg);
    return key === (seg.value ?? "none")
        ? { key, value: seg.value, isDefault: false }
        : { key, value: seg.value, isDefault: false, settings: seg.settings };
}

const defaultOf = (seg: CueSegment): What => ({
    key: DEFAULT_KEY,
    value: seg.value,
    isDefault: true,
});

interface Lead {
    cueId: number;
    from: number;
    to: number;
}

/** What is known of each cue, shared by everyone in one compile. */
export interface SharedCues {
    /**
     * One `What` per cue, the first seen. A cue has one value, but for "their own instrument",
     * which is each person's own and is read as their default.
     */
    readonly whats: Map<number, What>;
    /** The momentary cues, whose segments are the moves layer. */
    readonly moving: Set<number>;
}

const newShared = (): SharedCues => ({ whats: new Map(), moving: new Set() });

/**
 * One person's history from their compiled segments of one kind (`CompiledCues.segments`).
 * `shared` carries what is known of each cue from one person to the next.
 */
export function personHistory(
    segments: readonly CueSegment[],
    cueStart?: CueStart,
    shared: SharedCues = newShared(),
    home?: string,
): PersonHistory {
    // Which layer each cue is in, read off its own segments
    const { whats, moving } = shared;
    let counts = 0;
    /** The person's own defaults, as value and settings */
    let homes: Set<string> | null = home === undefined ? null : new Set([home]);
    for (const seg of segments) {
        if (seg.to > counts) counts = seg.to;
        if (seg.kind === "default" && seg.hiddenCueId === undefined)
            (homes ??= new Set()).add(keyOf(seg));
        if (seg.cueId === null || seg.to <= seg.from) continue;
        if (seg.kind === "momentary") moving.add(seg.cueId);
        if (
            (seg.kind === "momentary" || seg.kind === "lasting") &&
            !whats.has(seg.cueId)
        )
            whats.set(seg.cueId, whatOf(seg));
    }

    const held: {
        from: number;
        to: number;
        what: What;
        lead: number;
        cueIds: number[];
    }[] = [];
    const moves: {
        from: number;
        to: number;
        what: What;
        lead: number;
        cueId: number;
    }[] = [];
    let heldLead: Lead | null = null;
    let moveLead: Lead | null = null;
    /** Where the last piece of the held layer ended (a move may cover what follows) */
    let heldSeen = 0;

    for (const seg of segments) {
        if (seg.to <= seg.from) continue;
        /** The cue's `What`: the shared one, unless this person's value is their own */
        const ownWhat = (id: number): What => {
            const known = whats.get(id)!;
            return seg.kind === "default" || known.value === seg.value
                ? known
                : whatOf(seg);
        };
        // A default standing in for a cue that doesn't show here is that cue
        const hidden =
            seg.kind === "default" &&
            seg.hiddenCueId !== undefined &&
            whats.has(seg.hiddenCueId)
                ? seg.hiddenCueId
                : null;
        const cueId = hidden ?? seg.cueId;
        const isMove =
            seg.kind === "momentary" || (cueId !== null && moving.has(cueId));

        if (seg.kind === "transition") {
            const lead = { cueId: cueId!, from: seg.from, to: seg.to };
            if (isMove) moveLead = lead;
            else heldLead = lead;
            continue;
        }
        if (isMove) {
            const last = moves[moves.length - 1];
            if (last && last.cueId === cueId && last.to === seg.from) {
                last.to = seg.to;
                continue;
            }
            const led =
                moveLead && moveLead.cueId === cueId && moveLead.to === seg.from
                    ? seg.from - moveLead.from
                    : 0;
            moveLead = null;
            moves.push({
                from: seg.from,
                to: seg.to,
                what: ownWhat(cueId!),
                lead: led,
                cueId: cueId!,
            });
            continue;
        }

        // A cue that sets their own default sends them home
        const what =
            cueId === null || (hidden === null && homes?.has(keyOf(seg)))
                ? defaultOf(seg)
                : ownWhat(cueId);
        const current = held[held.length - 1];
        if (current && current.what.key === what.key) {
            if (cueId !== null && !current.cueIds.includes(cueId))
                current.cueIds.push(cueId);
            heldSeen = seg.to;
            heldLead = null;
            continue;
        }
        const led =
            heldLead !== null && heldLead.cueId === cueId ? heldLead : null;
        let at = seg.from;
        if (!current) at = 0;
        else if (led) at = led.to;
        else if (seg.from > heldSeen && cueId !== null) {
            // It landed under a move: on its own count when known, else where it first shows
            const own = cueStart?.(cueId);
            if (own !== undefined && own >= heldSeen && own <= seg.from)
                at = own;
        }
        if (current) current.to = at;
        held.push({
            from: at,
            to: seg.to,
            what,
            lead: led && current ? led.to - led.from : 0,
            cueIds: cueId === null ? [] : [cueId],
        });
        heldSeen = seg.to;
        heldLead = null;
    }
    const last = held[held.length - 1];
    if (last) last.to = counts;
    return { held, moves };
}

const sameIds = (a: readonly number[], b: readonly number[]) =>
    a.length === b.length && a.every((id, i) => id === b[i]);

/** Whether two histories say the same thing, cue for cue. */
export function samePersonHistory(a: PersonHistory, b: PersonHistory): boolean {
    if (a === b) return true;
    if (a.held.length !== b.held.length || a.moves.length !== b.moves.length)
        return false;
    for (let i = 0; i < a.held.length; i++) {
        const x: HeldSpan = a.held[i]!;
        const y: HeldSpan = b.held[i]!;
        if (
            x.from !== y.from ||
            x.to !== y.to ||
            x.lead !== y.lead ||
            x.what.key !== y.what.key ||
            x.what.value !== y.what.value ||
            !sameIds(x.cueIds, y.cueIds)
        )
            return false;
    }
    for (let i = 0; i < a.moves.length; i++) {
        const x: Move = a.moves[i]!;
        const y: Move = b.moves[i]!;
        if (
            x.from !== y.from ||
            x.to !== y.to ||
            x.lead !== y.lead ||
            x.cueId !== y.cueId ||
            x.what.key !== y.what.key
        )
            return false;
    }
    return true;
}

/**
 * Everyone's history of cue type `type`, from the compile. Whoever's history is the same as in
 * `previous` keeps the very same object, which is what the per-row memo keys on
 * (`createConsolidator`): after an edit, only rows holding someone whose history changed are
 * worked out again.
 */
export function kindHistory({
    type,
    compiled,
    ids,
    previous,
    cueStart,
    home,
}: {
    type: CueType;
    compiled: CompiledCues;
    /** Everyone who takes this kind of cue. */
    ids: Iterable<number>;
    previous?: KindHistory;
    cueStart?: CueStart;
    /**
     * The value that is everyone's default in this kind, where it has one (on the field for
     * Visible): a cue that sets it sends them home, even someone the compile never shows there.
     */
    home?: string;
}): KindHistory {
    const shared = newShared();
    const all = [...ids];
    // A cue that never shows for one person (a kneel while they travel) is known from another
    for (const id of all)
        for (const seg of compiled.segments(id, type)) {
            if (seg.cueId === null || seg.to <= seg.from) continue;
            if (seg.kind === "momentary") shared.moving.add(seg.cueId);
            if (
                (seg.kind === "momentary" || seg.kind === "lasting") &&
                !shared.whats.has(seg.cueId)
            )
                shared.whats.set(seg.cueId, whatOf(seg));
        }
    const history = new Map<number, PersonHistory>();
    for (const id of all) {
        const next = personHistory(
            compiled.segments(id, type),
            cueStart,
            shared,
            home,
        );
        const before = previous?.get(id);
        history.set(
            id,
            before && samePersonHistory(before, next) ? before : next,
        );
    }
    return history;
}
