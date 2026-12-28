import type { z } from "zod";
import type {
    AgentCommandResult,
    AgentRefusal,
    CommandRefusal,
    CommandResult,
} from "@/commands/result";
import {
    encodeId,
    encodeIds,
    expectedId,
    idKindAt,
    type IdKind,
} from "./agentIds";

/**
 * Command results as agents get them (council plan 2026-12-11): every id with its kind prefix.
 * Commands keep integer ids; this is the one place they are encoded on the way out. The kind of
 * an id is never guessed:
 * - `changed` is keyed by kind (`CHANGED_KINDS`);
 * - `new_pages` are pages;
 * - a refusal's `ids` take the kind of the parameter it names, read from the tool's parameter
 *   schema (`idKindAt`);
 * - a warning's `ids` are always marchers or props (`commandWarningSchema`).
 * An id whose kind can't be told is a bug in the command: it throws in tests and is logged
 * otherwise.
 */

/** The kind of the ids under each `changed` key */
const CHANGED_KINDS: Record<string, IdKind> = {
    marchers: "m",
    removed_marchers: "m",
    props: "m",
    removed_props: "m",
    pages: "pg",
    removed_pages: "pg",
    cues: "cu",
    removed_cues: "cu",
    shapes: "sh",
    removed_shapes: "sh",
    ended_shapes: "sh",
    tags: "tg",
    removed_tags: "tg",
    moves: "mv",
    removed_moves: "mv",
};

/** A kind that can't be told: loud in tests, logged in the app (and encoded as a marcher's) */
function unknownKind(what: string): IdKind {
    const message = `Agent result: can't tell the id kind of ${what}`;
    if (import.meta.env.VITEST) throw new Error(message);
    console.error(message);
    return "m";
}

/**
 * `refusal` as the agent gets it. With the tool's parameter `schema`, its `ids` take `idsKind`
 * when the refusal states one, else the kind of the parameter it names (`idKindAt`); `idsKind` is
 * stripped before leaving the app. An id parameter that was missing or in the wrong form says what
 * it takes (`expected`), never "a number".
 */
export function agentRefusal(
    refusal: CommandRefusal,
    schema?: z.ZodType,
): AgentRefusal {
    const { ids, idsKind, ...rest } = refusal;
    const paramKind =
        schema && refusal.param !== undefined
            ? idKindAt(schema, refusal.param.split("."))
            : undefined;
    // An id parameter that was missing or in the wrong form says what it takes, never "a
    // number"; a command's own `expected` (a count, say) stands
    const typeOnly =
        refusal.expected === undefined ||
        /^an? (number|string|null)/.test(refusal.expected);
    const out: AgentRefusal = {
        ...rest,
        ...(paramKind && refusal.code === "invalid_params" && typeOnly
            ? { expected: expectedId(paramKind) }
            : {}),
    };
    if (ids !== undefined)
        out.ids = encodeIds(
            idsKind ??
                paramKind ??
                unknownKind(`refusal param "${refusal.param ?? ""}"`),
            ids,
        );
    return out;
}

export function agentResult(
    result: CommandResult,
    schema?: z.ZodType,
): AgentCommandResult {
    if (!result.ok) return agentRefusal(result, schema);
    const {
        changed,
        new_pages,
        new_marchers,
        new_props,
        edited_marchers,
        warnings,
        target,
        ...rest
    } = result;
    const marchers = (list: { id: number }[]) =>
        list.map((marcher) => ({ ...marcher, id: encodeId("m", marcher.id) }));
    return {
        ...rest,
        ...(changed === undefined
            ? {}
            : {
                  changed: Object.fromEntries(
                      Object.entries(changed).map(([key, ids]) => [
                          key,
                          encodeIds(
                              CHANGED_KINDS[key] ??
                                  unknownKind(`changed.${key}`),
                              ids,
                          ),
                      ]),
                  ),
              }),
        ...(new_pages === undefined
            ? {}
            : {
                  new_pages: new_pages.map((page) => ({
                      ...page,
                      id: encodeId("pg", page.id),
                  })),
              }),
        ...(new_marchers === undefined
            ? {}
            : { new_marchers: marchers(new_marchers) }),
        ...(new_props === undefined ? {} : { new_props: marchers(new_props) }),
        ...(edited_marchers === undefined
            ? {}
            : { edited_marchers: marchers(edited_marchers) }),
        ...(warnings === undefined
            ? {}
            : {
                  warnings: warnings.map(({ ids, ...warning }) => ({
                      ...warning,
                      ...(ids === undefined
                          ? {}
                          : { ids: encodeIds("m", ids) }),
                  })),
              }),
        ...(target === undefined
            ? {}
            : {
                  target: {
                      ...target,
                      ...(target.page === undefined || target.page === null
                          ? {}
                          : { page: encodeId("pg", target.page) }),
                      ...(target.pages === undefined
                          ? {}
                          : { pages: encodeIds("pg", target.pages) }),
                  },
              }),
    } as AgentCommandResult;
}

/** The refusal for an id given in the wrong form */
export function idRefusal(
    path: string,
    kind: IdKind,
    reason: string,
): AgentRefusal {
    return {
        ok: false,
        code: "invalid_params",
        reason,
        param: path,
        expected: expectedId(kind),
    };
}
