import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import RecoverableShows from "../RecoverableShows";

const show = {
    id: "copy-1",
    showPath: "/shows/Fall Show.dots",
    showExists: true,
    lastEditAt: "2026-12-01T10:00:00.000Z",
};

let workingCopy: {
    listRecoverable: ReturnType<typeof vi.fn>;
    recover: ReturnType<typeof vi.fn>;
    discard: ReturnType<typeof vi.fn>;
};

beforeEach(() => {
    workingCopy = {
        listRecoverable: vi.fn(async () => [show]),
        recover: vi.fn(async () => 200),
        discard: vi.fn(async () => undefined),
    };
    Object.assign(window, { electron: { workingCopy } });
});

function renderShows() {
    render(
        <TolgeeProvider tolgee={tolgee} fallback="">
            <RecoverableShows onRecovered={() => {}} />
        </TolgeeProvider>,
    );
}

describe("RecoverableShows", () => {
    it("asks before discarding a show's unsaved changes", async () => {
        const user = userEvent.setup();
        renderShows();
        await user.click(
            await screen.findByRole("button", { name: "Discard" }),
        );

        // Nothing is deleted until the person confirms
        expect(workingCopy.discard).not.toHaveBeenCalled();
        const dialog = await screen.findByRole("alertdialog");
        expect(dialog).toHaveTextContent("Fall Show");

        await user.click(
            screen.getByRole("button", { name: "Keep the changes" }),
        );
        await waitFor(() =>
            expect(screen.queryByRole("alertdialog")).toBeNull(),
        );
        expect(workingCopy.discard).not.toHaveBeenCalled();

        await user.click(screen.getByRole("button", { name: "Discard" }));
        await user.click(
            await screen.findByRole("button", { name: "Discard changes" }),
        );
        await waitFor(() =>
            expect(workingCopy.discard).toHaveBeenCalledWith("copy-1"),
        );
    });
});
