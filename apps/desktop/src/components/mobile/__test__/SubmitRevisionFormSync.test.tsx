import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
    cleanup,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import { EditorApiError } from "@/api/editor-client";
import { SubmitRevisionForm } from "../MobileExportView";
import type { Production } from "../queries/useProductions";

const sync = vi.hoisted(() => ({
    audio: false,
    background: false,
    post: vi.fn(),
}));
const toastMock = vi.hoisted(() => ({
    success: vi.fn(),
    warning: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: toastMock }));
vi.mock("@/analytics/usageEvents", () => ({ reportMilestone: () => {} }));
vi.mock("../queries/useProductions", () => ({
    uploadRevisionMutationOptions: ({
        onSuccess,
    }: {
        onSuccess?: (result: unknown) => void;
    }) => ({ mutationFn: async () => ({ success: true }), onSuccess }),
}));
vi.mock("@/context/SelectedAudioFileContext", () => {
    const selected = { selectedAudioFile: { id: 1 } };
    return { useSelectedAudioFile: () => selected };
});
vi.mock("@/hooks", () => {
    const timing = { pages: [] };
    return { useTimingObjects: () => timing };
});
vi.mock("@/global/classes/AudioFile", () => ({
    default: {
        getSelectedAudioFile: async () => ({}),
        computeChecksum: async () => "",
    },
    computePlaceholderAudioDurationFromPages: () => 0,
}));
vi.mock("@/global/classes/FieldProperties", () => ({
    getFieldProperties: async () => ({ imageFillOrFit: "fit" }),
    getFieldPropertiesImage: async () => null,
}));
vi.mock("../utilities/audioSyncOnUpload", () => ({
    prepareAudioSyncResult: async () =>
        sync.audio
            ? { serverAudioFileId: null, selectedAudioFileWithData: {} }
            : null,
    buildAudioUploadFormDataWithDuration: async () => new FormData(),
}));
vi.mock("../utilities/backgroundImageSyncOnUpload", () => ({
    prepareBackgroundImageSyncResult: async () =>
        sync.background
            ? {
                  needsUpload: true,
                  needsDrawTypePatch: false,
                  imageData: new Uint8Array(1),
                  localDrawType: "fit",
              }
            : null,
    buildBackgroundImageFormData: () => new FormData(),
}));
vi.mock("@/auth/api-client", () => ({ apiPostFormData: sync.post }));
vi.mock("@/api/generated/audio-files/audio-files", () => ({
    getGetApiEditorV1ProductionsProductionIdAudioFilesQueryKey: () => ["audio"],
    getGetApiEditorV1ProductionsProductionIdAudioFilesQueryOptions: () => ({
        queryKey: ["audio"],
        queryFn: async () => ({ audio_files: [] }),
    }),
}));
vi.mock("../settings/MobileExportSettings", () => ({
    MobileExportSettingsDialog: () => null,
}));

async function push() {
    fireEvent.change(screen.getByPlaceholderText(/Describe what changed/), {
        target: { value: "New drill" },
    });
    const button = screen.getByTestId("push-revision-button");
    // Both extra files are worked out before the push is offered
    await new Promise((resolve) => setTimeout(resolve, 50));
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
}

/** Uploads a revision whose extra file gets no answer; returns the error toast */
async function syncFailure(
    error = new EditorApiError("API request failed: Network Error"),
) {
    sync.post.mockRejectedValue(error);
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(
        <QueryClientProvider client={new QueryClient()}>
            <TolgeeProvider tolgee={tolgee} fallback="">
                <SubmitRevisionForm
                    isFirstRevision={false}
                    productionId={7}
                    currentProduction={{ id: 7 } as Production}
                />
            </TolgeeProvider>
        </QueryClientProvider>,
    );
    await push();
    await waitFor(() => expect(toastMock.error).toHaveBeenCalled());
    return toastMock.error.mock.calls[0]![0];
}

beforeAll(async () => {
    await tolgee.run();
});

afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    sync.audio = false;
    sync.background = false;
    sync.post.mockReset();
    for (const fn of Object.values(toastMock)) fn.mockReset();
});

describe("SubmitRevisionForm when the connection drops after the upload", () => {
    it("says the audio will sync with the next push, without asking to try again", async () => {
        sync.audio = true;
        vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);

        expect(await syncFailure()).toBe(
            "Revision uploaded, but the audio didn't sync because OpenMarch couldn't be reached. It will sync with the next revision you push.",
        );
    });

    it("says the same for the background image", async () => {
        sync.background = true;

        expect(await syncFailure()).toBe(
            "Revision uploaded, but the background image didn't sync because OpenMarch couldn't be reached. It will sync with the next revision you push.",
        );
    });

    it("keeps the server's reason when it answered", async () => {
        sync.audio = true;

        expect(await syncFailure(new EditorApiError("Too large", 422))).toBe(
            "Revision uploaded, but audio sync failed: Too large",
        );
    });

    it("sends both again with the next push, as the notices promise", async () => {
        sync.audio = true;
        sync.background = true;
        await syncFailure();
        await waitFor(() => expect(sync.post).toHaveBeenCalledTimes(2));
        sync.post.mockReset();

        await push();

        await waitFor(() => expect(sync.post).toHaveBeenCalledTimes(2));
        expect(sync.post.mock.calls.map(([path]) => path).sort()).toEqual([
            "v1/productions/7/audio_files",
            "v1/productions/7/background_image",
        ]);
    });
});
