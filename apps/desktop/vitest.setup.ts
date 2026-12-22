import * as jestDomMatchers from "@testing-library/jest-dom/matchers";
import { afterEach, expect, vi } from "vitest";
import { drizzle as drizzleSqliteProxy } from "drizzle-orm/sqlite-proxy";
import { schema } from "./electron/database/db";
import {
    createRendererSqlProxyQueue,
    createSerialQueue,
} from "./src/global/database/sqlProxyQueue";
import { createSqlReadBatch } from "./src/global/database/sqlReadBatch";
import { GlobalContextPlugin } from "@tolgee/react";
import tolgee from "./src/global/singletons/Tolgee";

// Components that call `useTranslate` or render `<T>` get the app's Tolgee (English) without
// each test wrapping them in a `TolgeeProvider`; `tolgee.t` outside React works too
tolgee.addPlugin(GlobalContextPlugin());
await tolgee.run();

// jest-dom's matchers, on this app's own vitest. `@testing-library/jest-dom/vitest` extends
// whichever `vitest` pnpm hoists to the repo root, and other workspace packages still use
// vitest 3.x (types: src/jest-dom-vitest.d.ts).
expect.extend(jestDomMatchers);

// @ts-ignore
global.jest = vi;

// The selection, playing and history focus are module stores (fork #376): a test that sets one without its provider (which
// clears it on unmount) mustn't leave it to the next test
afterEach(async () => {
    const { setSelectedMarchers } =
        await import("./src/stores/SelectedMarchersStore");
    setSelectedMarchers([]);
    const { putSelectedPage, selectedPageSync } =
        await import("./src/stores/SelectedPageStore");
    selectedPageSync.pages = [];
    selectedPageSync.pageToSelect = null;
    putSelectedPage(null);
    const { setIsPlaying } = await import("./src/stores/IsPlayingStore");
    setIsPlaying(false);
    const { setPendingHistoryFocus } =
        await import("./src/stores/HistoryFocusStore");
    setPendingHistoryFocus(null);
});

// Mock Electron modules globally
vi.mock("electron", () => import("./src/__mocks__/electron"));

// Mock the database module globally to prevent import-time database creation
vi.mock("@/global/database/db", () => {
    const serially = createSerialQueue();
    const queuedSqlProxy = createRendererSqlProxyQueue(
        async (
            sql: string,
            params: any[],
            method: "all" | "run" | "get" | "values",
        ) => {
            // Check if window.electron.sqlProxy is available
            if (typeof window !== "undefined" && window.electron?.sqlProxy) {
                return await window.electron.sqlProxy(sql, params, method);
            }
            throw new Error(
                "window.electron.sqlProxy not available - test setup issue",
            );
        },
        serially,
    );
    // `db.batch`, like the app's (`readTimelineTablesSnapshot`)
    const sqlReadBatch = createSqlReadBatch(async (queries) => {
        if (typeof window !== "undefined" && window.electron?.sqlReadBatch)
            return await window.electron.sqlReadBatch(queries);
        throw new Error(
            "window.electron.sqlReadBatch not available - test setup issue",
        );
    }, serially);

    return {
        db: drizzleSqliteProxy(
            async (
                sql: string,
                params: any[],
                method: "all" | "run" | "get" | "values",
            ) => queuedSqlProxy(sql, params, method),
            sqlReadBatch,
            { schema, casing: "snake_case" },
        ),
        schema,
    };
});
