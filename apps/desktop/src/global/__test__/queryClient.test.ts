import { onlineManager } from "@tanstack/react-query";
import { afterEach, expect, it, vi } from "vitest";
import { queryClient } from "../queryClient";

afterEach(() => {
    onlineManager.setOnline(true);
    queryClient.clear();
});

it("writes an edit at once while the network is down", async () => {
    onlineManager.setOnline(false);
    const write = vi.fn(async () => "written");
    const mutation = queryClient
        .getMutationCache()
        .build(queryClient, { mutationFn: write });
    const edit = mutation.execute(undefined);
    await vi.waitFor(() => expect(mutation.state.status).toBe("success"));
    expect(mutation.state.isPaused).toBe(false);
    expect(await edit).toBe("written");
    expect(write).toHaveBeenCalledOnce();
});

it("reads the show while the network is down", async () => {
    onlineManager.setOnline(false);
    expect(
        await queryClient.fetchQuery({
            queryKey: ["offline read"],
            queryFn: async () => "read",
        }),
    ).toBe("read");
});
