/* eslint-disable max-lines-per-function */
import { afterEach, describe, expect, it as unit } from "vitest";
import { eq } from "drizzle-orm";
import type { SpanInfo, TimelineSnapshot } from "@openmarch/core";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { getCurrentUndoGroup } from "@/db-functions/history";
import { queryClient } from "@/global/queryClient";
import { fieldPropertiesQueryOptions } from "@/hooks/queries/useFieldProperties";
import { setHoldCommand, unsetKeyframesCommand } from "@/commands/holds";
import { addMarchersCommand } from "@/commands/marchers";
import { setPathCommand } from "@/commands/paths";
import { placeShapeCommand } from "@/commands/placeShape";
import { runCommand } from "@/commands/runCommand";
import { readTempo, setTempoCommand } from "@/commands/setTempo";
import { setTimeSignatureCommand } from "@/commands/setTimeSignature";
import {
    getWorkspaceSettingsParsed,
    updateWorkspaceSettingsParsed,
} from "@/db-functions/workspaceSettings";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { laneSegments } from "@/tempo/setTempoPlan";
import { setRehearsalMark, writeMarks } from "@/tempo/tempoWrites";
import { readShowTiming } from "@/timeline/showTiming";
import { timelineStepSize } from "@/timeline/timelinePaths";
import { pageFlags } from "@/timeline/timelinePlayhead";
import {
    startTimelineResolver,
    stopTimelineResolver,
    timelineResolverSettled,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import { allAgentTools } from "../agentTools";
import { openShow, showClosed, showOpened } from "../openShow";
import { runAgentCall } from "../runAgentCall";
import { laneIndex, MOTION_ROW_CAP, moveOf } from "../tools/motionTools";

/**
 * `get_music` and `get_motion` as agents call them. The show is `marchersAndPages`: Home and
 * pages of 8 counts; the second page's box is beats 9 to 17, the third's 17 to 25.
 */

afterEach(() => {
    stopTimelineResolver();
    showClosed();
    useTimelineSelectionStore.getState().reset();
    useEditorModeStore.setState({ mode: "expert" });
});

type Result = Record<string, unknown> & { ok: boolean };

/** A read tool's call, as an agent makes it (reads take no `show`) */
async function callAgent(tool: string, args: Record<string, unknown>) {
    if (!openShow()) showOpened("Show");
    const tools = new Map(allAgentTools().map((t) => [t.listing.name, t]));
    return (
        await runAgentCall(
            {
                callId: "c1",
                tool,
                args,
                client: "Test Agent",
            },
            tools,
            new AbortController().signal,
        )
    ).result as Result;
}

const edit = async (
    db: DbConnection,
    command: Parameters<typeof runCommand>[0],
    params: unknown,
) => {
    const { result } = await runCommand(command, params, {
        surface: "agent",
        db,
    });
    expect(result.ok, JSON.stringify(result)).toBe(true);
    await timelineResolverSettled();
};

const flagsOf = async (db: DbConnection) =>
    pageFlags((await readShowTiming(db)).pages);

const pageStarting = async (db: DbConnection, start: number) =>
    (await flagsOf(db)).find((f) => f.range?.start === start)!.page.id;

/** A move as the person isolates it on the timeline */
const isolate = () =>
    useTimelineSelectionStore.setState({
        isolation: {
            timelineId: 1,
            start: 9,
            end: 17,
            restore: { startBeat: 0, playheadBeat: 0 },
        },
    });

const rows = (result: Result) => result.performers as Record<string, unknown>[];

describeDbTests("get_music", (it) => {
    it("reads measures, time signatures, tempos, rehearsal marks and fermatas as Edit music shows them", async ({
        db,
        marchersAndPages: _,
    }) => {
        const page2 = await pageStarting(db, 9);
        await edit(db, setTimeSignatureCommand, {
            measure: 3,
            time_signature: "7/8",
            grouping: "3+2+2",
            only_this_measure: true,
        });
        await edit(db, setTempoCommand, {
            range: { first_measure: 5, last_measure: 6 },
            bpm: 144,
        });
        const { data } = await readTempo(db);
        const m4 = data.measures.find((m) => m.number === 4)!;
        await setRehearsalMark({ measure: m4, mark: "B" });
        const fermata = m4.start + 1;
        await writeMarks({ holds: new Set([fermata]) });
        const group = await getCurrentUndoGroup(db);

        const music = await callAgent("get_music", {});
        expect(music.ok, JSON.stringify(music)).toBe(true);
        // Reading opens no step
        expect(await getCurrentUndoGroup(db)).toBe(group);
        const measures = music.measures as Record<string, unknown>[];
        expect(measures.map((m) => m.number)).toEqual(
            measures.map((_, i) => i + 1),
        );
        expect(measures[0]).toMatchObject({
            number: 1,
            counts: 4,
            time_signature: "4/4",
            page_count: 1,
        });
        expect(measures[1]).not.toHaveProperty("time_signature");
        // Set for that measure only: 7/8 counted 3+2+2, then 4/4 again
        expect(measures[2]).toMatchObject({
            time_signature: "7/8",
            grouping: "3+2+2",
            counts: 3,
        });
        expect(measures[3]).toMatchObject({
            time_signature: "4/4",
            rehearsal_mark: "B",
        });
        expect(measures[3]).not.toHaveProperty("grouping");
        const tempos = music.tempos as Record<string, unknown>[];
        expect(tempos).toContainEqual({
            start: { measure: 5, count: 1 },
            end: { measure: 6, count: 4 },
            bpm: 144,
            shape: "steady",
        });
        expect(music.fermatas).toEqual([
            {
                measure: 4,
                count: 2,
                seconds:
                    Math.round(
                        (await readTempo(db)).data.durations[fermata]! * 100,
                    ) / 100,
            },
        ]);

        // Only the second page: its measures, and the tempo over them
        const some = await callAgent("get_music", {
            when: { page: `pg_${page2}` },
        });
        const own = (some.measures as { page_id: string }[]).map(
            (m) => m.page_id,
        );
        expect(own.length).toBeGreaterThan(0);
        expect(own.length).toBeLessThan(measures.length);
        expect(own.every((id) => id === `pg_${page2}`)).toBe(true);
        // Measure 4 starts on that page now that measure 3 is shorter
        expect(some.fermatas).toEqual(music.fermatas);
        const later = await callAgent("get_music", {
            when: { page: `pg_${await pageStarting(db, 33)}` },
        });
        expect(later.fermatas).toEqual([]);
        expect(later.tempos).toEqual([
            expect.objectContaining({ shape: "steady" }),
        ]);
    });
});

describeDbTests("get_motion", (it) => {
    it("reads positions at any count with each marcher's state, move, hold, shape and step size", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const flags = await flagsOf(db);
        const home = flags[0]!.page.id;
        const page2 = await pageStarting(db, 9);
        const page3 = await pageStarting(db, 17);
        await edit(db, setHoldCommand, {
            performers: [1],
            when: { page: page2 },
            style: "mark_time",
        });
        await edit(db, placeShapeCommand, {
            performers: [3, 4, 5, 6],
            when: { page: page3 },
            shape: {
                kind: "circle",
                center: { x_steps: 0, y_steps: 40 },
                radius_steps: 6,
            },
        });
        const group = await getCurrentUndoGroup(db);
        const resolver = useTimelineResolverStore.getState().resolver!;
        const field = await queryClient.fetchQuery(
            fieldPropertiesQueryOptions(),
        );
        const byId = (result: Result) =>
            new Map(
                (result.performers as Record<string, unknown>[]).map((p) => [
                    p.id,
                    p,
                ]),
            );

        // Count 4 of the second page: beat 13, partway through its move
        const mid = await callAgent("get_motion", {
            at: { page: `pg_${page2}`, count: 4 },
        });
        expect(mid.ok, JSON.stringify(mid)).toBe(true);
        expect(await getCurrentUndoGroup(db)).toBe(group);
        expect(mid.at).toMatchObject({ beat: 13, page_id: `pg_${page2}` });
        const at13 = byId(mid);
        expect(at13.size).toBe(resolver.marcherIds().length);
        const [x, y] = resolver.positionAt(2, 13);
        expect(at13.get("m_2")).toMatchObject({
            x_steps:
                Math.round(
                    ((x - field.centerFrontPoint.xPixels) /
                        field.pixelsPerStep) *
                        100,
                ) / 100,
            y_steps:
                Math.round(
                    ((field.centerFrontPoint.yPixels - y) /
                        field.pixelsPerStep) *
                        100,
                ) / 100,
            state: "moving",
            move: {
                id: expect.stringMatching(/^mv_\d+$/),
                start_beat: 9,
                end_beat: 17,
                path: "straight",
            },
        });
        // The Inspector's step size for the page's move
        const { pages } = await readShowTiming(db);
        const index = pages.findIndex((p) => p.id === page2);
        const inspector = timelineStepSize({
            resolver,
            marcherId: 2,
            page: pages[index]!,
            previousPage: pages[index - 1],
            fieldProperties: field,
        })!.stepsPerFiveYards;
        expect(at13.get("m_2")!.step_size).toBe(
            Math.round(inspector * 10) / 10,
        );
        // Held through the page, with its style; no move, so no step size
        expect(at13.get("m_1")).toMatchObject({
            state: "held",
            hold: { start_beat: 9, end_beat: 17, style: "mark_time" },
        });
        expect(at13.get("m_1")).not.toHaveProperty("move");
        expect(at13.get("m_1")).not.toHaveProperty("step_size");

        // The third page's last count: where the circle's members land, in the shape
        const end3 = byId(
            await callAgent("get_motion", {
                at: { page: `pg_${page3}`, count: 8 },
                performers: ["m_3", "m_1"],
            }),
        );
        expect([...end3.keys()]).toEqual(["m_3", "m_1"]);
        expect(end3.get("m_3")).toMatchObject({ state: "defined" });
        expect(end3.get("m_3")!.shape).toMatch(/^sh_\d+$/);
        expect(end3.get("m_1")).not.toHaveProperty("shape");
        // The same spots get_page_positions reads at a page's end
        const positions = await callAgent("get_page_positions", {
            page: `pg_${page3}`,
        });
        const m3 = (positions.positions as { id: string }[]).find(
            (p) => p.id === "m_3",
        );
        expect(end3.get("m_3")).toMatchObject(m3!);

        // Home: everyone's starting spot, Defined
        const start = await callAgent("get_motion", {
            at: { page: `pg_${home}`, count: 0 },
            performers: ["m_2"],
        });
        expect(start.performers).toEqual([
            expect.objectContaining({ id: "m_2", state: "defined" }),
        ]);
        expect(
            (start.performers as Record<string, unknown>[])[0],
        ).not.toHaveProperty("step_size");

        // Unknown performers and counts outside the page are refused, naming them
        expect(
            await callAgent("get_motion", {
                at: { page: `pg_${page2}`, count: 4 },
                performers: ["m_999"],
            }),
        ).toMatchObject({
            ok: false,
            code: "not_found",
            param: "performers",
            ids: ["m_999"],
        });
        expect(
            await callAgent("get_motion", {
                at: { page: `pg_${page2}`, count: 9 },
            }),
        ).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "at.count",
        });
    });
});

describeDbTests("get_music, renumbered and partial", (it) => {
    it("reads pickups, renumbered measures, ramps and uneven tempos; reads only the pages named, even while a move is isolated", async ({
        db,
        marchersAndPages: _,
    }) => {
        // A pickup (the first measure is 0), and measure 4 renumbered 101
        await updateWorkspaceSettingsParsed({
            db,
            settings: {
                ...(await getWorkspaceSettingsParsed({ db })),
                measurementOffset: 0,
            },
        });
        const m4 = (await readTempo(db)).data.measures.find(
            (m) => m.number === 4,
        )!;
        await setRehearsalMark({ measure: m4, mark: "C" });
        await db
            .update(schema.measures)
            .set({ number_override: 101 })
            .where(eq(schema.measures.rehearsal_mark, "C"));
        await edit(db, setTempoCommand, {
            range: { first_measure: 101, last_measure: 102 },
            bpm: 100,
            to_bpm: 140,
        });
        // Measure 1 tapped unevenly
        const { beats } = await readShowTiming(db);
        const m1 = (await readTempo(db)).data.measures.find(
            (m) => m.number === 1,
        )!;
        for (const [k, seconds] of [0.5, 0.42, 0.61, 0.47].entries())
            await db
                .update(schema.beats)
                .set({ duration: seconds })
                .where(eq(schema.beats.id, beats[m1.start + k]!.id));

        const music = await callAgent("get_music", {});
        const measures = music.measures as Record<string, unknown>[];
        expect(measures.slice(0, 6).map((m) => m.number)).toEqual([
            0, 1, 2, 3, 101, 102,
        ]);
        expect(measures[4]).toMatchObject({ rehearsal_mark: "C" });
        expect(music.tempos).toEqual([
            {
                start: { measure: 0, count: 1 },
                end: { measure: 3, count: 4 },
                bpm: 120,
                to_bpm: 120,
                shape: "uneven",
            },
            {
                start: { measure: 101, count: 1 },
                end: { measure: 102, count: 4 },
                bpm: 100,
                to_bpm: 140,
                shape: "ramp",
            },
            expect.objectContaining({
                start: { measure: 103, count: 1 },
                bpm: 120,
                shape: "steady",
            }),
        ]);

        // Pages 2 and 4 only, not page 3 between them, while a move is isolated
        const page2 = await pageStarting(db, 9);
        const page4 = await pageStarting(db, 25);
        isolate();
        const some = await callAgent("get_music", {
            when: { pages: [`pg_${page2}`, `pg_${page4}`] },
        });
        expect(some.ok, JSON.stringify(some)).toBe(true);
        expect(
            (some.measures as Record<string, unknown>[]).map((m) => [
                m.number,
                m.page_id,
            ]),
        ).toEqual([
            [2, `pg_${page2}`],
            [3, `pg_${page2}`],
            [103, `pg_${page4}`],
            [104, `pg_${page4}`],
        ]);
        expect(
            (some.tempos as { shape: string }[]).map((t) => t.shape),
        ).toEqual(["uneven", "steady"]);
    });
});

describeDbTests("get_motion, round trips and paths", (it) => {
    it("gives back a page and count it takes again, reads Not defined and each path a performer walks, and caps only an unnamed read", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const home = (await flagsOf(db))[0]!.page;
        const page2 = await pageStarting(db, 9);
        const points = [
            { x_steps: -4, y_steps: 30 },
            { x_steps: 2, y_steps: 36, smooth: true },
            { x_steps: 8, y_steps: 30 },
        ];
        await edit(db, unsetKeyframesCommand, {
            performers: [7],
            when: { page: page2 },
        });
        // One marcher's own path, a loose group path (each keeps a copy), a placed shape's
        for (const performers of [[2], [3, 4]])
            await edit(db, setPathCommand, {
                performers,
                when: { page: page2 },
                points,
            });
        await edit(db, placeShapeCommand, {
            performers: [10, 11, 12, 13],
            when: { page: page2 },
            shape: {
                kind: "circle",
                center: { x_steps: 0, y_steps: 40 },
                radius_steps: 6,
            },
        });
        await edit(db, setPathCommand, {
            performers: [10, 11, 12, 13],
            when: { page: page2 },
            points,
        });

        // Beats 0 and 1 are Home, and beat 9 page 1's last count: each `at` read back reads the same
        for (const [beat, at] of [
            [0, { page_id: `pg_${home.id}`, count: 0 }],
            [1, { page_id: `pg_${home.id}`, count: 0 }],
            [9, { count: 8 }],
            [13, { page_id: `pg_${page2}`, count: 4 }],
        ] as const) {
            const read = await callAgent("get_motion", {
                at: { beat },
                performers: ["m_1"],
            });
            expect(read.at, `beat ${beat}`).toMatchObject(at);
            const { page_id, count } = read.at as {
                page_id: string;
                count: number;
            };
            const again = await callAgent("get_motion", {
                at: { page: page_id, count },
                performers: ["m_1"],
            });
            expect(again, `beat ${beat}`).toMatchObject({
                ok: true,
                at: read.at,
                performers: read.performers,
            });
        }

        const mid = new Map(
            rows(
                await callAgent("get_motion", {
                    at: { page: `pg_${page2}`, count: 4 },
                    performers: ["m_7", "m_2", "m_3", "m_4", "m_10", "m_1"],
                }),
            ).map((p) => [p.id, p]),
        );
        expect(mid.get("m_7")).toMatchObject({ state: "not_defined" });
        expect(mid.get("m_7")).not.toHaveProperty("move");
        expect(
            ["m_2", "m_3", "m_4", "m_10", "m_1"].map(
                (id) => (mid.get(id)!.move as { path: string }).path,
            ),
        ).toEqual(["drawn", "drawn", "drawn", "group", "straight"]);

        // Past 300 performers: the first 300 by id, unless they're named
        const added = MOTION_ROW_CAP - 76 + 10;
        await edit(db, addMarchersCommand, {
            marchers: [
                { section: "Trumpet", count: 100 },
                { section: "Flute", count: 100 },
                { section: "Snare", count: added - 200 },
            ],
        });
        const capped = await callAgent("get_motion", { at: { beat: 13 } });
        expect(rows(capped)).toHaveLength(MOTION_ROW_CAP);
        expect(capped.more).toBe(10);
        expect(rows(capped)[0]!.id).toBe("m_1");
        const everyone = useTimelineResolverStore
            .getState()
            .resolver!.marcherIds()
            .map((id) => `m_${id}`);
        const named = await callAgent("get_motion", {
            at: { beat: 13 },
            performers: everyone,
        });
        expect(rows(named)).toHaveLength(everyone.length);
        expect(named).not.toHaveProperty("more");
    });
});

describe("get_motion's path kinds", () => {
    const host = {
        transitions: {
            1: { id: 1, style: "direct", start: 9, end: 17 },
            2: { id: 2, style: "arc", start: 17, end: 25 },
            3: { id: 3, style: "follow_the_leader", start: 25, end: 33 },
        },
        lanes: {
            1: { transition: 1, slot: 0, route: 10, offset: null },
            2: { transition: 1, slot: 1, route: 11, offset: { x: 0, y: 0 } },
            3: { transition: 1, slot: 2, route: 11, offset: { x: 4, y: 0 } },
            4: { transition: 1, slot: 3, route: 12, offset: { x: 0, y: 0 } },
            5: { transition: 1, slot: 4, route: 13, offset: null },
        },
        routes: { 13: { exact: {} } },
    } as unknown as TimelineSnapshot;
    const span = (
        transitionId: number | null,
        slot: number,
        kind: SpanInfo["kind"] = "founding",
    ) => ({ transitionId, slot, kind }) as SpanInfo;
    const path = (s: SpanInfo) => moveOf(host, laneIndex(host), s)?.path;

    unit("matches how the resolver walks each span", () => {
        expect(
            [
                span(1, 0), // its own lane
                span(1, 1), // a lane of a route others walk too
                span(1, 3), // a one-lane route with an offset: a Detached or loose copy
                span(1, 4), // a recorded path
                span(1, 1, "join"), // joining a lane partway walks straight
                span(1, 9), // no lane
                span(2, 0),
                span(2, 0, "resume"), // an arc is walked whenever it starts
                span(3, 0),
                span(3, 0, "join"), // joining a trail partway walks straight
            ].map(path),
        ).toEqual([
            "drawn",
            "group",
            "drawn",
            "exact",
            "straight",
            "straight",
            "arc",
            "arc",
            "follow",
            "straight",
        ]);
        expect(moveOf(host, laneIndex(host), span(null, 0))).toBeUndefined();
    });
});

describe("laneSegments", () => {
    unit("reads the tempo lane's stretches as steady, ramp or uneven", () => {
        // Index 0 unused; changes at counts 1, 5 and 9
        const bpms = [0, 120, 120, 120, 120, 100, 110, 120, 130, 90, 140, 95];
        expect(laneSegments(bpms, new Set([1, 5, 9]))).toMatchObject([
            {
                from: 1,
                to: 5,
                bpmFrom: 120,
                bpmTo: 120,
                ramp: false,
                uneven: false,
            },
            {
                from: 5,
                to: 9,
                bpmFrom: 100,
                bpmTo: 130,
                ramp: true,
                uneven: false,
            },
            {
                from: 9,
                to: 12,
                bpmFrom: 90,
                bpmTo: 95,
                ramp: false,
                uneven: true,
            },
        ]);
    });
});
