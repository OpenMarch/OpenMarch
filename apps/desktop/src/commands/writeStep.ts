import tolgee from "@/global/singletons/Tolgee";
import { transactionWithHistory } from "@/db-functions/history";
import type { DbConnection, DbTransaction } from "@/db-functions/types";
import { showRevision } from "@/agents/showRevision";
import { timelineResolverSettled } from "@/timeline/timelineStore";
import { refuse, withDetail } from "./runCommand";
import { timelineRefusal } from "./timelineRefusals";
import type { CommandRefusal } from "./result";
import type { CommandContext } from "./types";

/**
 * A command's one undo step for the structure commands (pages, moves, tempo), with the checks
 * every agent write makes (ADR 0022 §4.5, amendment 2026-12-10): the show hasn't changed since the
 * call arrived, a refusal found inside the write rolls it back, and a write that changes nothing
 * adds no step.
 */

/** A refusal found inside the write: it rolls the write back and comes back as the result */
export class RefusedInWrite extends Error {
    constructor(readonly refusal: CommandRefusal) {
        super("Refused inside the write");
        this.name = "RefusedInWrite";
    }
}

/** Nothing to change: the write rolls back, adding no step, and `result` still comes back */
export class NothingChanged<R> extends Error {
    constructor(readonly result: R) {
        super("Nothing to change");
        this.name = "NothingChanged";
    }
}

class ChangedSinceCall extends Error {
    constructor() {
        super("The show changed since the call arrived");
        this.name = "ChangedSinceCall";
    }
}

/**
 * Which parameter a timeline refusal came in by: `marcherParam` when it names marchers, else
 * `param`, so the agent sees what to change
 */
interface RefusalParams {
    readonly marcherParam?: string;
    readonly param?: string;
}

/**
 * Runs `write` as the command's one undo step, or on a dry run rehearses it: the same write and
 * the same commit-time checks, always rolled back, so it refuses what the write would and ids it
 * returns for new rows don't exist. Throw `RefusedInWrite` inside it to refuse, and
 * `NothingChanged` to roll back without a step. A timeline refusal gets its parameter from
 * `params` (`RefusalParams`).
 */
export async function writeStep<R>(
    ctx: CommandContext,
    name: string,
    write: (tx: DbTransaction) => Promise<R>,
    params: RefusalParams = {},
): Promise<
    | { result: R; committed: true }
    | { result: R; committed: false }
    | { refusal: CommandRefusal }
> {
    // From when the call arrived (`runCommand`), before the command read anything
    const revision = ctx.revisionAtStart ?? showRevision();
    const checkedWrite = async (tx: DbTransaction) => {
        if (ctx.surface === "agent" && showRevision() !== revision)
            throw new ChangedSinceCall();
        return await write(tx);
    };
    try {
        if (ctx.dryRun) {
            if (!ctx.rehearse) throw new Error("A dry run can't write");
            const result = await ctx.rehearse(name, checkedWrite);
            return { result, committed: false };
        }
        const result = await transactionWithHistory(ctx.db, name, checkedWrite);
        // The next read sees the edit (ADR 0022 §4.6)
        await timelineResolverSettled();
        return { result, committed: true };
    } catch (error) {
        if (error instanceof NothingChanged)
            return { result: error.result as R, committed: false };
        // Past the commit, the write stands: the runner says so
        if (ctx.committed()) throw error;
        if (error instanceof RefusedInWrite) return { refusal: error.refusal };
        if (error instanceof ChangedSinceCall)
            return {
                refusal: refuse(
                    "stale_revision",
                    tolgee.t("commands.refusals.changedWhilePlanning"),
                ),
            };
        return { refusal: writeRefusal(error, params) };
    }
}

/** A timeline write's error as the refusal `writeStep` returns for it */
function writeRefusal(
    error: unknown,
    { marcherParam, param }: RefusalParams,
): CommandRefusal {
    const refusal = timelineRefusal(error);
    if (refusal.param !== undefined) return refusal;
    if (!refusal.ids)
        return param ? withDetail({ ...refusal, param }, error) : refusal;
    // Ids with no parameter can't be encoded for the agent: drop them unless we know which
    // parameter they came in by
    if (marcherParam)
        return withDetail({ ...refusal, param: marcherParam }, error);
    const { ids: _ids, ...rest } = refusal;
    return withDetail(rest, error);
}

type Refused = { refusal: CommandRefusal };

/** A command's summary: nothing changed, or `key`'s text, or on a dry run `dryKey`'s */
export const summaryOf = (
    ctx: CommandContext,
    changed: boolean,
    [key, dryKey]: readonly [string, string],
    values?: Record<string, string | number>,
): string =>
    tolgee.t(
        !changed ? "commands.results.unchanged" : ctx.dryRun ? dryKey : key,
        values,
    );

/**
 * A command's plan, then its write as one undo step: `plan` runs outside any write first and again
 * inside the write, so the write refuses what changed while it waited for the lock. A dry run
 * rehearses the write (`writeStep`), so it refuses what only the write or its commit finds. A db
 * check `plan` calls throws as it would in the write, and becomes the same refusal. Returns the
 * plan the write ran on (the dry run's, for a dry run) and, unless it was a dry run, what `write`
 * returned.
 */
export async function planAndWrite<P extends object, R>(
    ctx: CommandContext,
    name: string,
    plan: (db: DbConnection | DbTransaction) => Promise<P | Refused>,
    write: (tx: DbTransaction, planned: P) => Promise<R>,
    params: RefusalParams = {},
): Promise<Refused | { planned: P; written?: R; committed?: boolean }> {
    let planned: P | Refused;
    try {
        planned = await plan(ctx.db);
    } catch (error) {
        if (error instanceof RefusedInWrite) return { refusal: error.refusal };
        return { refusal: writeRefusal(error, params) };
    }
    if ("refusal" in planned) return planned as Refused;
    const step = await writeStep(
        ctx,
        name,
        async (tx) => {
            const now = await plan(tx);
            if ("refusal" in now)
                throw new RefusedInWrite((now as Refused).refusal);
            try {
                return { now, written: await write(tx, now) };
            } catch (error) {
                if (error instanceof NothingChanged)
                    throw new NothingChanged({
                        now,
                        written: error.result as R,
                    });
                throw error;
            }
        },
        params,
    );
    if ("refusal" in step) return step;
    const { now, written } = step.result;
    if (ctx.dryRun) return { planned: now };
    return { planned: now, written, committed: step.committed };
}
