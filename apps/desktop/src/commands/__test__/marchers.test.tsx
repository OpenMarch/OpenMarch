/* eslint-disable max-lines-per-function */
import { afterEach, beforeAll, beforeEach, expect, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TolgeeProvider } from "@tolgee/react";
import { asc, eq } from "drizzle-orm";
import tolgee from "@/global/singletons/Tolgee";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import {
    getCurrentUndoGroup,
    performRedo,
    performUndo,
    transactionWithHistory,
} from "@/db-functions/history";
import { readStepReport } from "@/db-functions/historyReport";
import {
    listHistorySteps,
    resetHistorySteps,
} from "@/db-functions/historySteps";
import { createItems } from "@/db-functions/items";
import {
    createMarchers,
    deleteMarchers,
    getMarchers,
    updateMarchers,
    type NewMarcherArgs,
} from "@/db-functions/marcher";
import {
    _createTagsInTransaction,
    createMarcherTags,
} from "@/db-functions/tag";
import { dbMarcherToMarcher } from "@/global/classes/Marcher";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import { useIsPlayingStore } from "@/stores/IsPlayingStore";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import {
    startTimelineResolver,
    stopTimelineResolver,
    timelineResolverSettled,
    useTimelineResolverStore,
} from "@/timeline/timelineStore";
import { readShowTiming } from "@/timeline/showTiming";
import { pageFlags } from "@/timeline/timelinePlayhead";
import MarcherForm from "@/components/marcher/MarcherForm";
import { AgentRequestCardBody } from "@/agents/AgentRequestCard";
import {
    CLICK_GUARD_MS,
    resetAgentRequests,
    useAgentRequestStore,
} from "@/agents/agentRequestStore";
import { allAgentTools } from "@/agents/agentTools";
import { showClosed, showOpened } from "@/agents/openShow";
import type { AgentCall } from "@/agents/protocol";
import { runAgentCall } from "@/agents/runAgentCall";
import { placePerformersCommand } from "../arrange";
import { setEquipmentCommand } from "../cues";
import { setHoldCommand } from "../holds";
import { addMarchersCommand, removeMarchersCommand } from "../marchers";
import { setPathCommand } from "../paths";
import { placeShapeCommand } from "../placeShape";
import { agentCommandResultSchema, isValidResult } from "../result";
import { runCommand } from "../runCommand";

/**
 * `add_marchers` (normal undoable edit) and `remove_marchers` (destructive person-confirm
 * request card) for agents (fork #1505 / #357).
 */

beforeAll(async () => {
    await tolgee.run();
});

beforeEach(() => {
    resetHistorySteps();
    resetAgentRequests();
});

afterEach(() => {
    cleanup();
    stopTimelineResolver();
    showClosed();
    resetAgentRequests();
    useEditorModeStore.setState({ mode: "expert" });
    useIsPlayingStore.setState({ isPlaying: false });
    usePreviewModeStore.setState({ isPreview: false });
});

const tools = () =>
    new Map(allAgentTools().map((tool) => [tool.listing.name, tool]));

let callSeq = 0;
const makeCall = (
    tool: string,
    args: unknown,
    client = "Claude Desktop",
    requester = `socket:${client}`,
): AgentCall => ({
    callId: `m_${++callSeq}`,
    tool,
    args,
    client,
    requester,
});

const signal = () => new AbortController().signal;

const Providers = ({ children }: { children: React.ReactNode }) => {
    const qc = new QueryClient({
        defaultOptions: { queries: { retry: false } },
    });
    return (
        <QueryClientProvider client={qc}>
            <TolgeeProvider tolgee={tolgee} fallback="Loading...">
                {children}
            </TolgeeProvider>
        </QueryClientProvider>
    );
};

const pageStarting = async (db: DbConnection, start: number) =>
    pageFlags((await readShowTiming(db)).pages).find(
        (f) => f.range?.start === start,
    )!.page.id;

describeDbTests("add_marchers command and agent tool", (it) => {
    it("adds marchers by section, count, prefix, start_number, metadata, and position in one undo step, visible to read tools", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const show = showOpened("Fall Show");
        const beforeRows = await getMarchers({ db });
        const beforeTrumpets = beforeRows.filter(
            (m) => m.section === "Trumpet",
        ).length;
        const beforeFlutes = beforeRows.filter(
            (m) => m.section === "Flute",
        ).length;
        const beforeDms = beforeRows.filter(
            (m) => m.section === "Drum Major",
        ).length;
        const maxT = beforeRows
            .filter((m) => m.drill_prefix === "T")
            .reduce((max, m) => Math.max(max, m.drill_order), 0);
        const groupBefore = await getCurrentUndoGroup(db);

        const res = await runAgentCall(
            makeCall("add_marchers", {
                show: show.id,
                marchers: [
                    { section: "Trumpet", count: 3 },
                    {
                        section: "Flute",
                        count: 2,
                        drill_prefix: "FL",
                        start_number: 10,
                        year: "Senior",
                    },
                    {
                        section: "Drum Major",
                        name: "Jordan",
                        notes: "Center podium",
                        position: { x_steps: 0, y_steps: -4 },
                    },
                ],
            }),
            tools(),
            signal(),
        );

        expect(res.result).toMatchObject({
            ok: true,
            summary: "Added 6 marchers.",
            step: expect.stringMatching(/^st_/),
            show: { id: show.id, name: "Fall Show" },
        });
        expect(agentCommandResultSchema.safeParse(res.result).success).toBe(
            true,
        );

        const body = res.result as {
            changed: { marchers: string[] };
            new_marchers: {
                id: string;
                drill_number: string;
                section: string;
            }[];
            step: string;
        };
        expect(body.changed.marchers).toHaveLength(6);
        for (const id of body.changed.marchers) {
            expect(id).toMatch(/^m_[1-9][0-9]*$/);
        }
        expect(body.new_marchers.map((m) => m.drill_number)).toEqual([
            `T${maxT + 1}`,
            `T${maxT + 2}`,
            `T${maxT + 3}`,
            "FL10",
            "FL11",
            "DM1",
        ]);
        expect(body.new_marchers.map((m) => m.section)).toEqual([
            "Trumpet",
            "Trumpet",
            "Trumpet",
            "Flute",
            "Flute",
            "Drum Major",
        ]);

        // Exactly one undo step, named for the agent
        expect(await getCurrentUndoGroup(db)).toBe(groupBefore + 1);
        expect(listHistorySteps().undo[0]).toMatchObject({
            actor: { kind: "agent", name: "Claude Desktop" },
            label: "Add 6 marchers",
            stepId: body.step,
        });

        // get_show_summary, list_marchers, and get_page_positions all see what was added
        const summaryRes = await runAgentCall(
            makeCall("get_show_summary", {}),
            tools(),
            signal(),
        );
        expect(summaryRes.result).toMatchObject({
            ok: true,
            marcher_count: beforeRows.length + 6,
        });
        const sections = (
            summaryRes.result as {
                sections: { section: string; count: number }[];
            }
        ).sections;
        expect(sections).toEqual(
            expect.arrayContaining([
                { section: "Trumpet", count: beforeTrumpets + 3 },
                { section: "Flute", count: beforeFlutes + 2 },
                { section: "Drum Major", count: beforeDms + 1 },
            ]),
        );

        const listRes = await runAgentCall(
            makeCall("list_marchers", {}),
            tools(),
            signal(),
        );
        const listed = (
            listRes.result as {
                marchers: {
                    id: string;
                    drill_number: string;
                    drill_prefix: string;
                    drill_order: number;
                    name: string | null;
                    section: string;
                    year: string | null;
                    notes: string | null;
                }[];
            }
        ).marchers;
        const dm = listed.find((m) => m.drill_number === "DM1");
        expect(dm).toMatchObject({
            id: body.new_marchers[5]!.id,
            drill_prefix: "DM",
            drill_order: 1,
            name: "Jordan",
            section: "Drum Major",
            notes: "Center podium",
        });
        const fl10 = listed.find((m) => m.drill_number === "FL10");
        expect(fl10).toMatchObject({
            drill_prefix: "FL",
            drill_order: 10,
            year: "Senior",
        });

        // Explicit starting position is reflected on page 0 (Home)
        const homePage = (summaryRes.result as { pages: { id: string }[] })
            .pages[0]!;
        const posRes = await runAgentCall(
            makeCall("get_page_positions", { page: homePage.id }),
            tools(),
            signal(),
        );
        const positions = (
            posRes.result as {
                positions: { id: string; x_steps: number; y_steps: number }[];
            }
        ).positions;
        expect(positions.find((p) => p.id === dm!.id)).toMatchObject({
            x_steps: 0,
            y_steps: -4,
        });

        // One undo removes all 6 marchers
        await performUndo(db);
        expect(await getMarchers({ db })).toHaveLength(beforeRows.length);
    });

    it("matches the person's real MarcherForm add path (numbering gaps, section homes, and step report)", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);

        // Seed a gap: TR1 and TR3 already exist so the next free numbers are TR2, TR4, TR5
        await createMarchers({
            db,
            newMarchers: [
                { section: "Trumpet", drill_prefix: "TR", drill_order: 1 },
                { section: "Trumpet", drill_prefix: "TR", drill_order: 3 },
            ],
        });
        await timelineResolverSettled();

        const existingBefore = (await getMarchers({ db })).map(
            dbMarcherToMarcher,
        );

        // 1) Drive the person's real MarcherForm UI to build the exact NewMarcherArgs[]
        const user = userEvent.setup();
        const captured = vi.fn<(m: NewMarcherArgs[]) => void>();
        render(
            <MarcherForm
                hideInfoNote
                skipSidebarContent
                wizardMode
                existingMarchers={existingBefore}
                onMarchersCreate={captured}
            />,
            { wrapper: Providers },
        );

        const quantityInput = screen.getByLabelText(
            /quantity/i,
        ) as HTMLInputElement;
        await user.tripleClick(quantityInput);
        await user.keyboard("3");

        const prefixInput = screen.getByLabelText(
            /drill prefix/i,
        ) as HTMLInputElement;
        await user.tripleClick(prefixInput);
        await user.keyboard("TR");

        await user.click(screen.getByTestId("create-marcher-button"));
        expect(captured).toHaveBeenCalledTimes(1);
        const personArgs = captured.mock.calls[0]![0];
        expect(
            personArgs.map((m) => `${m.drill_prefix}${m.drill_order}`),
        ).toEqual(["TR2", "TR4", "TR5"]);

        // Run the person's real DB write, capture created rows + report, then undo it
        const personCreated = await createMarchers({
            db,
            newMarchers: personArgs,
        });
        const personGroup = await getCurrentUndoGroup(db);
        const personReport = await readStepReport(db, "undo", personGroup);
        const personRows = (await getMarchers({ db }))
            .filter((m) => personCreated.some((c) => c.id === m.id))
            .map(({ section, drill_prefix, drill_order, home_x, home_y }) => ({
                section,
                drill_prefix,
                drill_order,
                home_x,
                home_y,
            }));
        await performUndo(db);

        // 2) Now run `add_marchers` with the same parameters (`Other` section + prefix `TR`, count 3)
        const outcome = await runCommand(
            addMarchersCommand,
            {
                marchers: [{ section: "Other", drill_prefix: "TR", count: 3 }],
            },
            { surface: "agent", db },
        );
        expect(outcome.result.ok).toBe(true);
        expect(isValidResult(outcome.result)).toBe(true);
        const agentGroup = await getCurrentUndoGroup(db);
        const agentReport = await readStepReport(db, "undo", agentGroup);
        const agentIds = (outcome.result as { changed: { marchers: number[] } })
            .changed.marchers;
        const agentRows = (await getMarchers({ db }))
            .filter((m) => agentIds.includes(m.id))
            .map(({ section, drill_prefix, drill_order, home_x, home_y }) => ({
                section,
                drill_prefix,
                drill_order,
                home_x,
                home_y,
            }));

        // Exact parity on rows, homes, and step report!
        expect(agentRows).toEqual(personRows);
        expect(agentReport).toEqual(personReport);
    });

    it("refuses duplicate start_number (including prop drill numbers), playing, Preview, and stale revisions", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const show = showOpened("Show");

        // Add a prop (gets PROP1); fixture already has Trumpet T1
        const beats = await db
            .select()
            .from(schema.beats)
            .orderBy(asc(schema.beats.position))
            .all();
        await createItems({
            db,
            newItems: [
                {
                    kind: "prop",
                    name: "Stage",
                    home: [100, 100],
                    beatId: beats[0]!.id,
                    geometry: {
                        outlineType: "rectangle",
                        width: 2,
                        depth: 2,
                    },
                },
            ],
        });

        const groupBefore = await getCurrentUndoGroup(db);

        // Existing performer's drill number
        const dupPerformer = await runAgentCall(
            makeCall("add_marchers", {
                show: show.id,
                marchers: [{ section: "Trumpet", start_number: 1 }],
            }),
            tools(),
            signal(),
        );
        expect(dupPerformer.result).toMatchObject({
            ok: false,
            code: "edit_refused",
            param: "marchers.0.start_number",
        });

        // Existing prop's drill number (PROP1)
        const dupProp = await runAgentCall(
            makeCall("add_marchers", {
                show: show.id,
                marchers: [
                    { section: "Other", drill_prefix: "PROP", start_number: 1 },
                ],
            }),
            tools(),
            signal(),
        );
        expect(dupProp.result).toMatchObject({
            ok: false,
            code: "edit_refused",
            param: "marchers.0.start_number",
        });

        // Duplicate start_number within the same call
        const dupInCall = await runAgentCall(
            makeCall("add_marchers", {
                show: show.id,
                marchers: [
                    {
                        section: "Trumpet",
                        drill_prefix: "ZZ",
                        start_number: 5,
                    },
                    {
                        section: "Trumpet",
                        drill_prefix: "ZZ",
                        start_number: 5,
                    },
                ],
            }),
            tools(),
            signal(),
        );
        expect(dupInCall.result).toMatchObject({
            ok: false,
            code: "edit_refused",
            param: "marchers.1.start_number",
        });

        // Playing
        useIsPlayingStore.setState({ isPlaying: true });
        const whilePlaying = await runAgentCall(
            makeCall("add_marchers", {
                show: show.id,
                marchers: [{ section: "Trumpet" }],
            }),
            tools(),
            signal(),
        );
        expect(whilePlaying.result).toMatchObject({
            ok: false,
            code: "playing",
        });
        useIsPlayingStore.setState({ isPlaying: false });

        // Preview
        usePreviewModeStore.setState({ isPreview: true });
        const inPreview = await runAgentCall(
            makeCall("add_marchers", {
                show: show.id,
                marchers: [{ section: "Trumpet" }],
            }),
            tools(),
            signal(),
        );
        expect(inPreview.result).toMatchObject({
            ok: false,
            code: "read_only_view",
        });
        usePreviewModeStore.setState({ isPreview: false });

        // Stale revision
        const summary = await runAgentCall(
            makeCall("get_show_summary", {}),
            tools(),
            signal(),
        );
        const rev = (summary.result as { show: { revision: number } }).show
            .revision;
        const stale = await runAgentCall(
            makeCall("add_marchers", {
                show: show.id,
                expect_revision: rev - 1,
                marchers: [{ section: "Trumpet" }],
            }),
            tools(),
            signal(),
        );
        expect(stale.result).toMatchObject({
            ok: false,
            code: "stale_revision",
        });

        // Nothing was written by any refused call
        expect(await getCurrentUndoGroup(db)).toBe(groupBefore);
    });
});

describeDbTests("remove_marchers person-confirm request tool", (it) => {
    it("shows a destructive request card listing every marcher, enforces 400 ms guard and no default focus, and respects decline", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const show = showOpened("Fall Show");
        const added = await createMarchers({
            db,
            newMarchers: [
                {
                    section: "Trumpet",
                    drill_prefix: "TR",
                    drill_order: 1,
                    name: "Ada Lovelace",
                },
                {
                    section: "Flute",
                    drill_prefix: "FL",
                    drill_order: 2,
                },
            ],
        });
        const ids = added.map((m) => `m_${m.id}`);

        const res = await runAgentCall(
            makeCall("remove_marchers", { show: show.id, marchers: ids }),
            tools(),
            signal(),
        );
        expect(res.result).toMatchObject({
            ok: true,
            status: "waiting_for_person",
            request_id: expect.stringMatching(/^rq_/),
        });
        const requestId = (res.result as { request_id: string }).request_id;

        // Nothing removed yet
        const stillThere = await getMarchers({ db });
        expect(stillThere.some((m) => m.id === added[0]!.id)).toBe(true);
        expect(stillThere.some((m) => m.id === added[1]!.id)).toBe(true);

        // Render the request card and inspect its content, style, and focus
        const active = useAgentRequestStore.getState().active!;
        expect(active.destructive).toBe(true);
        render(<AgentRequestCardBody request={active} />, {
            wrapper: Providers,
        });

        expect(screen.getByTestId("agent-request-title")).toHaveTextContent(
            "Remove 2 marchers",
        );
        expect(screen.getByTestId("agent-request-detail")).toHaveTextContent(
            /every page of the show/i,
        );
        const itemsList = screen.getByTestId("agent-request-items");
        expect(itemsList).toHaveTextContent("FL2 · Flute");
        expect(itemsList).toHaveTextContent("TR1 · Ada Lovelace (Trumpet)");

        const approveBtn = screen.getByTestId("agent-request-approve");
        const declineBtn = screen.getByTestId("agent-request-decline");
        expect(approveBtn).toHaveTextContent("Remove 2 marchers");
        // Destructive red button style
        expect(approveBtn.className).toContain("bg-red");
        // Neither button is auto-focused
        expect(document.activeElement).not.toBe(approveBtn);
        expect(document.activeElement).not.toBe(declineBtn);

        // Untrusted click and too-early click (< 400 ms) are ignored
        const now = active.createdAt;
        const untrusted = await useAgentRequestStore
            .getState()
            .approve(requestId, {
                trusted: false,
                now: now + CLICK_GUARD_MS + 10,
            });
        expect(untrusted).toEqual({ acted: false, ignored: "untrusted" });

        const tooEarly = await useAgentRequestStore
            .getState()
            .approve(requestId, {
                trusted: true,
                now: now + CLICK_GUARD_MS - 50,
            });
        expect(tooEarly).toEqual({ acted: false, ignored: "too_early" });

        // Decline after 400 ms wakes wait_for_request and removes nothing
        const waitPromise = runAgentCall(
            makeCall("wait_for_request", {
                request_id: requestId,
                timeout_ms: 5000,
            }),
            tools(),
            signal(),
        );
        const declined = useAgentRequestStore.getState().decline(requestId, {
            trusted: true,
            now: Date.now() + CLICK_GUARD_MS + 50,
        });
        expect(declined).toEqual({ acted: true, status: "declined" });

        const waited = await waitPromise;
        expect(waited.result).toMatchObject({
            ok: true,
            request_id: requestId,
            status: "declined",
        });
        expect(
            (await getMarchers({ db })).some((m) => m.id === added[0]!.id),
        ).toBe(true);
    });

    it("re-checks at approval time and refuses if a listed marcher was deleted or edited before approval", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const show = showOpened("Fall Show");
        const [m1, m2] = await createMarchers({
            db,
            newMarchers: [
                {
                    section: "Trumpet",
                    drill_prefix: "TR",
                    drill_order: 1,
                    name: "Alice",
                },
                {
                    section: "Trumpet",
                    drill_prefix: "TR",
                    drill_order: 2,
                    name: "Bob",
                },
            ],
        });

        // Case 1: m1 is renamed before the person clicks Approve -> refused with stale_revision
        const req1 = await runAgentCall(
            makeCall("remove_marchers", {
                show: show.id,
                marchers: [`m_${m1!.id}`, `m_${m2!.id}`],
            }),
            tools(),
            signal(),
        );
        const id1 = (req1.result as { request_id: string }).request_id;
        await updateMarchers({
            db,
            modifiedMarchers: [{ id: m1!.id, name: "Alicia" }],
        });
        const approve1 = await useAgentRequestStore.getState().approve(id1, {
            trusted: true,
            now: Date.now() + CLICK_GUARD_MS + 50,
        });
        expect(approve1).toEqual({ acted: true, status: "failed" });
        const wait1 = await runAgentCall(
            makeCall("wait_for_request", { request_id: id1, timeout_ms: 0 }),
            tools(),
            signal(),
        );
        expect(wait1.result).toMatchObject({
            ok: true,
            status: "failed",
            result: {
                ok: false,
                code: "stale_revision",
                param: "marchers",
                ids: [`m_${m1!.id}`],
            },
        });
        // Neither marcher was removed
        const after1 = await getMarchers({ db });
        expect(after1.some((m) => m.id === m1!.id)).toBe(true);
        expect(after1.some((m) => m.id === m2!.id)).toBe(true);

        // Case 2: m2 is deleted by the person before Approve -> refused with not_found
        const req2 = await runAgentCall(
            makeCall("remove_marchers", {
                show: show.id,
                marchers: [`m_${m1!.id}`, `m_${m2!.id}`],
            }),
            tools(),
            signal(),
        );
        const id2 = (req2.result as { request_id: string }).request_id;
        await deleteMarchers({ db, marcherIds: new Set([m2!.id]) });
        const approve2 = await useAgentRequestStore.getState().approve(id2, {
            trusted: true,
            now: Date.now() + CLICK_GUARD_MS + 50,
        });
        expect(approve2).toEqual({ acted: true, status: "failed" });
        const wait2 = await runAgentCall(
            makeCall("wait_for_request", { request_id: id2, timeout_ms: 0 }),
            tools(),
            signal(),
        );
        expect(wait2.result).toMatchObject({
            ok: true,
            status: "failed",
            result: {
                ok: false,
                code: "not_found",
                param: "marchers",
                ids: [`m_${m2!.id}`],
            },
        });
        // Case 3: Playback starts before Approve -> refused with playing, m1 still untouched
        const req3 = await runAgentCall(
            makeCall("remove_marchers", {
                show: show.id,
                marchers: [`m_${m1!.id}`],
            }),
            tools(),
            signal(),
        );
        const id3 = (req3.result as { request_id: string }).request_id;
        useIsPlayingStore.setState({ isPlaying: true });
        const approve3 = await useAgentRequestStore.getState().approve(id3, {
            trusted: true,
            now: Date.now() + CLICK_GUARD_MS + 50,
        });
        expect(approve3).toEqual({ acted: true, status: "failed" });
        const wait3 = await runAgentCall(
            makeCall("wait_for_request", { request_id: id3, timeout_ms: 0 }),
            tools(),
            signal(),
        );
        expect(wait3.result).toMatchObject({
            ok: true,
            status: "failed",
            result: { ok: false, code: "playing" },
        });
        useIsPlayingStore.setState({ isPlaying: false });
        expect((await getMarchers({ db })).some((m) => m.id === m1!.id)).toBe(
            true,
        );
    });

    it("refuses props, unknown ids, bare numbers, playing, and Preview", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const show = showOpened("Show");
        const [performer] = await getMarchers({ db });
        const beats = await db
            .select()
            .from(schema.beats)
            .orderBy(asc(schema.beats.position))
            .all();
        const [prop] = await createItems({
            db,
            newItems: [
                {
                    kind: "prop",
                    name: "Box",
                    home: [200, 200],
                    beatId: beats[0]!.id,
                    geometry: { outlineType: "rectangle", width: 2, depth: 2 },
                },
            ],
        });

        // Prop id refused as not a performer
        const propRes = await runAgentCall(
            makeCall("remove_marchers", {
                show: show.id,
                marchers: [`m_${prop!.marcher_id}`],
            }),
            tools(),
            signal(),
        );
        expect(propRes.result).toMatchObject({
            ok: false,
            code: "not_found",
            param: "marchers",
            ids: [`m_${prop!.marcher_id}`],
        });

        // Bare number refused with expected id format
        const bareRes = await runAgentCall(
            makeCall("remove_marchers", {
                show: show.id,
                marchers: [performer!.id],
            }),
            tools(),
            signal(),
        );
        expect(bareRes.result).toMatchObject({
            ok: false,
            code: "invalid_params",
            param: "marchers.0",
            expected: "a marcher or prop id like m_41",
        });

        // Playing
        useIsPlayingStore.setState({ isPlaying: true });
        const playingRes = await runAgentCall(
            makeCall("remove_marchers", {
                show: show.id,
                marchers: [`m_${performer!.id}`],
            }),
            tools(),
            signal(),
        );
        expect(playingRes.result).toMatchObject({
            ok: false,
            code: "playing",
        });
        useIsPlayingStore.setState({ isPlaying: false });

        // Preview
        usePreviewModeStore.setState({ isPreview: true });
        const previewRes = await runAgentCall(
            makeCall("remove_marchers", {
                show: show.id,
                marchers: [`m_${performer!.id}`],
            }),
            tools(),
            signal(),
        );
        expect(previewRes.result).toMatchObject({
            ok: false,
            code: "read_only_view",
        });
        usePreviewModeStore.setState({ isPreview: false });
        expect(useAgentRequestStore.getState().active).toBeNull();
    });

    it("on approval removes marchers in one undo step matching deleteMarchers, and Undo restores positions, paths, holds, cues, and tags completely", async ({
        db,
        marchersAndPages: _,
    }) => {
        await startTimelineResolver(db);
        const show = showOpened("Full Restore Show");
        const performers = await getMarchers({ db });
        const target = performers[0]!;
        const bystander = performers[1]!;

        const page1 = await pageStarting(db, 1);
        const page2 = await pageStarting(db, 9);
        const page3 = await pageStarting(db, 17);

        // Give `target` rich data across pages: positions, a curved path, a hold, a cue, and a tag
        expect(
            (
                await runCommand(
                    placePerformersCommand,
                    {
                        positions: [
                            { performer: target.id, x_steps: -8, y_steps: 12 },
                            {
                                performer: bystander.id,
                                x_steps: 8,
                                y_steps: 12,
                            },
                        ],
                        when: { page: page1 },
                    },
                    { surface: "agent", db },
                )
            ).result.ok,
        ).toBe(true);
        expect(
            (
                await runCommand(
                    placePerformersCommand,
                    {
                        positions: [
                            { performer: target.id, x_steps: 4, y_steps: 24 },
                        ],
                        when: { page: page2 },
                    },
                    { surface: "agent", db },
                )
            ).result.ok,
        ).toBe(true);
        expect(
            (
                await runCommand(
                    setPathCommand,
                    {
                        performers: [target.id],
                        when: { page: page2 },
                        points: [{ x_steps: -2, y_steps: 20, smooth: true }],
                    },
                    { surface: "agent", db },
                )
            ).result.ok,
        ).toBe(true);
        expect(
            (
                await runCommand(
                    setHoldCommand,
                    {
                        performers: [target.id],
                        when: { page: page3 },
                        style: "mark_time",
                    },
                    { surface: "agent", db },
                )
            ).result.ok,
        ).toBe(true);
        expect(
            (
                await runCommand(
                    setEquipmentCommand,
                    {
                        performers: [target.id],
                        equipment: "rifle",
                        at: { page: page2, count: 1 },
                    },
                    { surface: "agent", db },
                )
            ).result.ok,
        ).toBe(true);
        // Shape membership: target and three others in a circle on page 1
        expect(
            (
                await runCommand(
                    placeShapeCommand,
                    {
                        performers: performers.slice(0, 4).map((m) => m.id),
                        when: { page: page1 },
                        shape: {
                            kind: "circle",
                            center: { x_steps: 0, y_steps: 40 },
                            radius_steps: 6,
                        },
                    },
                    { surface: "agent", db },
                )
            ).result.ok,
        ).toBe(true);
        const [tag] = await transactionWithHistory(db, "addTag", (tx) =>
            _createTagsInTransaction({
                tx,
                newTags: [{ name: "Solo", description: null }],
            }),
        );
        await createMarcherTags({
            db,
            newMarcherTags: [{ marcher_id: target.id, tag_id: tag!.id }],
        });
        await timelineResolverSettled();

        const snapshotDb = async () => {
            await timelineResolverSettled();
            const resolver = useTimelineResolverStore.getState().resolver!;
            const marcherRow = await db
                .select()
                .from(schema.marchers)
                .where(eq(schema.marchers.id, target.id))
                .get();
            const assignments = await db
                .select()
                .from(schema.timeline_assignments)
                .where(eq(schema.timeline_assignments.marcher_id, target.id))
                .orderBy(asc(schema.timeline_assignments.id))
                .all();
            const transitions = await db
                .select()
                .from(schema.timeline_transitions)
                .orderBy(asc(schema.timeline_transitions.id))
                .all();
            const cues = await db
                .select()
                .from(schema.cues)
                .orderBy(asc(schema.cues.id))
                .all();
            const cueMarchers = await db
                .select()
                .from(schema.cue_marchers)
                .orderBy(asc(schema.cue_marchers.id))
                .all();
            const marcherTags = await db
                .select()
                .from(schema.marcher_tags)
                .where(eq(schema.marcher_tags.marcher_id, target.id))
                .all();
            const heldMarks = await db
                .select()
                .from(schema.timeline_held_marks)
                .orderBy(asc(schema.timeline_held_marks.id))
                .all();
            const shapeRecipes = await db
                .select()
                .from(schema.timeline_shape_recipes)
                .orderBy(asc(schema.timeline_shape_recipes.id))
                .all();
            const shapeRecipeMarchers = await db
                .select()
                .from(schema.timeline_shape_recipe_marchers)
                .orderBy(asc(schema.timeline_shape_recipe_marchers.id))
                .all();
            const positions = [0, 9, 13, 17, 25].map((beat) =>
                resolver.positionAt(target.id, beat),
            );
            return {
                marcherRow,
                assignments,
                transitions,
                cues,
                cueMarchers,
                marcherTags,
                heldMarks,
                shapeRecipes,
                shapeRecipeMarchers,
                positions,
            };
        };

        const before = await snapshotDb();
        expect(before.marcherRow).toBeDefined();
        expect(before.assignments.length).toBeGreaterThan(0);
        expect(before.cues.length).toBeGreaterThan(0);
        expect(before.marcherTags).toHaveLength(1);
        expect(before.heldMarks.length).toBeGreaterThan(0);
        expect(
            before.shapeRecipeMarchers.some((r) => r.marcher_id === target.id),
        ).toBe(true);

        // Request removal via `remove_marchers`, then approve after 400 ms
        const groupBefore = await getCurrentUndoGroup(db);
        const req = await runAgentCall(
            makeCall("remove_marchers", {
                show: show.id,
                marchers: [`m_${target.id}`],
            }),
            tools(),
            signal(),
        );
        const requestId = (req.result as { request_id: string }).request_id;
        const waitPromise = runAgentCall(
            makeCall("wait_for_request", {
                request_id: requestId,
                timeout_ms: 5000,
            }),
            tools(),
            signal(),
        );

        const approved = await useAgentRequestStore
            .getState()
            .approve(requestId, {
                trusted: true,
                now: Date.now() + CLICK_GUARD_MS + 50,
            });
        expect(approved).toEqual({ acted: true, status: "done" });

        const waited = await waitPromise;
        expect(waited.result).toMatchObject({
            ok: true,
            status: "done",
            result: {
                ok: true,
                summary: "Removed 1 marcher.",
                changed: { removed_marchers: [`m_${target.id}`] },
                step: expect.stringMatching(/^st_/),
            },
        });
        expect(await getCurrentUndoGroup(db)).toBe(groupBefore + 1);
        expect(listHistorySteps().undo[0]).toMatchObject({
            actor: { kind: "agent", name: "Claude Desktop" },
            label: "Remove a marcher",
        });
        const agentReport = await readStepReport(db, "undo", groupBefore + 1);

        // Verify target, its assignments, its emptied cue, and its tag are all gone
        expect(
            (await getMarchers({ db })).some((m) => m.id === target.id),
        ).toBe(false);
        expect(
            await db
                .select()
                .from(schema.timeline_assignments)
                .where(eq(schema.timeline_assignments.marcher_id, target.id))
                .all(),
        ).toHaveLength(0);
        expect(await db.select().from(schema.cues).all()).toHaveLength(0);
        expect(
            await db
                .select()
                .from(schema.marcher_tags)
                .where(eq(schema.marcher_tags.marcher_id, target.id))
                .all(),
        ).toHaveLength(0);

        // One Undo restores EVERYTHING identically
        await performUndo(db);
        const afterUndo = await snapshotDb();
        expect(afterUndo).toEqual(before);

        // Redo removes them again, and a second Undo restores them again
        await performRedo(db);
        expect(
            (await getMarchers({ db })).some((m) => m.id === target.id),
        ).toBe(false);
        await performUndo(db);
        expect(await snapshotDb()).toEqual(before);

        // Parity with person's own `deleteMarchers`: same step report!
        await deleteMarchers({ db, marcherIds: new Set([target.id]) });
        const personGroup = await getCurrentUndoGroup(db);
        const personReport = await readStepReport(db, "undo", personGroup);
        expect(agentReport).toEqual(personReport);
    });

    it("refuses to remove anyone the card didn't list", async ({
        db,
        marchersAndPages: _,
    }) => {
        const [listed, extra] = await getMarchers({ db });
        const snapshot = {
            id: listed!.id,
            drill_prefix: listed!.drill_prefix,
            drill_order: listed!.drill_order,
            name: listed!.name ?? null,
            section: listed!.section,
        };
        const { result } = await runCommand(
            removeMarchersCommand,
            { marchers: [listed!.id, extra!.id], expected: [snapshot] },
            { surface: "person", db },
        );
        expect(result).toMatchObject({ ok: false, code: "invalid_params" });
        expect((await getMarchers({ db })).map((m) => m.id)).toEqual(
            expect.arrayContaining([listed!.id, extra!.id]),
        );
    });
});
