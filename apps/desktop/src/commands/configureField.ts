import { z } from "zod";
import type { Checkpoint, FieldProperties } from "@openmarch/core";
import tolgee from "@/global/singletons/Tolgee";
import { queryClient } from "@/global/queryClient";
import { schema } from "@/global/database/db";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { getFieldPropertiesInTransaction } from "@/db-functions/fieldEdits";
import {
    FIELD_TEMPLATE_IDS,
    runFieldEdit,
    runFieldEdits,
    type CheckpointRef,
    type FieldAxis,
    type FieldEditRequest,
    type FieldEditResult,
    type FieldSettingsPatch,
    type FieldTemplateId,
} from "@/field/edits";
import { fieldEditIssueMessage } from "@/field/edits/messages";
import {
    MAX_CHECKPOINT_NAME_LENGTH,
    mirrorTwin,
} from "@/field/edits/fieldModel";
import { fieldEditMode } from "@/field/editMode/fieldEditModeStore";
import { fieldPropertiesKeys } from "@/hooks/queries/useFieldProperties";
import { marcherAppearancesKeys } from "@/hooks/queries";
import { eq } from "drizzle-orm";
import { refuse, succeed } from "./runCommand";
import { NothingChanged, writeStep } from "./writeStep";
import type { CommandRefusal, CommandResult } from "./result";
import type { CommandDefinition } from "./types";

const translate = (key: string, params?: Record<string, unknown>) =>
    tolgee.t(key, params as never);

/* ----------------------------------------------------------------------------------------------
 * Parameters. Lines are named by where they are, in the steps agents read positions in
 * (`get_page_positions`): x from the center toward side 2, y from the front sideline toward the
 * back. The field edits count y the other way (behind the front is negative); `toEditSteps`
 * turns one into the other.
 * -------------------------------------------------------------------------------------------- */

const STEPS = z.number().min(-1000).max(1000);

const axis = z
    .enum(["x", "y"])
    .describe(
        "x: lines across the field (yard lines), placed side to side. y: lines along it (sidelines, hashes), placed front to back.",
    );

const lineRef = z
    .object({
        axis,
        steps: STEPS.describe(
            "Where the line is: x in steps from the center toward side 2 (negative toward side 1); y in steps from the front sideline toward the back. get_show_summary lists the lines.",
        ),
    })
    .strict();

const lineRefs = z.array(lineRef).min(1).max(200);

/** Text that isn't blank, as the Field panel's name fields take it (trimmed, never empty) */
const text = (max: number) => z.string().max(max).regex(/\S/, "not blank");

const names = {
    name: text(MAX_CHECKPOINT_NAME_LENGTH)
        .optional()
        .describe('The line\'s name, like "45 yard line" or "front hash".'),
    short_name: text(20)
        .optional()
        .describe('Its short name in coordinates, like "45" or "FH".'),
    field_label: z
        .string()
        .max(10)
        .nullable()
        .optional()
        .describe(
            'The number painted on the field at it, like "45"; null or "" for none.',
        ),
    visible: z.boolean().optional().describe("Whether the line is drawn."),
    use_as_reference: z
        .boolean()
        .optional()
        .describe("Whether coordinates are written against it."),
};

const mirror = z
    .boolean()
    .optional()
    .describe(
        "x lines only: do the same to each line's twin on the other side of the center, side names swapped.",
    );

const lineEdit = z.discriminatedUnion("op", [
    z
        .object({
            op: z.literal("add"),
            axis,
            steps: STEPS.optional().describe(
                "Where it goes, as `lines[].steps` reads. Left out: halfway into the largest gap.",
            ),
            ...names,
            mirror,
        })
        .strict(),
    z
        .object({
            op: z.literal("add_series"),
            axis,
            every: z
                .number()
                .positive()
                .max(1000)
                .describe("Steps between the lines."),
            from: STEPS.describe("The first line's place."),
            to: STEPS.describe("The last place, included."),
            use_as_reference: z
                .boolean()
                .optional()
                .describe("Default false: coordinates keep their main lines."),
            visible: z.boolean().optional(),
            mirror,
        })
        .strict(),
    z.object({ op: z.literal("remove"), lines: lineRefs, mirror }).strict(),
    z
        .object({
            op: z.literal("move"),
            lines: lineRefs,
            by: STEPS.optional().describe(
                "Steps to move by, toward side 2 (x) or toward the back (y). Give by or to.",
            ),
            to: STEPS.optional().describe(
                "The place to move one line to (with mirror, its twin follows).",
            ),
            mirror,
        })
        .strict(),
    z
        .object({ op: z.literal("update"), lines: lineRefs, ...names, mirror })
        .strict(),
]);

type LineEdit = z.infer<typeof lineEdit>;

const settings = z
    .object({
        name: text(100).optional().describe("The field's name."),
        step_size_inches: z
            .number()
            .positive()
            .max(1000)
            .optional()
            .describe("One step, in inches: 22.5 is 8 to 5."),
        step_size_warning_inches: z
            .number()
            .min(0)
            .max(1000)
            .optional()
            .describe(
                "Steps longer than this are flagged as too big; 0 turns the warning off.",
            ),
        measurement_system: z.enum(["imperial", "metric"]).optional(),
        half_line_x_interval: z
            .number()
            .min(0)
            .max(1000)
            .optional()
            .describe(
                "Steps between the half lines across the field; 0 for none.",
            ),
        half_line_y_interval: z
            .number()
            .min(0)
            .max(1000)
            .optional()
            .describe(
                "Steps between the half lines along the field; 0 for none.",
            ),
        use_hashes: z
            .boolean()
            .optional()
            .describe("Whether the y lines are drawn as hash marks."),
        labels: z
            .object({
                top: z.boolean().optional(),
                bottom: z.boolean().optional(),
                left: z.boolean().optional(),
                right: z.boolean().optional(),
            })
            .strict()
            .optional()
            .describe("Which edges show the line names."),
        side_names: z
            .object({
                side_1: text(40).optional(),
                side_2: text(40).optional(),
                side_1_short: text(10).optional(),
                side_2_short: text(10).optional(),
            })
            .strict()
            .optional()
            .describe('What the sides are called, like "Side 1" and "S1".'),
        show_field_image: z
            .boolean()
            .optional()
            .describe("Whether the field's background image is drawn."),
        image_fit: z
            .enum(["fill", "fit"])
            .optional()
            .describe("How the background image covers the field."),
        image_opacity: z
            .number()
            .min(0)
            .max(1)
            .optional()
            .describe("The background image's opacity, 0 to 1."),
    })
    .strict()
    .describe("The field's settings, as the Field panel sets them.");

const params = z
    .object({
        template: z
            .enum(FIELD_TEMPLATE_IDS as [FieldTemplateId, ...FieldTemplateId[]])
            .optional()
            .describe(
                "The field template to base the field on, e.g. COLLEGE_FOOTBALL_FIELD_NO_END_ZONES. Applied first.",
            ),
        keep: z
            .enum(["none", "look", "lines"])
            .optional()
            .describe(
                'With template, what to keep from the current field: "look" (default) takes the template\'s lines and size with the current colors, labels and image settings; "none" takes everything from the template; "lines" keeps the current lines and size with the template\'s look.',
            ),
        settings: settings.optional(),
        lines: z
            .array(lineEdit)
            .min(1)
            .max(50)
            .optional()
            .describe(
                "Line edits, in order, applied after the template and settings; each sees the field the one before left. The outermost lines are the field's size.",
            ),
    })
    .strict();

export type ConfigureFieldParams = z.infer<typeof params>;

/** A field edit's issue code as a snake_case command code ("asymmetric-x" → "asymmetric_x") */
const snake = (code: string) => code.replace(/-/g, "_");

/** Agents' steps on `axis` as the field edits count them, and back (y runs the other way) */
const toEditSteps = (axis: FieldAxis, steps: number) =>
    axis === "y" ? -steps : steps;

/** The settings patch `settings` makes */
function settingsPatch(
    s: NonNullable<ConfigureFieldParams["settings"]>,
): FieldSettingsPatch {
    const sides = s.side_names;
    const patch: Record<string, unknown> = {
        name: s.name,
        stepSizeInches: s.step_size_inches,
        stepSizeWarningThresholdInches: s.step_size_warning_inches,
        measurementSystem: s.measurement_system,
        halfLineXInterval: s.half_line_x_interval,
        halfLineYInterval: s.half_line_y_interval,
        useHashes: s.use_hashes,
        topLabelsVisible: s.labels?.top,
        bottomLabelsVisible: s.labels?.bottom,
        leftLabelsVisible: s.labels?.left,
        rightLabelsVisible: s.labels?.right,
        showFieldImage: s.show_field_image,
        imageFillOrFit: s.image_fit,
        backgroundImageOpacity: s.image_opacity,
        sideDescriptions: sides
            ? Object.fromEntries(
                  Object.entries({
                      verboseLeft: sides.side_1,
                      verboseRight: sides.side_2,
                      terseLeft: sides.side_1_short,
                      terseRight: sides.side_2_short,
                  }).filter(([, v]) => v !== undefined),
              )
            : undefined,
    };
    return Object.fromEntries(
        Object.entries(patch).filter(([, v]) => v !== undefined),
    ) as FieldSettingsPatch;
}

const invalid = (param: string, expected: string): CommandRefusal =>
    refuse(
        "invalid_params",
        tolgee.t("commands.refusals.invalidParams", { param }),
        { param, expected },
    );

/** A place in steps as get_show_summary gives it (three decimals) */
const shownSteps = (steps: number) => Math.round(steps * 1000) / 1000 || 0;

/**
 * The line on `fp` a reference names, by where it is: the nearest within half a hundredth of a
 * step, so a place read from get_show_summary (rounded) finds it, and of lines stacked on one
 * place (older files) the nearest
 */
function lineAt(
    fp: FieldProperties,
    ref: z.infer<typeof lineRef>,
): Checkpoint | undefined {
    const lines = ref.axis === "x" ? fp.xCheckpoints : fp.yCheckpoints;
    const steps = toEditSteps(ref.axis, ref.steps);
    const off = (c: Checkpoint) => Math.abs(c.stepsFromCenterFront - steps);
    return lines
        .filter((c) => off(c) < 0.005)
        .sort((a, b) => off(a) - off(b) || a.id - b.id)[0];
}

/** The places of the lines on `axis`, for a refusal's `expected`, as get_show_summary gives them */
const placesOn = (fp: FieldProperties, axis: FieldAxis) =>
    [
        ...new Set(
            (axis === "x" ? fp.xCheckpoints : fp.yCheckpoints).map((c) =>
                shownSteps(toEditSteps(axis, c.stepsFromCenterFront)),
            ),
        ),
    ]
        .sort((a, b) => a - b)
        .join(", ");

/** A line edit as a field edit on `fp`, or the refusal naming the part at fault */
// eslint-disable-next-line max-lines-per-function -- one case per line edit, read top to bottom
function fieldEditOf(
    fp: FieldProperties,
    edit: LineEdit,
    param: string,
): FieldEditRequest | { refusal: CommandRefusal } {
    const refs = (
        lines: z.infer<typeof lineRefs>,
    ): { ids: CheckpointRef[] } | { refusal: CommandRefusal } => {
        const ids: CheckpointRef[] = [];
        for (const [i, ref] of lines.entries()) {
            const line = lineAt(fp, ref);
            if (!line)
                return {
                    refusal: invalid(
                        `${param}.lines.${i}.steps`,
                        `the place of a ${ref.axis} line: ${placesOn(fp, ref.axis)}`,
                    ),
                };
            ids.push({ axis: ref.axis, id: line.id });
        }
        return { ids };
    };
    const patchOf = (e: {
        name?: string;
        short_name?: string;
        field_label?: string | null;
        visible?: boolean;
        use_as_reference?: boolean;
    }) =>
        Object.fromEntries(
            Object.entries({
                name: e.name,
                shortName: e.short_name,
                fieldLabel: e.field_label,
                visible: e.visible,
                useAsReference: e.use_as_reference,
            }).filter(([, v]) => v !== undefined),
        );
    switch (edit.op) {
        case "add":
            return {
                edit: "addCheckpoint",
                args: {
                    axis: edit.axis,
                    ...(edit.steps === undefined
                        ? {}
                        : { steps: toEditSteps(edit.axis, edit.steps) }),
                    ...patchOf(edit),
                    ...(edit.field_label === null ? { fieldLabel: "" } : {}),
                    ...(edit.mirror === undefined
                        ? {}
                        : { mirror: edit.mirror }),
                },
            } as FieldEditRequest;
        case "add_series":
            return {
                edit: "addCheckpointSeries",
                args: {
                    axis: edit.axis,
                    every: edit.every,
                    from: toEditSteps(edit.axis, edit.from),
                    to: toEditSteps(edit.axis, edit.to),
                    ...(edit.mirror === undefined
                        ? {}
                        : { mirror: edit.mirror }),
                    ...(edit.use_as_reference === undefined
                        ? {}
                        : { useAsReference: edit.use_as_reference }),
                    ...(edit.visible === undefined
                        ? {}
                        : { visible: edit.visible }),
                },
            };
        case "remove": {
            const found = refs(edit.lines);
            if ("refusal" in found) return found;
            return {
                edit: "removeCheckpoints",
                args: {
                    ids: found.ids,
                    ...(edit.mirror === undefined
                        ? {}
                        : { mirror: edit.mirror }),
                },
            };
        }
        case "move": {
            if ((edit.by === undefined) === (edit.to === undefined))
                return {
                    refusal: invalid(`${param}.by`, "by or to, not both"),
                };
            // A move goes one way: toward side 2 (x) or toward the back (y), never both at once
            const ax = edit.lines[0]!.axis;
            const other = edit.lines.findIndex((line) => line.axis !== ax);
            if (other >= 0)
                return {
                    refusal: invalid(
                        `${param}.lines.${other}.axis`,
                        `"${ax}", as lines.0 is: a move takes lines on one axis; move the others in another edit`,
                    ),
                };
            const found = refs(edit.lines);
            if ("refusal" in found) return found;
            // `to` puts one line in one place: with mirror, its twin may come along
            if (edit.to !== undefined && found.ids.length > 1) {
                const [a, b] = found.ids.map((r) =>
                    fp.xCheckpoints.find((c) => c.id === r.id),
                );
                const twins =
                    edit.mirror === true &&
                    found.ids.length === 2 &&
                    !!a &&
                    !!b &&
                    mirrorTwin(fp.xCheckpoints, a)?.id === b.id;
                if (!twins)
                    return {
                        refusal: invalid(
                            `${param}.to`,
                            "to with one line (and its twin with mirror); use by to move several",
                        ),
                    };
            }
            return {
                edit: "moveCheckpoints",
                args: {
                    ids: found.ids,
                    ...(edit.by === undefined
                        ? {}
                        : { by: toEditSteps(ax, edit.by) }),
                    ...(edit.to === undefined
                        ? {}
                        : { to: toEditSteps(ax, edit.to) }),
                    ...(edit.mirror === undefined
                        ? {}
                        : { mirror: edit.mirror }),
                },
            };
        }
        case "update": {
            const found = refs(edit.lines);
            if ("refusal" in found) return found;
            const patch = patchOf(edit);
            if (Object.keys(patch).length === 0)
                return {
                    refusal: invalid(
                        param,
                        "at least one of name, short_name, field_label, visible or use_as_reference",
                    ),
                };
            return {
                edit: "updateCheckpoints",
                args: {
                    ids: found.ids,
                    patch,
                    ...(edit.mirror === undefined
                        ? {}
                        : { mirror: edit.mirror }),
                },
            };
        }
    }
}

/**
 * The field edits `p` makes on `fp`: the template, the settings, then each line edit, its lines
 * found where the edit before left them. A line edit that names no line, or one the edits refuse
 * partway, comes back as the refusal.
 */
function editsOf(
    p: ConfigureFieldParams,
    fp: FieldProperties,
):
    | {
          edits: FieldEditRequest[];
          /** The parameter whose edit the field edits refused, when one was */
          refusedAt?: string;
      }
    | { refusal: CommandRefusal } {
    const edits: FieldEditRequest[] = [];
    if (p.template !== undefined)
        edits.push({
            edit: "applyTemplate",
            args:
                p.keep === undefined
                    ? { template: p.template }
                    : { template: p.template, keep: p.keep },
        });
    let refusedAt: string | undefined;
    if (p.settings !== undefined) {
        edits.push({
            edit: "setFieldSettings",
            args: { patch: settingsPatch(p.settings) },
        });
        if (!runFieldEdits(fp, edits).diff.ok) refusedAt = "settings";
    }
    let current = runFieldEdits(fp, edits).next;
    for (const [i, line] of (p.lines ?? []).entries()) {
        if (refusedAt !== undefined) break;
        const edit = fieldEditOf(current, line, `lines.${i}`);
        if ("refusal" in edit) return edit;
        edits.push(edit);
        const step = runFieldEdit(current, edit);
        // A refused step: the whole run reports it
        if (!step.diff.ok) refusedAt = `lines.${i}`;
        current = step.next;
    }
    return refusedAt === undefined ? { edits } : { edits, refusedAt };
}

/** An empty `settings` (or part of it) asks for nothing: the parameter at fault, if one is */
function emptySettings(p: ConfigureFieldParams): CommandRefusal | null {
    const s = p.settings;
    if (!s) return null;
    if (Object.keys(s).length === 0)
        return invalid(
            "settings",
            "at least one setting, like step_size_inches or name",
        );
    for (const part of ["labels", "side_names"] as const)
        if (s[part] && Object.keys(s[part]).length === 0)
            return invalid(
                `settings.${part}`,
                part === "labels"
                    ? "at least one of top, bottom, left or right"
                    : "at least one of side_1, side_2, side_1_short or side_2_short",
            );
    return null;
}

/** The field edit's result as the command's, the edit's result kept as its detail */
function resultOf(
    p: ConfigureFieldParams,
    edit: FieldEditResult,
    dryRun: boolean,
    refusedAt?: string,
): CommandResult {
    const error = edit.diff.errors[0];
    if (error) {
        const badParam =
            error.code === "unknown-template" || error.code === "invalid-args";
        return refuse(
            badParam ? "invalid_params" : "edit_refused",
            fieldEditIssueMessage(error, translate, true),
            error.code === "unknown-template"
                ? { param: "template" }
                : badParam
                  ? // The field edits say what they take; the part they refused is named
                    {
                        param: refusedAt ?? "template",
                        expected: error.message,
                    }
                  : {},
            edit,
        );
    }
    const warnings = edit.diff.warnings.map((issue) => ({
        code: snake(issue.code),
        message: fieldEditIssueMessage(issue, translate),
    }));
    const onlyTemplate =
        p.template !== undefined && !p.settings && !p.lines?.length;
    const summary = edit.diff.empty
        ? tolgee.t("commands.results.unchanged")
        : onlyTemplate
          ? tolgee.t(
                dryRun
                    ? "commands.configureField.summaryDryRun"
                    : "commands.configureField.summary",
                {
                    template: (
                        FieldPropertiesTemplates[p.template!] as FieldProperties
                    ).name,
                },
            )
          : tolgee.t(
                dryRun
                    ? "commands.configureField.summaryEditDryRun"
                    : "commands.configureField.summaryEdit",
                {
                    resized:
                        edit.diff.geometry.sizeChanged ||
                        edit.diff.geometry.centerChanged
                            ? "yes"
                            : "no",
                },
            );
    return succeed(
        summary,
        {
            ...(warnings.length > 0 ? { warnings } : {}),
            ...(dryRun ? { dryRun: true as const } : {}),
        },
        edit,
    );
}

/** The only row of `field_properties` */
const FIELD_PROPERTIES_ROW_ID = 1;

/**
 * **Configure the field** (fork #1503's reference setting): bases the field on a template, as the
 * Field panel's template sheet does (#824), sets the field's settings and edits its lines, as the
 * Field panel's Setup, Appearance and Lines tabs do, as one undo step. Running it again changes
 * nothing. Field edits (#823) underneath: the same checks, warnings and dry run, and the same
 * `field-resized` warning the panel shows when the field's size changes (the panel warns and
 * goes on; so does this).
 */
export const configureFieldCommand: CommandDefinition<ConfigureFieldParams> = {
    id: "configureField",
    params,
    writes: true,
    forAgents: {
        name: "configure_field",
        titleKey: "commands.configureField.title",
        descriptionKey: "commands.configureField.description",
        destructive: true,
        idempotent: true,
    },
    run: async (p, ctx) => {
        if (p.template === undefined && !p.settings && !p.lines)
            return invalid(
                "template",
                "at least one of template, settings or lines",
            );
        if (p.keep !== undefined && p.template === undefined)
            return invalid("keep", "keep only with template");
        const empty = emptySettings(p);
        if (empty) return empty;
        // The Field panel open is the person's session on the field: its X puts back the field as
        // it opened, so an agent's change there would be lost, and lines may be mid-drag. The
        // panel's own template sheet (the person's surface) still runs this.
        if (ctx.surface === "agent" && fieldEditMode.isActive())
            return refuse(
                "busy",
                tolgee.t("commands.configureField.fieldPanelOpen"),
            );
        const fp = await getFieldPropertiesInTransaction({ tx: ctx.db });
        const planned = editsOf(p, fp);
        if ("refusal" in planned) return planned.refusal;
        const dryRunResult = runFieldEdits(fp, planned.edits);
        // A refusal or a no-op writes nothing and opens no step
        if (ctx.dryRun || !dryRunResult.diff.ok || dryRunResult.diff.empty)
            return resultOf(p, dryRunResult, ctx.dryRun, planned.refusedAt);
        const written = await writeStep(
            ctx,
            `fieldEdit:${dryRunResult.diff.edit}`,
            async (tx) => {
                // Again on what is stored now, in case another write landed in between
                const fp = await getFieldPropertiesInTransaction({ tx });
                const now = editsOf(p, fp);
                if ("refusal" in now) throw new NothingChanged(now.refusal);
                const result = runFieldEdits(fp, now.edits);
                if (!result.diff.ok || result.diff.empty)
                    throw new NothingChanged(result);
                await tx
                    .update(schema.field_properties)
                    .set({ json_data: JSON.stringify(result.next) })
                    .where(
                        eq(schema.field_properties.id, FIELD_PROPERTIES_ROW_ID),
                    );
                return result;
            },
        );
        if ("refusal" in written) return written.refusal;
        const outcome = written.result as FieldEditResult | CommandRefusal;
        if ("ok" in outcome) return outcome;
        // The next read sees the new field (ADR 0022 §4.6)
        if (written.committed) {
            await queryClient.invalidateQueries({
                queryKey: fieldPropertiesKeys.detail(),
            });
            await queryClient.invalidateQueries({
                queryKey: marcherAppearancesKeys.all(),
            });
        }
        return resultOf(p, outcome, false);
    },
};
