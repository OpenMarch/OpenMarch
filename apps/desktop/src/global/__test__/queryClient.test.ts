import { afterEach, describe, expect, it, vi } from "vitest";
import { onlineManager } from "@tanstack/react-query";
import { queryClient } from "../queryClient";

describe("the app's query client", () => {
    afterEach(() => onlineManager.setOnline(true));

    it("saves edits without a connection", async () => {
        onlineManager.setOnline(false);
        const save = vi.fn(async () => "saved");
        const edit = queryClient
            .getMutationCache()
            .build(queryClient, { mutationFn: save });
        void edit.execute(undefined);
        await vi.waitFor(() => expect(edit.state.status).toBe("success"));
        expect(save).toHaveBeenCalledOnce();
    });
});
