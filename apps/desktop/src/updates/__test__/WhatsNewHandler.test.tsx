import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TolgeeProvider } from "@tolgee/react";
import { toast } from "sonner";
import tolgee from "@/global/singletons/Tolgee";
import { releasePageUrl, type UpdateState } from "@/global/updates";
import { overlayOpen } from "@/components/timeline/timelineHotkeys";
import { layerIsOpen } from "@/shortcuts/context";
import { runAction } from "@/shortcuts/registry";
import ShortcutDispatcher from "@/shortcuts/ShortcutDispatcher";
import { useActionHandler } from "@/shortcuts/useActionHandler";
import { useAnalyticsQuestionStore } from "@/stores/AnalyticsQuestionStore";
import { useEditorModeStore } from "@/stores/EditorModeStore";
import AppVersion from "../AppVersion";
import WhatsNewHandler from "../WhatsNewHandler";
import {
    LAST_VERSION_STORAGE_KEY,
    readWhatsNew,
    savePendingNotes,
} from "../whatsNew";
import { useWhatsNewStore } from "../whatsNewStore";
import { version as running } from "../../../package.json";

const notes = [
    {
        version: running,
        html: "<h2>Fixed</h2><ul><li><strong>Fix Windows not opening files.</strong> Details.</li></ul>",
    },
];
const upToDate: UpdateState = {
    currentVersion: running,
    channel: "stable",
    phase: { kind: "upToDate", checkedAt: 0 },
    needsMoveToApplications: false,
    automaticDownload: true,
};

let send: (state: UpdateState) => void = () => {};
const openExternal = vi.fn();

function start(state: UpdateState | null, answer?: Promise<never>) {
    const listeners = new Set<(state: UpdateState) => void>();
    send = (next) => act(() => listeners.forEach((l) => l(next)));
    Object.assign(window, {
        electron: {
            openExternal,
            updates: {
                getState: vi.fn(() => answer ?? Promise.resolve(state)),
                onState: vi.fn((l: (state: UpdateState) => void) => {
                    listeners.add(l);
                    return () => listeners.delete(l);
                }),
            },
        },
    });
    return render(
        <TolgeeProvider tolgee={tolgee} fallback="">
            <WhatsNewHandler />
            <AppVersion>OpenMarch</AppVersion>
            <input aria-label="editor" />
        </TolgeeProvider>,
    );
}
const settle = () => act(() => new Promise((r) => setTimeout(r, 20)));
/** The last session ran an older version and saved the notes for this one */
const justUpdated = () => {
    localStorage.setItem(LAST_VERSION_STORAGE_KEY, "0.0.1");
    savePendingNotes(notes);
};
/** The page loads again, as when a show opens or the app starts */
const reloadStores = () =>
    useWhatsNewStore.setState(useWhatsNewStore.getInitialState());

beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
    reloadStores();
    openExternal.mockClear();
    vi.spyOn(toast, "info").mockReturnValue(1);
    useEditorModeStore.setState({ mode: "expert", loaded: true });
    useAnalyticsQuestionStore.setState({ status: "answered" });
});
afterEach(() => vi.restoreAllMocks());

describe("What's new after an update", () => {
    it("opens by itself once, with the changes, and not again once closed", async () => {
        justUpdated();
        const { unmount } = start(upToDate);
        const panel = await screen.findByTestId("whats-new");
        expect(within(panel).getByRole("listitem")).toHaveTextContent(
            /^Fix Windows not opening files$/,
        );
        expect(toast.info).not.toHaveBeenCalled();

        await userEvent.click(
            within(panel).getByRole("button", { name: "Close" }),
        );
        expect(screen.queryByTestId("whats-new")).not.toBeInTheDocument();
        expect(readWhatsNew().current?.seen).toBe(true);

        unmount();
        reloadStores();
        start(upToDate);
        await settle();
        expect(screen.queryByTestId("whats-new")).not.toBeInTheDocument();
    });

    it.each([
        ["Escape", () => userEvent.keyboard("{Escape}")],
        ["a press elsewhere", () => userEvent.click(document.body)],
        ["the version", () => userEvent.click(screen.getByText(running))],
    ])("counts as seen when closed with %s", async (_name, dismiss) => {
        justUpdated();
        start(upToDate);
        await screen.findByTestId("whats-new");
        await dismiss();
        expect(screen.queryByTestId("whats-new")).not.toBeInTheDocument();
        expect(readWhatsNew().current?.seen).toBe(true);
    });

    it("takes no focus, and leaves the editor's keys on, when it opens by itself", async () => {
        justUpdated();
        start(upToDate);
        const editor = screen.getByLabelText("editor");
        editor.focus();
        await screen.findByTestId("whats-new");
        expect(editor).toHaveFocus();
        expect(layerIsOpen()).toBe(false);
        expect(overlayOpen()).toBe(false);

        await userEvent.keyboard("a");
        expect(editor).toHaveValue("a");
        // Focus moving about the editor doesn't close it
        editor.blur();
        editor.focus();
        expect(screen.getByTestId("whats-new")).toBeInTheDocument();
        await userEvent.keyboard("{Escape}");
        expect(screen.queryByTestId("whats-new")).not.toBeInTheDocument();
        expect(editor).toHaveFocus();
    });

    it("closes on Escape without running the editor's own", async () => {
        justUpdated();
        const cancel = vi.fn();
        function Editor() {
            useActionHandler("cancelAlignmentUpdates", cancel);
            return <ShortcutDispatcher />;
        }
        render(<Editor />);
        start(upToDate);
        await screen.findByTestId("whats-new");
        await userEvent.keyboard("{Escape}");
        expect(screen.queryByTestId("whats-new")).not.toBeInTheDocument();
        expect(cancel).not.toHaveBeenCalled();
        await userEvent.keyboard("{Escape}");
        expect(cancel).toHaveBeenCalledOnce();
    });

    it("tells a screen reader when it opens by itself", async () => {
        justUpdated();
        start(upToDate);
        await screen.findByTestId("whats-new");
        expect(screen.getByRole("status")).toHaveTextContent(running);
        await userEvent.click(screen.getByText(running));
        expect(screen.getByRole("status")).toBeEmptyDOMElement();
    });

    it("waits for the next launch when setup is on screen", async () => {
        justUpdated();
        useEditorModeStore.setState({ mode: null, loaded: true });
        const first = start(upToDate);
        await settle();
        // Setup done, then a show opens: the same launch
        act(() => {
            useEditorModeStore.setState({ mode: "expert" });
        });
        await settle();
        first.unmount();
        reloadStores();
        const second = start(upToDate);
        await settle();
        expect(screen.queryByTestId("whats-new")).not.toBeInTheDocument();
        second.unmount();

        // The next launch
        sessionStorage.clear();
        reloadStores();
        start(upToDate);
        expect(await screen.findByTestId("whats-new")).toBeInTheDocument();
    });

    it("gives a short notice instead after an update with no saved notes", async () => {
        localStorage.setItem(LAST_VERSION_STORAGE_KEY, "0.0.1");
        start(upToDate);
        await settle();
        expect(screen.queryByTestId("whats-new")).not.toBeInTheDocument();
        expect(toast.info).toHaveBeenCalledOnce();
    });

    it("says nothing on the first install, or when the same version opens again", async () => {
        localStorage.clear();
        start(upToDate);
        await settle();
        cleanup();
        start(upToDate);
        await settle();
        expect(toast.info).not.toHaveBeenCalled();
    });

    it("saves the notes of an update as it's found, for after it installs", async () => {
        start(upToDate);
        await settle();
        const found = [{ version: "99.0.0", html: notes[0]!.html }];
        send({
            ...upToDate,
            phase: { kind: "available", version: "99.0.0" },
            releaseNotes: found,
        });
        expect(readWhatsNew().pending).toEqual(found);
    });

    it("waits for the updater to start", async () => {
        justUpdated();
        start(null);
        await settle();
        send(upToDate);
        expect(await screen.findByTestId("whats-new")).toBeInTheDocument();
        expect(toast.info).not.toHaveBeenCalled();
    });
});

describe("the version in the title bar", () => {
    it("shows the running version's notes again", async () => {
        justUpdated();
        start(upToDate);
        await userEvent.click(
            within(await screen.findByTestId("whats-new")).getByRole("button", {
                name: "Close",
            }),
        );
        await userEvent.click(screen.getByText(running));
        expect(await screen.findByTestId("whats-new")).toBeInTheDocument();
        expect(openExternal).not.toHaveBeenCalled();
    });

    it("opens the release page without notes for this version", async () => {
        savePendingNotes([{ version: "99.0.0", html: notes[0]!.html }]);
        start(upToDate);
        await userEvent.click(
            await screen.findByRole("button", { name: /What's new/ }),
        );
        expect(openExternal).toHaveBeenCalledWith(
            releasePageUrl("stable", running),
        );
        expect(screen.queryByTestId("whats-new")).not.toBeInTheDocument();
    });

    it("does the same from the command palette's action", async () => {
        start(upToDate);
        await screen.findByRole("button", { name: /What's new/ });
        act(() => void runAction("showWhatsNew"));
        expect(openExternal).toHaveBeenCalledOnce();
    });
});

describe("a build that can't update itself", () => {
    it.each([
        [
            "says so",
            () =>
                start({
                    ...upToDate,
                    phase: { kind: "unsupported", reason: "snap" },
                }),
        ],
        ["has no updater", () => start(null, Promise.reject(new Error("no")))],
    ])("keeps its plain version and notice when it %s", async (_n, launch) => {
        justUpdated();
        launch();
        await vi.waitFor(() => expect(toast.info).toHaveBeenCalledOnce());
        expect(localStorage.getItem(LAST_VERSION_STORAGE_KEY)).toBe(running);
        expect(screen.getByText(running).closest("button")).toBeNull();
        expect(screen.queryByTestId("whats-new")).not.toBeInTheDocument();
    });
});
