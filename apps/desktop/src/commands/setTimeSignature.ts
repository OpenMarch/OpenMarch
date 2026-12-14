import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { schema } from "@/global/database/db";
import type { DbTransaction } from "@/db-functions/types";
import { queryClient } from "@/global/queryClient";
import { beatKeys } from "@/hooks/queries/useBeats";
import { measureKeys } from "@/hooks/queries/useMeasures";
import { invalidatePageQueries } from "@/hooks/queries/usePages";
import { meterLabel, parseMeter, type Meter } from "@/tempo/meters";
import {
    meterScope,
    planMeter,
    writeMeterInTransaction,
    type MeterPlan,
} from "@/tempo/meterWrites";
import { readTempo, type Tempo } from "./setTempo";
import { refuse, succeed } from "./runCommand";
import { NothingChanged, RefusedInWrite, writeStep } from "./writeStep";
import type { CommandRefusal, CommandResult } from "./result";
import type { CommandDefinition } from "./types";

/**
 * **Set the time signature** for agents (council plan 2026-12-11, Structure and checks): the
 * typed form of Edit music's time signature menu on a measure (`TempoBand`'s `setMeter`). From a
 * measure until the next written time signature, or for that measure only, as one undo step. It
 * is the band's own plan (`meterScope`, `planMeter`) and write (`writeMeterInTransaction`) over
 * the show as the band reads it (`readTempo`, shared with Set the tempo): the quarter-note tempo
 * stays, holds keep their length, and setting a measure back to the time signature before it
 * clears it.
 */

const params = z
    .object({
        measure: z
            .number()
            .int()
            .describe(
                "The measure the time signature starts on, by its number as Edit music shows it.",
            ),
        time_signature: z
            .string()
            .min(1)
            .max(20)
            .describe(
                'The time signature as written in a score, like "3/4", "6/8" or "7/8". The bottom number is 2, 4, 8 or 16, and the measure must be whole eighth notes.',
            ),
        grouping: z
            .string()
            .min(1)
            .max(40)
            .optional()
            .describe(
                'How the measure is counted, in eighth notes per count, like "2+2+3" for 7/8 or "3+3" for 6/8. It must add up to the measure. Leave out for the usual counting (quarters; dotted quarters for 6/8, 9/8 and 12/8).',
            ),
        only_this_measure: z
            .boolean()
            .optional()
            .describe(
                "True for just this measure: the measure after it gets the old time signature back, and the measures after move to follow, as when one bar changes length in a score. Default false: from this measure until the next written time signature, which never moves.",
            ),
    })
    .strict();

export type SetTimeSignatureParams = z.infer<typeof params>;

const invalid = (
    param: string,
    expected: string,
): { refusal: CommandRefusal } => ({
    refusal: refuse(
        "invalid_params",
        tolgee.t("commands.refusals.invalidParams", { param }),
        { param, expected },
    ),
});

/** The meter the parameters name, or the refusal naming the part at fault */
function meterOf(
    p: SetTimeSignatureParams,
): { meter: Meter } | { refusal: CommandRefusal } {
    const signature = p.time_signature.trim();
    if (!parseMeter(signature))
        return invalid(
            "time_signature",
            'a time signature like "3/4" or "7/8": a bottom number of 2, 4, 8 or 16, in whole eighth notes',
        );
    if (p.grouping === undefined) return { meter: parseMeter(signature)! };
    // The counting goes in `grouping` alone, not in both
    if (!/^\d+\s*\/\s*\d+$/.test(signature))
        return invalid(
            "time_signature",
            'just the time signature, like "7/8", when grouping says how it is counted',
        );
    const meter = parseMeter(`${signature} ${p.grouping.replace(/\s/g, "")}`);
    if (!meter)
        return invalid(
            "grouping",
            `eighth notes per count joined by "+", adding up to the measure (${signature} has ${(parseMeter(signature)!.top * 8) / parseMeter(signature)!.bottom})`,
        );
    return { meter };
}

/** The plan for `p` on the show as read, or the refusal naming the part at fault */
function planOf(
    p: SetTimeSignatureParams,
    meter: Meter,
    { data }: Tempo,
):
    | {
          plan: MeterPlan;
          before: number[];
          storeThrough?: number;
          start: number;
      }
    | { refusal: CommandRefusal } {
    const measures = data.measures.filter(
        (m) => m.start >= 1 && m.start < data.durations.length,
    );
    const measure = measures.find((m) => m.number === p.measure);
    if (!measure) {
        const numbers = measures.map((m) => m.number);
        return invalid(
            "measure",
            numbers.length > 0
                ? `a measure number, ${Math.min(...numbers)} to ${Math.max(...numbers)}`
                : "a measure number: the show has no counts",
        );
    }
    // As the band does it: the measures over the stored counts, or the endless ones too with the
    // counts up to them stored first
    const scope = meterScope({
        measures: data.measures,
        storedCount: data.storedCount,
        timelineCount: data.durations.length,
        start: measure.start,
    });
    const plan = planMeter({
        durations: data.durations,
        holds: data.holds,
        measures: scope.measures,
        beatCount: scope.beatCount,
        start: measure.start,
        meter,
        only: p.only_this_measure === true,
    });
    return {
        plan,
        before: data.durations,
        ...(scope.storeThrough === undefined
            ? {}
            : { storeThrough: scope.storeThrough }),
        start: measure.start,
    };
}

/**
 * Where the counts the plan changes end: from this measure to the next written time signature
 * (which never moves), or for "just this measure" the show's end, as every measure after moves
 */
function endOf(plan: MeterPlan, only: boolean): number {
    const end = plan.result.durations.length;
    if (only) return end;
    return (
        plan.measures.find((m) => m.start > plan.from && m.meter !== null)
            ?.start ?? end
    );
}

/** The notes a plan's result carries: a short measure left, or the measures after moved */
function notesOf(plan: MeterPlan): string[] {
    return [
        plan.short &&
            tolgee.t("commands.setTimeSignature.shortNote", {
                count: plan.short.counts,
            }),
        plan.shift &&
            tolgee.t("commands.setTimeSignature.shiftNote", {
                count: Math.abs(plan.shift),
                direction: plan.shift < 0 ? "earlier" : "later",
            }),
    ].filter((n): n is string => typeof n === "string");
}

/** The pages whose counts overlap `[from, to)` */
const pagesOver = (tempo: Tempo, from: number, to: number) =>
    tempo.flags
        .filter((f) => f.range && f.range.start < to && from < f.range.end)
        .map((f) => f.page.id);

/** The measures and count lengths as stored, to tell whether the write changed anything */
async function snapshot(tx: DbTransaction): Promise<string> {
    const measures = await tx
        .select({
            id: schema.measures.id,
            start: schema.measures.start_beat,
            meter: schema.measures.meter,
            grouping: schema.measures.grouping,
            mark: schema.measures.rehearsal_mark,
            notes: schema.measures.notes,
        })
        .from(schema.measures)
        .orderBy(schema.measures.id);
    const beats = await tx
        .select({ id: schema.beats.id, duration: schema.beats.duration })
        .from(schema.beats)
        .orderBy(schema.beats.position);
    return JSON.stringify({ measures, beats });
}

export const setTimeSignatureCommand: CommandDefinition<SetTimeSignatureParams> =
    {
        id: "setTimeSignature",
        params,
        writes: true,
        forAgents: {
            name: "set_time_signature",
            titleKey: "commands.setTimeSignature.title",
            descriptionKey: "commands.setTimeSignature.description",
            destructive: true,
            idempotent: true,
        },
        stepLabel: () => tolgee.t("commands.setTimeSignature.step"),
        run: async (p, ctx): Promise<CommandResult> => {
            const parsed = meterOf(p);
            if ("refusal" in parsed) return parsed.refusal;
            const { meter } = parsed;
            const tempo = await readTempo(ctx.db);
            const planned = planOf(p, meter, tempo);
            if ("refusal" in planned) return planned.refusal;
            const label = meterLabel(meter, true);
            const only = p.only_this_measure === true;
            const targetOf = (plan: { plan: MeterPlan; start: number }) => ({
                start_beat: plan.start,
                end_beat: endOf(plan.plan, only),
            });
            const summaryOf = (key: string) =>
                tolgee.t(key, {
                    meter: label,
                    measure: String(p.measure),
                    only: p.only_this_measure === true ? "yes" : "no",
                });
            if (ctx.dryRun)
                return succeed(
                    summaryOf("commands.setTimeSignature.summaryDryRun"),
                    { target: targetOf(planned), dryRun: true },
                );
            const written = await writeStep(
                ctx,
                "setTimeSignature",
                async (tx) => {
                    // Again inside the write, from the measures and counts as they are now
                    const now = await readTempo(tx);
                    const again = planOf(p, meter, now);
                    if ("refusal" in again)
                        throw new RefusedInWrite(again.refusal);
                    const before = await snapshot(tx);
                    await writeMeterInTransaction(tx, again);
                    // Setting what is already there writes nothing and adds no step
                    if ((await snapshot(tx)) === before)
                        throw new NothingChanged(null);
                    const target = targetOf(again);
                    return {
                        target,
                        notes: notesOf(again.plan),
                        pages: pagesOver(
                            now,
                            target.start_beat,
                            target.end_beat,
                        ),
                    };
                },
            );
            if ("refusal" in written) return written.refusal;
            if (!written.committed || !written.result)
                return succeed(tolgee.t("commands.results.unchanged"), {
                    target: targetOf(planned),
                    changed: { pages: [] },
                });
            // The counts, measures and what reads them see the write (ADR 0022 §4.6)
            await queryClient.invalidateQueries({ queryKey: beatKeys.all() });
            await queryClient.invalidateQueries({
                queryKey: measureKeys.all(),
            });
            await invalidatePageQueries(queryClient);
            const { target, notes, pages } = written.result;
            return succeed(
                [summaryOf("commands.setTimeSignature.summary"), ...notes].join(
                    " ",
                ),
                { target, changed: { pages } },
            );
        },
    };
