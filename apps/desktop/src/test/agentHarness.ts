import { asc } from "drizzle-orm";
import { FieldProperties } from "@openmarch/core";
import { allAgentTools } from "@/agents/agentTools";
import type { AgentCall } from "@/agents/protocol";
import { runAgentCall } from "@/agents/runAgentCall";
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
