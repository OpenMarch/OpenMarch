import { expect } from "vitest";
import { asc } from "drizzle-orm";
import { FieldProperties } from "@openmarch/core";
import {
    CLICK_GUARD_MS,
    useAgentRequestStore,
} from "@/agents/agentRequestStore";
import { allAgentTools } from "@/agents/agentTools";
import { showOpened } from "@/agents/openShow";
import type { AgentCall } from "@/agents/protocol";
import { runAgentCall } from "@/agents/runAgentCall";
import { readMoves } from "@/commands/moveEdits";
import { runCommand } from "@/commands/runCommand";
import type { AnyCommand } from "@/commands/types";
import {
    getCurrentUndoGroup,
    performRedo,
    performUndo,
} from "@/db-functions/history";
import { readStepReport } from "@/db-functions/historyReport";
import { readHeldMarks } from "@/db-functions/timelineHeldMarks";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags } from "@/timeline/timelinePlayhead";
import {
    startTimelineResolver,
    timelineResolverSettled,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import { schema, type DbConnection } from "./base";

/** Shared agent-call and show-fixture helpers for command and agent tool tests. */

export const agentToolMap = () =>
    new Map(allAgentTools().map((tool) => [tool.listing.name, tool]));

let callSeq = 0;

export const makeAgentCall = (
    tool: string,
    args: unknown,
    client = "Claude Desktop",
    requester = `socket:${client}`,
): AgentCall => ({
    callId: `ag_${++callSeq}`,
    tool,
    args,
    client,
    requester,
});

export const callAgentTool = (
    tool: string,
    args: unknown,
    client = "Claude Desktop",
) =>
    runAgentCall(
        makeAgentCall(tool, args, client),
        agentToolMap(),
        new AbortController().signal,
    ).then((r) => r.result);

export async function readTestField(
    db: DbConnection,
): Promise<FieldProperties> {
    const row = await db
        .select({ json_data: schema.field_properties.json_data })
        .from(schema.field_properties)
        .get();
    return new FieldProperties(JSON.parse(row!.json_data));
}

export async function readFirstBeatId(db: DbConnection): Promise<number> {
    return (await db
        .select({ id: schema.beats.id })
        .from(schema.beats)
        .orderBy(asc(schema.beats.position))
        .get())!.id;
}

// ---------------------------------------------------------------------------------------------
// Structure tools (pages, moves): the person's edit and the agent's, and request cards

export const flagsOf = async (db: DbConnection) =>
    pageFlags((await readShowTiming(db)).pages);

export const pageStarting = async (db: DbConnection, start: number) =>
    (await flagsOf(db)).find((f) => f.range?.start === start)!.page.id;

/** The move over exactly `start`–`end` */
export const moveOver = async (db: DbConnection, start: number, end: number) =>
    (await readMoves(db)).moves.find((m) => m.start === start && m.end === end)!
        .id;

export type ToolResult = Record<string, unknown> & { ok: boolean };

/** Opens a show and returns a caller for its agent tools, and page ids by first beat */
export async function openShowForTools(db: DbConnection) {
    await startTimelineResolver(db);
    const show = showOpened("Show");
    const call = (tool: string, args: Record<string, unknown>) =>
        callAgentTool(tool, { show: show.id, ...args }) as Promise<ToolResult>;
    const pg = async (start: number) => `pg_${await pageStarting(db, start)}`;
    return { call, pg };
}

/** Pages, moves, assignments, holds and `marcherIds`' positions at every page end */
export async function showSnapshot(
    db: DbConnection,
    marcherIds = [1, 2, 3, 4],
) {
    await timelineResolverSettled();
    const flags = await flagsOf(db);
    const pages = flags.map((f) => ({
        id: f.page.id,
        name: f.page.name,
        isSubset: f.page.isSubset,
        notes: f.page.notes ?? null,
        range: f.range,
    }));
    const timelines = (await db.select().from(schema.timelines).all())
        .map((t) => `${t.name ?? ""}:${t.start_beat}-${t.end_beat}`)
        .sort();
    const assignments = (
        await db.select().from(schema.timeline_assignments).all()
    )
        .map((a) => `${a.marcher_id}:${a.start_beat}-${a.end_beat}:L${a.layer}`)
        .sort();
    const holds = (await readHeldMarks(db))
        .map((h) => `${h.marcherId}:${h.start}-${h.end}:${h.style ?? ""}`)
        .sort();
    const resolver = useTimelineResolverStore.getState().resolver!;
    const positions = marcherIds.map((id) =>
        flags.map((f) => resolver.positionAt(id, f.range?.end ?? 0)),
    );
    return { pages, timelines, assignments, holds, positions };
}

/**
 * The person's edit and the agent's make the same show and the same undo step, the agent's
 * result is whole (no `check_failed`), and it undoes, redoes and undoes cleanly. Leaves the
 * agent's edit applied.
 */
export async function expectSameEdit(
    db: DbConnection,
    person: () => Promise<unknown>,
    byAgent: () => Promise<ToolResult>,
) {
    const initial = await showSnapshot(db);
    const g0 = await getCurrentUndoGroup(db);
    await person();
    expect(await getCurrentUndoGroup(db)).toBe(g0 + 1);
    const personReport = await readStepReport(db, "undo", g0 + 1);
    const personState = await showSnapshot(db);
    await performUndo(db);
    expect(await showSnapshot(db)).toEqual(initial);

    const g1 = await getCurrentUndoGroup(db);
    const res = await byAgent();
    expect(res.ok, JSON.stringify(res)).toBe(true);
    expect(JSON.stringify(res)).not.toContain("check_failed");
    expect(await getCurrentUndoGroup(db)).toBe(g1 + 1);
    expect(await readStepReport(db, "undo", g1 + 1)).toEqual(personReport);
    expect(await showSnapshot(db)).toEqual(personState);
    for (const [step, state] of [
        [performUndo, initial],
        [performRedo, personState],
        [performUndo, initial],
        [performRedo, personState],
    ] as const) {
        await step(db);
        expect(await showSnapshot(db)).toEqual(state);
    }
    return res;
}

/** A dry run refuses exactly as the write does, and neither writes */
export async function expectSameRefusal(
    db: DbConnection,
    command: AnyCommand,
    params: unknown,
    write: () => Promise<ToolResult>,
    expected: Record<string, unknown>,
) {
    const group = await getCurrentUndoGroup(db);
    const dry = await runCommand(command, params, {
        surface: "agent",
        db,
        dryRun: true,
    });
    const wrote = await write();
    expect(wrote).toMatchObject({ ok: false, ...expected });
    expect(dry.result).toMatchObject({
        ok: false,
        code: wrote.code,
        reason: wrote.reason,
    });
    expect(await getCurrentUndoGroup(db)).toBe(group);
}

/** Opens a request card and returns its id and lines */
export async function openCard(
    call: (tool: string, args: Record<string, unknown>) => Promise<ToolResult>,
    tool: string,
    args: Record<string, unknown>,
) {
    const req = await call(tool, args);
    expect(req, JSON.stringify(req)).toMatchObject({
        ok: true,
        status: "waiting_for_person",
    });
    const active = useAgentRequestStore.getState().active!;
    expect(active.destructive).toBe(true);
    return { id: req.request_id as string, lines: active.detailItems ?? [] };
}

/** The person approves the card; returns what the waiting agent gets */
export async function approveCard(requestId: string) {
    const waited = callAgentTool("wait_for_request", {
        request_id: requestId,
        timeout_ms: 5000,
    });
    await useAgentRequestStore.getState().approve(requestId, {
        trusted: true,
        now: Date.now() + CLICK_GUARD_MS + 50,
    });
    return (await waited) as {
        ok: boolean;
        status: string;
        result: ToolResult;
    };
}
