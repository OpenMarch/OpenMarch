import type { z } from "zod";
import { db as appDb } from "@/global/database/db";
import tolgee from "@/global/singletons/Tolgee";
import {
    afterHistoryCommit,
    rehearseWithHistory,
    setStepDefaults,
    withTimelineWriteLock,
} from "@/db-functions/history";
import { readStepReport, type StepReport } from "@/db-functions/historyReport";
import type { IdKind } from "@/agents/agentIds";
import { showRevision } from "@/agents/showRevision";
import { locateStep, PERSON } from "@/db-functions/historySteps";
import type { DbConnection } from "@/db-functions/types";
import { getActionDefinition } from "@/shortcuts/definitions";
import { isBasicMode } from "@/stores/EditorModeStore";
import { getIsPlaying } from "@/stores/IsPlayingStore";
import { isPreviewMode } from "@/stores/PreviewModeStore";
import {
    CHECK_FAILED,
    isValidResult,
    type CommandRefusal,
    type CommandResult,
    type CommandSuccess,
    type CommandWarning,
    type RefusalCode,
} from "./result";
import type {
    CommandContext,
    CommandDefinition,
    CommandSurface,
} from "./types";

/** What `runCommand` gives back */
export interface CommandOutcome {
    /** The command's result: all an agent ever sees, JSON-safe and checked */
    readonly result: CommandResult;
    /**
     * In-process only, never sent anywhere: the error behind a refusal, or a command's own detail
     * (a field edit's diff), so the person's surface can say it as it always has (a toast)
     */
    readonly detail?: unknown;
    /** Whether the command's write committed (one undo step) */
    readonly committed: boolean;
    /** The agent step's id, when an agent's write committed (ADR 0022 §5) */
    readonly step?: string;
    /**
     * The show's revision right after the write committed (fork #1600), taken inside the history
     * lock, so a change that lands after it isn't counted as seen
     */
    readonly revision?: number;
}

/** In-process details of results (`withDetail`), kept off the results themselves */
const details = new WeakMap<object, unknown>();

/** Attaches `detail` to `result` for the person's surface; it never leaves the renderer */
export function withDetail<T extends CommandResult>(
    result: T,
    detail: unknown,
): T {
    if (detail !== undefined) details.set(result, detail);
    return result;
}

/**
 * A refusal: nothing was written. `reason` is one sentence in the app's language saying what
 * would make the call work, with no text the person wrote in it (names go in `ids`). `detail` is
 * the error behind it, for the person's surface (`withDetail`).
 */
export function refuse(
    code: RefusalCode,
    reason: string,
    extra: {
        param?: string;
        ids?: number[];
        idsKind?: IdKind;
        expected?: string;
        current?: Record<string, unknown>;
    } = {},
    detail?: unknown,
): CommandRefusal {
    return withDetail(
        {
            ok: false,
            code,
            reason,
            ...(extra.param === undefined ? {} : { param: extra.param }),
            ...(extra.expected === undefined
                ? {}
                : { expected: extra.expected }),
            ...(extra.ids === undefined ? {} : { ids: extra.ids }),
            ...(extra.idsKind === undefined ? {} : { idsKind: extra.idsKind }),
            ...(extra.current === undefined ? {} : { current: extra.current }),
        },
        detail,
    );
}

/** A plan's early return: `refuse` with `key`'s text, which may name `param` */
export function refused(
    code: RefusalCode,
    key: string,
    extra: Parameters<typeof refuse>[2] = {},
    values: Record<string, unknown> = {},
): { refusal: CommandRefusal } {
    return {
        refusal: refuse(
            code,
            tolgee.t(key, { param: extra.param, ...values }),
            extra,
        ),
    };
}

/** `param` names ids the show doesn't have */
export const notFound = (param: string, ids: number[]) =>
    refused("not_found", "commands.refusals.notFound", { param, ids });

/** A success. `summary` is one sentence in the app's language, never text the person wrote */
export function succeed(
    summary: string,
    extra: Omit<CommandSuccess, "ok" | "summary"> = {},
    detail?: unknown,
): CommandSuccess {
    const result: CommandSuccess = { ok: true, summary };
    for (const [key, value] of Object.entries(extra))
        if (value !== undefined)
            (result as Record<string, unknown>)[key] = value;
    return withDetail(result, detail);
}

/** The zod issue fields a refusal reads */
interface ParamIssue {
    path: readonly PropertyKey[];
    code?: string;
    keys?: readonly string[];
    expected?: string;
    minimum?: number | bigint;
    maximum?: number | bigint;
    origin?: string;
    values?: readonly unknown[];
    format?: string;
    message?: string;
}

/** Caller's own text in a refusal is cut short, so the reason stays a sentence */
const short = (text: string) =>
    text.length <= 40 ? text : `${text.slice(0, 40)}…`;

/**
 * A parameter's full path for a refusal ("when.page", "marchers.1"), from a zod issue (council
 * plan 2026-12-11: the agent sees which part of a nested parameter is wrong)
 */
function paramOf(issue: ParamIssue): string | undefined {
    const path = issue.path.map(String);
    if (issue.code === "unrecognized_keys" && issue.keys?.[0])
        path.push(issue.keys[0]);
    return path.length === 0 ? undefined : short(path.join("."));
}

const startsWithVowel = (word: string) =>
    ["a", "e", "i", "o", "u"].includes(word[0] ?? "");

/** What the parameter takes, in a few English words, from a zod issue */
function expectedOf(issue: ParamIssue): string | undefined {
    const items = issue.origin === "array" ? " items" : "";
    switch (issue.code) {
        case "invalid_type":
            return issue.expected
                ? `${startsWithVowel(issue.expected) ? "an" : "a"} ${issue.expected}`
                : undefined;
        case "too_small":
            return issue.minimum === undefined
                ? undefined
                : `at least ${String(issue.minimum)}${items}`;
        case "too_big":
            return issue.maximum === undefined
                ? undefined
                : `at most ${String(issue.maximum)}${items}`;
        case "invalid_value":
            return issue.values
                ? `one of ${issue.values.map((v) => JSON.stringify(v)).join(", ")}`
                : undefined;
        case "invalid_format":
            return issue.format ? `a ${issue.format}` : undefined;
        case "unrecognized_keys":
            return "no parameter by that name";
        case "invalid_union":
            return "one of the forms the schema lists";
        case "custom":
            return issue.message ? short(issue.message) : undefined;
        default:
            return undefined;
    }
}

/** A command opened a second transaction: a second undo step (ADR 0022 §4.5). Tests only */
export class TwoStepsError extends Error {
    constructor() {
        super(
            "A command opened more than one transaction; each is its own undo step",
        );
        this.name = "TwoStepsError";
    }
}

/** A write attempted on a dry run's connection */
class DryRunWriteError extends Error {
    constructor() {
        super("A dry run tried to write");
        this.name = "DryRunWriteError";
    }
}

/**
 * `db` with its transactions watched while the command runs: once a `transactionWithHistory` on
 * it commits, `onCommit` runs (`afterHistoryCommit`, joined from inside the transaction, so a
 * rolled-back one never calls it). A command writes only through this, in one
 * `transactionWithHistory`, so the runner knows whether anything was written without asking the
 * command. On a dry run it refuses to open a transaction at all (`CommandContext.rehearse` is the
 * only way to try a write, and always rolls back). Once `close` is called (the
 * command has returned) it is the plain connection again: a toast the write left behind (Only
 * Page N) that writes later through it is the person's own edit, not the command's. The runner
 * names the step and says who made it on this connection (`setStepDefaults`).
 *
 * Commands must not open a plain `db.transaction` on it: `afterHistoryCommit` would join whichever
 * `transactionWithHistory` is running, possibly someone else's.
 */
function watchCommits(
    db: DbConnection,
    { onCommit, dryRun }: { onCommit: () => void; dryRun: boolean },
): { db: DbConnection; close: () => void } {
    let transactions = 0;
    let open = true;
    const watched = new Proxy(db, {
        get(target, prop) {
            if (prop === "transaction" && open)
                return (
                    run: (tx: unknown) => Promise<unknown>,
                    config?: unknown,
                ) => {
                    if (dryRun) return Promise.reject(new DryRunWriteError());
                    transactions++;
                    // One step per command (ADR 0022 §4.5): a second one is a bug in the command
                    if (transactions > 1) {
                        // Tests fail on it (`runCommand` rethrows it), so a command that would
                        // make two steps can't land
                        if (import.meta.env.VITEST)
                            return Promise.reject(new TwoStepsError());
                        console.error(new TwoStepsError().message);
                    }
                    return (
                        target.transaction as (
                            run: (tx: unknown) => Promise<unknown>,
                            config?: unknown,
                        ) => Promise<unknown>
                    )(async (tx) => {
                        afterHistoryCommit(onCommit);
                        return await run(tx);
                    }, config);
                };
            const value = Reflect.get(target, prop, target) as unknown;
            return typeof value === "function"
                ? (value as (...args: unknown[]) => unknown).bind(target)
                : value;
        },
    });
    return {
        db: watched,
        close: () => {
            open = false;
        },
    };
}

/** The command's name in the app's language, for refusals that name it */
function commandTitle(command: CommandDefinition<never>): string {
    if (command.forAgents) return tolgee.t(command.forAgents.titleKey);
    if (command.actionId)
        return tolgee.t(getActionDefinition(command.actionId).labelKey);
    return command.id;
}

/** Expert-only whatever the parameters (a function is checked once they are parsed) */
function isExpertOnly(command: CommandDefinition<never>): boolean {
    return (
        command.expertOnly === true ||
        (command.actionId !== undefined &&
            getActionDefinition(command.actionId).expertOnly === true)
    );
}

/** The ADR's checks before anything runs (§4.4), in its order; undefined when the call may run */
function refusalBeforeRun(
    command: CommandDefinition<never>,
    surface: CommandSurface,
): CommandRefusal | undefined {
    // (#1504 adds `no_show_open` and `show_changed` before these, with the show's id)
    if (isExpertOnly(command) && isBasicMode())
        return refuse(
            "expert_only",
            tolgee.t("commands.refusals.expertOnly", {
                command: commandTitle(command),
            }),
        );
    // The person's own controls are switched off while playing and in Preview; an agent is told
    if (surface === "agent" && command.writes) {
        if (isPreviewMode())
            return refuse(
                "read_only_view",
                tolgee.t("commands.refusals.readOnlyView"),
            );
        if (getIsPlaying())
            return refuse("playing", tolgee.t("commands.refusals.playing"));
    }
    return undefined;
}

/** Expert-only for these parameters (`expertOnly` as a function), in Basic */
function expertFormRefusal<P extends Record<string, unknown>>(
    command: CommandDefinition<P>,
    params: P,
): CommandRefusal | undefined {
    if (
        typeof command.expertOnly !== "function" ||
        !isBasicMode() ||
        !command.expertOnly(params)
    )
        return undefined;
    return refuse(
        "expert_only",
        tolgee.t("commands.refusals.expertOnly", {
            command: commandTitle(
                command as unknown as CommandDefinition<never>,
            ),
        }),
    );
}

/** The parameters to check: the caller's, with the selection's for the person (`fromSelection`) */
function paramsToCheck(
    command: CommandDefinition<never>,
    params: unknown,
    surface: CommandSurface,
): unknown {
    if (surface !== "person" || !command.fromSelection) return params;
    if (params !== undefined && (typeof params !== "object" || params === null))
        return params;
    const given = (params ?? {}) as Record<string, unknown>;
    const fromSelection = command.fromSelection() as Record<string, unknown>;
    const filled: Record<string, unknown> = { ...given };
    for (const [key, value] of Object.entries(fromSelection))
        if (filled[key] === undefined) filled[key] = value;
    return filled;
}

/** The result after a commit when something past it failed: what was done, and that a check failed */
function committedAnyway(step?: string): CommandSuccess {
    return succeed(tolgee.t("commands.results.applied"), {
        ...(step === undefined ? {} : { step }),
        warnings: [
            {
                code: CHECK_FAILED,
                message: tolgee.t("commands.warnings.checkFailed"),
            },
        ],
    });
}

/** The parameters, checked against the command's schema, or the `invalid_params` refusal */
function parseParams<P extends Record<string, unknown>>(
    command: CommandDefinition<P>,
    params: unknown,
    surface: CommandSurface,
): { data: P } | { refusal: CommandRefusal } {
    const untyped = command as unknown as CommandDefinition<never>;
    return checkParams(command.params, paramsToCheck(untyped, params, surface));
}

/**
 * `params` checked against `schema`, or the `invalid_params` refusal naming the first parameter at
 * fault (never the SDK's or zod's own text). For agent tools outside the registry too.
 */
export function checkParams<P>(
    schema: z.ZodType<P>,
    params: unknown,
): { data: P } | { refusal: CommandRefusal } {
    const parsed = schema.safeParse(params);
    if (parsed.success) return { data: parsed.data };
    const issue = parsed.error.issues[0] as unknown as ParamIssue;
    const param = paramOf(issue);
    const expected = expectedOf(issue);
    return {
        refusal: refuse(
            "invalid_params",
            param === undefined
                ? tolgee.t("commands.refusals.invalidParamsAll")
                : tolgee.t("commands.refusals.invalidParams", { param }),
            {
                ...(param === undefined ? {} : { param }),
                ...(expected === undefined ? {} : { expected }),
            },
            parsed.error,
        ),
    };
}

/** `result` with the command's validators' warnings (ADR 0022 §4.6); a throw is `check_failed` */
async function withValidatorWarnings<P extends Record<string, unknown>>(
    command: CommandDefinition<P>,
    params: P,
    result: CommandResult,
    ctx: CommandContext,
): Promise<CommandResult> {
    if (!result.ok || ctx.dryRun || !command.validate) return result;
    let warnings: CommandWarning[];
    try {
        warnings = await command.validate(params, result, ctx);
    } catch (error) {
        console.error(`Command ${command.id}'s checks failed`, error);
        warnings = [checkFailedWarning()];
    }
    if (warnings.length === 0) return result;
    return withDetail(
        { ...result, warnings: [...(result.warnings ?? []), ...warnings] },
        details.get(result),
    );
}

/**
 * The result that leaves the renderer: `result` when it is valid and agrees with the commit;
 * after a commit, `ok: true` with `check_failed` when it doesn't; before one, `internal_error`.
 */
function checkedResult(
    commandId: string,
    result: CommandResult,
    committed: boolean,
    step?: string,
): CommandResult {
    if (!isValidResult(result)) {
        console.error(
            `Command ${commandId} returned a result that isn't JSON-safe or doesn't match its schema`,
            result,
        );
        return committed
            ? withDetail(committedAnyway(step), details.get(result))
            : refuse(
                  "internal_error",
                  tolgee.t("commands.refusals.internalError"),
              );
    }
    // A write that committed is a success, whatever the command said
    if (committed && !result.ok) {
        console.error(
            `Command ${commandId} refused after its write committed`,
            result,
        );
        return withDetail(committedAnyway(step), details.get(result));
    }
    return result;
}

/** What the command's undo step is called */
function stepLabelOf<P extends Record<string, unknown>>(
    command: CommandDefinition<P>,
    params: P,
): string {
    try {
        if (command.stepLabel) return command.stepLabel(params);
    } catch (error) {
        console.error(`Command ${command.id}'s step label failed`, error);
    }
    return commandTitle(command as unknown as CommandDefinition<never>);
}

function stepPageOf<P extends Record<string, unknown>>(
    command: CommandDefinition<P>,
    params: P,
): number | null {
    try {
        return command.stepPage?.(params) ?? null;
    } catch (error) {
        console.error(`Command ${command.id}'s step page failed`, error);
        return null;
    }
}

/**
 * Runs `command` with `params` and returns its result, never throwing. In order (ADR 0022 §4): the
 * mode allows it (`expert_only`); for an agent, the app isn't playing or in Preview; the
 * parameters are valid (`invalid_params`, naming the parameter); then the command's own checks,
 * its one write, its validators and its result. **The commit decides the result**: anything that
 * fails before the write commits is a refusal and nothing was written; once it has committed the
 * result is `ok: true`, and a failure after it (a throw, a result that isn't JSON-safe or doesn't
 * match the schema) is a `check_failed` warning. An unexpected error's message never reaches the
 * result.
 */
export async function runCommand<P extends Record<string, unknown>>(
    command: CommandDefinition<P>,
    params: unknown,
    {
        surface,
        dryRun = false,
        signal,
        agent,
        db = appDb,
    }: {
        surface: CommandSurface;
        dryRun?: boolean;
        signal?: AbortSignal;
        /** The agent's name as the app shows it (agent surface); its step is marked with it */
        agent?: string;
        db?: DbConnection;
    },
): Promise<CommandOutcome> {
    let committed = false;
    let step: string | undefined;
    let revision: number | undefined;
    const outcome = (result: CommandResult): CommandOutcome => ({
        result,
        detail: details.get(result),
        committed,
        ...(step === undefined ? {} : { step }),
        ...(revision === undefined ? {} : { revision }),
    });

    // Taken first: everything the command reads comes after it
    const revisionAtStart = showRevision();
    if (signal?.aborted)
        return outcome(
            refuse("cancelled", tolgee.t("commands.refusals.cancelled")),
        );
    const before = refusalBeforeRun(
        command as unknown as CommandDefinition<never>,
        surface,
    );
    if (before) return outcome(before);
    const parsed = parseParams(command, params, surface);
    if ("refusal" in parsed) return outcome(parsed.refusal);
    const formRefusal = expertFormRefusal(command, parsed.data);
    if (formRefusal) return outcome(formRefusal);

    const watched = watchCommits(db, {
        onCommit: () => {
            committed = true;
        },
        dryRun,
    });
    // Its one write is one named undo step, the agent's when an agent called (ADR 0022 §5)
    setStepDefaults(watched.db, {
        step: {
            actor:
                surface === "agent"
                    ? { kind: "agent", name: agent ?? commandAgentFallback() }
                    : PERSON,
            label: stepLabelOf(command, parsed.data),
            pageId: stepPageOf(command, parsed.data),
        },
        signal,
        onStep: (recorded) => {
            if (recorded.stepId) step = recorded.stepId;
            // Called inside the history lock, just before this write's own change notice
            revision = showRevision() + 1;
        },
    });
    const ctx: CommandContext = {
        db: watched.db,
        surface,
        dryRun,
        // On the plain connection: the watched one refuses a dry run's transactions
        ...(dryRun
            ? {
                  rehearse: (name, write) =>
                      rehearseWithHistory(db, name, write, { signal }),
              }
            : {}),
        signal,
        agent,
        committed: () => committed,
        revisionAtStart,
    };
    try {
        let result: CommandResult;
        try {
            result = await command.run(parsed.data, ctx);
        } catch (error) {
            // A bug in the command, for its tests to fail on: never turned into a result
            if (error instanceof TwoStepsError) throw error;
            // Logged for the developer, never sent: it can hold SQL, file paths or show data
            console.error(`Command ${command.id} failed`, error);
            if (committed)
                return { ...outcome(committedAnyway(step)), detail: error };
            return outcome(
                refuse(
                    "internal_error",
                    tolgee.t("commands.refusals.internalError"),
                    {},
                    error,
                ),
            );
        }
        result = await withValidatorWarnings(command, parsed.data, result, ctx);
        // The step's id goes only to the agent that made it, with what the step changed
        if (committed && step !== undefined && result.ok)
            result = await withStep(result, step, db);
        return outcome(checkedResult(command.id, result, committed, step));
    } finally {
        // Later writes through it (a toast's follow-up) are the person's own
        watched.close();
    }
}

/** `result` with its agent step's id and what the step changed (fork #1600) */
async function withStep(
    result: CommandSuccess,
    step: string,
    db: DbConnection,
): Promise<CommandSuccess> {
    const report = await reportOfStep(db, step);
    return withDetail(
        { ...result, step, ...(report ? { report } : {}) },
        details.get(result),
    );
}

/**
 * What agent step `stepId` changed (fork #1600), read under the history lock so no write is half
 * done; undefined when it can't be read, which never fails the call
 */
async function reportOfStep(
    db: DbConnection,
    stepId: string,
): Promise<StepReport | undefined> {
    try {
        return await withTimelineWriteLock(async () => {
            const location = locateStep(stepId);
            if (location.where === "unknown") return undefined;
            return await readStepReport(db, location.where, location.group);
        });
    } catch (error) {
        console.error("Reading a step's changes failed", error);
        return undefined;
    }
}

/** An agent's name when its call came without one ("An agent") */
export function commandAgentFallback(): string {
    return tolgee.t("agents.anAgent");
}

/** A warning for a post-commit check that failed, for commands that run their own validators */
export function checkFailedWarning(): CommandWarning {
    return {
        code: CHECK_FAILED,
        message: tolgee.t("commands.warnings.checkFailed"),
    };
}
