import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TolgeeProvider } from "@tolgee/react";
import { toast } from "sonner";
import tolgee from "@/global/singletons/Tolgee";
import { AudioFileSettings } from "../settings/AudioFileSettings";

const FILE = {
    id: 3,
    name: "opener.mp3",
    nickname: null,
    size: 1000,
    durationSeconds: 60,
    createdAt: "2026-01-01T00:00:00Z",
};

vi.mock("../queries/useAudioFiles", async (importOriginal) => ({
    ...(await importOriginal<typeof import("../queries/useAudioFiles")>()),
    useAudioFiles: () => ({
        data: [FILE],
        isPending: false,
        isError: false,
        error: null,
        refetch: vi.fn(),
    }),
}));

beforeAll(async () => {
    await tolgee.run();
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

it.each([
    ["Set as active", "Couldn't change the active audio file"],
    ["Delete", "Couldn't delete the audio file"],
])("says so when %s fails with no network", async (action, message) => {
    vi.stubGlobal(
        "fetch",
        vi.fn(() => Promise.reject(new TypeError("Failed to fetch"))),
    );
    const error = vi.spyOn(toast, "error");
    render(
        <QueryClientProvider client={new QueryClient()}>
            <TolgeeProvider tolgee={tolgee} fallback="">
                <AudioFileSettings
                    production={{ id: 7, default_audio_file_id: null }}
                    setDefaultAudioFileId={() => {}}
                />
            </TolgeeProvider>
        </QueryClientProvider>,
    );
    const user = userEvent.setup();
    await user.click(screen.getByLabelText("Audio file options"));
    await user.click(await screen.findByText(action));
    await waitFor(() =>
        expect(error).toHaveBeenCalledWith(expect.stringContaining(message)),
    );
});
