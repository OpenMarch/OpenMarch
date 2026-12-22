import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import ReportForm from "../ReportForm";
import { openDrillImportReport, useReportDrawerStore } from "../openReport";

const DRILL = new Uint8Array([1, 2, 3, 4]);

// The checkboxes and radios measure themselves; jsdom has no ResizeObserver
vi.stubGlobal(
    "ResizeObserver",
    class {
        observe() {}
        unobserve() {}
        disconnect() {}
    },
);

describe("ReportForm, drill import report", () => {
    const original = window.electron;
    let report: {
        showInfo: ReturnType<typeof vi.fn>;
        lastDrillFile: ReturnType<typeof vi.fn>;
        submit: ReturnType<typeof vi.fn>;
        onProgress: ReturnType<typeof vi.fn>;
    };
    let chooseDrillFile: ReturnType<typeof vi.fn>;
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
            lastDrillFile: vi.fn(async () => ({
                name: "Fall Show.3dz",
                bytes: DRILL,
            })),
            submit: vi.fn(async () => ({
                ok: true,
                id: 7,
                showFileTooLarge: false,
            })),
            onProgress: vi.fn(() => () => {}),
        };
        chooseDrillFile = vi.fn(async () => ({
            path: "/shows/Winter.drl",
            bytes: DRILL,
        }));
        window.electron = {
            ...original,
            report: { ...original?.report, ...report },
            chooseDrillFile,
        } as typeof window.electron;
        onSent.mockClear();
    });

    afterEach(() => {
        cleanup();
        window.electron = original;
        useReportDrawerStore.setState({ requested: null, open: false });
    });

    it("opens on the drill last imported, named in the title, and sends it with the ticked boxes", async () => {
        openDrillImportReport();
        mount();

        expect(
            await screen.findByTestId("report-drill-file"),
        ).toHaveTextContent("Fall Show.3dz");
        expect(screen.getByLabelText("Summary")).toHaveValue(
            "Fall Show.3dz didn't import right",
        );

        await userEvent.click(
            screen.getByLabelText("Curved paths came in straight"),
        );
        await userEvent.click(screen.getByLabelText("Spots are off"));
        await userEvent.click(
            screen.getByRole("button", { name: "Send report" }),
        );

        await waitFor(() => expect(onSent).toHaveBeenCalled());
        const request = report.submit.mock.calls[0][0];
        expect(request.report.kind).toBe("drill_import");
        expect(request.report.drill_problems).toEqual([
            "spots_off",
            "paths_straight",
        ]);
        expect(request.drillFiles).toHaveLength(1);
        expect(request.drillFiles[0]).toMatchObject({
            slot: "drill_file",
            name: "Fall Show.3dz",
        });
        expect(request.drillFiles[0].bytes.byteLength).toBe(4);
    });

    it("waits for a drill file when none was imported, and says why", async () => {
        report.lastDrillFile.mockResolvedValue(null);
        openDrillImportReport();
        mount();

        expect(
            await screen.findByText(
                "Choose the drill file to send this report.",
            ),
        ).toBeInTheDocument();
        expect(
            screen.getByRole("button", { name: "Send report" }),
        ).toBeDisabled();

        await userEvent.click(
            screen.getByRole("button", { name: "Choose drill file…" }),
        );
        expect(
            await screen.findByTestId("report-drill-file"),
        ).toHaveTextContent("Winter.drl");
        expect(
            screen.getByRole("button", { name: "Send report" }),
        ).toBeEnabled();
    });
});
