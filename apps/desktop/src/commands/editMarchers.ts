import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { queryClient } from "@/global/queryClient";
import { getSectionObjectByName } from "@/global/classes/Sections";
import {
    drillNumberClashes,
    lowestUnusedDrillNumber,
    MAX_DRILL_NUMBER,
    type DrillNumbered,
} from "@/global/drillNumbers";
import { idSchema } from "@/agents/agentIds";
import {
    getMarcherRowsIncludingItems,
    updateMarchersInTransaction,
    type ModifiedMarcherArgs,
} from "@/db-functions/marcher";
import { marcherKeys } from "@/hooks/queries/useMarchers";
import { marcherAppearancesKeys } from "@/hooks/queries/marcherAppearancesKeys";
import { setStepLabel } from "@/db-functions/history";
import { SECTION_NAMES } from "./marchers";
import { refuse, succeed } from "./runCommand";
import { writeStep } from "./writeStep";
import type { CommandResult } from "./result";
import type { CommandDefinition } from "./types";

/**
 * **Edit marchers** (`edit_marchers`, fork #357): what the Edit marcher form (`MarcherForm` with
 * `marcherIdToEdit`) changes, for many performers in one undo step: name, section, drill prefix
 * and number, year, notes and the lock. As in the form, a new section brings its drill prefix and the next
 * free number with it unless the call gives them, and a drill number someone else has is refused
 * (`drillNumberClashes`, which the form uses too). Props are edited with `edit_props`.
 */

const text = (max: number, what: string) =>
    z.string().trim().max(max).optional().describe(what);

const entrySchema = z
    .object({
        id: idSchema("m", "The marcher's id like m_41, from list_marchers."),
        name: text(200, 'The new name; "" clears it.'),
        section: z
            .enum(SECTION_NAMES)
            .optional()
            .describe(
                "The new section, as in Add Marchers. Unless you give drill_prefix and drill_number, the marcher takes the section's prefix and its lowest unused number, as the Edit marcher form does.",
            ),
        drill_prefix: z
            .string()
            .trim()
            .min(1)
            .max(10)
            .optional()
            .describe('The new drill prefix, e.g. "T" for T1.'),
        drill_number: z
            .number()
            .int()
            .min(1)
            .max(MAX_DRILL_NUMBER)
            .optional()
            .describe(
                "The new drill number (the 12 in T12). Refused if someone else has it after every edit in the call; two marchers can swap numbers in one call.",
            ),
        year: text(100, 'The new class or year; "" clears it.'),
        notes: text(1000, 'The new notes; "" clears them.'),
        locked: z
            .boolean()
            .optional()
            .describe(
                "true locks the marcher, so nothing selects or moves it on the field; false unlocks it.",
            ),
    })
    .strict();

const params = z
    .object({
        marchers: z
            .array(entrySchema)
            .min(1)
            .max(500)
            .refine(
                (list) => new Set(list.map((m) => m.id)).size === list.length,
                {
                    message: "each marcher once",
                },
            )
            .describe(
                "The marchers to change, each with only the fields to change.",
            ),
    })
    .strict();

export type EditMarchersParams = z.infer<typeof params>;
type Entry = EditMarchersParams["marchers"][number];
type Row = Awaited<ReturnType<typeof getMarcherRowsIncludingItems>>[number];

/**
 * Each edit's drill number after the call, as the Edit marcher form would leave it: the given
 * one; the next free one in the new prefix when the section changes without a number (the
 * marcher's own number still counting as taken, as in the form); else the marcher's own.
 */
function numbersAfter(rows: readonly Row[], edits: readonly Entry[]) {
    const byId = new Map(rows.map((r) => [r.id, r]));
    const after = new Map<number, DrillNumbered>(rows.map((r) => [r.id, r]));
    const picked = edits.map((edit) => {
        const row = byId.get(edit.id)!;
        const newSection =
            edit.section !== undefined && edit.section !== row.section;
        const drill_prefix =
            edit.drill_prefix ??
            (newSection
                ? getSectionObjectByName(edit.section!).prefix
                : row.drill_prefix);
        const drill_order =
            edit.drill_number ?? (newSection ? undefined : row.drill_order);
        if (drill_order !== undefined)
            after.set(row.id, { id: row.id, drill_prefix, drill_order });
        return { row, drill_prefix, drill_order };
    });
    return picked.map(({ row, drill_prefix, drill_order }) => {
        if (drill_order === undefined) {
            const taken = new Set(
                [...after.values()]
                    .filter((r) => r.drill_prefix === drill_prefix)
                    .map((r) => r.drill_order),
            );
            drill_order = lowestUnusedDrillNumber(taken);
            after.set(row.id, { id: row.id, drill_prefix, drill_order });
        }
        return { id: row.id, drill_prefix, drill_order };
    });
}

/** The changes to write, only what differs from now, or why not */
export function planMarcherEdits(
    rows: readonly Row[],
    edits: readonly Entry[],
): { changes: ModifiedMarcherArgs[] } | { refusal: CommandResult } {
    const performers = new Map(
        rows.filter((r) => r.type !== "item").map((r) => [r.id, r]),
    );
    const missing = edits.filter((e) => !performers.has(e.id)).map((e) => e.id);
    if (missing.length > 0)
        return {
            refusal: refuse(
                "not_found",
                tolgee.t("commands.editMarchers.notFound"),
                {
                    param: "marchers",
                    ids: missing,
                    idsKind: "m",
                },
            ),
        };

    const numbers = numbersAfter(rows, edits);
    const clashes = drillNumberClashes(rows, numbers);
    if (clashes.length > 0)
        return {
            refusal: refuse(
                "edit_refused",
                tolgee.t("commands.editMarchers.drillNumberTaken"),
                {
                    param: `marchers.${edits.findIndex((e) => e.id === clashes[0])}.drill_number`,
                    ids: clashes,
                    idsKind: "m",
                },
            ),
        };

    const changes = edits.map((edit, i) => {
        const row = performers.get(edit.id)!;
        const change: ModifiedMarcherArgs = { id: row.id };
        for (const key of ["name", "year", "notes"] as const)
            if (edit[key] !== undefined && edit[key] !== (row[key] ?? ""))
                change[key] = edit[key];
        if (edit.section !== undefined && edit.section !== row.section)
            change.section = edit.section;
        if (edit.locked !== undefined && edit.locked !== row.locked)
            change.locked = edit.locked;
        const { drill_prefix, drill_order } = numbers[i]!;
        // Both, always: a renumbered marcher is parked on a free number first (below)
        if (
            drill_prefix !== row.drill_prefix ||
            drill_order !== row.drill_order
        )
            Object.assign(change, { drill_prefix, drill_order });
        return change;
    });
    return { changes: changes.filter((c) => Object.keys(c).length > 1) };
}

export const editMarchersCommand: CommandDefinition<EditMarchersParams> = {
    id: "editMarchers",
    params,
    writes: true,
    forAgents: {
        name: "edit_marchers",
        titleKey: "commands.editMarchers.title",
        descriptionKey: "commands.editMarchers.description",
        destructive: true,
        idempotent: true,
    },
    stepLabel: ({ marchers }) =>
        tolgee.t("commands.editMarchers.step", { count: marchers.length }),
    run: async (p, ctx) => {
        const rows = await getMarcherRowsIncludingItems({ db: ctx.db });
        const plan = planMarcherEdits(rows, p.marchers);
        if ("refusal" in plan) return plan.refusal;
        const { changes } = plan;
        if (changes.length === 0)
            return succeed(tolgee.t("commands.editMarchers.nothing"));
        // The step names the marchers that change, not every one the call named
        setStepLabel(
            ctx.db,
            tolgee.t("commands.editMarchers.step", { count: changes.length }),
        );
        if (ctx.dryRun)
            return succeed(
                tolgee.t("commands.editMarchers.summaryDryRun", {
                    count: changes.length,
                }),
                {
                    dryRun: true,
                },
            );

        // The show is checked unchanged since the call arrived inside the write, so the plan
        // from the reads above still holds
        const written = await writeStep(ctx, "editMarchers", async (tx) => {
            // Renumbered marchers first stand on numbers no one has (below the show's lowest,
            // which a file may already have made negative), so two can swap without tripping
            // the file's one-number-each rule halfway
            const renumbered = changes.filter(
                (c) => c.drill_order !== undefined,
            );
            const lowest = rows.reduce(
                (low, r) => Math.min(low, r.drill_order),
                0,
            );
            if (renumbered.length > 1)
                await updateMarchersInTransaction({
                    tx,
                    modifiedMarchers: renumbered.map((c, i) => ({
                        id: c.id,
                        drill_order: lowest - 1 - i,
                    })),
                });
            return await updateMarchersInTransaction({
                tx,
                modifiedMarchers: changes,
            });
        });
        if ("refusal" in written) return written.refusal;

        await queryClient.invalidateQueries({ queryKey: marcherKeys.all() });
        // A new section brings its colors: the 3D View's looks are cached apart from the marchers
        if (changes.some((c) => c.section !== undefined))
            await queryClient.invalidateQueries({
                queryKey: marcherAppearancesKeys.all(),
            });
        const edited = written.result;
        return succeed(
            tolgee.t("commands.editMarchers.summary", { count: edited.length }),
            {
                changed: { marchers: edited.map((m) => m.id) },
                edited_marchers: edited.map((m) => ({
                    id: m.id,
                    drill_number: `${m.drill_prefix}${m.drill_order}`,
                    section: m.section,
                })),
            },
        );
    },
};
