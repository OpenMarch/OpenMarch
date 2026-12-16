import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { idSchema } from "@/agents/agentIds";
import { playheadCueBeat } from "@/cues/cueBeat";
import type { PageFlag } from "@/timeline/timelinePlayhead";
import { refuse } from "./runCommand";
import type { CommandRefusal } from "./result";

/**
 * `at`: the moment a cue sits on, as a tool parameter (fork #1600 plan, step "Cues"). A cue is its
 * result on a count (ADR 0015, 2026-11-25 amendment): "rifles on count 1 of page 7" is the page
 * and the count in it, as `get_context` reports the playhead; "beat 57" is the playhead beat.
 * Either becomes the stored beat the person's cue at that playhead would sit on
 * (`playheadCueBeat`), so an agent's cue and the person's land on the same beat.
 *
 * - The first page (Home) has count 0 only: the show's start. Every other page has counts 1 to
 *   its counts; count N is the page's flag, where its positions are.
 * - Beat 0 and beat 1 are both the show's start (Home), as on the person's timeline.
 */

export const atSchema = z
    .union([
        z
            .object({
                page: idSchema(
                    "pg",
                    "A page's id like pg_31, from the show summary or get_context (not its number).",
                ),
                count: z
                    .number()
                    .int()
                    .min(0)
                    .describe(
                        "The count in that page, as get_context's playhead reports it: 1 to the page's counts (its last count is the page's flag). The first page (Home) has only count 0, the show's start.",
                    ),
            })
            .strict(),
        z
            .object({
                beat: z
                    .number()
                    .int()
                    .min(0)
                    .describe(
                        "The show's beat, as get_context's `playhead.beat` and `start_beat` report it. 0 is the show's start (Home).",
                    ),
            })
            .strict(),
    ])
    .describe(
        "When: a page and the count in it, or a beat. The cue's value is in place on that count.",
    );

export type CueAt = z.infer<typeof atSchema>;

/** The page fields `at` reads: `Page` from `readShowTiming` */
interface AtPage {
    readonly id: number;
    readonly name: string;
    readonly beats: readonly { readonly index: number }[];
}

/** Where a cue sits, as agents read it */
export interface CueMoment {
    /** The playhead beat: 0 for the show's start */
    readonly beat: number;
    readonly pageId: number | null;
    readonly pageName: string | null;
    /** The count in that page (0 on the first page); null past the last page */
    readonly count: number | null;
}

/** A resolved `at`: the stored (or endless) beat to write, and the moment it is */
export interface ResolvedAt {
    readonly beatId: number;
    readonly moment: CueMoment;
}

/**
 * The moment of the beat at spec index `index` (the beat a cue sits on): index 1 (and 0) is the
 * show's start on the first page; later ones are the count in the page whose box ends at or after
 * them. Past the last page, no page.
 */
export function momentOfIndex(
    index: number,
    flags: readonly PageFlag<AtPage>[],
): CueMoment {
    const first = flags[0];
    if (index <= 1)
        return {
            beat: 0,
            pageId: first?.page.id ?? null,
            pageName: first?.page.name ?? null,
            count: first ? 0 : null,
        };
    const flag = flags.find(
        (f) => f.range && f.range.start < index && index <= f.range.end,
    );
    if (!flag?.range)
        return { beat: index, pageId: null, pageName: null, count: null };
    return {
        beat: index,
        pageId: flag.page.id,
        pageName: flag.page.name,
        count: index - flag.range.start,
    };
}

/**
 * The playhead beat `at` names (0 for Home), or the refusal naming the part at fault (`param` is
 * its path). Cues turn it into the beat they sit on (`resolveAt`); an Outline change is written on
 * the beat the Inspector would write it on with the playhead there (`outlineWriteBeat`).
 */
export function playheadOfAt(
    at: CueAt,
    flags: readonly PageFlag<AtPage>[],
    param = "at",
): { playhead: number } | { refusal: CommandRefusal } {
    let playhead: number;
    if ("page" in at) {
        const flag = flags.find((f) => f.page.id === at.page);
        if (!flag)
            return {
                refusal: refuse(
                    "not_found",
                    tolgee.t("commands.refusals.notFound", {
                        param: `${param}.page`,
                    }),
                    { param: `${param}.page`, ids: [at.page] },
                ),
            };
        const counts = flag.range ? flag.range.end - flag.range.start : 0;
        const fits = flag.range
            ? at.count >= 1 && at.count <= counts
            : at.count === 0;
        if (!fits)
            return {
                refusal: refuse(
                    "invalid_params",
                    tolgee.t("commands.refusals.invalidParams", {
                        param: `${param}.count`,
                    }),
                    {
                        param: `${param}.count`,
                        expected: flag.range
                            ? `1 to ${counts}, the counts of that page`
                            : "0: the first page (Home) is only the show's start",
                    },
                ),
            };
        playhead = flag.range ? flag.range.start + at.count : 0;
    } else {
        const last = flags[flags.length - 1];
        const end = last ? (last.range?.end ?? 1) : 0;
        if (at.beat > end)
            return {
                refusal: refuse(
                    "invalid_params",
                    tolgee.t("commands.refusals.invalidParams", {
                        param: `${param}.beat`,
                    }),
                    {
                        param: `${param}.beat`,
                        expected: `0 to ${end}, the show's beats`,
                    },
                ),
            };
        playhead = at.beat;
    }
    return { playhead };
}

/** `at` as a beat to write, or the refusal naming the part at fault (`param` is its path) */
export function resolveAt(
    at: CueAt,
    flags: readonly PageFlag<AtPage>[],
    beats: readonly { readonly id: number }[],
    param = "at",
): ResolvedAt | { refusal: CommandRefusal } {
    const head = playheadOfAt(at, flags, param);
    if ("refusal" in head) return head;
    const beat = playheadCueBeat(beats, head.playhead);
    if (!beat)
        return {
            refusal: refuse(
                "edit_refused",
                tolgee.t("commands.cues.noCounts"),
                { param },
            ),
        };
    return { beatId: beat.id, moment: momentOfIndex(beat.index, flags) };
}
