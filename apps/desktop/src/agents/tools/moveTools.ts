import { z } from "zod";
import tolgee from "@/global/singletons/Tolgee";
import { db } from "@/global/database/db";
import { withTimelineWriteLock } from "@/db-functions/history";
import {
    deleteMovesCommand,
    deleteMovesInput,
    moveDeletePlan,
    moveLabel,
    pageOfMove,
    readMoves,
    verifyListedMoves,
    type MoveSnapshot,
} from "@/commands/moveEdits";
import {
    deletePagesCommand,
    deletePagesInput,
    pageDeletePlan,
    verifyListedPages,
    type PageSnapshot,
} from "@/commands/pageDeletes";
import type { CommandRefusal } from "@/commands/result";
import { notFound } from "@/commands/runCommand";
import { encodeId, encodeIds, idSchema } from "../agentIds";
import { agentRefusal } from "../agentResults";
import {
    checkAgentParams,
    jsonSchemaOf,
    listingOf,
    readResultSchema,
    type AgentToolSpec,
} from "../agentTool";
import {
    createRemoveConfirmTool,
    formatRemoveMarcherLine,
} from "./marcherRequestTools";

/**
 * The show's moves and pages for agents (#357 wave 3): `list_moves` reads the moves with their
 * `mv_` ids, and `delete_moves` and `delete_pages` remove them only after the person approves the
 * request card (`createRemoveConfirmTool`), which lists every move or page and every performer
 * whose motion goes, checked again inside the write.
 */

// ---------------------------------------------------------------------------------------------
// list_moves

const listMovesParams = z
    .object({
        page: idSchema(
            "pg",
            "Only the moves over some of this page's counts, by id like pg_31.",
        ).optional(),
    })
    .strict();

const listMovesOutput = readResultSchema({
    moves: z.array(
        z
            .object({
                id: z.string(),
                name: z.string(),
                page: z.string().nullable(),
                start_beat: z.number(),
                end_beat: z.number(),
                members: z.array(z.string()),
            })
            .strict(),
    ),
});

async function runListMoves(args: Record<string, unknown>) {
    const parsed = checkAgentParams(listMovesParams, args);
    if ("refusal" in parsed) return { result: parsed.refusal };
    const show = await withTimelineWriteLock(() => readMoves(db));
    const { page } = parsed.data;
    const flag = show.flags.find((f) => f.page.id === page);
    if (page !== undefined && !flag)
        return {
            result: agentRefusal(
                notFound("page", [page]).refusal,
                listMovesParams,
            ),
        };
    const moves = show.moves
        .filter(
            (m) =>
                !flag ||
                (!!flag.range &&
                    m.start < flag.range.end &&
                    flag.range.start < m.end),
        )
        .sort((a, b) => a.start - b.start || a.end - b.end || a.id - b.id)
        .map((m) => {
            const own = pageOfMove(show, m);
            return {
                id: encodeId("mv", m.id),
                name: moveLabel(show, m),
                page: own ? encodeId("pg", own.id) : null,
                start_beat: m.start,
                end_beat: m.end,
                members: encodeIds(
                    "m",
                    [...m.marcherIds].sort((a, b) => a - b),
                ),
            };
        });
    return {
        result: {
            ok: true,
            summary: tolgee.t("agents.tools.listMoves.summary", {
                count: moves.length,
            }),
            moves,
        },
    };
}

export function listMovesTool(): AgentToolSpec {
    return {
        listing: listingOf({
            name: "list_moves",
            titleKey: "agents.tools.listMoves.title",
            descriptionKey: "agents.tools.listMoves.description",
            input: jsonSchemaOf(listMovesParams, "input"),
            output: listMovesOutput,
            readOnly: true,
            idempotent: true,
        }),
        output: listMovesOutput,
        takesShow: false,
        run: runListMoves,
    };
}

// ---------------------------------------------------------------------------------------------
// delete_moves and delete_pages

/** A card's list from the command's own plan, or its refusal as the agent gets it */
async function cardList<S>(
    plan: Promise<{ snapshots: S[] } | { refusal: CommandRefusal }>,
    schema: z.ZodType,
) {
    const planned = await plan;
    return "refusal" in planned
        ? { refusal: agentRefusal(planned.refusal, schema) }
        : planned;
}

/** The card's lines for one move: its name and counts, then everyone whose motion goes */
export const formatDeleteMoveLines = (move: MoveSnapshot): string[] => [
    tolgee.t("agents.request.deleteMoves.line", {
        move: move.label,
        count: move.performers.length,
    }),
    ...move.performers.map(formatRemoveMarcherLine),
];

export function deleteMovesTool(): AgentToolSpec {
    return createRemoveConfirmTool<"moves", MoveSnapshot>({
        toolName: "delete_moves",
        paramKey: "moves",
        params: deleteMovesInput,
        titleKey: "agents.tools.deleteMoves.title",
        descriptionKey: "agents.tools.deleteMoves.description",
        waitingSummaryKey: "agents.tools.deleteMoves.waiting",
        listChangedKey: "agents.tools.deleteMoves.listChanged",
        blockedChangedKey: "agents.request.blocked.movesChanged",
        command: deleteMovesCommand,
        loadSnapshots: (ids, schema) =>
            cardList(moveDeletePlan(db, ids), schema),
        verifySnapshots: (snapshots) => verifyListedMoves(db, snapshots),
        formatLine: formatDeleteMoveLines,
        cardCopy: () => ({
            titleKey: "agents.request.deleteMoves.title",
            detailKey: "agents.request.deleteMoves.detail",
            confirmLabelKey: "agents.request.deleteMoves.confirm",
        }),
    });
}

type DeletePagesInput = z.infer<typeof deletePagesInput>;

/** The card's lines for one page: the page, then everyone whose motion or hold on it goes */
const formatDeletePageLines = (page: PageSnapshot): string[] => [
    tolgee.t(
        page.performers.length + page.held.length > 0
            ? "agents.request.deletePages.lineWithMoves"
            : "agents.request.deletePages.line",
        {
            page: page.name,
            counts: page.counts,
            count: page.performers.length + page.held.length,
        },
    ),
    ...page.performers.map(formatRemoveMarcherLine),
    ...page.held.map((p) =>
        tolgee.t("agents.request.deletePages.heldLine", {
            performer: formatRemoveMarcherLine(p),
        }),
    ),
];

export function deletePagesTool(): AgentToolSpec {
    return createRemoveConfirmTool<"pages", PageSnapshot>({
        toolName: "delete_pages",
        paramKey: "pages",
        params: deletePagesInput,
        titleKey: "commands.deletePages.title",
        descriptionKey: "commands.deletePages.description",
        waitingSummaryKey: "agents.tools.deletePages.waiting",
        listChangedKey: "agents.tools.deletePages.listChanged",
        blockedChangedKey: "agents.request.blocked.pagesChanged",
        command: deletePagesCommand,
        loadSnapshots: (ids, schema, input) =>
            cardList(
                pageDeletePlan(db, ids, (input as DeletePagesInput).moves),
                schema,
            ),
        verifySnapshots: (snapshots, input) =>
            verifyListedPages(db, snapshots, (input as DeletePagesInput).moves),
        formatLine: formatDeletePageLines,
        cardCopy: (_, input) => ({
            titleKey: "agents.request.deletePages.title",
            detailKey:
                (input as DeletePagesInput).moves === "delete"
                    ? "agents.request.deletePages.detailWithMoves"
                    : "agents.request.deletePages.detail",
            confirmLabelKey: "agents.request.deletePages.confirm",
        }),
    });
}
