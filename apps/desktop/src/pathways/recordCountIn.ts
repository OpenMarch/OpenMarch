/**
 * Record mode's count-in (owner, 2026-12-02): a number of counts or measures that play before a
 * take, with the music, so the designer hears the phrase lead in. Where the show has no music yet
 * (before its first count) the count-in is clicks alone. A show without measures counts in counts.
 */
import type { CountGrid } from "@/timeline/countGrid";
import { useUiSettingsStore } from "@/stores/UiSettingsStore";

export type CountInUnit = "counts" | "measures";
export type CountIn = { amount: number; unit: CountInUnit };

/** The most a count-in may be, in either unit */
export const COUNT_IN_MAX = 16;
/** Counts a measure stands for where the show has none (a stored measures count-in, read there) */
const COUNTS_PER_MISSING_MEASURE = 4;
/** How far back the walk looks for measure lines before giving up (a measure this long is odd) */
const LONGEST_MEASURE = 64;

/** A stored count-in, checked: 1 measure when unset or unreadable */
export function parseCountIn(value: unknown): CountIn {
    const fallback: CountIn = { amount: 1, unit: "measures" };
    if (value === null || typeof value !== "object") return fallback;
    const v = value as Record<string, unknown>;
    const unit = v.unit === "counts" || v.unit === "measures" ? v.unit : null;
    const amount =
        typeof v.amount === "number" && Number.isFinite(v.amount)
            ? Math.round(v.amount)
            : null;
    if (unit === null || amount === null) return fallback;
    return { amount: Math.min(Math.max(amount, 0), COUNT_IN_MAX), unit };
}

/** The count-in as this show can play it: measures become counts where it has none */
export function countInFor(stored: CountIn, measured: boolean): CountIn {
    if (stored.unit === "counts" || measured) return stored;
    return {
        amount: Math.min(
            stored.amount * COUNTS_PER_MISSING_MEASURE,
            COUNT_IN_MAX,
        ),
        unit: "counts",
    };
}

type MeasureGrid = Pick<CountGrid, "measured" | "isDownbeat">;

/**
 * The beat a count-in before `start` begins on. It can be below 0: those counts come before the
 * show's first count and are clicks only. Measures go back to a measure line: a move starting
 * mid-measure counts in the whole measures before it plus the part of its own.
 */
export function countInStartBeat(
    grid: MeasureGrid,
    start: number,
    countIn: CountIn,
): number {
    const { amount, unit } = countInFor(countIn, grid.measured);
    if (amount <= 0) return start;
    if (unit === "counts") return start - amount;
    const onLine = Number.isInteger(start) && grid.isDownbeat(start);
    const need = amount + (onLine ? 0 : 1);
    let found = 0;
    let beat = Math.ceil(start) - 1;
    const stop = Math.max(0, beat - LONGEST_MEASURE * need);
    for (; beat >= stop; beat--) {
        if (!grid.isDownbeat(beat)) continue;
        found += 1;
        if (found === need) return beat;
    }
    // Before the show's first count: the missing measures as long as its first measure
    if (beat < 0) {
        let first = 1;
        while (first < LONGEST_MEASURE && !grid.isDownbeat(first)) first++;
        const length = first < LONGEST_MEASURE ? first : 4;
        const reached = found > 0 ? lastFound(grid, start, found) : start;
        return reached - (need - found) * length;
    }
    // No measure line within reach: as many counts instead
    return start - amount * COUNTS_PER_MISSING_MEASURE;
}

/** The `found`-th measure line before `start` (it exists) */
function lastFound(grid: MeasureGrid, start: number, found: number): number {
    let n = 0;
    for (let beat = Math.ceil(start) - 1; beat >= 0; beat--) {
        if (grid.isDownbeat(beat) && ++n === found) return beat;
    }
    return 0;
}

/** The stored count-in */
export function useRecordCountIn(): CountIn {
    return parseCountIn(useUiSettingsStore((s) => s.uiSettings.recordCountIn));
}

export const storedCountIn = (): CountIn =>
    parseCountIn(useUiSettingsStore.getState().uiSettings.recordCountIn);

export function setRecordCountIn(countIn: CountIn): void {
    const { uiSettings, setUiSettings } = useUiSettingsStore.getState();
    setUiSettings({ ...uiSettings, recordCountIn: parseCountIn(countIn) });
}
