/**
 * The viewer's render quality choice. It describes this computer's graphics,
 * not the show, so it lives in the window's local storage (ADR 0010 D-5),
 * never in the show file.
 *
 * - `auto`: start on the rung Automatic learned on this computer, or on
 *   Medium, and step along the ladder while drawing (`qualityLadder.ts`,
 *   `useQualityLadder.ts`).
 * - `low`, `medium` or `high`: fixed; the ladder is off.
 *
 * Software WebGL always draws at Low (`sceneStore.ts`).
 */
import { LADDER, clampRung, rungOfTier } from "./qualityLadder";
import type { View3dTier } from "./qualityTiers";

export type QualityMode = "auto" | View3dTier;

export const QUALITY_MODES: readonly QualityMode[] = [
    "auto",
    "low",
    "medium",
    "high",
];

export const QUALITY_STORAGE_KEY = "view3d.quality";
/** The rung Automatic settled on here (`qualityLadder.ts`). */
export const LEARNED_RUNG_STORAGE_KEY = "view3d.quality.learned";

export function parseQualityMode(value: unknown): QualityMode {
    return QUALITY_MODES.includes(value as QualityMode)
        ? (value as QualityMode)
        : "auto";
}

/** The saved choice, or `auto` when there is none or storage is unavailable. */
export function loadQualityMode(storage?: Storage): QualityMode {
    try {
        return parseQualityMode(
            (storage ?? window.localStorage).getItem(QUALITY_STORAGE_KEY),
        );
    } catch {
        return "auto";
    }
}

export function saveQualityMode(mode: QualityMode, storage?: Storage) {
    try {
        (storage ?? window.localStorage).setItem(QUALITY_STORAGE_KEY, mode);
    } catch {
        // Private or blocked storage: the choice lasts for this session only.
    }
}

/** What the learned rung is saved as: versioned, so its meaning can change. */
interface LearnedRecord {
    v: 1;
    rung: number;
    tier: View3dTier;
}

/**
 * The saved rung, or null for anything that isn't a version 1 record whose
 * rung and tier agree with today's ladder.
 */
export function parseLearnedRung(value: unknown): number | null {
    if (typeof value !== "string") return null;
    let record: unknown;
    try {
        record = JSON.parse(value);
    } catch {
        return null;
    }
    if (typeof record !== "object" || record === null) return null;
    const { v, rung, tier } = record as Partial<LearnedRecord>;
    if (v !== 1 || typeof rung !== "number" || !Number.isInteger(rung))
        return null;
    if (rung < 0 || rung >= LADDER.length) return null;
    return LADDER[rung].tier === tier ? rung : null;
}

export function loadLearnedRung(storage?: Storage): number | null {
    try {
        return parseLearnedRung(
            (storage ?? window.localStorage).getItem(LEARNED_RUNG_STORAGE_KEY),
        );
    } catch {
        return null;
    }
}

export function saveLearnedRung(rung: number, storage?: Storage) {
    const r = clampRung(rung);
    const record: LearnedRecord = { v: 1, rung: r, tier: LADDER[r].tier };
    try {
        (storage ?? window.localStorage).setItem(
            LEARNED_RUNG_STORAGE_KEY,
            JSON.stringify(record),
        );
    } catch {
        // Blocked storage: Automatic starts on Medium again next time.
    }
}

export interface QualityStart {
    /** The tier drawn now. */
    tier: View3dTier;
    /** The ladder's render scale. */
    renderScale: number;
    /** The ladder's rung in `auto`, else null. */
    rung: number | null;
}

/**
 * Where a mode starts: software WebGL on Low; a fixed mode on its tier;
 * Automatic on the learned rung, or Medium.
 */
export function startQuality(
    mode: QualityMode,
    {
        softwareGl,
        learnedRung,
    }: { softwareGl: boolean; learnedRung: number | null },
): QualityStart {
    if (mode === "auto") {
        const rung = softwareGl
            ? Math.max(rungOfTier("low"), learnedRung ?? 0)
            : (learnedRung ?? rungOfTier("medium"));
        return {
            tier: LADDER[rung].tier,
            renderScale: LADDER[rung].scale,
            rung,
        };
    }
    return { tier: softwareGl ? "low" : mode, renderScale: 1, rung: null };
}
