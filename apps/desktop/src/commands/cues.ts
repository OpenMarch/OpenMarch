import { z } from "zod";
import {
    equipmentCatalog,
    VISIBLE_OFF,
    VISIBLE_ON,
    type CueValue,
} from "@openmarch/core";
import tolgee from "@/global/singletons/Tolgee";
import { queryClient } from "@/global/queryClient";
import { schema } from "@/global/database/db";
import { idSchema } from "@/agents/agentIds";
import { showRevision } from "@/agents/showRevision";
import { transactionWithHistory } from "@/db-functions/history";
import {
    createCuesInTransaction,
    deleteCuesInTransaction,
    getCues,
    updateCuesInTransaction,
    type DatabaseCue,
    type ModifiedCueArgs,
} from "@/db-functions/cues";
import { getItems } from "@/db-functions/items";
import { getShowAssets } from "@/db-functions/showAssets";
import type { DbConnection, DbTransaction } from "@/db-functions/types";
import { cueKeys } from "@/hooks/queries/useCues";
import { describePerformers, type LabelWords } from "@/cues/cueLabel";
import { transitionForTurn } from "@/cues/cueEdges";
import {
    editedPerformers,
    emptyPlan,
    equipmentSetIsEmpty,
    equipmentValueOfChoice,
    planAddToCue,
    planCueChange,
    planEquipmentSet,
    withEquipmentSet,
    type CueChange,
    type EquipmentSet,
} from "@/cues/equipment";
import { itemKeyOf } from "@/cues/equipmentItems";
import { facingValueOf, planFacingSet, type FacingChoice } from "@/cues/facing";
import { planVisibleSet } from "@/cues/visible";
import { flagCueValues, showFlags } from "@/showAssets/flags";
import { SHOW_ASSET_REF_PREFIX } from "@/showAssets/ref";
import { endlessBeatOfId } from "@/timeline/endlessTimeline";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags, type PageFlag } from "@/timeline/timelinePlayhead";
import type Page from "@/global/classes/Page";
import { atSchema, momentOfIndex, resolveAt, type CueMoment } from "./cueAt";
import {
    positionChange,
    positionEditRefusal,
    positionLengthRefusal,
} from "./positionCueEdit";
import { refuse, succeed } from "./runCommand";
import type { CommandRefusal, CommandResult } from "./result";
import type { CommandContext, CommandDefinition } from "./types";

/**
 * Cue commands for agents (fork #1600 plan, step "Cues"; ADR 0015): **set_equipment**,
 * **set_facing** and **set_visible** place a cue for some performers at a moment, **edit_cue**
 * changes one cue and **delete_cues** removes some. Each is one undo step.
 *
 * They plan with the same pure rules the person's cue commands use (`cues/equipment.ts`,
 * `facing.ts`, `visible.ts`): setting a value replaces what those performers had on that count,
 * joining the cue there that sets the same thing; moving a cue onto a count where its performers
 * already have one makes it win there. So an agent's cue and the person's land the same way.
 *
 * The show is read inside the write's own transaction, so the plan can't go stale, and an agent's
 * write also checks the show's revision from when its call arrived (`revisionAtStart`): a change
 * between the call and the write refuses it with `stale_revision`.
 */

// ---------------------------------------------------------------------------------------------
// Parameters shared by the tools

const idList = (kind: "m" | "cu", description: string) =>
    z
        .array(idSchema(kind))
        .min(1)
        .max(1000)
        .refine((ids) => new Set(ids).size === ids.length, {
            message: "each id once",
        })
        .describe(description);

const performersParam = (who: string) =>
    idList("m", `The ${who}, by id like m_41.`);

/** The catalog's item keys ("rifle", "trumpet"), in family order */
export const EQUIPMENT_KEYS = equipmentCatalog().flatMap((value) => {
    const key = itemKeyOf(value.id);
    return key === null ? [] : [key];
});

const equipmentParam = z
    .union([
        z.enum(["usual", "none", ...EQUIPMENT_KEYS] as [string, ...string[]]),
        z
            .string()
            .regex(/^library:/)
            .max(300),
    ])
    .describe(
        "What they hold: a catalog item (rifle, sabre, flag, trumpet…), `usual` for their section's own instrument, `none` for nothing, or one of the show's flags by its `equipment` value from list_cues (`library:…`).",
    );

export const FACING_NAMES = [
    "front",
    "back",
    "side1",
    "side2",
    "travel",
    "turn_left",
    "turn_right",
] as const;

const facingParam = z
    .union([z.enum(FACING_NAMES), z.number().min(-3600).max(3600)])
    .describe(
        "Where they face: `front`, `back`, `side1` or `side2` (each turns the nearest way from where they face), `travel` (the way their own path goes, turning with it until their next facing cue), `turn_left` or `turn_right` (45° from where they face), or an exact angle in degrees (0 front, 90 side 2, 180 back, 270 or -90 side 1; not wrapped, so 360 is a full spin).",
    );

const turnCountsParam = z
    .number()
    .int()
    .min(0)
    .max(64)
    .describe(
        "How many counts before `at` the turn takes, at an even speed, so they face the new way on `at`. 0 for a snap on that count.",
    );

/** A facing as the planner takes it */
function facingChoiceOf(facing: z.infer<typeof facingParam>): FacingChoice {
    if (typeof facing === "number") return { kind: "angle", degrees: facing };
    if (facing === "turn_left") return { kind: "turnLeft" };
    if (facing === "turn_right") return { kind: "turnRight" };
    return { kind: facing };
}

// ---------------------------------------------------------------------------------------------
// The show as the cue commands read it

interface CueShow {
    readonly cues: readonly DatabaseCue[];
    readonly beats: readonly { id: number; duration: number; index: number }[];
    readonly flags: readonly PageFlag<Page>[];
    /** Every marchers row, items included, for labels and checks */
    readonly marchers: readonly {
        id: number;
        type: string;
        section: string;
        drill_prefix: string;
        drill_order: number;
    }[];
    /** Marchers rows that are props: they take Facing and Visible cues */
    readonly propIds: ReadonlySet<number>;
    /** The show's flags' Equipment values */
    readonly flagValues: ReadonlySet<string>;
    /** The same flags as the values they add to the cue library, for a compile */
    readonly values: readonly CueValue[];
}

async function readCueShow(db: DbConnection | DbTransaction): Promise<CueShow> {
    const { beats, pages } = await readShowTiming(db);
    const marchers = await db
        .select({
            id: schema.marchers.id,
            type: schema.marchers.type,
            section: schema.marchers.section,
            drill_prefix: schema.marchers.drill_prefix,
            drill_order: schema.marchers.drill_order,
        })
        .from(schema.marchers)
        .all();
    const items = await getItems({ db });
    const flags = showFlags(await getShowAssets({ db }));
    return {
        cues: await getCues({ db }),
        beats,
        flags: pageFlags(pages),
        marchers,
        propIds: new Set(
            items.filter((i) => i.kind === "prop").map((i) => i.marcher_id),
        ),
        flagValues: new Set(flags.map((f) => f.value)),
        values: flagCueValues(flags),
    };
}

const words: LabelWords = {
    performers: (n) => tolgee.t("cues.label.performers", { count: n }),
};

/** A cue's label for these performers, as the person's cue commands name them */
const labelIn = (show: CueShow) => (ids: readonly number[]) =>
    describePerformers({
        ids,
        marchers: show.marchers.filter((m) => m.type !== "item"),
        words,
    });

/**
 * The compile's count of each timed beat, for the Facing slot `planAddToCue` reads. A cue moved
 * past the stored counts sits on an endless beat (`endlessIdOf`) until the write stores it: its
 * count is the counts after the last stored one, as `playheadCueCount` reads it.
 */
function countOfIn(show: CueShow): (beatId: number) => number | undefined {
    const timed = show.beats.filter((b) => b.duration > 0);
    const counts = new Map(timed.map((b, c) => [b.id, c]));
    return (beatId) => {
        const stored = counts.get(beatId);
        if (stored !== undefined) return stored;
        const index = endlessBeatOfId(beatId);
        return index === null
            ? undefined
            : timed.length + (index - show.beats.length);
    };
}

/** Who a cue type reaches: Equipment performers only, Facing and Visible props too */
type Reach = "performers" | "performersAndProps";

const reachOf = (type: string): Reach =>
    type === "facing" || type === "visible"
        ? "performersAndProps"
        : "performers";

/** The refusal for `ids` at `param` that aren't in the show or that this cue type can't reach */
function whoRefusal(
    show: CueShow,
    ids: readonly number[],
    reach: Reach,
    param: string,
): CommandRefusal | undefined {
    const known = new Map(show.marchers.map((m) => [m.id, m]));
    const missing = ids.filter((id) => !known.has(id));
    if (missing.length > 0)
        return refuse(
            "not_found",
            tolgee.t("commands.refusals.notFound", { param }),
            { param, ids: missing },
        );
    const unreachable = ids.filter((id) => {
        const marcher = known.get(id)!;
        if (marcher.type !== "item") return false;
        return reach === "performers" || !show.propIds.has(id);
    });
    if (unreachable.length > 0)
        return refuse(
            "edit_refused",
            tolgee.t(
                reach === "performers"
                    ? "commands.cues.performersOnly"
                    : "commands.cues.noEquipmentItems",
            ),
            { param, ids: unreachable },
        );
    return undefined;
}

/** Where a cue sits now, as agents read it; undefined for a beat the show doesn't have */
function momentOfCue(
    show: CueShow,
    cue: Pick<DatabaseCue, "beatId">,
): CueMoment | undefined {
    const index =
        show.beats.find((b) => b.id === cue.beatId)?.index ??
        endlessBeatOfId(cue.beatId);
    return index === undefined || index === null
        ? undefined
        : momentOfIndex(index, show.flags);
}

// ---------------------------------------------------------------------------------------------
// One cue edit as one undo step

interface CuePlan {
    readonly plan: EquipmentSet;
    readonly moment?: CueMoment;
}

type Planner = (show: CueShow) => CuePlan | { refusal: CommandRefusal };

/** Thrown inside the write to roll it back with a refusal */
class Refused extends Error {
    constructor(readonly refusal: CommandRefusal) {
        super("Cue edit refused");
        this.name = "Refused";
    }
}

/** Thrown inside the write when the plan changes nothing, so no empty step is kept */
class NothingToChange extends Error {
    constructor(readonly planned: CuePlan) {
        super("Cue edit changes nothing");
        this.name = "NothingToChange";
    }
}

class ChangedSinceCall extends Error {
    constructor() {
        super("The show changed between the call and its write");
        this.name = "ChangedSinceCall";
    }
}

const targetOf = (moment: CueMoment | undefined) =>
    moment
        ? {
              page: moment.pageId,
              beat: moment.beat,
              ...(moment.count === null ? {} : { count: moment.count }),
          }
        : undefined;

/** The ids a plan touches, for `changed` */
function changedOf(plan: EquipmentSet, created: readonly number[]) {
    const cues = [
        ...new Set([...plan.modifiedCues.map((m) => m.id), ...created]),
    ].sort((a, b) => a - b);
    const removed = [...plan.deletedCueIds].sort((a, b) => a - b);
    return {
        cues,
        ...(removed.length > 0 ? { removed_cues: removed } : {}),
    };
}

interface CueEditSummary {
    readonly done: string;
    readonly dryRun: string;
}

async function runCueEdit(
    planner: Planner,
    summary: CueEditSummary,
    ctx: CommandContext,
): Promise<CommandResult> {
    if (ctx.dryRun) {
        const planned = planner(await readCueShow(ctx.db));
        if ("refusal" in planned) return planned.refusal;
        return succeed(
            equipmentSetIsEmpty(planned.plan)
                ? tolgee.t("commands.results.unchanged")
                : summary.dryRun,
            {
                target: targetOf(planned.moment),
                changed: changedOf(planned.plan, []),
                dryRun: true,
            },
        );
    }
    let written: { planned: CuePlan; created: number[] } | undefined;
    try {
        await transactionWithHistory(ctx.db, "editCues", async (tx) => {
            if (
                ctx.surface === "agent" &&
                ctx.revisionAtStart !== undefined &&
                showRevision() !== ctx.revisionAtStart
            )
                throw new ChangedSinceCall();
            const planned = planner(await readCueShow(tx));
            if ("refusal" in planned) throw new Refused(planned.refusal);
            if (equipmentSetIsEmpty(planned.plan))
                throw new NothingToChange(planned);
            const { plan } = planned;
            await deleteCuesInTransaction({
                tx,
                cueIds: new Set(plan.deletedCueIds),
            });
            if (plan.modifiedCues.length > 0)
                await updateCuesInTransaction({
                    tx,
                    modifiedCues: plan.modifiedCues,
                });
            const created =
                plan.newCues.length > 0
                    ? await createCuesInTransaction({
                          tx,
                          newCues: plan.newCues,
                      })
                    : [];
            written = { planned, created: created.map((c) => c.id) };
        });
    } catch (error) {
        // Past the commit, the write stands: the runner says so
        if (ctx.committed()) throw error;
        if (error instanceof Refused) return error.refusal;
        if (error instanceof ChangedSinceCall)
            return refuse(
                "stale_revision",
                tolgee.t("commands.cues.changedSinceCall"),
            );
        if (error instanceof NothingToChange)
            return succeed(tolgee.t("commands.results.unchanged"), {
                target: targetOf(error.planned.moment),
                changed: { cues: [] },
            });
        throw error;
    }
    // The lanes, the field and the next read see the change (ADR 0022 §4.6)
    await queryClient.invalidateQueries({ queryKey: cueKeys.all() });
    const done = written!;
    return succeed(summary.done, {
        target: targetOf(done.planned.moment),
        changed: changedOf(done.planned.plan, done.created),
    });
}

/** The page of `at`, for the step's page in the history list */
const pageOfAt = (at: z.infer<typeof atSchema> | undefined) =>
    at && "page" in at ? at.page : null;

// ---------------------------------------------------------------------------------------------
// set_equipment

const setEquipmentParams = z
    .object({
        performers: performersParam("performers"),
        equipment: equipmentParam,
        at: atSchema,
        length: z
            .number()
            .int()
            .min(1)
            .max(999)
            .optional()
            .describe(
                "For a momentary cue: how many counts they hold it, then they go back to what they held before. Left out, it lasts until their next Equipment cue.",
            ),
    })
    .strict();

export type SetEquipmentParams = z.infer<typeof setEquipmentParams>;

export const setEquipmentCommand: CommandDefinition<SetEquipmentParams> = {
    id: "setEquipment",
    params: setEquipmentParams,
    writes: true,
    forAgents: {
        name: "set_equipment",
        titleKey: "commands.setEquipment.title",
        descriptionKey: "commands.setEquipment.description",
        destructive: true,
        idempotent: true,
    },
    stepPage: ({ at }) => pageOfAt(at),
    run: async ({ performers, equipment, at, length }, ctx) => {
        const count = performers.length;
        return runCueEdit(
            (show) => {
                const who = whoRefusal(
                    show,
                    performers,
                    "performers",
                    "performers",
                );
                if (who) return { refusal: who };
                if (
                    equipment.startsWith(SHOW_ASSET_REF_PREFIX) &&
                    !show.flagValues.has(equipment)
                )
                    return {
                        refusal: refuse(
                            "not_found",
                            tolgee.t("commands.cues.unknownFlag"),
                            { param: "equipment" },
                        ),
                    };
                const resolved = resolveAt(at, show.flags, show.beats);
                if ("refusal" in resolved) return resolved;
                const label = labelIn(show);
                return {
                    plan: planEquipmentSet({
                        cues: show.cues,
                        choice: equipment,
                        marcherIds: performers,
                        beatId: resolved.beatId,
                        labelFor: label,
                        length: length ?? null,
                    }),
                    moment: resolved.moment,
                };
            },
            {
                done: tolgee.t("commands.setEquipment.summary", { count }),
                dryRun: tolgee.t("commands.setEquipment.summaryDryRun", {
                    count,
                }),
            },
            ctx,
        );
    },
};

// ---------------------------------------------------------------------------------------------
// set_facing

const setFacingParams = z
    .object({
        performers: performersParam("marchers and props (a prop turns)"),
        facing: facingParam,
        at: atSchema,
        turn_counts: turnCountsParam.optional(),
    })
    .strict();

export type SetFacingParams = z.infer<typeof setFacingParams>;

export const setFacingCommand: CommandDefinition<SetFacingParams> = {
    id: "setFacing",
    params: setFacingParams,
    writes: true,
    forAgents: {
        name: "set_facing",
        titleKey: "commands.setFacing.title",
        descriptionKey: "commands.setFacing.description",
        destructive: true,
        idempotent: true,
    },
    stepPage: ({ at }) => pageOfAt(at),
    run: async ({ performers, facing, at, turn_counts }, ctx) => {
        const count = performers.length;
        return runCueEdit(
            (show) => {
                const who = whoRefusal(
                    show,
                    performers,
                    "performersAndProps",
                    "performers",
                );
                if (who) return { refusal: who };
                const resolved = resolveAt(at, show.flags, show.beats);
                if ("refusal" in resolved) return resolved;
                const label = labelIn(show);
                return {
                    plan: planFacingSet({
                        cues: show.cues,
                        choice: facingChoiceOf(facing),
                        marcherIds: performers,
                        beatId: resolved.beatId,
                        labelFor: label,
                        transition: transitionForTurn(turn_counts ?? 0),
                    }),
                    moment: resolved.moment,
                };
            },
            {
                done: tolgee.t("commands.setFacing.summary", { count }),
                dryRun: tolgee.t("commands.setFacing.summaryDryRun", {
                    count,
                }),
            },
            ctx,
        );
    },
};

// ---------------------------------------------------------------------------------------------
// set_visible

const setVisibleParams = z
    .object({
        performers: performersParam("marchers and props"),
        visible: z
            .boolean()
            .describe(
                "true puts them on the field, false takes them off it (not drawn in 2D or 3D, and not clickable) until their next Visible cue.",
            ),
        at: atSchema,
    })
    .strict();

export type SetVisibleParams = z.infer<typeof setVisibleParams>;

export const setVisibleCommand: CommandDefinition<SetVisibleParams> = {
    id: "setVisible",
    params: setVisibleParams,
    writes: true,
    forAgents: {
        name: "set_visible",
        titleKey: "commands.setVisible.title",
        descriptionKey: "commands.setVisible.description",
        destructive: true,
        idempotent: true,
    },
    stepPage: ({ at }) => pageOfAt(at),
    run: async ({ performers, visible, at }, ctx) => {
        const count = performers.length;
        return runCueEdit(
            (show) => {
                const who = whoRefusal(
                    show,
                    performers,
                    "performersAndProps",
                    "performers",
                );
                if (who) return { refusal: who };
                const resolved = resolveAt(at, show.flags, show.beats);
                if ("refusal" in resolved) return resolved;
                const label = labelIn(show);
                return {
                    plan: planVisibleSet({
                        cues: show.cues,
                        on: visible,
                        marcherIds: performers,
                        beatId: resolved.beatId,
                        labelFor: label,
                    }),
                    moment: resolved.moment,
                };
            },
            {
                done: tolgee.t(
                    visible
                        ? "commands.setVisible.summaryShown"
                        : "commands.setVisible.summaryHidden",
                    { count },
                ),
                dryRun: tolgee.t(
                    visible
                        ? "commands.setVisible.summaryShownDryRun"
                        : "commands.setVisible.summaryHiddenDryRun",
                    { count },
                ),
            },
            ctx,
        );
    },
};

// ---------------------------------------------------------------------------------------------
// edit_cue

const EDIT_FIELDS = [
    "at",
    "length",
    "turn_counts",
    "equipment",
    "facing",
    "visible",
    "add_performers",
    "remove_performers",
] as const;

const editCueParams = z
    .object({
        cue: idSchema("cu", "The cue's id like cu_12, from list_cues."),
        at: atSchema
            .optional()
            .describe(
                "Move the cue to this moment: a page and the count in it, or a beat. Its performers' cues of the same type on that count give way to it.",
            ),
        length: z
            .number()
            .int()
            .min(1)
            .max(999)
            .nullable()
            .optional()
            .describe(
                "Equipment and other non-Facing, non-Visible cues: a number of counts makes it momentary for that long; null makes it lasting. Facing and Visible cues are always lasting. A Position cue's toss or flourish always has a length: a toss is caught this many counts after it. null keeps its spin going until the performer's next position cue.",
            ),
        turn_counts: turnCountsParam
            .optional()
            .describe(
                "Facing cues only: how many counts before the cue the turn takes; 0 for a snap.",
            ),
        equipment: equipmentParam
            .optional()
            .describe(
                "Equipment cues only: what they hold instead (same values as set_equipment).",
            ),
        facing: facingParam
            .optional()
            .describe(
                "Facing cues only: where they face instead (same values as set_facing).",
            ),
        visible: z
            .boolean()
            .optional()
            .describe(
                "Visible cues only: true puts them on the field, false takes them off it.",
            ),
        add_performers: idList(
            "m",
            "Marchers (and, for Facing and Visible, props) to add to the cue, by id like m_41. They leave their own cue that this one replaces. A Position cue takes only marchers holding what it needs there (a rifle for rifle.toss).",
        ).optional(),
        remove_performers: idList(
            "m",
            "Marchers or props to take out of the cue, by id like m_41. To remove everyone, use delete_cues.",
        ).optional(),
    })
    .strict()
    .refine((p) => EDIT_FIELDS.some((field) => p[field] !== undefined), {
        message: "at least one change",
    });

export type EditCueParams = z.infer<typeof editCueParams>;

/** A refusal for a field that doesn't fit the cue's type */
const wrongField = (param: string, expected: string) =>
    refuse(
        "invalid_params",
        tolgee.t("commands.editCue.wrongField", { param }),
        { param, expected },
    );

/**
 * What `cues` became, as a plan from `before`: the cues gone are deleted, and each that changed
 * is written with what changed
 */
function planFromDiff(
    before: readonly DatabaseCue[],
    after: readonly DatabaseCue[],
): EquipmentSet {
    const plan = emptyPlan();
    const now = new Map(after.map((c) => [c.id, c]));
    for (const cue of before) {
        const next = now.get(cue.id);
        if (!next) {
            plan.deletedCueIds.push(cue.id);
            continue;
        }
        const fields: ModifiedCueArgs = {
            id: cue.id,
            ...(next.beatId !== cue.beatId && { beatId: next.beatId }),
            ...(next.length !== cue.length && { length: next.length }),
            ...(next.transition !== cue.transition && {
                transition: next.transition,
            }),
            ...(next.value !== cue.value && { value: next.value }),
            ...(JSON.stringify(next.settings) !==
                JSON.stringify(cue.settings) && { settings: next.settings }),
            ...(next.marcherIds.join() !== cue.marcherIds.join() && {
                marcherIds: next.marcherIds,
            }),
            ...(next.label !== cue.label && { label: next.label }),
        };
        if (Object.keys(fields).length > 1) plan.modifiedCues.push(fields);
    }
    return plan;
}

/** Why `params` don't fit cue `cue`'s type, or a flag the show lacks; undefined when they fit */
function editFieldsRefusal(
    show: CueShow,
    cue: DatabaseCue,
    params: EditCueParams,
): CommandRefusal | undefined {
    const lastingOnly = cue.type === "facing" || cue.type === "visible";
    if (params.length !== undefined && lastingOnly)
        return wrongField(
            "length",
            "nothing: Facing and Visible cues are always lasting",
        );
    if (params.turn_counts !== undefined && cue.type !== "facing")
        return wrongField("turn_counts", "only on a Facing cue");
    if (params.equipment !== undefined && cue.type !== "equipment")
        return wrongField("equipment", "only on an Equipment cue");
    if (params.facing !== undefined && cue.type !== "facing")
        return wrongField("facing", "only on a Facing cue");
    if (params.visible !== undefined && cue.type !== "visible")
        return wrongField("visible", "only on a Visible cue");
    if (
        params.equipment?.startsWith(SHOW_ASSET_REF_PREFIX) &&
        !show.flagValues.has(params.equipment)
    )
        return refuse("not_found", tolgee.t("commands.cues.unknownFlag"), {
            param: "equipment",
        });
    return positionLengthRefusal(cue, params.length);
}

/** Why `edit_cue`'s added or removed performers can't be, or undefined */
function editWhoRefusal(
    show: CueShow,
    cue: DatabaseCue,
    add: readonly number[],
    remove: readonly number[],
): CommandRefusal | undefined {
    const both = add.filter((id) => remove.includes(id));
    if (both.length > 0)
        return refuse(
            "invalid_params",
            tolgee.t("commands.editCue.addAndRemove"),
            {
                param: "remove_performers",
                expected: "ids not also in add_performers",
                ids: both,
            },
        );
    const reach = reachOf(cue.type);
    const addWho =
        add.length > 0
            ? whoRefusal(show, add, reach, "add_performers")
            : undefined;
    if (addWho) return addWho;
    const removeWho =
        remove.length > 0
            ? whoRefusal(
                  show,
                  remove,
                  "performersAndProps",
                  "remove_performers",
              )
            : undefined;
    return removeWho;
}

/** What `edit_cue` changes about the cue itself: where, how long, its turn and what it sets */
function cueChangeOf(
    params: EditCueParams,
    beatId: number | undefined,
): CueChange {
    const set = (() => {
        if (params.equipment !== undefined)
            return { value: equipmentValueOfChoice(params.equipment) };
        if (params.facing !== undefined)
            return facingValueOf(facingChoiceOf(params.facing));
        if (params.visible !== undefined)
            return { value: params.visible ? VISIBLE_ON : VISIBLE_OFF };
        return {};
    })();
    return {
        ...(beatId !== undefined ? { beatId } : {}),
        ...(params.length !== undefined ? { length: params.length } : {}),
        ...(params.turn_counts !== undefined
            ? { transition: transitionForTurn(params.turn_counts) }
            : {}),
        ...set,
    };
}

/**
 * `edit_cue`'s plan: the ones removed leave, then the cue moves or changes, then the ones added
 * join it where it now is
 */
function planCueEdit(
    show: CueShow,
    params: EditCueParams,
): CuePlan | { refusal: CommandRefusal } {
    const cue = show.cues.find((c) => c.id === params.cue);
    if (!cue)
        return {
            refusal: refuse(
                "not_found",
                tolgee.t("commands.refusals.notFound", { param: "cue" }),
                { param: "cue", ids: [params.cue] },
            ),
        };
    const fieldsRefusal = editFieldsRefusal(show, cue, params);
    if (fieldsRefusal) return { refusal: fieldsRefusal };
    const add = params.add_performers ?? [];
    const remove = params.remove_performers ?? [];
    const whoRefused = editWhoRefusal(show, cue, add, remove);
    if (whoRefused) return { refusal: whoRefused };

    let resolvedAt;
    if (params.at) {
        resolvedAt = resolveAt(params.at, show.flags, show.beats);
        if ("refusal" in resolvedAt) return resolvedAt;
    }

    const relabel = labelIn(show);
    let now: DatabaseCue[] = [...show.cues];
    // Who leaves first, so the ones taken out don't win where the cue lands
    if (remove.length > 0) {
        const rest = editedPerformers(cue, remove, "remove");
        // Refused only when nobody would be left: the ones added stay
        if (rest !== null && rest.length === 0 && add.length === 0)
            return {
                refusal: refuse(
                    "invalid_params",
                    tolgee.t("commands.editCue.removesEveryone"),
                    {
                        param: "remove_performers",
                        expected:
                            "at least one performer left in the cue; delete_cues deletes it",
                    },
                ),
            };
        if (rest !== null)
            now = withEquipmentSet(now, {
                deletedCueIds: [],
                modifiedCues: [
                    { id: cue.id, marcherIds: rest, label: relabel(rest) },
                ],
            });
    }
    // Then where, how long and what it sets: the cue's performers win where it lands
    const change = positionChange(
        show,
        now,
        now.find((c) => c.id === cue.id)!,
        cueChangeOf(params, resolvedAt?.beatId),
    );
    if (Object.keys(change).length > 0)
        now = withEquipmentSet(
            now,
            planCueChange({
                cues: now,
                cueId: cue.id,
                change,
                relabelFor: relabel,
            }),
        );
    // Last, the ones added leave their own cue that the cue as it now is replaces: on its new
    // count, of its new kind
    if (add.length > 0)
        now = withEquipmentSet(
            now,
            planAddToCue({
                cues: now,
                cueId: cue.id,
                marcherIds: add,
                countOf: countOfIn(show),
                relabelFor: relabel,
            }),
        );
    const refusal =
        cue.type === "position"
            ? positionEditRefusal(show, {
                  before: show.cues,
                  after: now,
                  cueId: cue.id,
                  length: params.length,
                  added: add,
              })
            : undefined;
    if (refusal) return { refusal };
    return {
        plan: planFromDiff(show.cues, now),
        // Where the cue is: where it moved, or its own moment
        moment: resolvedAt?.moment ?? momentOfCue(show, cue),
    };
}

export const editCueCommand: CommandDefinition<EditCueParams> = {
    id: "editCue",
    params: editCueParams,
    writes: true,
    forAgents: {
        name: "edit_cue",
        titleKey: "commands.editCue.title",
        descriptionKey: "commands.editCue.description",
        destructive: true,
        idempotent: false,
    },
    stepPage: ({ at }) => pageOfAt(at),
    run: async (params, ctx) =>
        runCueEdit(
            (show) => planCueEdit(show, params),
            {
                done: tolgee.t("commands.editCue.summary"),
                dryRun: tolgee.t("commands.editCue.summaryDryRun"),
            },
            ctx,
        ),
};

// ---------------------------------------------------------------------------------------------
// delete_cues

const deleteCuesParams = z
    .object({
        cues: idList(
            "cu",
            "The cues to delete, by id like cu_12, from list_cues.",
        ),
    })
    .strict();

export type DeleteCuesParams = z.infer<typeof deleteCuesParams>;

export const deleteCuesCommand: CommandDefinition<DeleteCuesParams> = {
    id: "deleteCues",
    params: deleteCuesParams,
    writes: true,
    forAgents: {
        name: "delete_cues",
        titleKey: "commands.deleteCues.title",
        descriptionKey: "commands.deleteCues.description",
        destructive: true,
        idempotent: false,
    },
    run: async ({ cues }, ctx) => {
        const count = cues.length;
        return runCueEdit(
            (show) => {
                const known = new Set(show.cues.map((c) => c.id));
                const missing = cues.filter((id) => !known.has(id));
                if (missing.length > 0)
                    return {
                        refusal: refuse(
                            "not_found",
                            tolgee.t("commands.refusals.notFound", {
                                param: "cues",
                            }),
                            { param: "cues", ids: missing },
                        ),
                    };
                return {
                    plan: { ...emptyPlan(), deletedCueIds: [...cues] },
                };
            },
            {
                done: tolgee.t("commands.deleteCues.summary", { count }),
                dryRun: tolgee.t("commands.deleteCues.summaryDryRun", {
                    count,
                }),
            },
            ctx,
        );
    },
};

/** The cue commands, in the order agents see them */
export const CUE_COMMANDS = [
    setEquipmentCommand,
    setFacingCommand,
    setVisibleCommand,
    editCueCommand,
    deleteCuesCommand,
] as const;
