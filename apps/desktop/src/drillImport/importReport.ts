/**
 * What a drill import couldn't keep exactly, carried across the reload that opens the new show
 * (saving it reloads the window), so the opened show can say so once.
 */
import type { DrillImportNotice } from "./planDrillImport";

export interface DrillImportReport {
    /** How many marchers' moves came in close to, but not exactly as, the original */
    notices: number;
    /** The pages to check, in show order, each once */
    pages: string[];
    /** Animations OpenMarch has no cue for yet, by the source's name, each once */
    animations: string[];
    /** The source's numbers for equipment it doesn't know, each once */
    equipment: string[];
}

const KEY = "openmarch:drillImportReport";

/** Notices about a change no cue carries, rather than about a move */
const CHANGE_KINDS: ReadonlySet<DrillImportNotice["kind"]> = new Set([
    "animation",
    "equipment",
]);

export function reportOf(
    notices: readonly DrillImportNotice[],
): DrillImportReport {
    const moveNotices = notices.filter((n) => !CHANGE_KINDS.has(n.kind));
    const moves = new Set(
        moveNotices
            .filter((n) => n.label !== "")
            .map((n) => `${n.page}\u0000${n.label}`),
    );
    const labels = (kind: DrillImportNotice["kind"]) => [
        ...new Set(notices.filter((n) => n.kind === kind).map((n) => n.label)),
    ];
    return {
        notices: moves.size,
        pages: [...new Set(moveNotices.map((n) => n.page))],
        animations: labels("animation"),
        equipment: labels("equipment"),
    };
}

/** Sentences for what a report says beyond moves, for the toasts that show it. */
export function reportExtras(
    report: DrillImportReport,
    t: (key: string, params: Record<string, unknown>) => string,
): string[] {
    const out: string[] = [];
    if (report.animations.length > 0)
        out.push(
            t("drillImport.skippedAnimations", {
                count: report.animations.length,
                names: report.animations.join(", "),
            }),
        );
    if (report.equipment.length > 0)
        out.push(
            t("drillImport.skippedEquipment", {
                count: report.equipment.length,
                ids: report.equipment.join(", "),
            }),
        );
    return out;
}

/** Keeps the report for the window the new show opens in; none when nothing was lost. */
export function rememberDrillImportReport(
    notices: readonly DrillImportNotice[],
): void {
    try {
        if (notices.length === 0) sessionStorage.removeItem(KEY);
        else sessionStorage.setItem(KEY, JSON.stringify(reportOf(notices)));
    } catch {
        // No storage (private window): the report is lost, nothing else
    }
}

/** The report, once: reading it clears it. */
export function takeDrillImportReport(): DrillImportReport | null {
    try {
        const stored = sessionStorage.getItem(KEY);
        sessionStorage.removeItem(KEY);
        if (!stored) return null;
        const report = JSON.parse(stored) as Partial<DrillImportReport>;
        const strings = (v: unknown): v is string[] =>
            Array.isArray(v) && v.every((p) => typeof p === "string");
        const valid =
            typeof report.notices === "number" && strings(report.pages);
        if (!valid) return null;
        return {
            notices: report.notices!,
            pages: report.pages!,
            animations: strings(report.animations) ? report.animations : [],
            equipment: strings(report.equipment) ? report.equipment : [],
        };
    } catch {
        return null;
    }
}

/**
 * The report for a window as it loads, once. Only a window that loads with the show open says
 * it: the new-show wizard opens its show in the window it runs in, which saving then reloads,
 * so that window leaves the report for the reloaded one.
 */
export function takeDrillImportReportOnLoad(
    showOpenAtLoad: boolean,
): DrillImportReport | null {
    return showOpenAtLoad ? takeDrillImportReport() : null;
}
