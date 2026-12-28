import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import type { WorkingCopyStatus } from "@om-electron/database/workingCopy/WorkingCopySession";
import WorkingCopySaveStatus from "../WorkingCopySaveStatus";

const workingCopy = {
    saveNow: vi.fn(async () => undefined),
    saveAs: vi.fn(async () => undefined),
};

async function openDetails(status: Partial<WorkingCopyStatus>) {
    const user = userEvent.setup();
    render(
        <TolgeeProvider tolgee={tolgee}>
            <WorkingCopySaveStatus
                status={{
                    state: "deferred",
                    showPath:
                        "C:\\Users\\Ana\\OneDrive\\Documents\\Opener.dots",
                    lastSavedAt: null,
                    syncService: "OneDrive",
                    ...status,
                }}
            />
        </TolgeeProvider>,
    );
    await user.click(screen.getByTestId("working-copy-state"));
    return { user, details: await screen.findByRole("dialog") };
}
const buttons = (details: HTMLElement) =>
    within(details)
        .getAllByRole("button")
        .map((button) => button.textContent);

beforeAll(async () => {
    await tolgee.run();
});
beforeEach(() => {
    vi.clearAllMocks();
    (window as unknown as { electron: unknown }).electron = { workingCopy };
});
afterEach(cleanup);

it("says Windows blocks the folder, not that OneDrive uses the show, and offers Save As first", async () => {
    const { user, details } = await openDetails({
        folderProblem: "blockedByWindows",
    });
    expect(details).toHaveTextContent(/Windows is blocking OpenMarch/);
    expect(details).toHaveTextContent(/Opener\.dots/);
    expect(details).not.toHaveTextContent(/OneDrive/);
    expect(buttons(details)).toEqual(["Save As…", "Save Now"]);
    await user.click(screen.getByRole("button", { name: "Save As…" }));
    expect(workingCopy.saveAs).toHaveBeenCalledTimes(1);
});

it("says when the person can't write in the folder", async () => {
    const { details } = await openDetails({
        folderProblem: "folderNotWritable",
    });
    expect(details).toHaveTextContent(/You don't have permission/);
    expect(buttons(details)).toEqual(["Save As…", "Save Now"]);
});

it("keeps to Save Now while a sync app holds the show", async () => {
    const { details } = await openDetails({});
    expect(details).toHaveTextContent(/OneDrive may be using it/);
    expect(buttons(details)).toEqual(["Save Now"]);
});

it("keeps to Save As for a read-only show", async () => {
    const { details } = await openDetails({ state: "readOnly" });
    expect(buttons(details)).toEqual(["Save As…"]);
});
