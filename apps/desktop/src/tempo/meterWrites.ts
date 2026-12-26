/**
 * Tempo mode: writing a time signature plan (`planMeter`): the measures, the time
 * signatures written on them and the count lengths, as one edit (one undo step).
 */
import { db, schema } from "@/global/database/db";
import { transactionWithHistory } from "@/db-functions/history";
import type { DbTransaction } from "@/db-functions/types";
import { ensureCountsInTransaction } from "@/db-functions/endlessCounts";
import { updateBeatsInTransaction } from "@/db-functions/beat";
import {
    createMeasuresInTransaction,
    deleteMeasuresInTransaction,
    updateMeasuresInTransaction,
} from "@/db-functions/measures";
import { beatIdsInTransaction, carriedFacts } from "./tempoWrites";
import type { MeterPlan, NewMeasure } from "./meterPlan";
import type { Meter } from "./meters";

export { meterScope, planMeter, type MeterPlan } from "./meterPlan";

/** A time signature as stored on a measure ("7/8" and "2+2+3"), or none */
export const storedMeter = (m: Meter | null) => ({
    meter: m ? `${m.top}/${m.bottom}` : null,
    grouping: m ? m.grouping.join("+") : null,
});

/** A measure that is only now added has nothing of its own */
const NOTHING_WRITTEN = {
    id: -1,
    meter: null,
    grouping: null,
    number_override: null,
    rehearsal_mark: null,
    notes: null,
};

/** Write a time signature plan as one edit */
export async function writeMeter({
    plan,
    before,
    storeThrough,
}: {
    plan: MeterPlan;
    before: readonly number[];
    /**
     * A plan made past the stored counts (over the endless ones too) stores the counts up to here
     * first, so its counts and measures are all there to write
     */
    storeThrough?: number;
}): Promise<void> {
    await transactionWithHistory(db, "tempoMeter", (tx) =>
        writeMeterInTransaction(tx, { plan, before, storeThrough }),
    );
}

/** `writeMeter` inside a transaction the caller holds (the Set time signature command) */
export async function writeMeterInTransaction(
    tx: DbTransaction,
    {
        plan,
        before,
        storeThrough,
    }: {
        plan: MeterPlan;
        before: readonly number[];
        storeThrough?: number;
    },
): Promise<void> {
    if (storeThrough !== undefined)
        await ensureCountsInTransaction({ tx, through: storeThrough });
    await writeMeasuresInTransaction(tx, plan);
    const ids = await beatIdsInTransaction(tx);
    const after = plan.result.durations;
    const changed: { id: number; duration: number }[] = [];
    for (let b = 1; b < after.length && b < ids.length; b++)
        if (Math.abs((before[b] ?? NaN) - after[b]!) > 1e-9)
            changed.push({ id: ids[b]!, duration: after[b]! });
    if (changed.length)
        await updateBeatsInTransaction({ tx, modifiedBeats: changed });
}

type MeasureRow = typeof schema.measures.$inferSelect;

/**
 * The deleted measures (`gone`), in order, by the new measure holding their first count. A bar
 * "just this measure" pushes past the stored counts is left out of the plan, so the measure at its
 * old count is an earlier bar of music: its mark and notes go there, but not its number.
 */
function groupByHolder(
    gone: readonly MeasureRow[],
    { measures, shift, from }: MeterPlan,
    ordinalOf: ReadonlyMap<number, number>,
): Map<NewMeasure, MeasureRow[]> {
    const holderOf = (o: number) =>
        [...measures].reverse().find((m) => m.start <= o) ?? measures[0]!;
    const planned = new Set(measures.map((m) => m.from));
    const goneInto = new Map<NewMeasure, MeasureRow[]>();
    const inOrder = gone
        .flatMap((r) => {
            const o = ordinalOf.get(r.start_beat);
            return o === undefined ? [] : [{ r, o }];
        })
        .sort((a, b) => a.o - b.o);
    for (const { r, o } of inOrder) {
        const pushed = shift > 0 && o > from && !planned.has(o);
        const h = holderOf(o);
        goneInto.set(h, [
            ...(goneInto.get(h) ?? []),
            pushed ? { ...r, number_override: null } : r,
        ]);
    }
    return goneInto;
}

/**
 * Make the stored measures the plan's. A measure with `from` is the stored one that started
 * there, moved and given its time signature (it keeps its rehearsal mark and number); stored
 * measures no longer there are deleted, their numbers, rehearsal marks and notes going to the
 * measure that holds their first count now (by `carriedFacts`' rules).
 */
async function writeMeasuresInTransaction(
    tx: DbTransaction,
    plan: MeterPlan,
): Promise<void> {
    const { measures } = plan;
    const last = Math.max(...measures.map((m) => m.start));
    await ensureCountsInTransaction({ tx, through: last + 1 });
    const ids = await beatIdsInTransaction(tx);
    const ordinalOf = new Map(ids.map((id, i) => [id, i]));
    const rows = await tx.select().from(schema.measures);
    const byStart = new Map<number, (typeof rows)[number]>();
    for (const r of rows) {
        const o = ordinalOf.get(r.start_beat);
        if (o !== undefined && !byStart.has(o)) byStart.set(o, r);
    }
    // the stored measure a planned one was; none when it was only drawn (a show with no measures
    // stored, or the endless measures past them), so it's added
    const storedOf = (m: NewMeasure) =>
        m.from === null ? undefined : byStart.get(m.from);
    const kept = new Set(
        measures.flatMap((m) =>
            m.from !== null && storedOf(m) ? [m.from] : [],
        ),
    );
    const gone = rows.filter((r) => {
        const o = ordinalOf.get(r.start_beat);
        return o === undefined || !kept.has(o) || byStart.get(o) !== r;
    });
    const goneInto = groupByHolder(gone, plan, ordinalOf);
    /** What `m` takes from them; its time signature is the plan's, not theirs */
    const carriedInto = (m: NewMeasure) => {
        const { meter, grouping, ...facts } = carriedFacts(
            storedOf(m) ?? NOTHING_WRITTEN,
            goneInto.get(m) ?? [],
        );
        return facts;
    };
    if (gone.length)
        await deleteMeasuresInTransaction({
            tx,
            itemIds: new Set(gone.map((r) => r.id)),
        });
    const updates = measures.flatMap((m) => {
        const r = storedOf(m);
        if (!r) return [];
        const stored = storedMeter(m.meter);
        const change = {
            ...(r.start_beat !== ids[m.start]
                ? { start_beat: ids[m.start]! }
                : {}),
            ...(r.meter !== stored.meter || r.grouping !== stored.grouping
                ? stored
                : {}),
            ...carriedInto(m),
        };
        return Object.keys(change).length ? [{ id: r.id, ...change }] : [];
    });
    if (updates.length)
        await updateMeasuresInTransaction({ tx, modifiedItems: updates });
    const added = measures.filter((m) => !storedOf(m));
    if (added.length)
        await createMeasuresInTransaction({
            tx,
            newItems: added.map((m) => ({
                start_beat: ids[m.start]!,
                rehearsal_mark: null,
                notes: null,
                ...carriedInto(m),
                ...storedMeter(m.meter),
            })),
        });
}
