import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { queryClient } from "@/global/queryClient";
import type { DbConnection, DbTransaction } from "@/db-functions/types";
import { afterCountEdit } from "@/tempo/countEditEffects";
import {
    deleteArgsFor,
    findFewerSafeEnd,
    insertArgsFor,
    planAddCounts,
    planRemoveCounts,
    type AddCountsPlan,
    type RemoveCountsPlan,
} from "@/tempo/countEditPlan";
import {
    CountEditRefusedError,
    deleteCounts,
    endMovesEarly,
    hiddenSetsIn,
    emptiesAssignmentIn,
    holdDrillRefusal,
    insertCounts,
    readMoves,
    type CountEditResult,
} from "@/tempo/tempoWrites";
import { readTempo, type Tempo } from "./setTempo";
import {
    invalidateTempoQueries,
    invalidMusicParam,
    musicCountSchema,
    occurrenceSchema,
    pagesOver,
    resolveMeasure,
    resolveMusicCount,
} from "./musicEdits";
import { refuse, succeed } from "./runCommand";
import { RefusedInWrite, writeStep } from "./writeStep";
import type { CommandRefusal, CommandResult, CommandWarning } from "./result";
import type { CommandDefinition } from "./types";

/**
 * Adding and removing counts for agents (gap audit T1, T2), with Edit music's own answers
 * (`TempoBand.tsx` `askAdd`, `askRemove`), planned by `tempo/countEditPlan.ts` and written by the
 * same `tempo/tempoWrites.ts` functions, inside the command's one undo step.
 */

const KEEP =
    '"keep" is "Keep everything else in place": the measure is re-divided so later music stays on the same seconds (one count only, where Edit music offers it).';
const SHIFT =
    '"shift" is "Shift everything after": later music moves, and the move over the spot stretches or shortens.';

type Planned<P> = { plan: P; pages: number[] } | { refusal: CommandRefusal };

const couldNotKeep = (result: CountEditResult | null): CommandWarning[] =>
    result?.couldNotKeep
        ? [
              {
                  code: "moves_could_not_keep",
                  message: tolgee.t("commands.countEdits.warningCouldNotKeep", {
                      count: result.couldNotKeep,
                  }),
              },
          ]
        : [];

// ---------------------------------------------------------------------------------------------
// T1: insert_counts

const insertCountsParams = z
    .object({
        at: z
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
                    .optional()
                    .describe(
                        "1-based count in that measure. Omit to add a measure before this measure, with as many counts and the same time signature (as Add a measure before).",
                    ),
                position: z
                    .enum(["before", "after"])
                    .optional()
                    .describe(
                        'Add the counts "before" (default) or "after" that count.',
                    ),
            })
            .strict(),
        counts: z
            .number()
            .int()
            .min(1)
            .max(200)
            .optional()
            .describe("How many counts to add (default 1)."),
        drill: z
            .enum(["keep", "shift", "hold"])
            .describe(
                `Edit music's answer. ${KEEP} ${SHIFT} "hold" is "Hold the drill here instead": no count is added; the move over the spot ends a count early, so its marchers hold for that count (one count only).`,
            ),
    })
    .strict()
    .refine(
        (p) =>
            p.at.count !== undefined ||
            (p.counts === undefined && p.at.position === undefined),
        {
            message:
                "to add a measure, omit counts and position; to add counts, give at.count",
            path: ["at", "count"],
        },
    );

export type InsertCountsParams = z.infer<typeof insertCountsParams>;

async function planInsert(
    p: InsertCountsParams,
    conn: DbConnection | DbTransaction,
    tempo: Tempo,
): Promise<Planned<AddCountsPlan>> {
    let at: number;
    let count: number;
    if (p.at.count === undefined) {
        const found = resolveMeasure(
            { number: p.at.measure, occurrence: p.at.occurrence },
            tempo.data,
            "at.measure",
            "at.occurrence",
        );
        if ("refusal" in found) return found;
        at = found.measure.start;
        count = found.measure.counts;
    } else {
        const found = resolveMusicCount(
            {
                measure: p.at.measure,
                occurrence: p.at.occurrence,
                count: p.at.count,
            },
            tempo.data,
            "at",
        );
        if ("refusal" in found) return found;
        at = p.at.position === "after" ? found.beat + 1 : found.beat;
        count = p.counts ?? 1;
    }
    const pageStarts = new Set(
        tempo.flags.flatMap((f) => (f.range ? [f.range.start] : [])),
    );
    const plan = planAddCounts({
        data: tempo.data,
        at,
        count,
        asMeasure: p.at.count === undefined,
        moves: await readMoves(conn),
        isPageStart: (beat) => pageStarts.has(beat),
    });
    const one = count === 1 && !plan.asMeasure;
    if (p.drill === "hold" && !one)
        return invalidMusicParam(
            "drill",
            '"shift" or "keep" ("hold" is for a single count, not several or a measure)',
        );
    if (p.drill === "hold" && plan.breath.length === 0)
        return {
            refusal: refuse(
                "edit_refused",
                tolgee.t("commands.insertCounts.noMoveToHold"),
                { param: "drill" },
            ),
        };
    if (p.drill === "hold") {
        // Refused by the write too (`endMovesEarly`): checked here so a dry run says so
        const reason = await holdDrillRefusal(
            conn,
            plan.breath.map((m) => m.id),
        );
        if (reason !== null)
            return {
                refusal: refuse("edit_refused", reason, { param: "drill" }),
            };
    }
    if (p.drill === "keep" && !plan.keepRespaced)
        return invalidMusicParam("drill", '"shift" ("keep" is for one count)');
    const spot = Math.max(1, at - 1);
    return { plan, pages: pagesOver(tempo, spot, spot + 1) };
}

function insertSummary(
    p: InsertCountsParams,
    plan: AddCountsPlan,
    dryRun: boolean,
): string {
    const what =
        p.drill === "hold"
            ? "hold"
            : plan.asMeasure
              ? "measure"
              : (p.at.position ?? "before");
    return tolgee.t(
        dryRun
            ? "commands.insertCounts.summaryDryRun"
            : "commands.insertCounts.summary",
        {
            what,
            count: p.drill === "hold" ? plan.breath.length : plan.count,
            measure: String(p.at.measure),
            beat: String(p.at.count ?? 1),
        },
    );
}

export const insertCountsCommand: CommandDefinition<InsertCountsParams> = {
    id: "insertCounts",
    params: insertCountsParams,
    writes: true,
    forAgents: {
        name: "insert_counts",
        titleKey: "commands.insertCounts.title",
        descriptionKey: "commands.insertCounts.description",
        destructive: false,
        idempotent: false,
    },
    stepLabel: (p) =>
        tolgee.t("commands.insertCounts.step", {
            hold: p.drill === "hold" ? "yes" : "no",
        }),
    run: async (p, ctx): Promise<CommandResult> => {
        const planned = await planInsert(p, ctx.db, await readTempo(ctx.db));
        if ("refusal" in planned) return planned.refusal;
        const target = (plan: AddCountsPlan) => ({
            start_beat: plan.at,
            end_beat: plan.at + (p.drill === "hold" ? 0 : plan.count),
        });
        if (ctx.dryRun)
            return succeed(insertSummary(p, planned.plan, true), {
                target: target(planned.plan),
                changed: { pages: planned.pages },
                dryRun: true,
            });
        const written = await writeStep(ctx, "insertCounts", async (tx) => {
            const again = await planInsert(p, tx, await readTempo(tx));
            if ("refusal" in again) throw new RefusedInWrite(again.refusal);
            if (p.drill === "hold") {
                await endMovesEarly({
                    timelineIds: again.plan.breath.map((m) => m.id),
                    within: tx,
                });
                return { ...again, edit: null };
            }
            const args = insertArgsFor(again.plan, p.drill)!;
            return {
                ...again,
                edit: await insertCounts({ ...args, within: tx }),
            };
        });
        if ("refusal" in written) return written.refusal;
        await invalidateTempoQueries();
        const { plan, pages, edit } = written.result;
        if (edit) afterCountEdit(edit, queryClient);
        const warnings = couldNotKeep(edit);
        return succeed(insertSummary(p, plan, false), {
            target: target(plan),
            changed: { pages },
            ...(warnings.length ? { warnings } : {}),
        });
    },
};

// ---------------------------------------------------------------------------------------------
// T2: delete_counts

const deleteCountsParams = z
    .object({
        range: z
            .object({
                start: musicCountSchema.describe("First count to remove."),
                end: musicCountSchema
                    .optional()
                    .describe(
                        "Last count to remove. Omit to remove only start.",
                    ),
            })
            .strict()
            .optional()
            .describe(
                "A count or a range of counts to remove (as removing a selection). Give range or measure.",
            ),
        measure: z
            .number()
            .int()
            .optional()
            .describe(
                "A whole measure to remove, by its number as get_music returns it (as Remove measure). Give range or measure.",
            ),
        occurrence: occurrenceSchema,
        drill: z
            .enum(["keep", "shift"])
            .describe(`Edit music's answer. ${KEEP} ${SHIFT}`),
        end_hidden_moves_early: z
            .boolean()
            .optional()
            .describe(
                "When the removal would leave a keyframe ending on the same count as the move under it (hiding that set), true ends the keyframe a count earlier, as Edit music offers. Default false: refused with details.",
            ),
    })
    .strict()
    .refine((p) => (p.range === undefined) !== (p.measure === undefined), {
        message: "give range or measure",
        path: ["range"],
    })
    .refine((p) => p.occurrence === undefined || p.measure !== undefined, {
        message: "give occurrence with measure, or inside range's counts",
        path: ["occurrence"],
    });

export type DeleteCountsParams = z.infer<typeof deleteCountsParams>;

function spanToRemove(
    p: DeleteCountsParams,
    tempo: Tempo,
): { from: number; to: number } | { refusal: CommandRefusal } {
    if (p.measure !== undefined) {
        const found = resolveMeasure(
            { number: p.measure, occurrence: p.occurrence },
            tempo.data,
            "measure",
            "occurrence",
        );
        if ("refusal" in found) return found;
        const { start, counts } = found.measure;
        return {
            from: start,
            to: Math.min(start + counts, tempo.data.durations.length),
        };
    }
    const start = resolveMusicCount(p.range!.start, tempo.data, "range.start");
    if ("refusal" in start) return start;
    if (!p.range!.end) return { from: start.beat, to: start.beat + 1 };
    const end = resolveMusicCount(p.range!.end, tempo.data, "range.end");
    if ("refusal" in end) return end;
    if (end.beat < start.beat)
        return invalidMusicParam(
            "range.end",
            "a count at or after range.start",
        );
    return { from: start.beat, to: end.beat + 1 };
}

async function planDelete(
    p: DeleteCountsParams,
    conn: DbConnection | DbTransaction,
    tempo: Tempo,
): Promise<Planned<RemoveCountsPlan>> {
    const span = spanToRemove(p, tempo);
    if ("refusal" in span) return span;
    const { from, to } = span;
    const refused = (key: string) => ({
        refusal: refuse("edit_refused", tolgee.t(key)),
    });
    // Refused by the write too (`deleteCounts`, the ripple): checked here so a dry
    // run says so
    if (
        tempo.flags.some(
            (f) => f.range && f.range.start >= from && f.range.end <= to,
        )
    )
        return refused("tempoMode.errors.wouldRemovePage");
    const moves = await readMoves(conn);
    if (
        moves.some((m) => m.start >= from && m.end <= to) ||
        (await emptiesAssignmentIn(conn, from, to))
    )
        return refused("commands.deleteCounts.refusedEmptyMove");
    const plan = planRemoveCounts({
        data: tempo.data,
        from,
        to,
        moves,
        hidden: await hiddenSetsIn(conn, from, to),
    });
    if (plan.hidden.length && (!p.end_hidden_moves_early || plan.tooShort)) {
        const fewerTo = await findFewerSafeEnd(from, to, conn);
        return {
            refusal: refuse(
                "edit_refused",
                tolgee.t(
                    plan.tooShort
                        ? "commands.deleteCounts.refusedHiddenTooShort"
                        : "commands.deleteCounts.refusedHidden",
                ),
                {
                    ids: [
                        ...new Set(plan.hidden.flatMap((h) => h.marchers)),
                    ].sort((a, b) => a - b),
                    idsKind: "m",
                    current: {
                        hidden_sets: plan.hidden.length,
                        can_end_early: !plan.tooShort,
                        ...(fewerTo !== null
                            ? { max_safe_counts: fewerTo - from }
                            : {}),
                    },
                },
            ),
        };
    }
    // Edit music ends hidden moves early only with Shift everything after
    if (p.drill === "keep" && plan.hidden.length > 0)
        return invalidMusicParam(
            "drill",
            '"shift" when ending hidden moves early, as Edit music does',
        );
    if (p.drill === "keep" && !plan.keepRespaced)
        return invalidMusicParam(
            "drill",
            '"shift" ("keep" is for one count of a measure with more)',
        );
    return { plan, pages: pagesOver(tempo, from, to) };
}

function deleteResult(
    { plan, pages }: { plan: RemoveCountsPlan; pages: number[] },
    edit: CountEditResult | null,
    dryRun: boolean,
): CommandResult {
    const marks = plan.lostMarks.map((m) => m.mark!);
    const warnings: CommandWarning[] = [
        ...(marks.length
            ? [
                  {
                      code: "rehearsal_marks_removed",
                      message: tolgee.t("tempoMode.band.ask.remove.marksGo", {
                          count: marks.length,
                          marks: marks.join(", "),
                      }),
                  },
              ]
            : []),
        ...couldNotKeep(edit),
    ];
    return succeed(
        tolgee.t(
            dryRun
                ? "commands.deleteCounts.summaryDryRun"
                : "commands.deleteCounts.summary",
            {
                count: plan.removed,
                endedEarly: plan.hidden.length ? "yes" : "no",
            },
        ),
        {
            target: { start_beat: plan.from, end_beat: plan.to },
            changed: { pages },
            ...(warnings.length ? { warnings } : {}),
            ...(dryRun ? { dryRun: true } : {}),
        },
    );
}

export const deleteCountsCommand: CommandDefinition<DeleteCountsParams> = {
    id: "deleteCounts",
    params: deleteCountsParams,
    writes: true,
    forAgents: {
        name: "delete_counts",
        titleKey: "commands.deleteCounts.title",
        descriptionKey: "commands.deleteCounts.description",
        destructive: true,
        idempotent: false,
    },
    stepLabel: () => tolgee.t("commands.deleteCounts.step"),
    run: async (p, ctx): Promise<CommandResult> => {
        const planned = await planDelete(p, ctx.db, await readTempo(ctx.db));
        if ("refusal" in planned) return planned.refusal;
        if (ctx.dryRun) return deleteResult(planned, null, true);
        const written = await writeStep(ctx, "deleteCounts", async (tx) => {
            const again = await planDelete(p, tx, await readTempo(tx));
            if ("refusal" in again) throw new RefusedInWrite(again.refusal);
            const args = deleteArgsFor(
                again.plan,
                p.drill,
                p.end_hidden_moves_early === true,
            )!;
            try {
                return {
                    ...again,
                    edit: await deleteCounts({ ...args, within: tx }),
                };
            } catch (error) {
                if (!(error instanceof CountEditRefusedError)) throw error;
                throw new RefusedInWrite(refuse("edit_refused", error.message));
            }
        });
        if ("refusal" in written) return written.refusal;
        await invalidateTempoQueries();
        afterCountEdit(written.result.edit, queryClient);
        return deleteResult(written.result, written.result.edit, false);
    },
};
