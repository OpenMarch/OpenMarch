import type { z } from "zod";
import type { ActionId } from "@/shortcuts/definitions";
import type { DbConnection, DbTransaction } from "@/db-functions/types";
import type { CommandResult, CommandSuccess, CommandWarning } from "./result";

/**
 * Where a command was started. `person`: a key, the palette, a button or a panel in the editor.
 * `agent`: an outside agent's tool call (ADR 0022). They run the same code; the differences are
 * the ones the ADR names: an agent gets no parameter from the selection (§3), and is refused while
 * playing or in Preview, where the person's own controls are switched off instead (§4).
 */
export type CommandSurface = "person" | "agent";

/** What a command runs with, handed in rather than read from React (ADR 0022 §3) */
export interface CommandContext {
    /**
     * The connection to write through. Its transactions are watched: once one commits,
     * `committed()` is true and the result is `ok: true` whatever fails afterwards (§4.7). A
     * command writes in one `transactionWithHistory` on it, never on the global `db`.
     */
    readonly db: DbConnection;
    readonly surface: CommandSurface;
    /**
     * Work out the result without writing anything (#612's Keep / Discard proposal, later). The
     * result says `dryRun: true`.
     */
    readonly dryRun: boolean;
    /**
     * Only on a dry run, where `db` refuses to open a transaction: runs `write` with the commit's
     * own checks and always rolls it back (`rehearseWithHistory`). `writeStep` uses it.
     */
    readonly rehearse?: <R>(
        name: string,
        write: (tx: DbTransaction) => Promise<R>,
    ) => Promise<R>;
    /** Set when the caller gives up (an agent's client hangs up); checked between steps */
    readonly signal?: AbortSignal;
    /** The agent's name as the app shows it, on the agent surface */
    readonly agent?: string;
    /** Whether this run's write has committed */
    committed(): boolean;
    /**
     * The show's revision when the call arrived, before the command read anything (ADR 0022
     * amendment 2026-12-10): an agent's write checks it again inside the write, so nothing that
     * changed while the command was reading or computing goes unseen
     */
    readonly revisionAtStart?: number;
}

/** What a command's agent tool looks like (ADR 0022 §3, Implementation notes > Tools and results) */
export interface ForAgents {
    /** The tool's snake_case name. Part of an outside API: renaming it breaks people's agents */
    readonly name: string;
    /** i18n key of the tool's title */
    readonly titleKey: string;
    /** i18n key of when to use it, written for a model */
    readonly descriptionKey: string;
    /** True when it overwrites or deletes; false when it only adds */
    readonly destructive: boolean;
    /** True where running it again with the same parameters changes nothing */
    readonly idempotent: boolean;
    /**
     * Parameters an agent must give that the person's surfaces may leave out (they fill them
     * from the timeline): listed as required in the agent's schema
     */
    readonly required?: readonly string[];
    /**
     * Asks the person before anything happens (ADR 0022, 2026-12-11 amendment, decision 11): the
     * tool returns `status: "waiting_for_person"` with a `request_id`
     */
    readonly requiresPerson?: boolean;
}

/**
 * A command: typed parameters in, a JSON-safe result out, runnable without React. Keys, the palette
 * and the app's panels call it through `runCommand`; an agent will too, once #1504 lists the ones
 * flagged `forAgents`. Its checks, write and result are its own; `runCommand` adds the shared ones
 * (mode, parameters, the commit boundary, the result check).
 */
export interface CommandDefinition<P extends Record<string, unknown>> {
    /** Stable id, camelCase like the registry's actions */
    readonly id: string;
    /**
     * The parameters, as a strict zod object: unknown keys are refused. Agents get its JSON Schema
     * (`agentToolOf`). Every parameter an agent must give is required here; the selection fills
     * in only on the person's surfaces (`fromSelection`).
     */
    readonly params: z.ZodType<P>;
    /** The registry action whose key and palette entry run this command, if any */
    readonly actionId?: ActionId;
    /**
     * Refused in Basic with `expert_only` (agents); the person's surfaces don't offer it there. A
     * function when only some parameters need Expert (beats across a page edge, say)
     */
    readonly expertOnly?: boolean | ((params: P) => boolean);
    /** The agent tool, when it is one. Only commands with this are listed to agents */
    readonly forAgents?: ForAgents;
    /** Whether it writes. Read-only commands skip the playing and Preview checks */
    readonly writes: boolean;
    /**
     * What its undo step is called ("Color brass red"), shown in Undo and the history list. The
     * command's title when left out.
     */
    readonly stepLabel?: (params: P) => string;
    /** The page its step changed, for the history list; none when left out */
    readonly stepPage?: (params: P) => number | null;
    /**
     * Parameters taken from what the person has selected, for the person's surfaces only: a
     * missing parameter is filled from here before the parameters are checked. Never for agents,
     * so a selection changed while an agent works can't redirect its call (ADR 0022 §3).
     */
    readonly fromSelection?: () => Partial<P>;
    /**
     * Does the work: its own checks (ids exist, the edit is allowed here), then at most one
     * `transactionWithHistory` on `ctx.db`, then the result. A refusal before the write returns
     * `refuse(…)`; a throw before the commit becomes `internal_error`, after it `check_failed`.
     */
    readonly run: (params: P, ctx: CommandContext) => Promise<CommandResult>;
    /**
     * Checks the show after a successful write, reading only (ADR 0022 §4.6): out of bounds,
     * overlapping marchers (#1505). Their warnings join the result; they never fail the call, and
     * one that throws becomes a `check_failed` warning. Not run on a dry run.
     */
    readonly validate?: (
        params: P,
        result: CommandSuccess,
        ctx: CommandContext,
    ) => Promise<CommandWarning[]>;
}

/** Any command, for lists */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyCommand = CommandDefinition<any>;
