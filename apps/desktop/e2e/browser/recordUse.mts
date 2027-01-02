import type { CDPSession, Page } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

/**
 * With `RECORD_USE_TO` set to a folder, each scenario writes which functions of the app ran in it
 * there, by script and where they start in it. `pnpm test:changed:record` turns those into
 * scripts/test-changed/scenarioUse.json, from which `pnpm test:changed` picks scenarios.
 */
const folder = process.env.RECORD_USE_TO;

export interface RecordedUse {
    readonly scenario: string;
    /** Where the functions that ran start, by the script's path in dist-browser */
    readonly ran: Readonly<Record<string, readonly number[]>>;
}

/** Records the windows of one show. Does nothing unless `RECORD_USE_TO` is set */
export function startRecorder() {
    const sessions: CDPSession[] = [];
    return {
        /** Starts recording `page`; before it loads the app */
        record: async (page: Page) => {
            if (!folder) return;
            const session = await page.context().newCDPSession(page);
            await session.send("Profiler.enable");
            await session.send("Profiler.startPreciseCoverage", {
                callCount: false,
                detailed: false,
            });
            sessions.push(session);
        },
        /** Writes down what ran, before the windows close */
        write: async (testFile: string, testId: string) => {
            if (!folder) return;
            const ran = new Map<string, Set<number>>();
            for (const session of sessions) {
                const { result } = await session.send(
                    "Profiler.takePreciseCoverage",
                );
                for (const { url, functions } of result) {
                    if (!url.startsWith("http")) continue;
                    const script = new URL(url).pathname.slice(1);
                    if (!script.endsWith(".js")) continue;
                    const starts = ran.get(script) ?? new Set();
                    ran.set(script, starts);
                    for (const { ranges } of functions)
                        if (ranges[0]!.count > 0)
                            starts.add(ranges[0]!.startOffset);
                }
            }
            const recorded: RecordedUse = {
                scenario: path.basename(testFile, ".spec.mts"),
                ran: Object.fromEntries(
                    [...ran].map(([script, starts]) => [script, [...starts]]),
                ),
            };
            fs.mkdirSync(folder, { recursive: true });
            fs.writeFileSync(
                path.join(folder, `${testId}.json`),
                JSON.stringify(recorded),
            );
        },
    };
}
