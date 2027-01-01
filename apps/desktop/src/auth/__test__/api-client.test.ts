import { afterEach, expect, it, vi } from "vitest";
import { EditorApiError } from "@/api/editor-client";
import { apiPostFormData } from "../api-client";

afterEach(() => vi.unstubAllGlobals());

it("counts a file sent with no sign-in token as a request with no answer", async () => {
    vi.stubGlobal("electron", {
        auth: { getAccessToken: async () => ({ token: null }) },
    });

    await expect(
        apiPostFormData("v1/audio_files", new FormData()),
    ).rejects.toBeInstanceOf(EditorApiError);
});
