/**
 * Gives each set the drawn paths of its move: every kept marker's per-count positions over the
 * move are fitted with {@link fitMove}, and the ones that need more than a straight, even walk
 * keep the fitted path.
 */
import type { DrillGrid, DrillPath, DrillSet, DrillTracks } from "../types";
import { fitMove, type FitRule } from "./fitMove";

export interface FillReport {
    /** How many marker-moves each rule fitted. */
    byRule: Record<FitRule, number>;
    /** The worst gap, in steps, between any fit's playback and a count's position. */
    worstGapSteps: number;
}

/**
 * Sets `set.paths` on every set after the first with counts > 0. Mutates sets.
 *
 * The move into set `i` spans tracks `[sets[i-1].startCount .. sets[i].startCount]`. A count
 * the track has no entry for (a missing frame, or a set clamped past the last frame) counts as
 * absent, and an absent marker gets no path. A set with no fitted path keeps `paths` undefined.
 */
export function fillPaths(
    sets: DrillSet[],
    tracks: DrillTracks,
    grid: DrillGrid,
): FillReport {
    const byRule: Record<FitRule, number> = {
        still: 0,
        straight: 0,
        paced: 0,
        arc: 0,
        corners: 0,
        points: 0,
        absent: 0,
    };
    let worstGapSteps = 0;
    const stepsPerUnit = { x: grid.stepsPerUnitX, y: grid.stepsPerUnitY };
    for (let i = 1; i < sets.length; i++) {
        const set = sets[i]!;
        if (set.counts <= 0) continue;
        const from = sets[i - 1]!.startCount;
        const to = set.startCount;
        const paths: Record<string, DrillPath> = {};
        for (const [id, track] of Object.entries(tracks)) {
            const samples = [];
            for (let c = from; c <= to; c++) samples.push(track[c] ?? null);
            const fit = fitMove(samples, stepsPerUnit);
            byRule[fit.rule]++;
            worstGapSteps = Math.max(worstGapSteps, fit.worstGapSteps);
            if (fit.path) paths[id] = fit.path;
        }
        if (Object.keys(paths).length > 0) set.paths = paths;
    }
    return { byRule, worstGapSteps };
}
