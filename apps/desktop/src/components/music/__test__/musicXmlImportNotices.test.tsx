import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";

vi.mock("@/analytics/usageEvents", () => ({ reportMilestone: vi.fn() }));
vi.mock("@/feedback/openReport", () => ({
    canSendReports: true,
    openMusicImportReport: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

const { reportMilestone } = await import("@/analytics/usageEvents");
const { openMusicImportReport } = await import("@/feedback/openReport");
const { toast } = await import("sonner");
const {
    musicXmlImportFailed,
    MusicXmlImportFailedDialog,
    rememberScoreForReport,
    useMusicXmlImportNotices,
} = await import("../MusicXmlImportNotices");

const mount = (node: React.ReactNode) =>
    render(
        <TolgeeProvider tolgee={tolgee} fallback="Loading...">
            {node}
        </TolgeeProvider>,
    );

afterEach(() => {
    cleanup();
    useMusicXmlImportNotices.setState({ failed: null });
    vi.clearAllMocks();
});

describe("failed MusicXML import", () => {
    it("in the editor, the toast offers Send us this score", () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        musicXmlImportFailed({
            error: new Error("The file has no measures"),
            fileName: "Fall Show.mxl",
            source: "edit music",
        });
        expect(reportMilestone).toHaveBeenCalledWith("music import failed", {
            source: "edit music",
        });
        expect(toast.error).toHaveBeenCalledWith(
            "Couldn't import the MusicXML file",
            expect.objectContaining({
                action: {
                    label: "Send us this score",
                    onClick: openMusicImportReport,
                },
            }),
        );
        expect(useMusicXmlImportNotices.getState().failed).toBeNull();
    });

    it("in the New show setup, a dialog asks, and sending leaves the setup before the report opens", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const leaveForReport = vi.fn((report: () => void) => report());
        musicXmlImportFailed({
            error: new Error("The file has no measures"),
            fileName: "Fall Show.mxl",
            source: "new show",
            leaveForReport,
        });
        expect(toast.error).not.toHaveBeenCalled();
        mount(<MusicXmlImportFailedDialog />);
        expect(
            screen.getByText("Fall Show.mxl couldn't be imported"),
        ).toBeInTheDocument();
        expect(
            screen.getByText("The file has no measures"),
        ).toBeInTheDocument();

        await userEvent.click(
            screen.getByRole("button", { name: "Send us this score" }),
        );
        expect(leaveForReport).toHaveBeenCalledWith(openMusicImportReport);
        expect(openMusicImportReport).toHaveBeenCalled();
        expect(useMusicXmlImportNotices.getState().failed).toBeNull();
    });

    it("Not now closes the dialog without a report", async () => {
        vi.spyOn(console, "error").mockImplementation(() => {});
        const leaveForReport = vi.fn();
        musicXmlImportFailed({
            error: "bad zip",
            fileName: "a.mxl",
            source: "new show",
            leaveForReport,
        });
        mount(<MusicXmlImportFailedDialog />);
        await userEvent.click(screen.getByRole("button", { name: "Not now" }));
        expect(leaveForReport).not.toHaveBeenCalled();
        expect(openMusicImportReport).not.toHaveBeenCalled();
        expect(useMusicXmlImportNotices.getState().failed).toBeNull();
    });
});

describe("rememberScoreForReport", () => {
    const original = window.electron;
    afterEach(() => {
        window.electron = original;
    });

    it("hands a score over as soon as it's picked, but not other files", async () => {
        const rememberScoreFile = vi.fn(async () => {});
        window.electron = {
            ...original,
            report: { ...original?.report, rememberScoreFile },
        } as typeof window.electron;
        const score = new File([new Uint8Array([1, 2, 3])], "Fall Show.mxl");
        Object.defineProperty(score, "arrayBuffer", {
            value: async () => new Uint8Array([1, 2, 3]).buffer,
        });

        rememberScoreForReport(new File(["x"], "notes.pdf"));
        rememberScoreForReport(score);
        await vi.waitFor(() =>
            expect(rememberScoreFile).toHaveBeenCalledTimes(1),
        );
        expect(rememberScoreFile).toHaveBeenCalledWith({
            name: "Fall Show.mxl",
            bytes: new Uint8Array([1, 2, 3]),
        });
    });
});
