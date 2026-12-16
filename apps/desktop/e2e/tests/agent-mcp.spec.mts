// cspell:words modelcontextprotocol
import * as fs from "node:fs";
import * as path from "node:path";
import { expect, type ElectronApplication, type Page } from "@playwright/test";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { electronExecutable, mainFile, test } from "../fixtures.mjs";
import { seedShowSql, type SeedPosition } from "../browser/seed.mjs";

/**
 * End-to-end scripted MCP client test (no LLM) exercising the full desktop app stack:
 * real Electron app -> Settings > Experimental > AI agents -> Unix socket route ->
 * `--mcp-stdio` relay -> MCP Server -> CallQueue -> RendererBridge -> renderer tools ->
 * SQLite show database and visible React UI (AgentIndicator, AgentRequestCard, timeline).
 */

// Default _blank.dots college football field: centerFrontPoint (900, 959.9625), 11.25 px/step.
const CENTER_X = 900;
const FRONT_Y = 959.9625;
const PX_PER_STEP = 22.5 * 0.5;
const stepPos = (id: number, xSteps: number, ySteps: number): SeedPosition => [
    id,
    CENTER_X + xSteps * PX_PER_STEP,
    FRONT_Y - ySteps * PX_PER_STEP,
];

const SEED_MARCHERS = [
    { id: 1, section: "Trumpet", prefix: "T", order: 1 },
    { id: 2, section: "Trumpet", prefix: "T", order: 2 },
    { id: 3, section: "Trumpet", prefix: "T", order: 3 },
    { id: 4, section: "Trumpet", prefix: "T", order: 4 },
    { id: 5, section: "Color Guard", prefix: "G", order: 1 },
    { id: 6, section: "Color Guard", prefix: "G", order: 2 },
];

const SEED_POSITIONS: SeedPosition[][] = [
    // Page 0 (Home)
    [
        stepPos(1, -6, 12),
        stepPos(2, -2, 12),
        stepPos(3, 2, 12),
        stepPos(4, 6, 12),
        stepPos(5, -4, 28),
        stepPos(6, 4, 28),
    ],
    // Page 1 (beats 1..8)
    [
        stepPos(1, -6, 16),
        stepPos(2, -2, 16),
        stepPos(3, 2, 16),
        stepPos(4, 6, 16),
        stepPos(5, -4, 28),
        stepPos(6, 4, 28),
    ],
    // Page 2 (beats 9..16) — T1 moves 8 steps backfield so set_path has a real move
    [
        stepPos(1, -6, 24),
        stepPos(2, -2, 20),
        stepPos(3, 2, 20),
        stepPos(4, 6, 20),
        stepPos(5, -4, 28),
        stepPos(6, 4, 28),
    ],
];

test.skip(
    process.platform === "win32",
    "The --mcp-stdio Unix socket relay is macOS/Linux only per ADR 0022",
);

test.use({
    seedSql: seedShowSql({
        beats: 32,
        measureStarts: [1, 5, 9, 13, 17, 21, 25, 29],
        pageStarts: [1, 9],
        lastPageCounts: 8,
        marchers: SEED_MARCHERS,
        positions: SEED_POSITIONS,
    }),
});

type ToolPayload = Record<string, unknown>;

async function callTool(
    client: Client,
    name: string,
    args: Record<string, unknown> = {},
): Promise<{ payload: ToolPayload; isError: boolean }> {
    const response = await client.callTool({ name, arguments: args });
    const structured =
        "structuredContent" in response &&
        response.structuredContent &&
        typeof response.structuredContent === "object"
            ? (response.structuredContent as ToolPayload)
            : null;
    if (structured) {
        return { payload: structured, isError: Boolean(response.isError) };
    }
    const textPart =
        "content" in response && Array.isArray(response.content)
            ? response.content.find(
                  (part): part is { type: "text"; text: string } =>
                      typeof part === "object" &&
                      part !== null &&
                      "type" in part &&
                      part.type === "text" &&
                      "text" in part &&
                      typeof part.text === "string",
              )
            : undefined;
    if (!textPart) {
        throw new Error(
            `Tool ${name} returned neither structuredContent nor text`,
        );
    }
    return {
        payload: JSON.parse(textPart.text) as ToolPayload,
        isError: Boolean(response.isError),
    };
}

/**
 * Reads the show file inside Electron's main process so a second OS process
 * doesn't contend with the app's SQLite writes.
 */
const readShow = <T,>(
    app: ElectronApplication,
    databasePath: string,
    sql: string,
) =>
    app.evaluate(
        (_electron, [file, query]) => {
            const { DatabaseSync } = process.getBuiltinModule(
                "node:sqlite",
            ) as typeof import("node:sqlite");
            const reader = new DatabaseSync(file, { readOnly: true });
            try {
                return reader.prepare(query).all();
            } finally {
                reader.close();
            }
        },
        [databasePath, sql] as const,
    ) as Promise<T[]>;

async function enableAiAgentsInSettings(
    app: ElectronApplication,
    editorPage: Page,
    socketPath: string,
): Promise<void> {
    await editorPage.getByRole("tab", { name: "File" }).click();
    const [settings] = await Promise.all([
        app.waitForEvent("window"),
        editorPage.getByRole("button", { name: "App Settings" }).click(),
    ]);
    await settings.waitForLoadState("domcontentloaded");
    await expect(settings.getByRole("heading", { level: 1 })).toBeVisible();

    await settings
        .getByRole("button", { name: "Experimental", exact: true })
        .click();
    await expect(settings.getByTestId("experimental-agents")).toBeVisible();

    const toggle = settings.locator("#agents-enabled");
    await expect(toggle).toBeVisible();
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-checked", "true");

    // Wait for main's socket route to bind `<userDataDir>/agents/mcp.sock`.
    await expect
        .poll(() => fs.existsSync(socketPath), {
            timeout: 10_000,
            message: `Expected agents socket at ${socketPath}`,
        })
        .toBe(true);

    await settings.close();
    await editorPage.bringToFront();
    await app.evaluate(({ BrowserWindow }) => {
        const win = BrowserWindow.getAllWindows()[0];
        win?.focus();
        win?.webContents.focus();
    });
}

async function assertPersistedShowState(
    app: ElectronApplication,
    databasePath: string,
): Promise<void> {
    const dbPages = await readShow<{ id: number; start_beat: number }>(
        app,
        databasePath,
        "SELECT id, start_beat FROM pages ORDER BY start_beat ASC",
    );
    expect(dbPages).toHaveLength(4); // Home + Page 1 + Page 2 + added Page 3 (stale refusal added none)

    const dbRecipes = await readShow<{ id: number; kind: string }>(
        app,
        databasePath,
        "SELECT id, kind FROM timeline_shape_recipes",
    );
    expect(dbRecipes).toHaveLength(1);
    expect(dbRecipes[0]!.kind).toBe("circle");

    const dbRecipeMarchers = await readShow<{
        marcher_id: number;
        x: number;
        y: number;
    }>(
        app,
        databasePath,
        "SELECT marcher_id, x, y FROM timeline_shape_recipe_marchers ORDER BY marcher_id ASC",
    );
    expect(dbRecipeMarchers.map((r) => r.marcher_id)).toEqual([1, 2, 3, 4]);
    // Every placed trumpet should sit on the circle around (0, 20) steps.
    const expectedCenterX = CENTER_X;
    const expectedCenterY = FRONT_Y - 20 * PX_PER_STEP;
    const radiiSteps = dbRecipeMarchers.map(
        (m) =>
            Math.hypot(m.x - expectedCenterX, m.y - expectedCenterY) /
            PX_PER_STEP,
    );
    for (const r of radiiSteps) {
        expect(r).toBeCloseTo(radiiSteps[0]!, 1);
        expect(r).toBeGreaterThan(2);
    }

    const dbCues = await readShow<{
        type: string;
        value: string;
        beat_position: number;
        marcher_id: number;
    }>(
        app,
        databasePath,
        `SELECT c.type, c.value, b.position AS beat_position, cm.marcher_id
         FROM cues c
         JOIN beats b ON b.id = c.beat_id
         JOIN cue_marchers cm ON cm.cue_id = c.id
         WHERE c.type = 'equipment'
         ORDER BY cm.marcher_id ASC`,
    );
    expect(dbCues).toHaveLength(2);
    expect(dbCues.map((c) => c.marcher_id)).toEqual([5, 6]);
    expect(dbCues.every((c) => c.value === "builtin:equipment.flag")).toBe(
        true,
    );
    // Page 2's range starts at beat 9 (page 1's end flag), so count 5 lands on beat 9 + 5 = 14.
    expect(dbCues.every((c) => c.beat_position === 14)).toBe(true);

    // Undoing set_path must leave zero drawn routes in the database.
    const dbRoutes = await readShow<{ id: number }>(
        app,
        databasePath,
        "SELECT id FROM timeline_routes",
    );
    expect(dbRoutes).toHaveLength(0);
}

// eslint-disable-next-line max-lines-per-function
test("scripted MCP client edits show over real relay, handles stale revision, undo, and person request card", async ({
    electronApp,
}) => {
    test.setTimeout(90_000);

    const { app, databasePath, page, userDataDir } = electronApp;
    const socketPath = path.join(userDataDir, "agents", "mcp.sock");

    // 1. Wait for the seeded show to load in the editor.
    await expect(page.getByTestId("timeline-page-ruler")).toBeVisible();
    await expect(page.getByTestId("fieldCanvas")).toBeVisible();

    // 2. Turn on Settings > Experimental > AI agents via the real Settings UI.
    await enableAiAgentsInSettings(app, page, socketPath);

    // 3. Connect a real MCP client through the app's own `--mcp-stdio` relay.
    // On Linux, pass `--no-sandbox` alongside `--ozone-platform=headless` just as Playwright's
    // `electron.launch` does, so the relay also works inside containers/sandboxes without user namespaces.
    const relayArgs = [
        ...(process.platform === "linux" ? ["--no-sandbox"] : []),
        mainFile,
        "--mcp-stdio",
        `--user-data-dir=${userDataDir}`,
        ...(process.platform === "linux" ? ["--ozone-platform=headless"] : []),
    ];
    const relayEnv = Object.fromEntries(
        Object.entries(process.env).filter(
            (entry): entry is [string, string] =>
                entry[0] !== "ELECTRON_RUN_AS_NODE" &&
                typeof entry[1] === "string",
        ),
    );
    const transport = new StdioClientTransport({
        command: electronExecutable,
        args: relayArgs,
        env: relayEnv,
        stderr: "pipe",
    });
    const relayStderr: string[] = [];
    transport.stderr?.on("data", (chunk: Buffer) => {
        relayStderr.push(chunk.toString("utf8"));
    });

    const client = new Client(
        { name: "E2E Scripted Agent", version: "1.0.0" },
        { capabilities: {} },
    );

    try {
        await client.connect(transport);

        // 4. Verify the advertised tool surface includes all families we will call.
        const { tools } = await client.listTools();
        const toolNames = new Set(tools.map((t) => t.name));
        for (const required of [
            "get_show_summary",
            "list_marchers",
            "get_context",
            "add_pages",
            "place_shape",
            "set_equipment",
            "set_path",
            "get_recent_changes",
            "undo_my_last_change",
            "request_editor_mode",
            "wait_for_request",
        ]) {
            expect(toolNames.has(required), `Missing tool ${required}`).toBe(
                true,
            );
        }

        // 5. Read show summary, marchers, and context.
        const summaryRes = await callTool(client, "get_show_summary");
        expect(summaryRes.isError).toBe(false);
        expect(summaryRes.payload.ok).toBe(true);
        const showInfo = summaryRes.payload.show as {
            id: string;
            revision: number;
        };
        const showId = showInfo.id;
        const initialRevision = showInfo.revision;
        let revision = initialRevision;
        const initialPages = summaryRes.payload.pages as {
            id: string;
            name: string;
            counts: number;
        }[];
        expect(initialPages).toHaveLength(3); // Home, Page 1, Page 2
        const page2Id = initialPages[2]!.id;

        const marchersRes = await callTool(client, "list_marchers");
        expect(marchersRes.isError).toBe(false);
        const marchers = marchersRes.payload.marchers as {
            id: string;
            section: string;
            drill_number: string;
        }[];
        const trumpets = marchers.filter((m) => m.section === "Trumpet");
        const colorGuard = marchers.filter((m) => m.section === "Color Guard");
        expect(trumpets).toHaveLength(4);
        expect(colorGuard).toHaveLength(2);

        const contextRes = await callTool(client, "get_context");
        expect(contextRes.isError).toBe(false);
        expect(contextRes.payload.ok).toBe(true);
        const initialMode = contextRes.payload.mode as "basic" | "expert";
        expect(["basic", "expert"]).toContain(initialMode);
        expect(typeof contextRes.payload.context).toBe("string");

        // 6. Edit family 1 — Pages: add an 8-count page (Page 3).
        const addPageRes = await callTool(client, "add_pages", {
            show: showId,
            expect_revision: revision,
            counts: [8],
        });
        expect(addPageRes.isError).toBe(false);
        expect(addPageRes.payload.ok).toBe(true);
        const addedPages = (addPageRes.payload.changed as { pages?: string[] })
            .pages;
        expect(addedPages).toHaveLength(1);
        const page3Id = addedPages![0]!;
        revision = (addPageRes.payload.show as { revision: number }).revision;
        expect(revision).toBeGreaterThan(initialRevision);

        // 7. Edit family 2 — Shapes: place a 4-step-spaced circle of Trumpets on Page 3.
        const shapeRes = await callTool(client, "place_shape", {
            show: showId,
            expect_revision: revision,
            performers: { section: "Trumpet" },
            when: { page: page3Id },
            shape: {
                kind: "circle",
                center: { x_steps: 0, y_steps: 20 },
                spacing_steps: 4,
            },
        });
        expect(shapeRes.isError).toBe(false);
        expect(shapeRes.payload.ok).toBe(true);
        const shapeRev = (shapeRes.payload.show as { revision: number })
            .revision;
        expect(shapeRev).toBeGreaterThan(revision);
        revision = shapeRev;

        // 8. Edit family 3 — Cues: put Color Guard on flags at count 5 of Page 2.
        const cueRes = await callTool(client, "set_equipment", {
            show: showId,
            expect_revision: revision,
            performers: colorGuard.map((m) => m.id),
            equipment: "flag",
            at: { page: page2Id, count: 5 },
        });
        expect(cueRes.isError).toBe(false);
        expect(cueRes.payload.ok).toBe(true);
        const cueRev = (cueRes.payload.show as { revision: number }).revision;
        expect(cueRev).toBeGreaterThan(revision);
        revision = cueRev;

        // 9. Edit family 4 — Paths: curve T1's path into Page 2 (will be undone next).
        const pathRes = await callTool(client, "set_path", {
            show: showId,
            expect_revision: revision,
            performers: [trumpets[0]!.id],
            when: { page: page2Id },
            points: [{ x_steps: 0, y_steps: 20, smooth: true }],
        });
        expect(pathRes.isError).toBe(false);
        expect(pathRes.payload.ok).toBe(true);
        const pathStepId = pathRes.payload.step as string;
        expect(typeof pathStepId).toBe("string");
        const pathRev = (pathRes.payload.show as { revision: number }).revision;
        expect(pathRev).toBeGreaterThan(revision);
        revision = pathRev;

        // 10. Check get_recent_changes lists all 4 agent steps with our client name.
        const recentRes = await callTool(client, "get_recent_changes");
        expect(recentRes.isError).toBe(false);
        expect(recentRes.payload.ok).toBe(true);
        const recentSteps = recentRes.payload.steps as {
            actor: { kind: string; name?: string };
            label: string | null;
        }[];
        expect(recentSteps.length).toBeGreaterThanOrEqual(4);
        for (const step of recentSteps.slice(0, 4)) {
            expect(step.actor.kind).toBe("agent");
            expect(step.actor.name).toBe("E2E Scripted Agent");
        }

        // 11. Stale expect_revision must refuse with `stale_revision` and write nothing.
        const staleRes = await callTool(client, "add_pages", {
            show: showId,
            expect_revision: initialRevision,
            counts: [4],
        });
        expect(staleRes.isError).toBe(true);
        expect(staleRes.payload.ok).toBe(false);
        expect(staleRes.payload.code).toBe("stale_revision");

        // 12. Undo the newest step (set_path) via undo_my_last_change.
        const undoRes = await callTool(client, "undo_my_last_change", {
            show: showId,
            step: pathStepId,
        });
        expect(undoRes.isError).toBe(false);
        expect(undoRes.payload.ok).toBe(true);

        // 13. Person-confirm request: ask to switch editor mode and approve by real click.
        const targetMode = initialMode === "basic" ? "expert" : "basic";
        const reqRes = await callTool(client, "request_editor_mode", {
            mode: targetMode,
        });
        expect(reqRes.isError).toBe(false);
        expect(reqRes.payload.ok).toBe(true);
        expect(reqRes.payload.status).toBe("waiting_for_person");
        const requestId = reqRes.payload.request_id as string;
        expect(typeof requestId).toBe("string");

        // Start waiting outside the serial call queue while the person clicks the card.
        const waitPromise = callTool(client, "wait_for_request", {
            request_id: requestId,
            timeout_ms: 15_000,
        });

        const card = page.getByTestId("agent-request-card");
        await expect(card).toBeVisible({ timeout: 10_000 });
        await expect(card).toContainText("E2E Scripted Agent");

        // Respect the 400 ms click-guard; retry if the first click lands before it clears.
        await page.waitForTimeout(450);
        await expect(async () => {
            if (await card.isVisible()) {
                await page.getByTestId("agent-request-approve").click();
            }
            await expect(card).toBeHidden({ timeout: 1_000 });
        }).toPass({ timeout: 5_000 });

        const waitRes = await waitPromise;
        expect(waitRes.isError).toBe(false);
        expect(waitRes.payload.ok).toBe(true);
        expect(waitRes.payload.status).toBe("done");

        const afterModeCtx = await callTool(client, "get_context");
        expect(afterModeCtx.isError).toBe(false);
        expect(afterModeCtx.payload.mode).toBe(targetMode);

        // 14. Check visible UI: AgentIndicator pill, history list, Revert drawer, and Page 3.
        const indicator = page.getByTestId("agent-indicator");
        await expect(indicator).toBeVisible();
        await expect(indicator).toContainText("E2E Scripted Agent");

        await indicator.click();
        const popover = page.getByTestId("agent-indicator-popover");
        await expect(popover).toBeVisible();
        const historyList = popover.getByTestId("history-list");
        await expect(historyList).toBeVisible();
        await expect(historyList).toContainText("E2E Scripted Agent");
        // The approved mode switch is also recorded in the Revert drawer.
        await expect(popover).toContainText(
            targetMode === "expert" ? /Expert/i : /Basic/i,
        );
        await page.keyboard.press("Escape");

        await expect(
            page
                .getByTestId("timeline-page-ruler")
                .getByRole("button", { name: "Page 3", exact: true }),
        ).toBeVisible();

        // 15. Check persisted show state directly in the SQLite database.
        await assertPersistedShowState(app, databasePath);
    } catch (error) {
        if (relayStderr.length > 0) {
            // Surface relay stderr if anything in the MCP transport failed.
            // eslint-disable-next-line no-console
            console.error("Relay stderr:\n", relayStderr.join(""));
        }
        throw error;
    } finally {
        await client.close().catch(() => undefined);
    }
});
