import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import { copyOfShow } from "../offscreenScene";

describe("copyOfShow", () => {
    it("keeps the show as it was when the video started", async () => {
        const editor = new QueryClient();
        editor.setQueryData(["view3d_cameras"], "as exported");
        const copy = copyOfShow(editor);

        editor.setQueryData(["view3d_cameras"], "edited since");
        await editor.invalidateQueries();

        const load = vi.fn(async () => "edited since");
        await expect(
            copy.fetchQuery({ queryKey: ["view3d_cameras"], queryFn: load }),
        ).resolves.toBe("as exported");
        expect(load).not.toHaveBeenCalled();
    });

    it("loads again what the editor holds an old copy of", async () => {
        const editor = new QueryClient();
        editor.setQueryData(["view3d_cameras"], "old");
        await editor.invalidateQueries();

        await expect(
            copyOfShow(editor).fetchQuery({
                queryKey: ["view3d_cameras"],
                queryFn: async () => "new",
            }),
        ).resolves.toBe("new");
    });
});
