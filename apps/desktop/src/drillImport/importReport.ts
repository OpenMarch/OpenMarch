/**
 * What a drill import did, and what it couldn't keep exactly, carried across the reload that opens
 * the new show (saving it reloads the window), so the opened show can say so once.
 */
import { DRILL_EQUIPMENT } from "@openmarch/drill-interop";
import { formatAndList } from "@/utilities/formatList";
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
    /**
     * Equipment no cue carries, each once: its generic name (`DRILL_EQUIPMENT`), or the source's
     * `"<category>:<id>"` for an id its asset index doesn't list
     */
    equipment: string[];
    /** How many march style changes no cue carries */
    styleChanges: number;
    /**
     * The pictures props wear that OpenMarch can't put on them, one per picture, even when two
     * pictures' first wearers share a label: the first wearer's label and how many props wear it
     */
    propPictures: {
        label: string;
        props: number;
        /** The kind to name in place of the label, for a wearer with no name of its own */
        kindKey?: string;
    }[];
    /** How many performers wear a picture (a uniform or costume) that isn't brought in */
    performerPictures: number;
    /** The field picture was put on the field whole, so its lines may not sit on the grid's */
    fieldPictureNotFitted: boolean;
    /** The field picture was left out: it has too many pixels to draw */
    fieldPictureTooLarge: boolean;
    /** How many props were given a generated model wearing their picture (information only) */
    modeledProps: number;
    /**
     * How many props came in as a stand-in (a block, a box or a guessed built-in model) because
     * what they really look like isn't known yet
     */
    standInProps: number;
    /**
     * What those props are: each kind's translation key under `drillImport.propKind.`
     * (`drillPropShapes.ts`) and how many props, most first
     */
    standInKinds: { kind: string; props: number }[];
    /** How many props the file turns after the start, whose turn isn't brought in */
    turningProps: number;
    /** How many props came in as plain blocks because their shape's model couldn't be made */
    shapesNotMade: number;
    /** The drill's music couldn't be stored, so the show has none yet */
    musicNotStored: boolean;
    /** The import's exact paths mean versions before 0.2.0 can't open the show (information only) */
    newerVersionNeeded: boolean;
}

const KEY = "openmarch:drillImportReport";

/** Notices about a change no cue carries, rather than about a move */
const CHANGE_KINDS: ReadonlySet<DrillImportNotice["kind"]> = new Set([
    "animation",
    "equipment",
    // About the import, not something that came in inexactly
    "propsModeled",
    "newerVersionNeeded",
]);

/** Kinds of stand-in props named one by one before the rest are counted together */
export const STAND_IN_KINDS_LISTED = 3;

/** The translation key of each piece of equipment no cue carries, by its generic name */
export const EQUIPMENT_NAME_KEYS: Readonly<Record<string, string>> = {
    "air blade": "drillImport.equipmentName.spinningBlade",
    baton: "drillImport.equipmentName.baton",
    "drum major baton": "drillImport.equipmentName.drumMajorBaton",
    "small sphere": "drillImport.equipmentName.smallSphere",
    "small prism": "drillImport.equipmentName.smallPrism",
    "small box": "drillImport.equipmentName.smallBox",
};

/** The pieces of equipment no cue carries: every one {@link EQUIPMENT_NAME_KEYS} must name */
export const EQUIPMENT_WITHOUT_CUE = [
    ...new Set(DRILL_EQUIPMENT.filter((e) => !e.carry).map((e) => e.name)),
];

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
    // The stand-in props are one thing about the show, however many kinds they are
    const firstStandIn = notices.findIndex((n) => n.kind === "propsStandIn");
    const moveNotices = notices.filter(
        (n, i) =>
            !CHANGE_KINDS.has(n.kind) &&
            (n.kind !== "propsStandIn" || i === firstStandIn),
    );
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
            .map((n) => ({
                label: n.label,
                props: n.amount,
                ...(n.kindKey ? { kindKey: n.kindKey } : {}),
            })),
        performerPictures: sumOf(notices, "performerPictures"),
        fieldPictureNotFitted: notices.some(
            (n) => n.kind === "fieldPictureNotFitted",
        ),
        fieldPictureTooLarge: notices.some(
            (n) => n.kind === "fieldPictureTooLarge",
        ),
        modeledProps: sumOf(notices, "propsModeled"),
        standInProps: sumOf(notices, "propsStandIn"),
        standInKinds: standInKindsOf(notices),
        turningProps: sumOf(notices, "propTurnNotApplied"),
        shapesNotMade: sumOf(notices, "shapeNotMade"),
        musicNotStored: notices.some((n) => n.kind === "musicNotStored"),
        newerVersionNeeded: notices.some(
            (n) => n.kind === "newerVersionNeeded",
        ),
    };
}

/** The stand-in props' kinds and how many of each, most first, the first seen first on a tie */
function standInKindsOf(
    notices: readonly DrillImportNotice[],
): DrillImportReport["standInKinds"] {
    const props = new Map<string, number>();
    for (const n of notices)
        if (n.kind === "propsStandIn")
            props.set(n.label, (props.get(n.label) ?? 0) + n.amount);
    return [...props]
        .map(([kind, amount]) => ({ kind, props: amount }))
        .sort((a, b) => b.props - a.props);
}

type Translate = (key: string, params: Record<string, unknown>) => string;

/** A piece of equipment no cue carries, by its name, or by its number when the index lacks it */
function equipmentName(label: string, t: Translate): string {
    const key = EQUIPMENT_NAME_KEYS[label];
    if (key) return t(key, {});
    const id = /^\d+:(\d+)$/.exec(label)?.[1] ?? label;
    return t("drillImport.equipmentName.unknown", { id });
}

/** The stand-in props' kinds as a list: the first few with their counts, then how many more */
function standInKindList(
    report: DrillImportReport,
    t: Translate,
    join: (items: readonly string[]) => string,
): string {
    const kinds = report.standInKinds;
    const listed =
        kinds.length > STAND_IN_KINDS_LISTED + 1
            ? STAND_IN_KINDS_LISTED
            : kinds.length;
    const items = kinds
        .slice(0, listed)
        .map((k) => t(`drillImport.propKind.${k.kind}`, { count: k.props }));
    const more = kinds.slice(listed).reduce((sum, k) => sum + k.props, 0);
    if (more > 0) items.push(t("drillImport.propKindsMore", { count: more }));
    return join(items);
}

/**
 * Sentences for what a report says beyond moves, for the toasts that show it. `join` makes a
 * list in the app's language.
 */
export function reportExtras(
    report: DrillImportReport,
    t: Translate,
    join: (items: readonly string[]) => string = formatAndList,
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
            t("drillImport.skippedEquipmentNames", {
                names: join(report.equipment.map((e) => equipmentName(e, t))),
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
                names: report.propPictures
                    .map((p) =>
                        p.kindKey
                            ? t(`drillImport.propKind.${p.kindKey}`, {
                                  count: 1,
                              })
                            : p.label,
                    )
                    .join(", "),
            }),
        );
    if (report.performerPictures > 0)
        out.push(
            t("drillImport.performerPictures", {
                count: report.performerPictures,
            }),
        );
    if (report.fieldPictureNotFitted)
        out.push(t("drillImport.fieldPictureNotFitted", {}));
    if (report.fieldPictureTooLarge)
        out.push(t("drillImport.fieldPictureTooLarge", {}));
    if (report.modeledProps > 0)
        out.push(t("drillImport.propsModeled", { count: report.modeledProps }));
    if (report.standInProps > 0 && report.standInKinds.length > 0)
        out.push(
            t("drillImport.propsStandIn", {
                count: report.standInProps,
                kinds: standInKindList(report, t, join),
            }),
        );
    if (report.shapesNotMade > 0)
        out.push(
            t("drillImport.shapeNotMade", { count: report.shapesNotMade }),
        );
    if (report.turningProps > 0)
        out.push(
            t("drillImport.propTurnNotApplied", { count: report.turningProps }),
        );
    if (report.musicNotStored) out.push(t("drillImport.musicNotStored", {}));
    if (report.newerVersionNeeded)
        out.push(t("drillImport.newerVersionNeeded", {}));
    return out;
}

/** Whether something came in approximately or was left out, rather than everything as drawn */
export const somethingNotExact = (report: DrillImportReport): boolean =>
    report.notices > 0 ||
    report.animations.length > 0 ||
    report.equipment.length > 0;

/** Pages named one by one before the rest are left as "…" */
const PAGES_LISTED = 12;

/** What the window a new show opens in says about the drill it came from, as sentences */
export function newShowReportLines(
    report: DrillImportReport,
    t: Translate,
): string[] {
    const { notices: count, pages } = report;
    const lead =
        count === 0
            ? t("app.drillImportedClean", {})
            : // Every notice is about the whole show: no page to name
              pages.length === 0
              ? t("app.drillImportedShow", { count })
              : t("app.drillImported", {
                    count,
                    pages:
                        pages.slice(0, PAGES_LISTED).join(", ") +
                        (pages.length > PAGES_LISTED ? ", …" : ""),
                });
    return [lead, ...reportExtras(report, t)];
}

/** Keeps the report for the window the new show opens in, which says at least that it worked. */
export function rememberDrillImportReport(
    notices: readonly DrillImportNotice[],
): void {
    try {
        sessionStorage.setItem(KEY, JSON.stringify(reportOf(notices)));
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
                    typeof p?.props === "number" &&
                    ["string", "undefined"].includes(typeof p?.kindKey),
            );
        const kinds = (v: unknown): v is DrillImportReport["standInKinds"] =>
            Array.isArray(v) &&
            v.every(
                (k) =>
                    typeof k?.kind === "string" && typeof k?.props === "number",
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
            performerPictures: count(report.performerPictures),
            fieldPictureNotFitted: report.fieldPictureNotFitted === true,
            fieldPictureTooLarge: report.fieldPictureTooLarge === true,
            modeledProps: count(report.modeledProps),
            standInProps: count(report.standInProps),
            standInKinds: kinds(report.standInKinds) ? report.standInKinds : [],
            turningProps: count(report.turningProps),
            shapesNotMade: count(report.shapesNotMade),
            musicNotStored: report.musicNotStored === true,
            newerVersionNeeded: report.newerVersionNeeded === true,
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
