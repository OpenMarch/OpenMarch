/**
 * Choosing what the selection does at a count: the one rule every cue tab in the toolbar and its
 * typed box write through, whatever the kind of cue.
 *
 * - With a cue picked, and nothing else since (`editableCue`), a choice changes that cue. With only
 *   some of its performers selected it changes only them: they split off into a cue of their own.
 * - Otherwise it sets the selection at the playhead, as the kind's own planner does (one undo step).
 *
 * Pure: the commands, the field's preview of a choice and the tests read the same answers.
 */
import type { DatabaseCue } from "@/db-functions/cues";
import type { CueEdit } from "@/hooks/queries/useCues";
import { cueLibraryValue, VISIBLE_OFF, VISIBLE_ON } from "@openmarch/core";
import type { EditorCues } from "./useShowCues";
import {
    equipmentSetIsEmpty,
    equipmentValueOfChoice,
    heldValueAt,
    planEquipmentSet,
    sameSetting,
    type EquipmentChoice,
} from "./equipment";
import {
    facingAlready,
    facingValueOf,
    planFacingSet,
    type FacingChoice,
} from "./facing";
import { partOf, planFacingEdit } from "./facingSplit";
import { cueNeighbours } from "./cueEdges";
import { planVisibleSet, visibleAlready } from "./visible";
import {
    isLibraryKind,
    isMomentaryValue,
    leadCounts,
    libraryAlready,
    libraryWrite,
    planLibrarySet,
    storedTransition,
    tossCounts,
    transitionForLead,
    type LibraryKind,
} from "./libraryCues";

/** What a cue tab or its typed box chooses */
export type CueChoice =
    | {
          readonly kind: "equipment";
          readonly choice: EquipmentChoice;
          /** Counts it lasts; null until the next change. Left out: lasting, or as the cue has it */
          readonly length?: number | null;
      }
    | {
          readonly kind: "facing";
          readonly choice: FacingChoice;
          /** The stored turn length; null instant. Left out: instant, or as the cue has it */
          readonly transition?: number | null;
      }
    | {
          readonly kind: "visible";
          readonly on: boolean;
          /** Counts it lasts, then what was there shows again; null from here on. Left out: from here on, or as the cue has it */
          readonly length?: number | null;
      }
    | {
          /** Position or Posture: a value of the cue library (`libraryCues.ts`, UI-36) */
          readonly kind: LibraryKind;
          /** The library value's id */
          readonly value: string;
          /**
           * How it is set (Horns up's angle). Left out: the value's own for a new cue, as it is
           * for a cue being changed, and either way when asked whether it is in effect
           */
          readonly settings?: Readonly<Record<string, unknown>>;
          /**
           * Its counts. A toss or spin always has them (left out: the value's own, or as the cue
           * has it). A value that can last is held for them and then what was there shows again
           * (UI-41); left out, it lasts from its count on, or stays as the cue has it
           */
          readonly length?: number;
          /**
           * A lasting value: the stored transition; null the value's own. Left out: the value's
           * own, or as the cue has it
           */
          readonly transition?: number | null;
      };

export type CueKind = CueChoice["kind"];

/** A choice of a Position or Posture value */
export type LibraryChoice = Extract<CueChoice, { kind: LibraryKind }>;
export const isLibraryChoice = (choice: CueChoice): choice is LibraryChoice =>
    isLibraryKind(choice.kind);

type Show = Pick<EditorCues, "cues" | "compiled" | "countOfBeat" | "beatIds">;

/** The value and settings a cue of `choice` stores */
export function choiceSetting(choice: CueChoice): {
    value: string;
    settings: Record<string, unknown>;
} {
    switch (choice.kind) {
        case "equipment":
            return {
                value: equipmentValueOfChoice(choice.choice),
                settings: {},
            };
        case "facing":
            return facingValueOf(choice.choice);
        case "visible":
            return {
                value: choice.on ? VISIBLE_ON : VISIBLE_OFF,
                settings: {},
            };
        case "position":
        case "posture":
            return { value: choice.value, settings: { ...choice.settings } };
    }
}

/** The counts a cue starts and ends on; a lasting one ends at its performers' next, or the show's end */
export function cueSpan(
    show: Show,
    cue: DatabaseCue,
): { start: number; end: number } | null {
    const start = show.countOfBeat.get(cue.beatId);
    if (start === undefined) return null;
    if (cue.length !== null) return { start, end: start + cue.length };
    const { nextLasting } = cueNeighbours({
        cues: show.cues,
        cue,
        countOf: (beatId) => show.countOfBeat.get(beatId),
    });
    return { start, end: nextLasting ?? show.beatIds.length };
}

/**
 * The picked cue, while a choice should change it: the playhead rests on its counts, from its
 * start to its end (a click on it leaves the playhead on the count clicked, anywhere in it:
 * UI-43), and nobody outside it is selected. Move the playhead off it or select someone else,
 * and a choice adds a new cue there instead, so an old cue never changes behind the user's back.
 */
export function editableCue({
    show,
    cue,
    selectedIds,
    count,
}: {
    show: Show;
    cue: DatabaseCue | null;
    selectedIds: readonly number[];
    count: number | null;
}): DatabaseCue | null {
    if (!cue || count === null) return null;
    const span = cueSpan(show, cue);
    if (!span || count < span.start || count > span.end) return null;
    const theirs = new Set(cue.marcherIds);
    return selectedIds.every((id) => theirs.has(id)) ? cue : null;
}

/** Who a choice reaches, and the count its result is read at */
export function choiceTarget({
    show,
    editing,
    ids,
    count,
}: {
    show: Show;
    editing: DatabaseCue | null;
    ids: readonly number[];
    count: number | null;
}): { ids: readonly number[]; count: number | null } {
    if (!editing) return { ids, count };
    return {
        ids: partOf(editing, ids) ?? editing.marcherIds,
        count: show.countOfBeat.get(editing.beatId) ?? count,
    };
}

/** Whether everyone in `ids` already does what `choice` sets at `count` */
export function choiceInEffect({
    show,
    choice,
    ids,
    count,
    usualValue,
}: {
    show: Show;
    choice: CueChoice;
    ids: readonly number[];
    count: number | null;
    /** What a performer holds with no cue (`EditorCues.usualValue`) */
    usualValue: ReadonlyMap<number, string | null>;
}): boolean {
    if (count === null || ids.length === 0) return false;
    const { compiled } = show;
    switch (choice.kind) {
        case "equipment":
            return ids.every((id) => {
                const held = heldValueAt(compiled, id, count);
                return choice.choice === "usual"
                    ? held === usualValue.get(id)
                    : held === equipmentValueOfChoice(choice.choice);
            });
        case "facing":
            return facingAlready({
                compiled,
                choice: choice.choice,
                marcherIds: ids,
                count,
            });
        case "visible":
            return visibleAlready({
                compiled,
                on: choice.on,
                marcherIds: ids,
                count,
            });
        case "position":
        case "posture": {
            const value = cueLibraryValue(choice.value);
            return (
                value !== undefined &&
                libraryAlready({
                    compiled,
                    value,
                    settings: choice.settings,
                    marcherIds: ids,
                    count,
                })
            );
        }
    }
}

type Relabel = (ids: readonly number[]) => string | null;

/** What `choice` writes to the picked cue, for all its performers or the selected part of them */
export function planCueRevalue(
    cues: readonly DatabaseCue[],
    cue: DatabaseCue,
    choice: CueChoice,
    ids: readonly number[],
    relabelFor: Relabel,
): CueEdit | null {
    const part = partOf(cue, ids);
    if (isLibraryChoice(choice)) {
        // A toss or spin always has counts and never a lead-in. A value that can last keeps
        // the cue's own sort (UI-41): a cue with counts keeps them, so changing what a cue is
        // never changes when it happens; a lasting cue stays lasting unless counts are given
        const value = cueLibraryValue(choice.value);
        const toss = value ? isMomentaryValue(value) : false;
        const asked = choice.length ?? cue.length;
        const momentary = value ? toss || asked !== null : cue.length !== null;
        const length = !momentary
            ? null
            : toss || asked === null
              ? tossCounts(value, asked)
              : Math.max(1, asked);
        // A held value with counts keeps the lead-in the cue has, in counts: none unless one
        // was set (a new one is a snap, whatever the value's own change is)
        const was = cueLibraryValue(cue.value);
        const heldLead =
            cue.length !== null && !isMomentaryValue(was)
                ? transitionForLead(leadCounts(was, cue.transition))
                : 1;
        // The cue's own settings stay while it keeps its value
        const keeps = cue.value === choice.value;
        const settings =
            choice.settings !== undefined
                ? { ...choice.settings }
                : keeps
                  ? cue.settings
                  : {};
        return planFacingEdit({
            cues,
            cueId: cue.id,
            part,
            change: {
                length,
                transition: toss
                    ? null
                    : momentary
                      ? storedTransition(value, choice.transition ?? heldLead)
                      : storedTransition(
                            value,
                            choice.transition !== undefined
                                ? choice.transition
                                : cue.length === null
                                  ? cue.transition
                                  : null,
                        ),
            },
            // A cue that becomes a toss turns once a count, as a new toss does (UI-40); one
            // that stays what it is keeps how it was set
            set:
                value && !(keeps && choice.settings === undefined)
                    ? libraryWrite(value, settings, length)
                    : { value: choice.value, settings },
            relabelFor,
        });
    }
    const setting = choiceSetting(choice);
    if (choice.kind === "facing")
        return planFacingEdit({
            cues,
            cueId: cue.id,
            part,
            change:
                choice.transition !== undefined
                    ? { transition: choice.transition }
                    : {},
            set: setting,
            relabelFor,
        });
    const length =
        (choice.kind === "equipment" || choice.kind === "visible") &&
        choice.length !== undefined
            ? choice.length
            : cue.length;
    const next = { ...cue, ...setting, length };
    if (sameSetting(cue, next) && length === cue.length) return null;
    if (!part)
        return {
            deletedCueIds: [],
            modifiedCues: [{ id: cue.id, ...setting, length }],
            newCues: [],
        };
    const rest = cue.marcherIds.filter((id) => !part.includes(id));
    return {
        deletedCueIds: [],
        modifiedCues: [
            { id: cue.id, marcherIds: rest, label: relabelFor(rest) },
        ],
        newCues: [
            {
                type: cue.type,
                beatId: cue.beatId,
                ...setting,
                ...(length === null ? {} : { length }),
                marcherIds: [...part],
                label: relabelFor(part),
            },
        ],
    };
}

/** What choosing writes, as one undo step, or null when it changes nothing */
export function planCueChoice({
    cues,
    choice,
    ids,
    beatId,
    editing,
    labelFor,
    relabelFor,
}: {
    cues: readonly DatabaseCue[];
    choice: CueChoice;
    /** Who is selected */
    ids: readonly number[];
    /** The beat at the playhead, where a new cue goes */
    beatId: number | null;
    /** The cue to change instead (`editableCue`), of the choice's own kind */
    editing: DatabaseCue | null;
    labelFor: Relabel;
    relabelFor: Relabel;
}): CueEdit | null {
    if (editing && editing.type === choice.kind)
        return planCueRevalue(cues, editing, choice, ids, relabelFor);
    if (beatId === null || ids.length === 0) return null;
    const common = { cues, marcherIds: ids, beatId, labelFor, relabelFor };
    if (isLibraryChoice(choice)) {
        const value = cueLibraryValue(choice.value);
        if (value?.type !== choice.kind) return null;
        const made = planLibrarySet({
            ...common,
            value,
            settings: choice.settings,
            length: choice.length,
            transition: choice.transition,
        });
        return equipmentSetIsEmpty(made) ? null : made;
    }
    const plan =
        choice.kind === "equipment"
            ? planEquipmentSet({
                  ...common,
                  choice: choice.choice,
                  length: choice.length ?? null,
              })
            : choice.kind === "facing"
              ? planFacingSet({
                    ...common,
                    choice: choice.choice,
                    transition: choice.transition ?? null,
                })
              : planVisibleSet({
                    ...common,
                    on: choice.on,
                    length: choice.length ?? null,
                });
    return equipmentSetIsEmpty(plan) ? null : plan;
}
