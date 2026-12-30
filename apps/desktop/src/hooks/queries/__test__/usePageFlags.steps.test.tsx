import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, expect, it, vi } from "vitest";

import * as pageFlags from "@/db-functions/pageFlags";
import { useMovePageFlag } from "../usePageFlags";
import { invalidatePageQueries } from "../usePages";

vi.mock("@/db-functions/pageFlags", async (original) => ({
    ...(await original<object>()),
    movePageFlag: vi.fn(),
    stepPageFlag: vi.fn(),
}));
vi.mock("../usePages", async (original) => ({
    ...(await original<object>()),
    invalidatePageQueries: vi.fn(),
}));
vi.mock("@/utilities/utils", async (original) => ({
    ...(await original<object>()),
    conToastError: vi.fn(),
}));

const step = vi.mocked(pageFlags.stepPageFlag);
const drop = vi.mocked(pageFlags.movePageFlag);
const readPages = vi.mocked(invalidatePageQueries);

beforeEach(() => {
    vi.clearAllMocks();
    step.mockResolvedValue({ pageId: 2, from: 9, to: 10 });
    drop.mockResolvedValue({ pageId: 3, from: 17, to: 20 });
});

const mounted = () => {
    const client = new QueryClient();
    return renderHook(() => useMovePageFlag(), {
        wrapper: ({ children }: { children: ReactNode }) => (
            <QueryClientProvider client={client}>
                {children}
            </QueryClientProvider>
        ),
    }).result.current;
};
/** Whether the step sent as call `n` may take its turns yet */
const mayStart = async (n: number) => {
    await new Promise((resolve) => setTimeout(resolve, 5));
    return await Promise.race([
        step.mock.calls[n]![0].after!.then(() => true),
        new Promise((resolve) => setTimeout(resolve, 5, false)),
    ]);
};

it("sends every arrow key step at once, each to start when the views show the one before it", async () => {
    const shown: (() => void)[] = [];
    readPages.mockImplementation(async (_, onShown) => {
        shown.push(onShown!);
    });
    const { dropPageFlag, stepPageFlag } = mounted();
    void stepPageFlag(2, 1);
    void stepPageFlag(2, 1);
    void dropPageFlag(3, 20);
    await vi.waitFor(() => expect(step).toHaveBeenCalledTimes(2));
    // A drop waits for nothing
    expect(drop).toHaveBeenCalledTimes(1);
    expect(await mayStart(0)).toBe(true);
    // Saved, but the pages are still being read
    await vi.waitFor(() => expect(shown.length).toBeGreaterThan(0));
    expect(await mayStart(1)).toBe(false);
    for (const show of shown) show();
    expect(await mayStart(1)).toBe(true);
});

it("a refused step doesn't stop the next one, nor reject", async () => {
    readPages.mockImplementation(async (_, onShown) => onShown!());
    step.mockRejectedValueOnce(new Error("refused"));
    const { stepPageFlag } = mounted();
    const sent = [stepPageFlag(2, 1), stepPageFlag(2, 1)];
    expect(await Promise.all(sent)).toEqual([undefined, undefined]);
    expect(await mayStart(1)).toBe(true);
});
