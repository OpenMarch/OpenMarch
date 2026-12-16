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
import { SubmitRevisionForm } from "../MobileExportView";

const uploadMutationFn = vi.hoisted(() => vi.fn());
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
    }) => ({ mutationFn: uploadMutationFn, onSuccess }),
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

function renderForm() {
    const queryClient = new QueryClient({
        defaultOptions: { queries: { retry: false } },
    });
    return render(
        <QueryClientProvider client={queryClient}>
            <TolgeeProvider tolgee={tolgee} fallback="">
                <SubmitRevisionForm isFirstRevision={false} productionId={7} />
            </TolgeeProvider>
        </QueryClientProvider>,
    );
}

const push = (title: string) => {
    fireEvent.change(screen.getByPlaceholderText(/Describe what changed/), {
        target: { value: title },
    });
    fireEvent.click(screen.getByTestId("push-revision-button"));
};

beforeAll(async () => {
    await tolgee.run();
});

afterEach(() => {
    cleanup();
    uploadMutationFn.mockReset();
    for (const fn of Object.values(toastMock)) fn.mockReset();
});

describe("SubmitRevisionForm when an upload leaves part of the show out", () => {
    it("keeps the notice until it's dismissed, and the note in the panel until the next upload", async () => {
        uploadMutationFn.mockResolvedValueOnce({
            success: true,
            simplified: [
                { kind: "prop", id: "80", name: "Platform", removed: true },
            ],
        });
        renderForm();
        push("New drill");

        await waitFor(() => expect(toastMock.warning).toHaveBeenCalled());
        const [message, options] = toastMock.warning.mock.calls[0]!;
        expect(message).toMatch(/Platform won't show on phones/);
        // Stays until the user closes it
        expect(options.duration).toBe(Infinity);
        expect(options.action.label).toBe("Got it");
        expect(toastMock.success).not.toHaveBeenCalled();
        expect(await screen.findByTestId("left-out-note")).toHaveTextContent(
            /Platform won't show on phones/,
        );

        // The next upload sends everything: the note and the notice go
        uploadMutationFn.mockResolvedValueOnce({ success: true });
        push("Fixed the platform");
        await waitFor(() => expect(toastMock.success).toHaveBeenCalled());
        expect(toastMock.dismiss).toHaveBeenCalledWith(options.id);
        expect(screen.queryByTestId("left-out-note")).not.toBeInTheDocument();
    });
});
