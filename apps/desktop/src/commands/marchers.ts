import { z } from "zod";
import {
    lowestUnusedDrillNumber,
    MAX_DRILL_NUMBER,
    nextDrillNumbers,
} from "@/global/drillNumbers";
import { inArray } from "drizzle-orm";
import {
    FieldProperties,
    validateDestination,
    validateHome,
    type XY,
} from "@openmarch/core";
import tolgee from "@/global/singletons/Tolgee";
import { schema } from "@/global/database/db";
import { queryClient } from "@/global/queryClient";
import { getSectionObjectByName, SECTIONS } from "@/global/classes/Sections";
import { idSchema } from "@/agents/agentIds";
import {
    createMarchersInTransaction,
    getMarcherRowsIncludingItems,
    removeMarchersInTransaction,
    type NewMarcherArgs,
} from "@/db-functions/marcher";
import { updateMarcherHomesInTransaction } from "@/db-functions/marcherHome";
import { giveNewMarchersHomesInTransaction } from "@/db-functions/timelineMarchers";
import type { DbConnection, DbTransaction } from "@/db-functions/types";
import { cueKeys } from "@/hooks/queries/useCues";
import { marcherAppearancesKeys } from "@/hooks/queries/marcherAppearancesKeys";
import { marcherKeys } from "@/hooks/queries/useMarchers";
import { tagKeys } from "@/hooks/queries/tags/queries";
import {
    readFieldProperties,
    stepPointSchema,
    type StepPoint,
} from "./shapeHelpers";
import { refuse, succeed } from "./runCommand";
import { RefusedInWrite, writeStep } from "./writeStep";
import type { CommandRefusal, CommandResult } from "./result";
import type { CommandDefinition } from "./types";

/**
 * **Add marchers** and **Remove marchers** (fork #1505 / #357).
 *
 * - `addMarchersCommand` (`add_marchers`): adds performers the way the Marchers panel's Add
 *   Marchers form (`MarcherForm`) does — by section, count, optional drill prefix and starting
 *   number, optional name/year/notes, and optional starting home position (otherwise placed
 *   automatically in section rows via `giveNewMarchersHomesInTransaction`). One undo step, quiet,
 *   revision-checked inside the write.
 * - `removeMarchersCommand`: removes performers in one undo step through
 *   `removeMarchersInTransaction` (the same delete path as `MarcherList`), verifying an optional
 *   snapshot of the approved performers inside the transaction. Agents reach it only through the
 *   person-confirm request card (`remove_marchers` in `agents/tools/marcherRequestTools.ts`),
 *   never silently.
 */

const MAX_ADD_PER_ENTRY = 100;
const MAX_ADD_TOTAL = 500;
const MAX_REMOVE_TOTAL = 500;

/** Every performer section name OpenMarch offers in Add Marchers (`SECTIONS`) */
export const SECTION_NAMES = Object.values(SECTIONS).map((s) => s.name) as [
    string,
    ...string[],
];

const addEntrySchema = z
    .object({
        section: z
            .enum(SECTION_NAMES)
            .describe(
                'The section or instrument (as in Add Marchers), e.g. "Trumpet", "Flute", "Color Guard", "Snare", "Other".',
            ),
        count: z
            .number()
            .int()
            .min(1)
            .max(MAX_ADD_PER_ENTRY)
            .optional()
            .describe(
                "How many marchers of this section to add (1 to 100; default 1). Must be 1 (or omitted) when giving `name` or `position`.",
            ),
        drill_prefix: z
            .string()
            .trim()
            .min(1)
            .max(10)
            .optional()
            .describe(
                'Drill number prefix (e.g. "T" for T1, T2). Defaults to the section\'s standard prefix.',
            ),
        start_number: z
            .number()
            .int()
            .min(1)
            .max(MAX_DRILL_NUMBER)
            .optional()
            .describe(
                "First drill number for this group. Defaults to the lowest unused number for the prefix (matching Add Marchers). Refused if that starting number is already in use; when count > 1, later numbers skip any already taken.",
            ),
        name: z
            .string()
            .max(200)
            .nullable()
            .optional()
            .describe(
                "Optional performer name (only when count is 1). An empty string or null leaves it unset.",
            ),
        year: z
            .string()
            .max(100)
            .nullable()
            .optional()
            .describe(
                'Optional class or year (e.g. "12", "Senior"). An empty string or null leaves it unset.',
            ),
        notes: z
            .string()
            .max(1000)
            .nullable()
            .optional()
            .describe(
                "Optional notes for the marcher. An empty string or null leaves it unset.",
            ),
        position: stepPointSchema
            .optional()
            .describe(
                "Optional starting home position in steps from the field's center front (only when count is 1). Omit to place automatically in rows by section, as Add Marchers does.",
            ),
    })
    .strict();

const addParams = z
    .object({
        marchers: z
            .array(addEntrySchema)
            .min(1)
            .max(MAX_ADD_TOTAL)
            .describe(
                "One or more marcher groups or individual marchers to add in one undo step, in order (at most 500 marchers total).",
            ),
    })
    .strict();

export type AddMarchersParams = z.infer<typeof addParams>;

interface PlannedMarcher {
    readonly args: NewMarcherArgs;
    readonly explicitHome?: XY;
}

const optionalText = (value: string | null | undefined): string | null => {
    if (value === undefined || value === null) return null;
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
};

const homePixelsOf = (field: FieldProperties, point: StepPoint): XY => [
    field.centerFrontPoint.xPixels + point.x_steps * field.pixelsPerStep,
    field.centerFrontPoint.yPixels - point.y_steps * field.pixelsPerStep,
];

type AddEntry = AddMarchersParams["marchers"][number];

function resolveEntryHome(
    entry: AddEntry,
    index: number,
    field: FieldProperties | null,
): { home?: XY } | { refusal: CommandRefusal } {
    if (entry.position === undefined) return {};
    if (!field) {
        return {
            refusal: refuse(
                "not_ready",
                tolgee.t("commands.addMarchers.fieldNotReady"),
            ),
        };
    }
    const home = homePixelsOf(field, entry.position);
    if (!validateHome(home).ok || !validateDestination(home).ok) {
        return {
            refusal: refuse(
                "invalid_params",
                tolgee.t("commands.refusals.invalidParams", {
                    param: `marchers.${index}.position`,
                }),
                {
                    param: `marchers.${index}.position`,
                    expected: "a position on or near the field",
                },
            ),
        };
    }
    return { home };
}

function planAddEntry(
    entry: AddEntry,
    index: number,
    takenByPrefix: Map<string, Set<number>>,
    field: FieldProperties | null,
): { items: PlannedMarcher[] } | { refusal: CommandRefusal } {
    const count = entry.count ?? 1;
    const name = optionalText(entry.name);
    if (count > 1 && name !== null) {
        return {
            refusal: refuse(
                "invalid_params",
                tolgee.t("commands.refusals.invalidParams", {
                    param: `marchers.${index}.name`,
                }),
                {
                    param: `marchers.${index}.name`,
                    expected: "only when count is 1",
                },
            ),
        };
    }
    if (count > 1 && entry.position !== undefined) {
        return {
            refusal: refuse(
                "invalid_params",
                tolgee.t("commands.refusals.invalidParams", {
                    param: `marchers.${index}.position`,
                }),
                {
                    param: `marchers.${index}.position`,
                    expected: "only when count is 1",
                },
            ),
        };
    }

    const resolvedHome = resolveEntryHome(entry, index, field);
    if ("refusal" in resolvedHome) return resolvedHome;

    const sectionObj = getSectionObjectByName(entry.section);
    const prefix = entry.drill_prefix ?? sectionObj.prefix;
    let taken = takenByPrefix.get(prefix);
    if (!taken) {
        taken = new Set<number>();
        takenByPrefix.set(prefix, taken);
    }

    if (entry.start_number !== undefined && taken.has(entry.start_number)) {
        return {
            refusal: refuse(
                "edit_refused",
                tolgee.t("commands.addMarchers.drillNumberTaken"),
                { param: `marchers.${index}.start_number` },
            ),
        };
    }

    const year = optionalText(entry.year);
    const notes = optionalText(entry.notes);
    const orders = nextDrillNumbers(
        taken,
        entry.start_number ?? lowestUnusedDrillNumber(taken),
        count,
    );
    const items: PlannedMarcher[] = orders.map((drill_order) => ({
        args: {
            section: sectionObj.name,
            drill_prefix: prefix,
            drill_order,
            ...(name !== null ? { name } : {}),
            ...(year !== null ? { year } : {}),
            ...(notes !== null ? { notes } : {}),
        },
        ...(resolvedHome.home ? { explicitHome: resolvedHome.home } : {}),
    }));
    return { items };
}

/**
 * Plans the exact `NewMarcherArgs` and optional explicit homes for `p`, matching `MarcherForm`:
 * - Checks all existing `marchers` rows (including props/equipment so drill numbers never collide).
 * - When `start_number` is given and already taken, refuses with `edit_refused` (matching
 *   `MarcherForm`'s `validateDrillOrder`).
 * - Otherwise increments from `start_number` (or 1 when omitted), skipping any taken numbers for
 *   that prefix (matching `MarcherForm`'s `handleSubmit`).
 */
export function planAddMarchers(
    p: AddMarchersParams,
    existingRows: readonly { drill_prefix: string; drill_order: number }[],
    field: FieldProperties | null,
): { planned: PlannedMarcher[] } | { refusal: CommandRefusal } {
    const total = p.marchers.reduce(
        (sum, entry) => sum + (entry.count ?? 1),
        0,
    );
    if (total > MAX_ADD_TOTAL) {
        return {
            refusal: refuse(
                "invalid_params",
                tolgee.t("commands.refusals.invalidParams", {
                    param: "marchers",
                }),
                {
                    param: "marchers",
                    expected: `at most ${MAX_ADD_TOTAL} marchers in one call`,
                },
            ),
        };
    }

    const takenByPrefix = new Map<string, Set<number>>();
    for (const row of existingRows) {
        let taken = takenByPrefix.get(row.drill_prefix);
        if (!taken) {
            taken = new Set<number>();
            takenByPrefix.set(row.drill_prefix, taken);
        }
        taken.add(row.drill_order);
    }

    const planned: PlannedMarcher[] = [];
    for (let i = 0; i < p.marchers.length; i++) {
        const result = planAddEntry(p.marchers[i]!, i, takenByPrefix, field);
        if ("refusal" in result) return result;
        planned.push(...result.items);
    }

    return { planned };
}

export const addMarchersCommand: CommandDefinition<AddMarchersParams> = {
    id: "addMarchers",
    params: addParams,
    writes: true,
    forAgents: {
        name: "add_marchers",
        titleKey: "commands.addMarchers.title",
        descriptionKey: "commands.addMarchers.description",
        destructive: false,
        idempotent: false,
    },
    stepLabel: ({ marchers }) =>
        tolgee.t("commands.addMarchers.step", {
            count: marchers.reduce((sum, entry) => sum + (entry.count ?? 1), 0),
        }),
    run: async (p, ctx): Promise<CommandResult> => {
        const needsField = p.marchers.some((m) => m.position !== undefined);
        const [existingRows, field] = await Promise.all([
            getMarcherRowsIncludingItems({ db: ctx.db }),
            needsField ? readFieldProperties(ctx.db) : Promise.resolve(null),
        ]);
        const initialPlan = planAddMarchers(p, existingRows, field);
        if ("refusal" in initialPlan) return initialPlan.refusal;

        if (ctx.dryRun) {
            return succeed(
                tolgee.t("commands.addMarchers.summaryDryRun", {
                    count: initialPlan.planned.length,
                }),
                { dryRun: true },
            );
        }

        const written = await writeStep(ctx, "addMarchers", async (tx) => {
            // Re-read inside the transaction so concurrent edits can't cause a drill-number clash
            const rowsNow = await tx
                .select({
                    drill_prefix: schema.marchers.drill_prefix,
                    drill_order: schema.marchers.drill_order,
                })
                .from(schema.marchers)
                .all();
            const fieldNow = needsField ? await readFieldProperties(tx) : null;
            const planNow = planAddMarchers(p, rowsNow, fieldNow);
            if ("refusal" in planNow) throw new RefusedInWrite(planNow.refusal);

            const created = await createMarchersInTransaction({
                tx,
                newMarchers: planNow.planned.map((item) => item.args),
            });

            const explicitHomes: { marcherId: number; home: XY }[] = [];
            const autoHomeIds: number[] = [];
            created.forEach((row, index) => {
                const home = planNow.planned[index]!.explicitHome;
                if (home) explicitHomes.push({ marcherId: row.id, home });
                else autoHomeIds.push(row.id);
            });

            if (explicitHomes.length > 0) {
                await updateMarcherHomesInTransaction({
                    tx,
                    modifiedHomes: explicitHomes,
                });
            }
            if (autoHomeIds.length > 0) {
                await giveNewMarchersHomesInTransaction({
                    tx,
                    marcherIds: autoHomeIds,
                });
            }

            return created;
        });

        if ("refusal" in written) return written.refusal;
        const created = written.result;

        await queryClient.invalidateQueries({ queryKey: marcherKeys.all() });
        // Their colors in the 3D View are cached apart from the marchers
        await queryClient.invalidateQueries({
            queryKey: marcherAppearancesKeys.all(),
        });

        return succeed(
            tolgee.t("commands.addMarchers.summary", {
                count: created.length,
            }),
            {
                changed: { marchers: created.map((m) => m.id) },
                new_marchers: created.map((m) => ({
                    id: m.id,
                    drill_number: `${m.drill_prefix}${m.drill_order}`,
                    section: m.section,
                })),
            },
        );
    },
};

// ---------------------------------------------------------------------------------------------
// removeMarchers (internal command called after person confirmation by `remove_marchers`)

export const marcherSnapshotSchema = z
    .object({
        id: idSchema("m"),
        drill_prefix: z.string(),
        drill_order: z.number().int(),
        name: z.string().nullable(),
        section: z.string(),
    })
    .strict();

export type ListedMarcherSnapshot = z.infer<typeof marcherSnapshotSchema>;

const removeParams = z
    .object({
        marchers: z
            .array(idSchema("m"))
            .min(1)
            .max(MAX_REMOVE_TOTAL)
            .refine((ids) => new Set(ids).size === ids.length, {
                message: "each marcher once",
            }),
        expected: z.array(marcherSnapshotSchema).optional(),
    })
    .strict()
    // The card lists `expected`; removing anyone it didn't list would skip the person's check.
    .refine(
        ({ marchers, expected }) =>
            expected === undefined ||
            (expected.length === marchers.length &&
                expected.every((s) => marchers.includes(s.id))),
        {
            message: "marchers must be exactly the listed ids",
            path: ["marchers"],
        },
    );

export type RemoveMarchersParams = z.infer<typeof removeParams>;

export type VerifyListedResult =
    | { readonly ok: true }
    | {
          readonly ok: false;
          readonly reason: "missing" | "changed";
          readonly ids: number[];
      };

export type VerifyListedMarchersResult = VerifyListedResult;

/** Inside a write: refuses when what a request card listed changed after the person saw it */
export function refuseIfListChanged(
    check: VerifyListedResult,
    key: string,
    param: string,
): void {
    const refusal = listChangedRefusal(check, key, param);
    if (refusal) throw new RefusedInWrite(refusal);
}

/** The refusal for a changed list, or null when it still matches */
export const listChangedRefusal = (
    check: VerifyListedResult,
    key: string,
    param: string,
): CommandRefusal | null =>
    check.ok
        ? null
        : refuse(
              check.reason === "missing" ? "not_found" : "stale_revision",
              tolgee.t(key),
              { param, ids: check.ids },
          );

/**
 * Checks that every snapshot in `expected` exists in `rows` and satisfies `matches`.
 * When `exact` is true, also fails if `rows` contains any id not listed in `expected`.
 */
export function verifyListedSnapshots<
    TRow extends { readonly id: number },
    TExpected extends { readonly id: number },
>(
    rows: readonly TRow[],
    expected: readonly TExpected[],
    matches: (row: TRow, snapshot: TExpected) => boolean,
    { exact = false }: { readonly exact?: boolean } = {},
): VerifyListedResult {
    const byId = new Map(rows.map((r) => [r.id, r]));
    const missing = expected.filter((s) => !byId.has(s.id)).map((s) => s.id);
    if (missing.length > 0) {
        return { ok: false, reason: "missing", ids: missing };
    }
    const changed = expected
        .filter((s) => !matches(byId.get(s.id)!, s))
        .map((s) => s.id);
    if (changed.length > 0) {
        return { ok: false, reason: "changed", ids: changed };
    }
    if (exact && byId.size !== expected.length) {
        const expectedIds = new Set(expected.map((s) => s.id));
        const extra = rows
            .filter((r) => !expectedIds.has(r.id))
            .map((r) => r.id);
        return { ok: false, reason: "changed", ids: extra };
    }
    return { ok: true };
}

export const sameMarcherSnapshot = (
    row: {
        drill_prefix: string;
        drill_order: number;
        name: string | null;
        section: string;
    },
    snapshot: ListedMarcherSnapshot,
): boolean =>
    row.drill_prefix === snapshot.drill_prefix &&
    row.drill_order === snapshot.drill_order &&
    (row.name ?? null) === snapshot.name &&
    row.section === snapshot.section;

/** `marcherIds` (props too) as a card lists them, in drill order */
export async function readListedPerformers(
    conn: DbConnection | DbTransaction,
    marcherIds: readonly number[],
): Promise<ListedMarcherSnapshot[]> {
    if (marcherIds.length === 0) return [];
    const M = schema.marchers;
    const rows = await conn
        .select({
            id: M.id,
            drill_prefix: M.drill_prefix,
            drill_order: M.drill_order,
            name: M.name,
            section: M.section,
        })
        .from(M)
        .where(inArray(M.id, [...new Set(marcherIds)]))
        .all();
    return rows
        .map((r) => ({ ...r, name: r.name ?? null }))
        .sort(
            (a, b) =>
                a.drill_prefix.localeCompare(b.drill_prefix) ||
                a.drill_order - b.drill_order,
        );
}

/** Whether two card lists of performers name the same people the same way */
export const sameListedPerformers = (
    now: readonly ListedMarcherSnapshot[],
    listed: readonly ListedMarcherSnapshot[],
): boolean =>
    now.length === listed.length &&
    now.every(
        (p, i) => p.id === listed[i]!.id && sameMarcherSnapshot(p, listed[i]!),
    );

/**
 * Verifies that every marcher shown to the person on the confirmation card still exists as a
 * performer (`type !== "item"`) and still has the same drill number, name, and section.
 */
export async function verifyListedMarchers(
    conn: DbConnection | DbTransaction,
    expected: readonly ListedMarcherSnapshot[],
): Promise<VerifyListedMarchersResult> {
    if (expected.length === 0) return { ok: true };
    const ids = expected.map((m) => m.id);
    const rows = await conn
        .select({
            id: schema.marchers.id,
            drill_prefix: schema.marchers.drill_prefix,
            drill_order: schema.marchers.drill_order,
            name: schema.marchers.name,
            section: schema.marchers.section,
            type: schema.marchers.type,
        })
        .from(schema.marchers)
        .where(inArray(schema.marchers.id, ids))
        .all();

    return verifyListedSnapshots(
        rows.filter((r) => r.type !== "item"),
        expected,
        sameMarcherSnapshot,
    );
}

async function verifyRemoveTargetsInTransaction(
    tx: DbTransaction,
    p: RemoveMarchersParams,
): Promise<void> {
    if (p.expected) {
        const checkNow = await verifyListedMarchers(tx, p.expected);
        if (!checkNow.ok) {
            throw new RefusedInWrite(
                refuse(
                    checkNow.reason === "missing"
                        ? "not_found"
                        : "stale_revision",
                    tolgee.t("agents.tools.removeMarchers.listChanged"),
                    { param: "marchers", ids: checkNow.ids },
                ),
            );
        }
    }
    const rows = await tx
        .select({ id: schema.marchers.id, type: schema.marchers.type })
        .from(schema.marchers)
        .where(inArray(schema.marchers.id, p.marchers))
        .all();
    const found = new Set(
        rows.filter((r) => r.type !== "item").map((r) => r.id),
    );
    const missing = p.marchers.filter((id) => !found.has(id));
    if (missing.length > 0) {
        throw new RefusedInWrite(
            refuse(
                "not_found",
                tolgee.t("agents.tools.removeMarchers.notFound"),
                { param: "marchers", ids: missing },
            ),
        );
    }
}

export const removeMarchersCommand: CommandDefinition<RemoveMarchersParams> = {
    id: "removeMarchers",
    params: removeParams,
    writes: true,
    stepLabel: ({ marchers }) =>
        tolgee.t("commands.removeMarchers.step", { count: marchers.length }),
    run: async (p, ctx): Promise<CommandResult> => {
        if (p.expected) {
            const check = await verifyListedMarchers(ctx.db, p.expected);
            if (!check.ok) {
                return refuse(
                    check.reason === "missing" ? "not_found" : "stale_revision",
                    tolgee.t("agents.tools.removeMarchers.listChanged"),
                    { param: "marchers", ids: check.ids },
                );
            }
        }

        if (ctx.dryRun) {
            return succeed(
                tolgee.t("commands.removeMarchers.summaryDryRun", {
                    count: p.marchers.length,
                }),
                { dryRun: true },
            );
        }

        const written = await writeStep(
            ctx,
            "removeMarchers",
            async (tx) => {
                await verifyRemoveTargetsInTransaction(tx, p);
                return await removeMarchersInTransaction({
                    tx,
                    marcherIds: new Set(p.marchers),
                });
            },
            { marcherParam: "marchers" },
        );

        if ("refusal" in written) return written.refusal;
        const deleted = written.result;

        await queryClient.invalidateQueries({ queryKey: marcherKeys.all() });
        await queryClient.invalidateQueries({ queryKey: cueKeys.all() });
        await queryClient.invalidateQueries({
            queryKey: tagKeys.allMarcherTags(),
        });
        await queryClient.invalidateQueries({
            queryKey: tagKeys.marcherIdsByTagIdMap(),
        });
        await queryClient.invalidateQueries({
            queryKey: marcherAppearancesKeys.all(),
        });

        return succeed(
            tolgee.t("commands.removeMarchers.summary", {
                count: deleted.length,
            }),
            {
                changed: { removed_marchers: deleted.map((m) => m.id) },
            },
        );
    },
};
