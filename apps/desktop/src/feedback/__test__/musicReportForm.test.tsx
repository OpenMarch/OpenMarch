import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import ReportForm from "../ReportForm";
import { openMusicImportReport, useReportDrawerStore } from "../openReport";

const SCORE = new Uint8Array([1, 2, 3, 4, 5]);

// The checkboxes and radios measure themselves; jsdom has no ResizeObserver
vi.stubGlobal(
    "ResizeObserver",
    class {
        observe() {}
        unobserve() {}
        disconnect() {}
    },
);

// jsdom's File can't read itself back as an ArrayBuffer yet
if (!File.prototype.arrayBuffer)
    File.prototype.arrayBuffer = function (this: File) {
        return new Promise<ArrayBuffer>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(reader.result as ArrayBuffer);
            reader.onerror = () => reject(reader.error);
            reader.readAsArrayBuffer(this);
        });
    };

describe("ReportForm, music import report", () => {
    const original = window.electron;
    let report: {
        showInfo: ReturnType<typeof vi.fn>;
        lastScoreFile: ReturnType<typeof vi.fn>;
        submit: ReturnType<typeof vi.fn>;
        onProgress: ReturnType<typeof vi.fn>;
    };
    const onSent = vi.fn();

    const mount = () =>
        render(
            <TolgeeProvider tolgee={tolgee} fallback="Loading...">
                <ReportForm
                    context={{
                        appVersion: "0.2.0",
                        platform: "linux-x64",
                        channel: "desktop",
                    }}
                    onSent={onSent}
                />
            </TolgeeProvider>,
        );

    beforeEach(() => {
        report = {
            showInfo: vi.fn(async () => null),
            lastScoreFile: vi.fn(async () => ({
                name: "Fall Show.mxl",
                bytes: SCORE,
            })),
            submit: vi.fn(async () => ({
                ok: true,
                id: 7,
                showFileTooLarge: false,
            })),
            onProgress: vi.fn(() => () => {}),
        };
        window.electron = {
            ...original,
            report: { ...original?.report, ...report },
        } as typeof window.electron;
        onSent.mockClear();
    });

    afterEach(() => {
        cleanup();
        window.electron = original;
        useReportDrawerStore.setState({ requested: null, open: false });
    });

    it("opens on the score last imported, named in the title, and sends it with the ticked boxes", async () => {
        openMusicImportReport();
        mount();

        expect(
            await screen.findByTestId("report-score-file"),
        ).toHaveTextContent("Fall Show.mxl");
        expect(screen.getByLabelText("Summary")).toHaveValue(
            "Fall Show.mxl didn't import right",
        );
        // No drill import parts on this kind of report
        expect(screen.queryByTestId("report-coordinate_sheets")).toBeNull();

        await userEvent.click(screen.getByLabelText("Rehearsal marks wrong"));
        await userEvent.click(screen.getByLabelText("Tempo wrong"));
        await userEvent.click(
            screen.getByLabelText(/OpenMarch may add this score/),
        );
        await userEvent.click(
            screen.getByRole("button", { name: "Send report" }),
        );

        await waitFor(() => expect(onSent).toHaveBeenCalled());
        const request = report.submit.mock.calls[0][0];
        expect(request.report.kind).toBe("music_import");
        expect(request.report.music_problems).toEqual([
            "tempo_wrong",
            "marks_wrong",
        ]);
        expect(request.report.consent.score_test_public).toBe(true);
        expect(request.report).not.toHaveProperty("drill_problems");
        expect(request.drillFiles).toEqual([]);
        expect(request.scoreFile.name).toBe("Fall Show.mxl");
        expect(request.scoreFile.bytes.byteLength).toBe(5);
    });

    it("waits for a score file when none was imported, and says why", async () => {
        report.lastScoreFile.mockResolvedValue(null);
        openMusicImportReport();
        mount();

        expect(
            await screen.findByText(
                "Choose the score file to send this report.",
            ),
        ).toBeInTheDocument();
        expect(
            screen.getByRole("button", { name: "Send report" }),
        ).toBeDisabled();
        expect(
            screen.queryByLabelText(/OpenMarch may add this score/),
        ).toBeNull();
        expect(
            screen.getByRole("button", { name: "Choose score file…" }),
        ).toBeEnabled();

        await userEvent.upload(
            screen.getByTestId("report-score-input"),
            new File([SCORE], "Winter.musicxml"),
        );
        expect(
            await screen.findByTestId("report-score-file"),
        ).toHaveTextContent("Winter.musicxml");
        expect(screen.getByLabelText("Summary")).toHaveValue(
            "Winter.musicxml didn't import right",
        );
        expect(
            screen.getByRole("button", { name: "Send report" }),
        ).toBeEnabled();
    });

    it("refuses a file that isn't a MusicXML score", async () => {
        report.lastScoreFile.mockResolvedValue(null);
        openMusicImportReport();
        mount();
        await screen.findByText("Choose the score file to send this report.");

        await userEvent
            .setup({ applyAccept: false })
            .upload(
                screen.getByTestId("report-score-input"),
                new File([SCORE], "Winter.pdf"),
            );
        expect(await screen.findByRole("alert")).toHaveTextContent(
            "That kind of file can't be sent here.",
        );
        expect(screen.queryByTestId("report-score-file")).toBeNull();
        expect(
            screen.getByRole("button", { name: "Send report" }),
        ).toBeDisabled();
    });
});
