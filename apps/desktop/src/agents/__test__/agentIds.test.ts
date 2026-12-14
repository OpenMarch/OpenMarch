import { describe, expect, it } from "vitest";
import { z } from "zod";
import { whenSchema } from "@/commands/when";
import { agentCommandResultSchema } from "@/commands/result";
import {
    agentIdOverride,
    decodeAgentIds,
    encodeId,
    idKindAt,
    idSchema,
} from "../agentIds";
import { agentRefusal, agentResult } from "../agentResults";
import { SERVER_INSTRUCTIONS } from "@om-electron/main/agents/mcpServer";

/**
 * Typed ids at the agent boundary (council plan 2026-12-11): `m_41` and `pg_31` for agents,
 * integers inside the app.
 */

const params = z
    .object({
        marchers: z.array(idSchema("m")).length(2),
        when: whenSchema.optional(),
        note: z.string().optional(),
    })
    .strict();

describe("decoding an agent's ids", () => {
    it("turns prefixed strings into integers, inside arrays and unions", () => {
        expect(
            decodeAgentIds(params, {
                marchers: ["m_8", "m_9"],
                when: { page: "pg_0" },
                note: "pg_3 stays text",
            }),
        ).toEqual({
            value: {
                marchers: [8, 9],
                when: { page: 0 },
                note: "pg_3 stays text",
            },
        });
        // The other union form passes through
        expect(
            decodeAgentIds(params, {
                marchers: ["m_1", "m_2"],
                when: { context: "cx_abc" },
            }),
        ).toEqual({
            value: { marchers: [1, 2], when: { context: "cx_abc" } },
        });
    });

    it("refuses a bare number or the wrong kind, naming the full path", () => {
        expect(decodeAgentIds(params, { marchers: [8, "m_9"] })).toEqual({
            error: { path: "marchers.0", kind: "m" },
        });
        expect(
            decodeAgentIds(params, {
                marchers: ["m_1", "m_2"],
                when: { page: "m_5" },
            }),
        ).toEqual({ error: { path: "when.page", kind: "pg" } });
        expect(
            decodeAgentIds(params, {
                marchers: ["m_1", "m_2"],
                when: { page: 5 },
            }),
        ).toEqual({ error: { path: "when.page", kind: "pg" } });
    });

    it("decodes discriminated unions by their tag, records, tuples and preprocessed ids", () => {
        const tagged = z.discriminatedUnion("kind", [
            z.object({ kind: z.literal("page"), id: idSchema("pg") }),
            z.object({ kind: z.literal("marcher"), id: idSchema("m") }),
        ]);
        expect(decodeAgentIds(tagged, { kind: "marcher", id: "m_5" })).toEqual({
            value: { kind: "marcher", id: 5 },
        });
        expect(decodeAgentIds(tagged, { kind: "marcher", id: 5 })).toEqual({
            error: { path: "id", kind: "m" },
        });
        expect(
            decodeAgentIds(z.record(z.string(), idSchema("pg")), { a: "pg_3" }),
        ).toEqual({ value: { a: 3 } });
        expect(
            decodeAgentIds(z.tuple([idSchema("m"), idSchema("pg")]), [
                "m_1",
                "pg_2",
            ]),
        ).toEqual({ value: [1, 2] });
        expect(
            decodeAgentIds(
                z.preprocess((v) => v, idSchema("pg")),
                "pg_4",
            ),
        ).toEqual({ value: 4 });
    });

    it("decodes a union by the option of the value's shape, never passing ids undecoded", () => {
        // "all" or a list of marchers, as clear_positions and copy_positions take them
        const who = z.object({
            performers: z.union([
                z.literal("all"),
                z.array(idSchema("m")).min(1),
            ]),
        });
        expect(decodeAgentIds(who, { performers: ["m_8", "m_9"] })).toEqual({
            value: { performers: [8, 9] },
        });
        expect(decodeAgentIds(who, { performers: "all" })).toEqual({
            value: { performers: "all" },
        });
        // A bare number in the list is the list's id error, not a pass from the literal
        expect(decodeAgentIds(who, { performers: [8] })).toEqual({
            error: { path: "performers.0", kind: "m" },
        });
        expect(decodeAgentIds(who, { performers: ["m_8", "pg_2"] })).toEqual({
            error: { path: "performers.1", kind: "m" },
        });
        // A value no option takes is left for the command's own parsing
        expect(decodeAgentIds(who, { performers: "everyone" })).toEqual({
            value: { performers: "everyone" },
        });
        expect(decodeAgentIds(who, { performers: 8 })).toEqual({
            value: { performers: 8 },
        });

        // An id or a word: a wrong id names the id, the word passes
        const idOrWord = z.union([idSchema("pg"), z.enum(["first", "last"])]);
        expect(decodeAgentIds(idOrWord, "pg_3")).toEqual({ value: 3 });
        expect(decodeAgentIds(idOrWord, "last")).toEqual({ value: "last" });
        expect(decodeAgentIds(idOrWord, "m_3")).toEqual({
            error: { path: "(root)", kind: "pg" },
        });
        expect(decodeAgentIds(idOrWord, 3)).toEqual({
            error: { path: "(root)", kind: "pg" },
        });

        // A list of ids or a list of objects naming them: each by its own shape
        const lists = z.union([
            z.object({ page: idSchema("pg") }).strict(),
            z.array(idSchema("m")),
        ]);
        expect(decodeAgentIds(lists, ["m_1"])).toEqual({ value: [1] });
        expect(decodeAgentIds(lists, { page: "pg_1" })).toEqual({
            value: { page: 1 },
        });
        expect(decodeAgentIds(lists, { page: 1 })).toEqual({
            error: { path: "page", kind: "pg" },
        });
        // An optional union takes a missing value as it is
        expect(
            decodeAgentIds(
                z.object({ who: who.shape.performers.optional() }),
                {},
            ),
        ).toEqual({ value: {} });
    });

    it("finds the id kind of a parameter path, for refusals", () => {
        expect(idKindAt(params, ["when", "page"])).toBe("pg");
        expect(idKindAt(params, ["marchers"])).toBe("m");
        expect(idKindAt(params, ["marchers", "1"])).toBe("m");
        expect(idKindAt(params, ["note"])).toBeUndefined();
        // A path past an id isn't one: a union's object option isn't taken for its list of ids
        expect(idKindAt(params, ["marchers", "section"])).toBeUndefined();
        expect(idKindAt(params, ["when", "page", "x"])).toBeUndefined();
        const either = z.object({
            who: z.union([
                z.array(idSchema("m")),
                z.object({ section: z.string() }),
            ]),
        });
        expect(idKindAt(either, ["who", "section"])).toBeUndefined();
        expect(idKindAt(either, ["who", "0"])).toBe("m");
        expect(idKindAt(either, ["who"])).toBe("m");
        // A missing or null id says what it takes, never "a number"
        expect(
            agentRefusal(
                {
                    ok: false,
                    code: "invalid_params",
                    reason: "R.",
                    param: "when.page",
                    expected: "a number",
                },
                params,
            ),
        ).toMatchObject({ expected: "a page id like pg_31" });
        // An id whose kind can't be told is a bug: loud in tests
        expect(() =>
            agentRefusal(
                {
                    ok: false,
                    code: "not_found",
                    reason: "R.",
                    param: "note",
                    ids: [1],
                },
                params,
            ),
        ).toThrow(/id kind/);
        expect(() =>
            agentResult({ ok: true, summary: "S.", changed: { paths: [1] } }),
        ).toThrow(/id kind/);
        // Placed shapes have their own prefix (fork #1600 plan, step "Shapes")
        expect(
            agentResult({
                ok: true,
                summary: "S.",
                changed: {
                    shapes: [7],
                    removed_shapes: [8],
                    ended_shapes: [9],
                },
            }),
        ).toMatchObject({
            changed: {
                shapes: ["sh_7"],
                removed_shapes: ["sh_8"],
                ended_shapes: ["sh_9"],
            },
        });
        // A refusal can state its own id kind when its ids are a different kind than `param`
        const shapeParams = z.object({ shape: idSchema("sh") }).strict();
        const memberRefusal = agentRefusal(
            {
                ok: false,
                code: "locked",
                reason: "Locked.",
                param: "shape",
                ids: [3, 5],
                idsKind: "m",
            },
            shapeParams,
        );
        expect(memberRefusal).toEqual({
            ok: false,
            code: "locked",
            reason: "Locked.",
            param: "shape",
            ids: ["m_3", "m_5"],
        });
        expect("idsKind" in memberRefusal).toBe(false);
        // Without idsKind, `param: "shape"` still encodes as `sh_`
        expect(
            agentRefusal(
                {
                    ok: false,
                    code: "not_found",
                    reason: "Missing.",
                    param: "shape",
                    ids: [7],
                },
                shapeParams,
            ),
        ).toMatchObject({ ids: ["sh_7"] });
        // `expected` still uses `param`'s own kind even when `idsKind` is given
        expect(
            agentRefusal(
                {
                    ok: false,
                    code: "invalid_params",
                    reason: "Bad.",
                    param: "shape",
                    expected: "a number",
                    ids: [3],
                    idsKind: "m",
                },
                shapeParams,
            ),
        ).toMatchObject({
            expected: "a placed shape id like sh_41",
            ids: ["m_3"],
        });
        // Explicit `idsKind` also works when `param` is not an id parameter
        expect(
            agentRefusal(
                {
                    ok: false,
                    code: "edit_refused",
                    reason: "Refused.",
                    param: "note",
                    ids: [4],
                    idsKind: "m",
                },
                params,
            ),
        ).toMatchObject({ ids: ["m_4"] });
        // Cues have their own prefix (fork #1600 plan, step "Cues")
        expect(
            agentResult({
                ok: true,
                summary: "S.",
                changed: { cues: [3], removed_cues: [4] },
            }),
        ).toMatchObject({
            changed: { cues: ["cu_3"], removed_cues: ["cu_4"] },
        });
    });

    it("leaves what it doesn't know for the command's own parsing", () => {
        expect(decodeAgentIds(params, { extra: 1 })).toEqual({
            value: { extra: 1 },
        });
        expect(decodeAgentIds(params, null)).toEqual({ value: null });
    });

    it("lists ids as prefixed strings in the agent's schema", () => {
        const json = z.toJSONSchema(params, {
            target: "draft-2020-12",
            io: "input",
            override: agentIdOverride,
        }) as { properties: Record<string, { items?: unknown }> };
        expect(json.properties.marchers!.items).toMatchObject({
            type: "string",
            pattern: "^m_([1-9][0-9]*)$",
        });
    });
});

describe("encoding a command's result", () => {
    it("prefixes every id by its kind", () => {
        expect(
            agentResult({
                ok: true,
                summary: "Done.",
                target: { page: 3, start_beat: 9, end_beat: 17 },
                changed: {
                    marchers: [8],
                    removed_marchers: [9],
                    props: [10],
                    removed_props: [11],
                    pages: [3],
                },
                new_marchers: [
                    { id: 8, drill_number: "T1", section: "Trumpet" },
                ],
                new_props: [
                    {
                        id: 10,
                        drill_number: "PROP1",
                        name: "Riser",
                        kind: "prop",
                        model: null,
                    },
                ],
                warnings: [{ code: "w", message: "M.", ids: [8] }],
            }),
        ).toEqual({
            ok: true,
            summary: "Done.",
            target: { page: "pg_3", start_beat: 9, end_beat: 17 },
            changed: {
                marchers: ["m_8"],
                removed_marchers: ["m_9"],
                props: ["m_10"],
                removed_props: ["m_11"],
                pages: ["pg_3"],
            },
            new_marchers: [
                { id: "m_8", drill_number: "T1", section: "Trumpet" },
            ],
            new_props: [
                {
                    id: "m_10",
                    drill_number: "PROP1",
                    name: "Riser",
                    kind: "prop",
                    model: null,
                },
            ],
            warnings: [{ code: "w", message: "M.", ids: ["m_8"] }],
        });
        expect(
            agentResult(
                {
                    ok: false,
                    code: "not_found",
                    reason: "R.",
                    param: "when.page",
                    ids: [3],
                },
                params,
            ),
        ).toMatchObject({ ids: ["pg_3"] });
        expect(encodeId("m", 41)).toBe("m_41");
    });

    it("the server tells agents once what every tool shares", () => {
        for (const term of ["pg_31", "expect_revision", "get_context", "undo"])
            expect(SERVER_INSTRUCTIONS).toContain(term);
        // A page's id is not its name: new pages' names come back in `new_pages` (#1659's eval)
        expect(SERVER_INSTRUCTIONS).toContain("pg_3 may be page 7");
        expect(SERVER_INSTRUCTIONS).toContain("`new_pages`");
        // "4-to-5" is 2 of the field's 8-to-5 steps, not 4
        expect(SERVER_INSTRUCTIONS).toContain(
            "a 4-to-5 interval is spacing_steps 2",
        );
    });

    it("encodes new pages' ids as pages, keeping their names and counts", () => {
        const result = agentResult({
            ok: true,
            summary: "S.",
            changed: { pages: [4, 5] },
            new_pages: [
                { id: 4, name: "7", counts: 16 },
                { id: 5, name: "8", counts: 8 },
            ],
        });
        expect(result).toEqual({
            ok: true,
            summary: "S.",
            changed: { pages: ["pg_4", "pg_5"] },
            new_pages: [
                { id: "pg_4", name: "7", counts: 16 },
                { id: "pg_5", name: "8", counts: 8 },
            ],
        });
        expect(agentCommandResultSchema.safeParse(result).success).toBe(true);
    });
});
