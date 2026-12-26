import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { queryClient } from "@/global/queryClient";
import { beatKeys } from "@/hooks/queries/useBeats";
import { measureKeys } from "@/hooks/queries/useMeasures";
import { invalidatePageQueries } from "@/hooks/queries/usePages";
import {
    setAudioOffsetInTransaction,
    tempoSettingsKey,
} from "@/tempo/audioOffset";
import { HOLD_MAX_SECONDS, planSetHeldCounts } from "@/tempo/holdPlan";
import { MIN_COUNT_SECONDS } from "@/tempo/tempoMath";
import {
    durationEditChangesAnything,
    moveRehearsalMark,
    setMeasureNumber,
    setRehearsalMark,
    writeDurationsInTransaction,
} from "@/tempo/tempoWrites";
import type { TempoData, TempoMeasure } from "@/tempo/useTempoData";
import { readTempo, type Tempo } from "./setTempo";
import { refuse, succeed } from "./runCommand";
import { NothingChanged, RefusedInWrite, writeStep } from "./writeStep";
import type { CommandRefusal, CommandResult } from "./result";
import type { CommandDefinition } from "./types";

/**
 * Music commands for agents (gap audit T3, T4, T5, T7), each one undo step with Edit music's own
 * writes: `edit_measure` (rehearsal marks and measure numbers), `set_held_counts` (fermatas) and
 * `set_audio_offset`. Measures and counts are named as `get_music` returns them.
 */

/** Which of the measures sharing a number: numbering can start again, as at a new movement */
export const occurrenceSchema = z
    .number()
    .int()
    .min(1)
    .optional()
    .describe(
        "Which measure with that number, from 1 in show order, as get_music's `occurrence`. Needed only when several measures share the number.",
    );

/** A count in the music: the measure number and 1-based count in it, matching `get_music` */
export const musicCountSchema = z
    .object({
        measure: z
            .number()
            .int()
            .describe("The measure number as get_music returns it."),
        occurrence: occurrenceSchema,
        count: z
            .number()
            .int()
            .min(1)
            .describe("1-based count in that measure."),
    })
    .strict();

export type MusicCountRef = z.infer<typeof musicCountSchema>;

/** One refusal helper for invalid music parameters */
export const invalidMusicParam = (
    param: string,
    expected: string,
): { refusal: CommandRefusal } => ({
    refusal: refuse(
        "invalid_params",
        tolgee.t("commands.refusals.invalidParams", { param }),
        { param, expected },
    ),
});

type MusicData = Pick<TempoData, "measures" | "durations">;

/**
 * Look up a measure by its displayed number, and by `occurrence` where several share it, or return
 * an `invalid_params` refusal
 */
export function resolveMeasure(
    { number, occurrence }: { number: number; occurrence?: number },
    data: MusicData,
    param: string,
    occurrenceParam: string,
): { measure: TempoMeasure } | { refusal: CommandRefusal } {
    // The measures starting on a count of the show (the ones `get_music` returns)
    const measures = data.measures.filter(
        (m) => m.start >= 1 && m.start < data.durations.length,
    );
    const named = measures.filter((m) => m.number === number);
    if (named.length > 1 && occurrence === undefined)
        return invalidMusicParam(
            occurrenceParam,
            `1 to ${named.length}: ${named.length} measures are numbered ${number}`,
        );
    if (named.length > 0) {
        const measure = named[(occurrence ?? 1) - 1];
        return measure
            ? { measure }
            : invalidMusicParam(
                  occurrenceParam,
                  named.length === 1
                      ? `1, or left out: one measure is numbered ${number}`
                      : `1 to ${named.length}`,
              );
    }
    const numbers = measures.map((m) => m.number);
    return invalidMusicParam(
        param,
        numbers.length > 0
            ? `a measure number, ${Math.min(...numbers)} to ${Math.max(...numbers)}`
            : "a measure number: the show has no counts",
    );
}

/** Resolve `{ measure, count }` to its spec beat ordinal, or return an `invalid_params` refusal */
export function resolveMusicCount(
    ref: MusicCountRef,
    data: MusicData,
    paramPrefix: string,
): { beat: number } | { refusal: CommandRefusal } {
    const found = resolveMeasure(
        { number: ref.measure, occurrence: ref.occurrence },
        data,
        `${paramPrefix}.measure`,
        `${paramPrefix}.occurrence`,
    );
    if ("refusal" in found) return found;
    const { measure } = found;
    if (ref.count > measure.counts)
        return invalidMusicParam(
            `${paramPrefix}.count`,
            `a count from 1 to ${measure.counts} in measure ${measure.number}`,
        );
    return { beat: measure.start + ref.count - 1 };
}

/** Page ids whose counts overlap `[from, to)` */
export function pagesOver(tempo: Tempo, from: number, to: number): number[] {
    return tempo.flags
        .filter((f) => f.range && f.range.start < to && from < f.range.end)
        .map((f) => f.page.id);
}

/** Refresh beat, measure and page queries after a music edit (ADR 0022 §4.6) */
export async function invalidateTempoQueries(): Promise<void> {
    await queryClient.invalidateQueries({ queryKey: beatKeys.all() });
    await queryClient.invalidateQueries({ queryKey: measureKeys.all() });
    await invalidatePageQueries(queryClient);
}

/** After a write: its refusal, "unchanged" when it changed nothing, or `done` once refreshed */
async function afterWrite<R>(
    out: { result: R; committed: boolean } | { refusal: CommandRefusal },
    done: (result: R) => CommandResult | Promise<CommandResult>,
): Promise<CommandResult> {
    if ("refusal" in out) return out.refusal;
    if (!out.committed) return succeed(tolgee.t("commands.results.unchanged"));
    await invalidateTempoQueries();
    return await done(out.result);
}

// ---------------------------------------------------------------------------------------------
// T3 & T5: edit_measure

const editMeasureParams = z
    .object({
        measure: z
            .number()
            .int()
            .describe(
                "The measure to edit, by its number as get_music returns it.",
            ),
        occurrence: occurrenceSchema,
        rehearsal_mark: z
            .string()
            .trim()
            .min(1)
            .max(40)
            .nullable()
            .optional()
            .describe(
                'Set or rename this measure\'s rehearsal mark (such as "A" or "Closer"), or null to clear it.',
            ),
        move_mark_to: z
            .number()
            .int()
            .optional()
            .describe(
                "Move this measure's rehearsal mark to another measure, by its number. Refused when that measure has a mark, as in Edit music.",
            ),
        move_mark_to_occurrence: occurrenceSchema,
        number: z
            .number()
            .int()
            .min(-9999)
            .max(99999)
            .nullable()
            .optional()
            .describe(
                "Number measures from this one on starting at this number (as Renumber), or null to clear the number given by hand.",
            ),
    })
    .strict()
    .refine(
        (p) =>
            p.rehearsal_mark !== undefined ||
            p.move_mark_to !== undefined ||
            p.number !== undefined,
        {
            message: "give rehearsal_mark, move_mark_to or number",
            path: ["rehearsal_mark"],
        },
    )
    .refine(
        (p) => p.rehearsal_mark === undefined || p.move_mark_to === undefined,
        {
            message: "give rehearsal_mark or move_mark_to, not both",
            path: ["move_mark_to"],
        },
    )
    .refine(
        (p) =>
            p.move_mark_to_occurrence === undefined ||
            p.move_mark_to !== undefined,
        {
            message: "give move_mark_to_occurrence with move_mark_to",
            path: ["move_mark_to_occurrence"],
        },
    );

export type EditMeasureParams = z.infer<typeof editMeasureParams>;

interface MeasureEdit {
    measure: TempoMeasure;
    moveTo?: TempoMeasure;
    mark: boolean;
    number: boolean;
    /** Another measure that has the mark being set */
    duplicateOn?: number;
}

function planEditMeasure(
    p: EditMeasureParams,
    tempo: Tempo,
): MeasureEdit | { refusal: CommandRefusal } {
    const found = resolveMeasure(
        { number: p.measure, occurrence: p.occurrence },
        tempo.data,
        "measure",
        "occurrence",
    );
    if ("refusal" in found) return found;
    const { measure } = found;
    let moveTo: TempoMeasure | undefined;
    if (p.move_mark_to !== undefined) {
        if (!measure.mark || measure.id === null)
            return {
                refusal: refuse(
                    "edit_refused",
                    tolgee.t("commands.editMeasure.noMarkToMove", {
                        measure: String(p.measure),
                    }),
                    { param: "measure" },
                ),
            };
        const dest = resolveMeasure(
            {
                number: p.move_mark_to,
                occurrence: p.move_mark_to_occurrence,
            },
            tempo.data,
            "move_mark_to",
            "move_mark_to_occurrence",
        );
        if ("refusal" in dest) return dest;
        if (dest.measure.start !== measure.start) moveTo = dest.measure;
        // As Edit music's drag: a mark never replaces another
        if (moveTo?.mark)
            return {
                refusal: refuse(
                    "edit_refused",
                    tolgee.t("tempoMode.band.toast.markAlreadyThere", {
                        measure: String(moveTo.number),
                        mark: moveTo.mark,
                    }),
                    { param: "move_mark_to" },
                ),
            };
    }
    const mark =
        p.rehearsal_mark !== undefined &&
        (p.rehearsal_mark ?? null) !== (measure.mark ?? null);
    const number =
        p.number !== undefined &&
        (p.number === null
            ? measure.overridden
            : !measure.overridden || measure.number !== p.number);
    const duplicate =
        mark && p.rehearsal_mark
            ? tempo.data.measures.find(
                  (o) =>
                      o.mark === p.rehearsal_mark &&
                      o.id !== null &&
                      o.start !== measure.start,
              )
            : undefined;
    return { measure, moveTo, mark, number, duplicateOn: duplicate?.number };
}

function editMeasureResult(
    p: EditMeasureParams,
    plan: MeasureEdit,
    tempo: Tempo,
    dryRun: boolean,
) {
    const at = [plan.measure, ...(plan.moveTo ? [plan.moveTo] : [])];
    const start = Math.min(...at.map((m) => m.start));
    const end = Math.max(...at.map((m) => m.start + m.counts));
    const parts: string[] = [];
    const say = (key: string, values: Record<string, string>) =>
        parts.push(
            tolgee.t(`commands.editMeasure.${key}`, {
                ...values,
                dryRun: dryRun ? "yes" : "no",
            }),
        );
    const measure = String(p.measure);
    if (p.move_mark_to !== undefined)
        say("move", { from: measure, to: String(p.move_mark_to) });
    if (p.rehearsal_mark !== undefined)
        say(p.rehearsal_mark === null ? "clearMark" : "setMark", { measure });
    if (p.number !== undefined)
        say(p.number === null ? "clearNumber" : "setNumber", {
            measure,
            number: String(p.number),
        });
    return {
        summary: parts.join(" "),
        extra: {
            target: { start_beat: start, end_beat: end },
            changed: { pages: pagesOver(tempo, start, end) },
            warnings:
                plan.duplicateOn === undefined
                    ? undefined
                    : [
                          {
                              code: "duplicate_rehearsal_mark",
                              message: tolgee.t(
                                  "commands.editMeasure.warningDuplicateMark",
                                  { measure: String(plan.duplicateOn) },
                              ),
                          },
                      ],
            dryRun: dryRun || undefined,
        },
    };
}

export const editMeasureCommand: CommandDefinition<EditMeasureParams> = {
    id: "editMeasure",
    params: editMeasureParams,
    writes: true,
    forAgents: {
        name: "edit_measure",
        titleKey: "commands.editMeasure.title",
        descriptionKey: "commands.editMeasure.description",
        destructive: false,
        idempotent: false,
    },
    stepLabel: () => tolgee.t("commands.editMeasure.step"),
    run: async (p, ctx): Promise<CommandResult> => {
        const tempo = await readTempo(ctx.db);
        const plan = planEditMeasure(p, tempo);
        if ("refusal" in plan) return plan.refusal;
        if (ctx.dryRun) {
            const { summary, extra } = editMeasureResult(p, plan, tempo, true);
            return succeed(summary, extra);
        }
        const out = await writeStep(ctx, "editMeasure", async (tx) => {
            const now = await readTempo(tx);
            const again = planEditMeasure(p, now);
            if ("refusal" in again) throw new RefusedInWrite(again.refusal);
            if (!again.mark && !again.moveTo && !again.number)
                throw new NothingChanged(null);
            if (again.moveTo)
                await moveRehearsalMark({
                    fromId: again.measure.id!,
                    to: again.moveTo,
                    mark: again.measure.mark!,
                    within: tx,
                });
            if (again.mark)
                await setRehearsalMark({
                    measure: again.measure,
                    mark: p.rehearsal_mark!,
                    within: tx,
                });
            if (again.number)
                await setMeasureNumber({
                    measure: again.measure,
                    number: p.number!,
                    within: tx,
                });
            return editMeasureResult(p, again, now, false);
        });
        return afterWrite(out, ({ summary, extra }) => succeed(summary, extra));
    },
};

// ---------------------------------------------------------------------------------------------
// T4: set_held_counts

const setHeldCountsParams = z
    .object({
        counts: z
            .array(musicCountSchema)
            .min(1)
            .max(100)
            .refine(
                (list) =>
                    new Set(list.map((c) => `${c.measure}:${c.count}`)).size ===
                    list.length,
                { message: "each count once" },
            )
            .describe("Counts to make held (fermatas) or ordinary again."),
        held: z
            .boolean()
            .describe(
                "True to make the counts held, or set their length; false to make them ordinary counts again.",
            ),
        seconds: z
            .number()
            .min(MIN_COUNT_SECONDS)
            .max(HOLD_MAX_SECONDS)
            .optional()
            .describe(
                "Length in seconds of each held count (0.15 to 600), only with held true. Omit to keep each count's length.",
            ),
    })
    .strict()
    .refine((p) => p.held || p.seconds === undefined, {
        message: "seconds can only be set when held is true",
        path: ["seconds"],
    });

export type SetHeldCountsParams = z.infer<typeof setHeldCountsParams>;

function heldBeats(
    p: SetHeldCountsParams,
    tempo: Tempo,
): { beats: number[]; start: number; end: number } | CommandRefusal {
    const beats: number[] = [];
    for (const [i, count] of p.counts.entries()) {
        const found = resolveMusicCount(count, tempo.data, `counts.${i}`);
        if ("refusal" in found) return found.refusal;
        beats.push(found.beat);
    }
    return {
        beats,
        start: Math.min(...beats),
        end: Math.max(...beats) + 1,
    };
}

export const setHeldCountsCommand: CommandDefinition<SetHeldCountsParams> = {
    id: "setHeldCounts",
    params: setHeldCountsParams,
    writes: true,
    forAgents: {
        name: "set_held_counts",
        titleKey: "commands.setHeldCounts.title",
        descriptionKey: "commands.setHeldCounts.description",
        destructive: false,
        idempotent: true,
    },
    stepLabel: () => tolgee.t("commands.setHeldCounts.step"),
    run: async (p, ctx): Promise<CommandResult> => {
        const tempo = await readTempo(ctx.db);
        const found = heldBeats(p, tempo);
        if ("ok" in found) return found;
        const summary = (dryRun: boolean) =>
            tolgee.t("commands.setHeldCounts.summary", {
                dryRun: dryRun ? "yes" : "no",
                held: p.seconds !== undefined ? "seconds" : String(p.held),
                count: p.counts.length,
                seconds: Number((p.seconds ?? 0).toFixed(3)) + 0,
            });
        const extra = {
            target: { start_beat: found.start, end_beat: found.end },
            changed: {
                pages: [
                    ...new Set(
                        found.beats.flatMap((b) => pagesOver(tempo, b, b + 1)),
                    ),
                ],
            },
        };
        if (ctx.dryRun)
            return succeed(summary(true), { ...extra, dryRun: true });
        const out = await writeStep(ctx, "setHeldCounts", async (tx) => {
            const now = await readTempo(tx);
            const again = heldBeats(p, now);
            if ("ok" in again) throw new RefusedInWrite(again);
            const edit = planSetHeldCounts(
                now.data,
                again.beats,
                p.held,
                p.seconds,
            );
            if (!(await durationEditChangesAnything(edit, tx)))
                throw new NothingChanged(null);
            await writeDurationsInTransaction(tx, edit);
        });
        return afterWrite(out, () => succeed(summary(false), extra));
    },
};

// ---------------------------------------------------------------------------------------------
// T7: set_audio_offset

const setAudioOffsetParams = z
    .object({
        seconds: z
            .number()
            .finite()
            .min(-3600)
            .max(3600)
            .describe(
                "Seconds after count 1 that the music starts (-3600 to 3600). Negative skips into the music.",
            ),
    })
    .strict();

export type SetAudioOffsetParams = z.infer<typeof setAudioOffsetParams>;

export const setAudioOffsetCommand: CommandDefinition<SetAudioOffsetParams> = {
    id: "setAudioOffset",
    params: setAudioOffsetParams,
    writes: true,
    forAgents: {
        name: "set_audio_offset",
        titleKey: "commands.setAudioOffset.title",
        descriptionKey: "commands.setAudioOffset.description",
        destructive: false,
        idempotent: true,
    },
    stepLabel: () => tolgee.t("commands.setAudioOffset.step"),
    run: async (p, ctx): Promise<CommandResult> => {
        const seconds = p.seconds + 0;
        const summary = (dryRun: boolean) =>
            tolgee.t("commands.setAudioOffset.summary", {
                dryRun: dryRun ? "yes" : "no",
                seconds: Number(seconds.toFixed(3)) + 0,
            });
        if (ctx.dryRun) return succeed(summary(true), { dryRun: true });
        const out = await writeStep(ctx, "setAudioOffset", async (tx) => {
            const { data } = await readTempo(tx);
            if (Math.abs(data.audioOffset - seconds) < 1e-9)
                throw new NothingChanged(null);
            await setAudioOffsetInTransaction(tx, seconds);
        });
        return afterWrite(out, async () => {
            await queryClient.invalidateQueries({ queryKey: tempoSettingsKey });
            return succeed(summary(false));
        });
    },
};
