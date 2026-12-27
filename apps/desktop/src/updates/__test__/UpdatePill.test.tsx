import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { TolgeeProvider } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import type { UpdateState } from "@/global/updates";
import UpdatePill from "../UpdatePill";

const ready: UpdateState = {
    currentVersion: "0.2.0",
    channel: "stable",
    phase: { kind: "downloaded", version: "0.2.1" },
    needsMoveToApplications: false,
    automaticDownload: true,
    releaseNotes: [
        {
            version: "0.2.1",
            html: "<h2>Fixed</h2><ul><li><strong>Fix Windows not opening files.</strong> Details.</li></ul>",
        },
    ],
};

async function openPopover(state: UpdateState) {
    Object.assign(window, {
        electron: {
            updates: {
                getState: vi.fn().mockResolvedValue(state),
                onState: vi.fn(() => () => {}),
            },
        },
    });
    render(
        <TolgeeProvider tolgee={tolgee} fallback="">
            <UpdatePill />
        </TolgeeProvider>,
    );
    await userEvent.click(await screen.findByTestId("update-pill"));
    return screen.findByTestId("update-popover");
}

describe("UpdatePill", () => {
    it("lists what the update changes above the step to take", async () => {
        const popover = await openPopover(ready);
        const notes = within(popover).getByTestId("update-release-notes");
        expect(within(notes).getByRole("listitem")).toHaveTextContent(
            /^Fix Windows not opening files$/,
        );
        expect(within(popover).getByTestId("update-now")).toBeInTheDocument();
    });

    it("shows no list when the feed has no notes", async () => {
        const popover = await openPopover({ ...ready, releaseNotes: [] });
        expect(
            within(popover).queryByTestId("update-release-notes"),
        ).not.toBeInTheDocument();
    });

    it("keeps to the way out when the update failed", async () => {
        const popover = await openPopover({
            ...ready,
            phase: { kind: "error", message: "404", version: "0.2.1" },
        });
        expect(
            within(popover).queryByTestId("update-release-notes"),
        ).not.toBeInTheDocument();
    });
});
