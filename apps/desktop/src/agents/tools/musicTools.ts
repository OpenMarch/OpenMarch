import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { db } from "@/global/database/db";
import { withTimelineWriteLock } from "@/db-functions/history";
import { readTempo } from "@/commands/setTempo";
import { resolveSpan, spanWhen } from "@/commands/whenSpan";
import { meterLabel, readMeters } from "@/tempo/meters";
import { laneChangesOf, laneSegments, unitsOf } from "@/tempo/setTempoPlan";
import { laneTempos } from "@/tempo/tempoShape";
import { encodeId } from "../agentIds";
import { agentRefusal } from "../agentResults";
import {
    checkAgentParams,
    jsonSchemaOf,
    listingOf,
    readResultSchema,
    type AgentToolSpec,
} from "../agentTool";

/**
 * `get_music` (agent gap audit R1): the music as Edit music shows it, in the units `set_tempo` and
 * `set_time_signature` take. Measures by the numbers Edit music shows, each with the page and count
 * it starts on; the time signatures written; the tempo lane's stretches in quarter notes per
 * minute; rehearsal marks; and the held counts (fermatas). It reads the show the way the tempo band
 * does (`readTempo`, `readMeters`, `laneSegments`), and opens no history step.
 */

const params = z
    .object({
        when: spanWhen(
            ["page", "pages", "counts", "beats", "context"],
            "Optional: only the music over these pages or counts. Left out, the whole show.",
        ).optional(),
    })
    .strict();

/** A count in the music: the measure and the count in it, both 1-based */
const countSchema = z
    .object({
        measure: z.number().int(),
        /** Which measure with that number, where several share it */
        occurrence: z.number().int().optional(),
        count: z.number().int(),
    })
    .strict();

const output = readResultSchema({
    measures: z.array(
        z
            .object({
                number: z.number().int(),
                occurrence: z.number().int().optional(),
                counts: z.number().int(),
                page_id: z.string().nullable(),
                page_count: z.number().int().nullable(),
                time_signature: z.string().optional(),
                grouping: z.string().optional(),
                short: z.literal(true).optional(),
                rehearsal_mark: z.string().optional(),
            })
            .strict(),
    ),
    tempos: z.array(
        z
            .object({
                start: countSchema,
                end: countSchema,
                bpm: z.number(),
                to_bpm: z.number().optional(),
                shape: z.enum(["steady", "ramp", "uneven"]),
            })
            .strict(),
    ),
    fermatas: z.array(countSchema.extend({ seconds: z.number() }).strict()),
    audio_offset_seconds: z.number(),
});

const round = (value: number, places = 1) =>
    Math.round(value * 10 ** places) / 10 ** places;

// eslint-disable-next-line max-lines-per-function -- one read, top to bottom
async function runGetMusic(args: Record<string, unknown>) {
    const parsed = checkAgentParams(params, args);
    if ("refusal" in parsed) return { result: parsed.refusal };
    const { when } = parsed.data;
    // One moment: every write started before this has committed
    const read = await withTimelineWriteLock(async () => ({
        tempo: await readTempo(db),
        span: when && (await resolveSpan(when, db, { readOnly: true })),
    }));
    const { data, flags } = read.tempo;
    if (read.span && "refusal" in read.span)
        return { result: agentRefusal(read.span.refusal, params) };
    // The spec beats `[start, end)` asked about, each page's own (count k of a page is its box's
    // start + k - 1): pages not asked for between them are left out
    const ranges: readonly { start: number; end: number }[] =
        read.span?.kind === "pages"
            ? read.span.pages
            : read.span?.kind === "window"
              ? [read.span]
              : [{ start: 1, end: data.durations.length }];
    // The measures set_tempo can name: those starting on a count of the show
    const all = data.measures.filter(
        (m) => m.start >= 1 && m.start < data.durations.length,
    );
    const meters = readMeters(data.measures);
    const indexOf = new Map(data.measures.map((m, i) => [m, i]));
    /** Which of the measures with `m`'s number it is, only where several share it (whole show) */
    const occurrenceOf = (m: (typeof all)[number]) => {
        const sharing = all.filter((o) => o.number === m.number);
        return sharing.length > 1 ? { occurrence: sharing.indexOf(m) + 1 } : {};
    };
    /** Spec beat `b` as a measure and count */
    const inMusic = (b: number) => {
        const m =
            all.findLast((measure) => measure.start <= b) ?? data.measures[0]!;
        return {
            measure: m.number,
            ...occurrenceOf(m),
            count: b - m.start + 1,
        };
    };
    const units = unitsOf(data.measures, meters);
    const segments = laneSegments(
        laneTempos(data.durations, units, data.holds, data.durations.length),
        laneChangesOf(data, units),
    );
    const overlaps = (start: number, end: number) =>
        ranges.some((r) => start < r.end && r.start < end);
    const measures = all
        .filter((m) => overlaps(m.start, m.start + m.counts))
        .map((m) => {
            const i = indexOf.get(m)!;
            const meter = meters[i]!;
            const flag = flags.find(
                (f) =>
                    f.range &&
                    f.range.start <= m.start &&
                    m.start < f.range.end,
            );
            return {
                number: m.number,
                ...occurrenceOf(m),
                counts: m.counts,
                page_id: flag ? encodeId("pg", flag.page.id) : null,
                page_count: flag ? m.start - flag.range!.start + 1 : null,
                ...(meter.written
                    ? {
                          time_signature: meterLabel(meter.meter),
                          // Only an unusual counting, as set_time_signature takes it
                          ...(meterLabel(meter.meter, true) ===
                          meterLabel(meter.meter)
                              ? {}
                              : { grouping: meter.meter.grouping.join("+") }),
                      }
                    : {}),
                // As Edit music marks it: the show's last measure runs on, so it never is
                ...(meter.short && data.measures[i + 1]
                    ? { short: true as const }
                    : {}),
                ...(m.mark ? { rehearsal_mark: m.mark } : {}),
            };
        });
    const tempos = segments
        .filter((s) => overlaps(s.from, s.to))
        .map((s) => ({
            start: inMusic(s.from),
            end: inMusic(s.to - 1),
            bpm: round(s.bpmFrom),
            ...(s.ramp || s.uneven ? { to_bpm: round(s.bpmTo) } : {}),
            shape: s.ramp
                ? ("ramp" as const)
                : s.uneven
                  ? ("uneven" as const)
                  : ("steady" as const),
        }));
    const fermatas = [...data.holds]
        .filter((b) => ranges.some((r) => b >= r.start && b < r.end))
        .sort((a, b) => a - b)
        .map((b) => ({ ...inMusic(b), seconds: round(data.durations[b]!, 2) }));
    return {
        result: {
            ok: true,
            summary: tolgee.t("agents.tools.music.summary", {
                measures: measures.length,
            }),
            measures,
            tempos,
            fermatas,
            audio_offset_seconds: round(data.audioOffset, 3) + 0,
        },
    };
}

export function getMusicTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "get_music",
            titleKey: "agents.tools.music.title",
            descriptionKey: "agents.tools.music.description",
            input: jsonSchemaOf(params, "input"),
            output,
            readOnly: true,
            idempotent: true,
        }),
        output,
        takesShow: false,
        run: runGetMusic,
    };
}
