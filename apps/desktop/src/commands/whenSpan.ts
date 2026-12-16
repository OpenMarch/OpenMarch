import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { idSchema } from "@/agents/agentIds";
import { resolveContextToken } from "@/agents/contextToken";
import type { DbConnection, DbTransaction } from "@/db-functions/types";
import { holdWindowInShow } from "@/timeline/holdExtent";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags } from "@/timeline/timelinePlayhead";
import { refuse } from "./runCommand";
import { contextRefusal, isolationRefusal } from "./when";
import type { CommandRefusal } from "./result";

/**
 * More forms of `when` (ADR 0022 amendment 2026-12-10: "one page, a list of pages, counts inside
 * one page, beats (Expert only), or the context token's time selection"), for edits over time that
 * act on spans of counts rather than positions: holds, and the keyframe a count carries. Each
 * command picks the forms it takes (`spanWhen`), and `resolveSpan` turns the agent's form into
 * beats the timeline writes take.
 *
 * Counts read as `get_context` reports them (`pagesCovered`): count `k` of a page is the beat
 * `k` after the page's start, where movers arrive, so counts 9 to 16 of a page are the beats from
 * its start + 8 to its start + 16. The first page (Home, the starting positions) has no counts.
 */

const pageId = (description: string) => idSchema("pg", description);

const PAGE_DESCRIPTION =
    "A page's id like pg_31, from the show summary or get_context (not its number). Not the first page (Home): it has no counts.";

const forms = {
    page: z.object({ page: pageId(PAGE_DESCRIPTION) }).strict(),
    pages: z
        .object({
            pages: z
                .array(idSchema("pg"))
                .min(1)
                .max(200)
                .refine((ids) => new Set(ids).size === ids.length, {
                    message: "each page once",
                })
                .describe("Several pages by id like pg_31, each once."),
        })
        .strict(),
    counts: z
        .object({
            page: pageId(PAGE_DESCRIPTION),
            counts: z
                .object({
                    from: z.number().int().min(1),
                    to: z.number().int().min(1),
                })
                .strict()
                .describe(
                    "The page's counts, 1-based and inclusive, as get_context reports `covered_counts`: from 9 to 16 is counts 9 through 16.",
                ),
        })
        .strict(),
    count: z
        .object({
            page: pageId(PAGE_DESCRIPTION),
            count: z
                .number()
                .int()
                .min(1)
                .describe(
                    "One count of the page, 1 to its number of counts; its last count is the page's end.",
                ),
        })
        .strict(),
    beats: z
        .object({
            start_beat: z
                .number()
                .int()
                .min(0)
                .describe(
                    "Where the span starts, in beats from the show's start. Beat 0 is the starting positions (Home), which have no counts: a span from there starts at the show's first count, and the result's `target` says so.",
                ),
            end_beat: z
                .number()
                .int()
                .min(1)
                .describe(
                    "Where it ends, after start_beat. Beats may run across pages.",
                ),
        })
        .strict(),
    context: z
        .object({
            context: z
                .string()
                .min(1)
                .max(200)
                .describe(
                    "The `context` token from get_context: the person's time selection when you read it. Refused with `context_changed` if they have changed it since.",
                ),
        })
        .strict(),
};

export type SpanForm = keyof typeof forms;
type FormOf<K extends SpanForm> = z.infer<(typeof forms)[K]>;
export type SpanWhen<K extends SpanForm = SpanForm> = FormOf<K>;

/** A `when` taking the forms `kinds`, in that order, described for agents */
export function spanWhen<const K extends readonly SpanForm[]>(
    kinds: K,
    description: string,
) {
    const options = kinds.map((k) => forms[k]) as unknown as [
        (typeof forms)[K[number]],
        ...(typeof forms)[K[number]][],
    ];
    return z.union(options).describe(description);
}

/** Which form `when` is */
export function spanFormOf(when: SpanWhen): SpanForm {
    if ("context" in when) return "context";
    if ("pages" in when) return "pages";
    if ("start_beat" in when) return "beats";
    if ("counts" in when) return "counts";
    if ("count" in when) return "count";
    return "page";
}

/** A page's box, `[start, end)` in beats */
export interface SpanPage {
    readonly id: number;
    readonly start: number;
    readonly end: number;
}

/** Where a `when` acts */
export type ResolvedSpan =
    /** Whole pages, in show order */
    | { readonly kind: "pages"; readonly pages: readonly SpanPage[] }
    /** Beats `[start, end)` that aren't one page's box (or were asked for as counts or beats) */
    | {
          readonly kind: "window";
          readonly start: number;
          readonly end: number;
      }
    /** One count, as a beat, and the page it is in */
    | { readonly kind: "beat"; readonly beat: number; readonly page: number };

const refusal = (
    code: Parameters<typeof refuse>[0],
    key: string,
    extra: Parameters<typeof refuse>[2],
    params: Record<string, string | number> = {},
) => ({ refusal: refuse(code, tolgee.t(key, params), extra) });

/**
 * A context token's time selection as a span (`resolveSpan`). An Expert selection can start at
 * Home or run past the show's end: it acts on the part inside the show (`holdWindowInShow`, as the
 * timeline's writes take it), the target says which, and one with no part inside is refused.
 */
function contextSpan(
    token: string,
    boxes: readonly SpanPage[],
    atOneCount: boolean,
): ResolvedSpan | { refusal: CommandRefusal } {
    const resolved = resolveContextToken(token);
    if (!resolved.ok) return { refusal: contextRefusal(resolved) };
    const time = resolved.snapshot.time;
    if (time.kind === "none")
        return refusal("edit_refused", "commands.holds.noTime", {
            param: "when",
        });
    if (time.kind === "home")
        return refusal("edit_refused", "commands.holds.firstPage", {
            param: "when",
        });
    const outside = () =>
        refusal("edit_refused", "commands.holds.selectionOutside", {
            param: "when",
        });
    if (atOneCount) {
        const page = boxes.find((b) => b.start < time.end && time.end <= b.end);
        if (!page) return outside();
        return { kind: "beat", beat: time.end, page: page.id };
    }
    const box = boxes.find((b) => b.start === time.start && b.end === time.end);
    if (box) return { kind: "pages", pages: [box] };
    const inShow = holdWindowInShow(
        time,
        boxes[0]?.start ?? 0,
        boxes.at(-1)?.end ?? 0,
    );
    if (!inShow) return outside();
    return { kind: "window", start: inShow.start, end: inShow.end };
}

/**
 * `when` as beats, or the refusal saying why it can't be. A context token's time selection is a
 * page when it is exactly one page's box, else a window; with `atOneCount` (tools that act at one
 * count) it is the selection's end, where the paused playhead is, as the person's own actions
 * read it.
 */
// eslint-disable-next-line max-lines-per-function -- one case per form, read top to bottom
export async function resolveSpan(
    when: SpanWhen,
    db: DbConnection | DbTransaction,
    {
        atOneCount = false,
        readOnly = false,
    }: {
        atOneCount?: boolean;
        /** For a read: it reads the saved show, so a move isolated on the timeline doesn't stop it */
        readOnly?: boolean;
    } = {},
): Promise<ResolvedSpan | { refusal: CommandRefusal }> {
    // While a move is isolated, the timeline reads its plan: agents' edits wait until it ends
    const isolated = readOnly ? undefined : isolationRefusal();
    if (isolated) return { refusal: isolated };
    const { pages } = await readShowTiming(db);
    const flags = pageFlags(pages);
    const boxes: SpanPage[] = flags.flatMap((f) =>
        f.range ? [{ id: f.page.id, ...f.range }] : [],
    );
    const showStart = boxes[0]?.start ?? 0;
    const showEnd = boxes.at(-1)?.end ?? 0;
    const home = flags[0]?.page.id;
    /** The page `id`'s box, or the refusal for a page that isn't there or is Home */
    const boxOf = (
        id: number,
        param: string,
    ): SpanPage | { refusal: CommandRefusal } => {
        const box = boxes.find((b) => b.id === id);
        if (box) return box;
        if (id === home)
            return refusal("edit_refused", "commands.holds.firstPage", {
                param,
            });
        return refusal(
            "not_found",
            "commands.refusals.notFound",
            { param, ids: [id] },
            { param },
        );
    };
    const counts = (box: SpanPage) => box.end - box.start;

    switch (spanFormOf(when)) {
        case "page": {
            const box = boxOf((when as FormOf<"page">).page, "when.page");
            if ("refusal" in box) return box;
            return atOneCount
                ? { kind: "beat", beat: box.end, page: box.id }
                : { kind: "pages", pages: [box] };
        }
        case "pages": {
            const out: SpanPage[] = [];
            const ids = (when as FormOf<"pages">).pages;
            for (const [i, id] of ids.entries()) {
                const box = boxOf(id, `when.pages.${i}`);
                if ("refusal" in box) return box;
                out.push(box);
            }
            return {
                kind: "pages",
                pages: out.sort((a, b) => a.start - b.start),
            };
        }
        case "counts": {
            const { page, counts: asked } = when as FormOf<"counts">;
            const box = boxOf(page, "when.page");
            if ("refusal" in box) return box;
            if (asked.from > asked.to || asked.to > counts(box))
                return refusal(
                    "invalid_params",
                    "commands.holds.countsOutside",
                    {
                        param: "when.counts",
                        expected: `counts from 1 to ${counts(box)}, from ≤ to`,
                    },
                    { counts: counts(box) },
                );
            return {
                kind: "window",
                start: box.start + asked.from - 1,
                end: box.start + asked.to,
            };
        }
        case "count": {
            const { page, count } = when as FormOf<"count">;
            const box = boxOf(page, "when.page");
            if ("refusal" in box) return box;
            if (count > counts(box))
                return refusal(
                    "invalid_params",
                    "commands.holds.countsOutside",
                    {
                        param: "when.count",
                        expected: `a count from 1 to ${counts(box)}`,
                    },
                    { counts: counts(box) },
                );
            return { kind: "beat", beat: box.start + count, page: box.id };
        }
        case "beats": {
            const { start_beat, end_beat } = when as FormOf<"beats">;
            // Home has no counts: a span from it starts at the show's first count, as the
            // timeline's writes take it (`holdWindowInShow`), and the target says so
            const start = Math.max(start_beat, showStart);
            if (end_beat <= start || end_beat > showEnd)
                return refusal(
                    "invalid_params",
                    "commands.holds.beatsOutside",
                    {
                        param: "when.end_beat",
                        expected: `a beat after start_beat and after ${showStart}, at most ${showEnd}`,
                    },
                    { start: showStart, end: showEnd },
                );
            return { kind: "window", start, end: end_beat };
        }
        case "context":
            return contextSpan(
                (when as FormOf<"context">).context,
                boxes,
                atOneCount,
            );
    }
}

/** A resolved span as a result's `target` */
export function spanTarget(span: ResolvedSpan): {
    page?: number | null;
    pages?: number[];
    start_beat?: number;
    end_beat?: number;
} {
    switch (span.kind) {
        case "pages":
            return span.pages.length === 1
                ? {
                      page: span.pages[0]!.id,
                      start_beat: span.pages[0]!.start,
                      end_beat: span.pages[0]!.end,
                  }
                : { pages: span.pages.map((p) => p.id) };
        case "window":
            return { page: null, start_beat: span.start, end_beat: span.end };
        case "beat":
            return { page: span.page, end_beat: span.beat };
    }
}
