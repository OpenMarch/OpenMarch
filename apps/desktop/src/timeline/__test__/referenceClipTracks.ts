import type { SpanInfo } from "@openmarch/core";
import type { TimelineInput } from "@/components/timeline/Timeline";
import type { TimelineActivitySpan } from "@/components/timeline/TimelineViewModel";
import {
    timelineColor,
    timelineTrackId,
    type TimelineViewSources,
} from "../timelineViewModel";

/**
 * `buildTimelineClipTracks` as it was before it walked each marcher's spans once: for every
 * timeline, every span of every member. Slow, and simple enough to be the reference the tests
 * hold the builder to.
 */

interface Interval {
    start: number;
    end: number;
}

/** Sorted, non-overlapping union of `intervals`, merging ones that touch. */
function union(intervals: Interval[]): Interval[] {
    const sorted = intervals
        .filter((i) => i.end > i.start)
        .sort((a, b) => a.start - b.start);
    const out: Interval[] = [];
    for (const i of sorted) {
        const last = out[out.length - 1];
        if (last && i.start <= last.end) last.end = Math.max(last.end, i.end);
        else out.push({ ...i });
    }
    return out;
}

/** Partitions `clip` into active spans (inside `active`, a sorted union) and inactive ones. */
function activityOver(
    clip: Interval,
    active: Interval[],
): TimelineActivitySpan[] {
    const out: TimelineActivitySpan[] = [];
    const push = (start: number, end: number, isActive: boolean) => {
        if (end <= start) return;
        const last = out[out.length - 1];
        if (last && last.active === isActive && last.endBeatIndex === start) {
            out[out.length - 1] = { ...last, endBeatIndex: end };
            return;
        }
        out.push({
            startBeatIndex: start,
            endBeatIndex: end,
            active: isActive,
        });
    };
    let cursor = clip.start;
    for (const i of active) {
        const start = Math.max(i.start, clip.start);
        const end = Math.min(i.end, clip.end);
        if (end <= start) continue;
        push(cursor, start, false);
        push(start, end, true);
        cursor = end;
    }
    push(cursor, clip.end, false);
    return out;
}

/** Groups `items` by `key`, keeping their order. */
function groupBy<T, K>(items: readonly T[], key: (item: T) => K): Map<K, T[]> {
    const out = new Map<K, T[]>();
    for (const item of items) {
        const k = key(item);
        const list = out.get(k);
        if (list) list.push(item);
        else out.set(k, [item]);
    }
    return out;
}

function memberSpans(
    members: ReadonlySet<number>,
    spansOf: (marcherId: number) => readonly SpanInfo[],
    own: ReadonlySet<number>,
    timelineOfTransition: ReadonlyMap<number, number>,
    range: { readonly start: number; readonly end: number },
): { active: Interval[]; winners: Map<number, Interval[]> } {
    const active: Interval[] = [];
    const winners = new Map<number, Interval[]>();
    for (const marcherId of members)
        for (const span of spansOf(marcherId)) {
            if (span.transitionId == null) continue;
            if (own.has(span.transitionId)) {
                active.push({ start: span.start, end: span.end });
                continue;
            }
            const other = timelineOfTransition.get(span.transitionId);
            const start = Math.max(span.start, range.start);
            const end = Math.min(span.end, range.end);
            if (other === undefined || end <= start) continue;
            const list = winners.get(other) ?? [];
            list.push({ start, end });
            winners.set(other, list);
        }
    return { active, winners };
}

function overridingSpans(
    winners: ReadonlyMap<number, readonly Interval[]>,
    activity: readonly TimelineActivitySpan[],
): { timelineId: number; start: number; end: number }[] {
    const inactive = activity.filter((a) => !a.active);
    return [...winners]
        .flatMap(([timelineId, spans]) =>
            union([...spans]).flatMap((w) =>
                inactive.flatMap((a) => {
                    const start = Math.max(w.start, a.startBeatIndex);
                    const end = Math.min(w.end, a.endBeatIndex);
                    return end > start ? [{ timelineId, start, end }] : [];
                }),
            ),
        )
        .sort((a, b) => a.start - b.start || a.timelineId - b.timelineId);
}

export function referenceClipTracks(
    sources: TimelineViewSources,
): TimelineInput[] {
    const { tables } = sources;
    const transitionsByTimeline = groupBy(
        tables.transitions,
        (t) => t.timelineId,
    );
    const rowsByTransition = groupBy(tables.assignments, (r) => r.transition);
    const timelineOfTransition = new Map(
        tables.transitions.map((t) => [t.id, t.timelineId]),
    );
    const spanCache = new Map<number, readonly SpanInfo[]>();
    const spansOf = (marcherId: number) => {
        let spans = spanCache.get(marcherId);
        if (!spans)
            spanCache.set(marcherId, (spans = sources.spansOf(marcherId)));
        return spans;
    };
    return [...tables.timelines]
        .sort((a, b) => a.start - b.start || a.id - b.id)
        .map((timeline) => {
            const transitions = transitionsByTimeline.get(timeline.id) ?? [];
            const ids = new Set(transitions.map((t) => t.id));
            const members = new Set(
                transitions.flatMap((t) =>
                    (rowsByTransition.get(t.id) ?? []).map((r) => r.marcher),
                ),
            );
            const { active, winners } = memberSpans(
                members,
                spansOf,
                ids,
                timelineOfTransition,
                timeline,
            );
            const id = timelineTrackId(timeline.id);
            const clip: Interval = { start: timeline.start, end: timeline.end };
            const activity = activityOver(clip, union(active));
            const overriddenBy = overridingSpans(winners, activity);
            return {
                id,
                linkId: timeline.id,
                targetId: timeline.id,
                targetType: "timeline",
                // A stand-in, worded where it is shown (`describeMoveClips`)
                label: timeline.name ?? `Timeline ${timeline.id}`,
                ...(timeline.name == null ? { unnamed: true } : {}),
                color: timelineColor(timeline.id),
                startBeatIndex: clip.start,
                endBeatIndex: clip.end,
                legs: [
                    {
                        id: `${id}-leg-${clip.start}`,
                        startBeatIndex: clip.start,
                        endBeatIndex: clip.end,
                        texture: "move",
                    },
                ],
                activitySpans: activity,
                ...(overriddenBy.length > 0 ? { overriddenBy } : {}),
            };
        });
}
