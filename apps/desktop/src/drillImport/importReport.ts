/**
 * What a drill import couldn't keep exactly, carried across the reload that opens the new show
 * (saving it reloads the window), so the opened show can say so once.
 */
import type { DrillImportNotice } from "./planDrillImport";

export interface DrillImportReport {
    /**
     * How many marchers' moves came in close to, but not exactly as, the original, and how many
     * things about the whole show (a prop's size, a picture) it couldn't bring in
     */
    notices: number;
    /** The pages to check, in show order, each once; none when every notice is about the show */
    pages: string[];
    /** Animations OpenMarch has no cue for yet, by the source's name, each once */
    animations: string[];
    /** The source's numbers for equipment it doesn't know, each once */
    equipment: string[];
    /** How many march style changes no cue carries */
    styleChanges: number;
    /**
     * The pictures props wear that OpenMarch can't put on them, one per picture, even when two
     * pictures' first wearers share a label: the first wearer's label and how many props wear it
     */
    propPictures: { label: string; props: number }[];
    /** The field picture was put on the field whole, so its lines may not sit on the grid's */
    fieldPictureNotFitted: boolean;
    /** The drill's music couldn't be stored, so the show has none yet */
    musicNotStored: boolean;
}

const KEY = "openmarch:drillImportReport";

/** Notices about a change no cue carries, rather than about a move */
const CHANGE_KINDS: ReadonlySet<DrillImportNotice["kind"]> = new Set([
    "animation",
    "equipment",
]);

/** The sum of the `amount` of every notice of one kind */
function sumOf(
    notices: readonly DrillImportNotice[],
    kind: DrillImportNotice["kind"],
): number {
    return notices
        .filter((n) => n.kind === kind)
        .reduce((sum, n) => sum + n.amount, 0);
}

export function reportOf(
    notices: readonly DrillImportNotice[],
): DrillImportReport {
    const moveNotices = notices.filter((n) => !CHANGE_KINDS.has(n.kind));
    // A marcher counts once per page; a notice about the whole show (page "") counts on its own
    const moves = new Set(
        moveNotices
            .filter((n) => n.label !== "")
            .map((n, i) =>
                n.page === "" ? `\u0000${i}` : `${n.page}\u0000${n.label}`,
            ),
    );
    const labels = (kind: DrillImportNotice["kind"]) => [
        ...new Set(notices.filter((n) => n.kind === kind).map((n) => n.label)),
    ];
    return {
        notices: moves.size,
        // A notice about the whole show (page "") names no page
        pages: [...new Set(moveNotices.map((n) => n.page))].filter(
            (p) => p !== "",
        ),
        animations: labels("animation"),
        equipment: labels("equipment"),
        styleChanges: sumOf(notices, "styleNotApplied"),
        propPictures: notices
            .filter((n) => n.kind === "pictureNotApplied")
            .map((n) => ({ label: n.label, props: n.amount })),
        fieldPictureNotFitted: notices.some(
            (n) => n.kind === "fieldPictureNotFitted",
        ),
        musicNotStored: notices.some((n) => n.kind === "musicNotStored"),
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
    if (report.styleChanges > 0)
        out.push(
            t("drillImport.styleNotApplied", { count: report.styleChanges }),
        );
    if (report.propPictures.length > 0)
        out.push(
            t("drillImport.pictureNotApplied", {
                count: report.propPictures.length,
                props: report.propPictures.reduce((sum, p) => sum + p.props, 0),
                names: report.propPictures.map((p) => p.label).join(", "),
            }),
        );
    if (report.fieldPictureNotFitted)
        out.push(t("drillImport.fieldPictureNotFitted", {}));
    if (report.musicNotStored) out.push(t("drillImport.musicNotStored", {}));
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
        const pictures = (v: unknown): v is DrillImportReport["propPictures"] =>
            Array.isArray(v) &&
            v.every(
                (p) =>
                    typeof p?.label === "string" &&
                    typeof p?.props === "number",
            );
        // A count or flag a report stored before it was added reads as 0 or false
        const count = (v: unknown) => (typeof v === "number" ? v : 0);
        const valid =
            typeof report.notices === "number" && strings(report.pages);
        if (!valid) return null;
        return {
            notices: report.notices!,
            pages: report.pages!,
            animations: strings(report.animations) ? report.animations : [],
            equipment: strings(report.equipment) ? report.equipment : [],
            styleChanges: count(report.styleChanges),
            propPictures: pictures(report.propPictures)
                ? report.propPictures
                : [],
            fieldPictureNotFitted: report.fieldPictureNotFitted === true,
            musicNotStored: report.musicNotStored === true,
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
