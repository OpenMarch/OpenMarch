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

const uploadMutationFn = vi.hoisted(() => vi.fn());

vi.mock("../queries/useProductions", () => ({
    uploadRevisionMutationOptions: ({
        onError,
    }: {
        onError: (error: Error) => void;
    }) => ({ mutationFn: uploadMutationFn, onError }),
}));
vi.mock("@/context/SelectedAudioFileContext", () => ({
    useSelectedAudioFile: () => ({ selectedAudioFile: null }),
}));
vi.mock("@/hooks", () => ({ useTimingObjects: () => ({ pages: [] }) }));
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

function renderForm(expiredOn?: string) {
    const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
    });
    return render(
        <QueryClientProvider client={queryClient}>
            <TolgeeProvider tolgee={tolgee} fallback="">
                <SubmitRevisionForm
                    isFirstRevision={false}
                    productionId={7}
                    expiredOn={expiredOn}
                />
            </TolgeeProvider>
        </QueryClientProvider>,
    );
}

beforeAll(async () => {
    await tolgee.run();
});

afterEach(() => {
    cleanup();
    uploadMutationFn.mockReset();
    vi.restoreAllMocks();
});

/** Pushes a revision that gets no answer, and returns what the form says */
async function pushWithNoAnswer() {
    const unreachable =
        "OpenMarch couldn't reach its online service or confirm your sign-in. Check your internet connection and try again.";
    uploadMutationFn.mockRejectedValue(new EditorApiError("Network Error"));
    vi.spyOn(console, "error").mockImplementation(() => {});
    renderForm();
    const title = screen.getByPlaceholderText(/Describe what changed/);
    fireEvent.change(title, { target: { value: "New drill" } });
    fireEvent.click(screen.getByTestId("push-revision-button"));
    await waitFor(() => expect(uploadMutationFn).toHaveBeenCalledOnce());
    return { title, unreachable };
}

describe("SubmitRevisionForm when the upload gets no answer", () => {
    it("says you're offline and keeps what was typed", async () => {
        vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);

        const { title } = await pushWithNoAnswer();

        expect(
            await screen.findByText(
                "You're offline. Connect to the internet, then try again.",
            ),
        ).toBeInTheDocument();
        expect(title).toHaveValue("New drill");
        expect(screen.getByTestId("push-revision-button")).toBeEnabled();
    });

    it("says to check the connection, in full, when one seems there", async () => {
        const { unreachable } = await pushWithNoAnswer();

        expect(await screen.findByText(unreachable)).toBeInTheDocument();
    });

    it("keeps a failure on this computer as it is, even offline", async () => {
        vi.spyOn(navigator, "onLine", "get").mockReturnValue(false);
        vi.spyOn(console, "error").mockImplementation(() => {});
        uploadMutationFn.mockRejectedValue(
            new Error("Upload failed: no field"),
        );
        renderForm();
        fireEvent.change(screen.getByPlaceholderText(/Describe what changed/), {
            target: { value: "New drill" },
        });
        fireEvent.click(screen.getByTestId("push-revision-button"));

        expect(
            await screen.findByText("Upload failed: no field"),
        ).toBeInTheDocument();
    });
});
