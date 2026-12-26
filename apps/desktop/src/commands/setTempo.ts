import { z } from "zod";
import { or, eq } from "drizzle-orm";
import tolgee from "@/global/singletons/Tolgee";
import { schema } from "@/global/database/db";
import { queryClient } from "@/global/queryClient";
import { fromDatabaseMeasures } from "@/global/classes/Measure";
import { realDatabaseMeasureToDatabaseMeasure } from "@/db-functions/measures";
import type { DbConnection, DbTransaction } from "@/db-functions/types";
import { beatKeys } from "@/hooks/queries/useBeats";
import { measureKeys } from "@/hooks/queries/useMeasures";
import { invalidatePageQueries } from "@/hooks/queries/usePages";
import { parseWorkspaceSettings } from "@/settings/workspaceSettings";
import { createCountGrid } from "@/timeline/countGrid";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags } from "@/timeline/timelinePlayhead";
import { readAudioOffsetSeconds } from "@/tempo/audioOffset";
import { readMeters } from "@/tempo/meters";
import { laneChangesOf, planSetTempo, unitsOf } from "@/tempo/setTempoPlan";
import { tempoDataOf, type TempoData } from "@/tempo/useTempoData";
import {
    durationEditChangesAnything,
    writeDurationsInTransaction,
    type DurationEdit,
} from "@/tempo/tempoWrites";
import { idSchema } from "@/agents/agentIds";
import { refuse, succeed } from "./runCommand";
import { NothingChanged, RefusedInWrite, writeStep } from "./writeStep";
import type { CommandRefusal, CommandResult } from "./result";
import type { CommandDefinition } from "./types";

/**
 * **Set the tempo** for agents (council plan 2026-12-11, Structure and checks; the typed form of
 * tap tempo and of typing a tempo in Edit music): pages or measures at a steady tempo, or changing
 * gradually from one tempo to another, as one undo step. It is the tempo band's own edit
 * (`planSetTempo`, `writeDurationsInTransaction`) over the show as the band reads it
 * (`tempoDataOf`): holds keep their length, and the counts set become a tempo stretch of their own.
 */

const MIN_BPM = 20;
const MAX_BPM = 400;

const bpmSchema = z.number().min(MIN_BPM).max(MAX_BPM);

const params = z
    .object({
        range: z
            .union([
                z
                    .object({
                        first_page: idSchema(
                            "pg",
                            "The first page whose counts get the tempo, by id like pg_31 (not the first page, Home, which has no counts).",
                        ),
                        last_page: idSchema(
                            "pg",
                            "The last page whose counts get the tempo, by id. The same as first_page for one page.",
                        ),
                    })
                    .strict(),
                z
                    .object({
                        first_measure: z
                            .number()
                            .int()
                            .describe(
                                "The first measure, by its number as Edit music shows it.",
                            ),
                        last_measure: z
                            .number()
                            .int()
                            .describe(
                                "The last measure, by number. The same as first_measure for one measure.",
                            ),
                    })
                    .strict(),
            ])
            .describe(
                "Which counts get the tempo: whole pages, or whole measures, first to last.",
            ),
        bpm: bpmSchema.describe(
            "The tempo in quarter notes per minute, 20 to 400. With to_bpm, the tempo the range starts at.",
        ),
        to_bpm: bpmSchema
            .optional()
            .describe(
                "For a gradual change (accelerando or ritardando): the tempo the range ends at. Leave out for a steady tempo.",
            ),
    })
    .strict();

export type SetTempoParams = z.infer<typeof params>;

/** The show as the tempo band reads it, read in `db` */
export async function readTempo(db: DbConnection | DbTransaction) {
    const { beats, pages } = await readShowTiming(db);
    const settings = await db
        .select({ json: schema.workspace_settings.json_data })
        .from(schema.workspace_settings)
        .get();
    const parsedSettings = settings
        ? parseWorkspaceSettings(settings.json)
        : undefined;
    const measures = fromDatabaseMeasures({
        databaseMeasures: (await db.query.measures.findMany()).map(
            realDatabaseMeasureToDatabaseMeasure,
        ),
        allBeats: [...beats],
        measurementNumberOffset: parsedSettings?.measurementOffset ?? 1,
    });
    const audioOffset = await readAudioOffsetSeconds(
        db,
        parsedSettings?.audioOffsetSeconds,
    );
    const marks = await db
        .select({
            id: schema.beats.id,
            hold: schema.beats.tempo_hold,
            change: schema.beats.tempo_change,
        })
        .from(schema.beats)
        .where(
            or(
                eq(schema.beats.tempo_hold, 1),
                eq(schema.beats.tempo_change, 1),
            ),
        );
    const flags = pageFlags(pages);
    const lastFlag = flags[flags.length - 1]?.range?.end ?? 0;
    const data = tempoDataOf({
        beats,
        measures,
        countGrid: createCountGrid({
            beats,
            measureStarts: measures.map((m) => m.startBeat.index),
        }),
        marks,
        // The last count, as the band's axis ends (`tempoDataOf` takes it inclusive): the last
        // stored count, or the last page's last count when the page runs past them. The last
        // flag is the page's exclusive end, so its last count is the one before.
        beatCount: Math.max(beats.length - 1, lastFlag - 1, 0),
        audioOffset,
    });
    return { data, flags };
}

export type Tempo = Awaited<ReturnType<typeof readTempo>>;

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

/** The spec beats `range` covers, `[from, to)`, or the refusal naming the part at fault */
function rangeOf(
    range: SetTempoParams["range"],
    { data, flags }: Tempo,
): { from: number; to: number } | { refusal: CommandRefusal } {
    if ("first_page" in range) {
        const first = flags.findIndex((f) => f.page.id === range.first_page);
        const last = flags.findIndex((f) => f.page.id === range.last_page);
        const missing = [
            ...(first < 0 ? [range.first_page] : []),
            ...(last < 0 && range.last_page !== range.first_page
                ? [range.last_page]
                : []),
        ];
        if (missing.length > 0) {
            const param = first < 0 ? "range.first_page" : "range.last_page";
            return {
                refusal: refuse(
                    "not_found",
                    tolgee.t("commands.refusals.notFound", { param }),
                    {
                        param,
                        ids: first < 0 ? [range.first_page] : [range.last_page],
                    },
                ),
            };
        }
        const from = flags[first]!.range;
        const to = flags[last]!.range;
        if (!from)
            return invalid(
                "range.first_page",
                "a page after the first one (Home has no counts)",
            );
        if (!to || last < first)
            return invalid("range.last_page", "first_page or a page after it");
        return { from: from.start, to: to.end };
    }
    const measures = data.measures.filter(
        (m) => m.start >= 1 && m.start < data.durations.length,
    );
    const numbers = measures.map((m) => m.number);
    const span =
        numbers.length > 0
            ? `${Math.min(...numbers)} to ${Math.max(...numbers)}`
            : "none: the show has no counts";
    const first = measures.findIndex((m) => m.number === range.first_measure);
    if (first < 0)
        return invalid("range.first_measure", `a measure number, ${span}`);
    const last = measures.findIndex(
        (m, i) => i >= first && m.number === range.last_measure,
    );
    if (last < 0)
        return invalid(
            "range.last_measure",
            `first_measure or a later measure number, ${span}`,
        );
    const end = measures[last]!;
    return {
        from: measures[first]!.start,
        to: Math.min(end.start + end.counts, data.durations.length),
    };
}

/** The edit setting the tempo makes, from the show as read */
function planOf(
    { range, bpm, to_bpm }: SetTempoParams,
    tempo: Tempo,
):
    | { edit: DurationEdit; from: number; to: number }
    | { refusal: CommandRefusal } {
    const span = rangeOf(range, tempo);
    if ("refusal" in span) return span;
    const { data }: { data: TempoData } = tempo;
    const units = unitsOf(data.measures, readMeters(data.measures));
    const plan = planSetTempo({
        durations: data.durations,
        holds: data.holds,
        units,
        changes: laneChangesOf(data, units),
        from: span.from,
        to: span.to,
        bpmFrom: bpm,
        bpmTo: to_bpm ?? bpm,
    });
    return {
        edit: {
            before: data.durations,
            after: plan.durations,
            changes: plan.changes,
        },
        from: span.from,
        to: span.to,
    };
}

/** The pages whose counts overlap `[from, to)` */
const pagesOver = (tempo: Tempo, from: number, to: number) =>
    tempo.flags
        .filter((f) => f.range && f.range.start < to && from < f.range.end)
        .map((f) => f.page.id);

export const setTempoCommand: CommandDefinition<SetTempoParams> = {
    id: "setTempo",
    params,
    writes: true,
    forAgents: {
        name: "set_tempo",
        titleKey: "commands.setTempo.title",
        descriptionKey: "commands.setTempo.description",
        destructive: true,
        idempotent: true,
    },
    stepLabel: () => tolgee.t("commands.setTempo.step"),
    run: async (p, ctx): Promise<CommandResult> => {
        const tempo = await readTempo(ctx.db);
        const planned = planOf(p, tempo);
        if ("refusal" in planned) return planned.refusal;
        const summaryOf = (key: string, counts: number) =>
            tolgee.t(key, {
                count: counts,
                bpm: p.bpm,
                to: p.to_bpm ?? p.bpm,
                gradual:
                    p.to_bpm !== undefined && p.to_bpm !== p.bpm ? "yes" : "no",
            });
        const target = { start_beat: planned.from, end_beat: planned.to };
        const changed = {
            pages: pagesOver(tempo, planned.from, planned.to),
        };
        const counts = planned.to - planned.from;
        if (ctx.dryRun)
            return succeed(
                summaryOf("commands.setTempo.summaryDryRun", counts),
                {
                    target,
                    changed,
                    dryRun: true,
                },
            );
        const written = await writeStep(ctx, "setTempo", async (tx) => {
            // Again inside the write, from the counts as they are now
            const now = planOf(p, await readTempo(tx));
            if ("refusal" in now) throw new RefusedInWrite(now.refusal);
            if (!(await durationEditChangesAnything(now.edit, tx)))
                throw new NothingChanged(null);
            await writeDurationsInTransaction(tx, now.edit);
            return null;
        });
        if ("refusal" in written) return written.refusal;
        if (!written.committed)
            return succeed(tolgee.t("commands.setTempo.summaryUnchanged"), {
                target,
                changed: { pages: [] },
            });
        // The counts and what reads them see the write (ADR 0022 §4.6), as the band's refetch does
        await queryClient.invalidateQueries({ queryKey: beatKeys.all() });
        await queryClient.invalidateQueries({ queryKey: measureKeys.all() });
        await invalidatePageQueries(queryClient);
        return succeed(summaryOf("commands.setTempo.summary", counts), {
            target,
            changed,
        });
    },
};
