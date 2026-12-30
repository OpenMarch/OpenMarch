/**
 * Descriptions back to what each person does (`types.ts`): the proof that a consolidated row
 * hides nothing. `expandRow(consolidateRow(x))` is `x`, person for person, in both layers, down
 * to each cue's id. Only a default's own value is not carried, where people's defaults differ:
 * "their own" is what the description says.
 */
import type {
    CueRefs,
    HeldDescription,
    HeldGroup,
    HeldJoin,
    HeldSpan,
    Move,
    MoveDescription,
    MoveEvent,
    PersonHistory,
    What,
} from "./types";

/** The cue for the `i`th of the people `cues` is listed with. */
export const cueAt = (cues: CueRefs, i: number): number =>
    cues.length === 1 ? cues[0]! : cues[i]!;

/** Every move a description stands for, in no particular order. */
export function moveEventsOf(d: MoveDescription): MoveEvent[] {
    switch (d.kind) {
        case "all":
        case "allBut":
            return d.people.map((person, i) => ({
                person,
                from: d.move.from,
                to: d.move.to,
                what: d.move.what,
                lead: d.move.lead,
                cueId: cueAt(d.move.cues, i),
            }));
        case "groups":
            return d.groups.flatMap((group) =>
                group.moves.flatMap((move) =>
                    group.people.map((person, i) => ({
                        person,
                        from: move.from,
                        to: move.to,
                        what: move.what,
                        lead: move.lead,
                        cueId: cueAt(move.cues, i),
                    })),
                ),
            );
        case "ripple":
            return d.steps.flatMap((step) =>
                step.people.map((person, i) => ({
                    person,
                    from: step.at,
                    to: step.at + d.length,
                    what: d.what,
                    lead: d.lead,
                    cueId: cueAt(step.cues[0]!, i),
                })),
            );
        case "canon":
            return d.voices.flatMap((voice) =>
                d.phrase.flatMap((step, s) =>
                    voice.people.map((person, i) => ({
                        person,
                        from: voice.at + step.offset,
                        to: voice.at + step.offset + step.length,
                        what: step.what,
                        lead: step.lead,
                        cueId: cueAt(voice.cues[s]!, i),
                    })),
                ),
            );
        case "repeat":
            return d.each.flatMap(moveEventsOf);
        case "parts":
            return d.parts.flatMap((part) => part.moves.flatMap(moveEventsOf));
        case "many":
            return [...d.events];
    }
}

/** One person holding one thing over part of a description. */
export interface HeldPiece {
    readonly person: number;
    readonly from: number;
    readonly to: number;
    readonly what: What;
    /** Set when they start holding it on `from`: how the change was made. */
    readonly join: Pick<HeldJoin, "lead" | "cueIds"> | null;
}

function groupPieces(
    group: HeldGroup,
    from: number,
    to: number,
    out: HeldPiece[],
) {
    const joined = new Map<number, HeldJoin>();
    for (const join of group.joins)
        for (const id of join.people) joined.set(id, join);
    for (const person of group.people)
        out.push({
            person,
            from,
            to,
            what: group.what,
            join: joined.get(person) ?? null,
        });
}

/** What every person holds over a held description, each person's pieces in order. */
export function heldPiecesOf(d: HeldDescription): HeldPiece[] {
    const out: HeldPiece[] = [];
    switch (d.kind) {
        case "all":
            groupPieces(d.group, d.from, d.to, out);
            break;
        case "allBut":
            groupPieces(d.group, d.from, d.to, out);
            groupPieces(d.except, d.from, d.to, out);
            break;
        case "groups":
            for (const group of d.groups) groupPieces(group, d.from, d.to, out);
            break;
        case "many":
            for (const block of d.blocks)
                for (const group of block.groups)
                    groupPieces(group, block.from, block.to, out);
            break;
        case "ripple":
            for (const group of d.still) groupPieces(group, d.from, d.to, out);
            for (const step of d.steps)
                for (const join of step.joins)
                    for (const person of join.people) {
                        if (step.at > d.from)
                            out.push({
                                person,
                                from: d.from,
                                to: step.at,
                                what: d.source,
                                join: null,
                            });
                        out.push({
                            person,
                            from: step.at,
                            to: d.to,
                            what: d.target,
                            join,
                        });
                    }
            for (const person of d.closing.people)
                out.push({
                    person,
                    from: d.from,
                    to: d.to,
                    what: d.source,
                    join: null,
                });
            break;
    }
    return out;
}

/**
 * Each person's own history, from a row's descriptions: the row's `people` in order, each with
 * their held spans and their moves.
 */
export function expandRow(row: {
    readonly people: readonly number[];
    readonly held: readonly HeldDescription[];
    readonly moves: readonly MoveDescription[];
}): Map<number, PersonHistory> {
    const held = new Map<number, HeldSpan[]>();
    const moves = new Map<number, Move[]>();
    for (const id of row.people) {
        held.set(id, []);
        moves.set(id, []);
    }
    for (const d of row.held)
        for (const piece of heldPiecesOf(d)) {
            const spans = held.get(piece.person)!;
            const last = spans[spans.length - 1];
            if (
                last &&
                !piece.join &&
                last.to === piece.from &&
                last.what.key === piece.what.key
            ) {
                spans[spans.length - 1] = { ...last, to: piece.to };
                continue;
            }
            spans.push({
                from: piece.from,
                to: piece.to,
                what: piece.what,
                lead: piece.join?.lead ?? 0,
                cueIds: piece.join?.cueIds ?? [],
            });
        }
    for (const d of row.moves)
        for (const { person, ...move } of moveEventsOf(d))
            moves.get(person)!.push(move);
    const out = new Map<number, PersonHistory>();
    for (const id of row.people)
        out.set(id, {
            held: held.get(id)!,
            moves: moves.get(id)!.sort((a, b) => a.from - b.from),
        });
    return out;
}
