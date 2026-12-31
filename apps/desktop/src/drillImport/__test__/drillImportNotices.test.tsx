import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";

vi.mock("@/analytics/usageEvents", () => ({ reportMilestone: vi.fn() }));
vi.mock("@/feedback/editorDiagnostics", () => ({ noteDrillImport: vi.fn() }));
vi.mock("@/feedback/openReport", () => ({
    canSendReports: true,
    openDrillImportReport: vi.fn(),
}));

const { reportMilestone } = await import("@/analytics/usageEvents");
const { openDrillImportReport } = await import("@/feedback/openReport");
const { noteDrillImport } = await import("@/feedback/editorDiagnostics");
const {
    checkDrillImport,
    drillImportFailed,
    DrillImportCheckCard,
    DrillImportFailedDialog,
    isOlderDrillFormat,
    joinSentences,
    useDrillImportNotices,
} = await import("../DrillImportNotices");

const mount = (node: React.ReactNode) =>
    render(
        <TolgeeProvider tolgee={tolgee} fallback="Loading...">
            {node}
        </TolgeeProvider>,
    );

afterEach(() => {
    cleanup();
    useDrillImportNotices.setState({ failed: null, check: null });
    vi.clearAllMocks();
});

describe("a drill from an older version of its app", () => {
    it("says how to fix it and doesn't ask for the drill", async () => {
        drillImportFailed({
            message: "Save it again.",
            fileName: "old.3dj",
            source: "new show",
            olderFormat: true,
        });
        mount(<DrillImportFailedDialog />);

        expect(screen.getByText("Save it again.")).toBeInTheDocument();
        expect(
            screen.queryByText("Send us this drill"),
        ).not.toBeInTheDocument();
        expect(screen.queryByText("Preview")).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "OK" }));
        expect(useDrillImportNotices.getState().failed).toBeNull();
        expect(openDrillImportReport).not.toHaveBeenCalled();
    });

    it("is told apart from other read errors", () => {
        const older = new Error("older");
        older.name = "OlderDrillFormatError";
        expect(isOlderDrillFormat(older)).toBe(true);
        expect(isOlderDrillFormat(new Error("Expected an integer"))).toBe(
            false,
        );
    });
});

describe("joinSentences", () => {
    it("ends the first message before the second", () => {
        expect(
            joinSentences("Couldn't read that drill file", "It's empty."),
        ).toBe("Couldn't read that drill file. It's empty.");
        expect(joinSentences("Couldn't read it:", "empty")).toBe(
            "Couldn't read it: empty",
        );
    });
});

describe("failed drill import", () => {
    it("asks for the drill, closing what would sit over the report drawer first", async () => {
        const beforeReport = vi.fn();
        drillImportFailed({
            message: "Couldn't read bad.drl: Expected an integer",
            fileName: "bad.drl",
            source: "add drill",
            beforeReport,
        });
        mount(<DrillImportFailedDialog />);

        expect(
            screen.getByText("bad.drl couldn't be imported"),
        ).toBeInTheDocument();
        expect(screen.getByText(/Expected an integer/)).toBeInTheDocument();
        expect(noteDrillImport).toHaveBeenCalledWith(
            "failed (add drill, drl): Couldn't read bad.drl: Expected an integer",
        );
        expect(reportMilestone).toHaveBeenCalledWith("drill import failed", {
            source: "add drill",
            format: "drl",
        });

        await userEvent.click(
            screen.getByRole("button", { name: "Send us this drill" }),
        );
        expect(beforeReport).toHaveBeenCalled();
        expect(openDrillImportReport).toHaveBeenCalled();
        expect(useDrillImportNotices.getState().failed).toBeNull();
    });

    it("Not now closes it without a report", async () => {
        drillImportFailed({ message: "x", fileName: null, source: "new show" });
        mount(<DrillImportFailedDialog />);
        expect(
            screen.getByText("The drill couldn't be imported"),
        ).toBeInTheDocument();
        await userEvent.click(screen.getByRole("button", { name: "Not now" }));
        expect(openDrillImportReport).not.toHaveBeenCalled();
        expect(useDrillImportNotices.getState().failed).toBeNull();
    });
});

describe("drill import that worked", () => {
    it("stays until answered; Looks right is counted", async () => {
        checkDrillImport({
            lines: ["Drill imported. Check pages 4, 9."],
            source: "new show",
        });
        mount(<DrillImportCheckCard />);
        expect(
            screen.getByText("Drill imported. Check pages 4, 9."),
        ).toBeInTheDocument();
        expect(noteDrillImport).toHaveBeenCalledWith(
            "imported (new show): Drill imported. Check pages 4, 9.",
        );

        await userEvent.click(
            screen.getByRole("button", { name: "Looks right" }),
        );
        expect(reportMilestone).toHaveBeenCalledWith("drill import checked", {
            answer: "looks right",
            source: "new show",
            approximations: true,
        });
        expect(openDrillImportReport).not.toHaveBeenCalled();
        expect(screen.queryByTestId("drill-import-check")).toBeNull();
    });

    it("Something's wrong opens the drill report", async () => {
        checkDrillImport({ lines: [], source: "add drill" });
        mount(<DrillImportCheckCard />);
        await userEvent.click(
            screen.getByRole("button", { name: "Something's wrong" }),
        );
        expect(openDrillImportReport).toHaveBeenCalled();
        expect(reportMilestone).toHaveBeenCalledWith(
            "drill import checked",
            expect.objectContaining({ answer: "something wrong" }),
        );
    });
});
