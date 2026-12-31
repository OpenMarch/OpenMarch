import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
    within,
} from "@testing-library/react";
import { TolgeeProvider } from "@tolgee/react";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import CommandPalette from "../palette/CommandPalette";
import { registerPaletteSource } from "../palette/sources";
import { registerActionHandler, runAction } from "../registry";
import { getPaletteUsageScores, recordPaletteUsage } from "../palette/usage";
import { useInputModeStore } from "@/stores/InputModeStore";
import { resetKeyboardSeen } from "@/stores/KeyboardSeenStore";
import {
    SETTINGS_SECTION_STORAGE_KEY,
    SHORTCUT_TO_RECORD_STORAGE_KEY,
} from "@/settings/openSettingsAt";

const offs: Array<() => void> = [];
/** A handler; a disabled one gives a reason unless `reason` is null (then it isn't listed) */
function handle(
    id: Parameters<typeof registerActionHandler>[0],
    enabled = true,
    reason: string | null = "Not now, for a test",
) {
    const run = vi.fn();
    offs.push(
        registerActionHandler(id, {
            run,
            isEnabled: () => enabled,
            disabledReason: () => reason ?? undefined,
        }),
    );
    return run;
}

function renderPalette() {
    render(
        <TolgeeProvider tolgee={tolgee} fallback="Loading...">
            <CommandPalette />
        </TolgeeProvider>,
    );
    act(() => {
        runAction("openCommandPalette");
    });
    return screen.getByRole("combobox");
}

const optionLabels = () =>
    screen.getAllByRole("option").map((o) => o.textContent);

describe("CommandPalette", () => {
    beforeAll(async () => {
        // jsdom has no layout, so it doesn't implement scrollIntoView.
        Element.prototype.scrollIntoView = vi.fn();
        await tolgee.run();
    });
    afterEach(() => {
        offs.splice(0).forEach((off) => off());
        cleanup();
        localStorage.clear();
    });

    it("lists handled actions and searches by keywords", () => {
        handle("exportCoordinateSheets");
        handle("exportVideo");
        const input = renderPalette();
        expect(optionLabels().some((l) => l?.startsWith("Export video"))).toBe(
            true,
        );
        expect(optionLabels().some((l) => l?.startsWith("Next page"))).toBe(
            false,
        );

        fireEvent.change(input, { target: { value: "print" } });
        expect(optionLabels()).toEqual([
            expect.stringMatching(/^Export coordinate sheets/),
        ]);
    });

    it("runs the chosen action after closing", async () => {
        const run = handle("exportVideo");
        const input = renderPalette();
        fireEvent.change(input, { target: { value: "video" } });
        fireEvent.keyDown(input, { key: "Enter" });
        await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
        expect(screen.queryByRole("combobox")).toBeNull();
    });

    it("opens Settings › Shortcuts on a row from its gear, without running it (#1496)", async () => {
        const run = handle("exportVideo");
        const openSettings = handle("openSettings");
        const input = renderPalette();
        fireEvent.change(input, { target: { value: "video" } });
        const option = screen.getByRole("option", { name: /Export video/ });
        const gear = within(option).getByTestId("change-shortcut-button");
        // A mouse aid only: the row's name stays the command's (e2e finds rows by exact name)
        expect(gear).toHaveAttribute("aria-hidden", "true");
        expect(gear).not.toHaveAttribute("aria-label");
        fireEvent.click(gear);
        await vi.waitFor(() => expect(openSettings).toHaveBeenCalledTimes(1));
        expect(run).not.toHaveBeenCalled();
        expect(screen.queryByRole("combobox")).toBeNull();
        expect(localStorage.getItem(SETTINGS_SECTION_STORAGE_KEY)).toBe(
            "shortcuts",
        );
        expect(
            JSON.parse(localStorage.getItem(SHORTCUT_TO_RECORD_STORAGE_KEY)!),
        ).toMatchObject({ action: "exportVideo" });
    });

    it("opens the highlighted row's menu with Shift+F10, keeping the gear out of Tab (#1496)", async () => {
        handle("exportVideo");
        const openSettings = handle("openSettings");
        const input = renderPalette();
        fireEvent.change(input, { target: { value: "video" } });
        const option = screen.getByRole("option", { name: /Export video/ });
        expect(
            within(option).getByTestId("change-shortcut-button"),
        ).toHaveAttribute("tabindex", "-1");
        fireEvent.keyDown(input, { key: "F10", shiftKey: true });
        fireEvent.click(
            await screen.findByRole("menuitem", { name: "Change shortcut…" }),
        );
        await vi.waitFor(() => expect(openSettings).toHaveBeenCalledTimes(1));
    });

    it("has no gear before a keyboard is used on a tablet (#1496)", () => {
        handle("exportVideo");
        useInputModeStore.setState({ mode: "touch" });
        resetKeyboardSeen();
        try {
            renderPalette();
            expect(screen.queryByTestId("change-shortcut-button")).toBeNull();
        } finally {
            useInputModeStore.setState({ mode: "pointer" });
        }
    });

    it("has Change shortcut… on a row's right-click menu (#1496)", async () => {
        handle("exportVideo");
        const openSettings = handle("openSettings");
        const input = renderPalette();
        fireEvent.change(input, { target: { value: "video" } });
        fireEvent.contextMenu(
            screen.getByRole("option", { name: /Export video/ }),
        );
        fireEvent.click(
            await screen.findByRole("menuitem", { name: "Change shortcut…" }),
        );
        await vi.waitFor(() => expect(openSettings).toHaveBeenCalledTimes(1));
        expect(
            JSON.parse(localStorage.getItem(SHORTCUT_TO_RECORD_STORAGE_KEY)!),
        ).toMatchObject({ action: "exportVideo" });
    });

    it("moves the selection with the arrow keys", () => {
        handle("exportVideo");
        handle("exportDrillCharts");
        const input = renderPalette();
        fireEvent.change(input, { target: { value: "export" } });
        const selected = () =>
            screen
                .getAllByRole("option")
                .findIndex((o) => o.getAttribute("aria-selected") === "true");
        expect(selected()).toBe(0);
        fireEvent.keyDown(input, { key: "ArrowDown" });
        expect(selected()).toBe(1);
        fireEvent.keyDown(input, { key: "ArrowUp" });
        fireEvent.keyDown(input, { key: "ArrowUp" });
        expect(selected()).toBe(optionLabels().length - 1);
    });

    it("shows disabled actions last and doesn't run them", () => {
        const run = handle("exportVideo", false);
        handle("exportDrillCharts");
        const input = renderPalette();
        fireEvent.change(input, { target: { value: "export" } });
        const options = screen.getAllByRole("option");
        const last = options[options.length - 1];
        expect(last).toHaveTextContent(/Export video/);
        expect(last).toHaveAttribute("aria-disabled", "true");
        expect(last).toHaveTextContent(/Not now, for a test/);
        fireEvent.click(last);
        expect(run).not.toHaveBeenCalled();
    });

    describe("searching for face front", () => {
        const search = () => {
            const input = renderPalette();
            fireEvent.change(input, { target: { value: "face front" } });
            return input;
        };

        it("puts Front first when the marchers face front already, and Enter does nothing", () => {
            const front = handle("facingFront", false);
            const others = [
                handle("facingBack"),
                handle("facingSide1"),
                handle("facingTurnLeft"),
                handle("openFrontEnsemble"),
            ];
            const input = search();
            const [first, second] = screen.getAllByRole("option");
            expect(first).toHaveTextContent(/^Facing: Front/);
            expect(first).toHaveTextContent(/Not now, for a test/);
            expect(first).toHaveAttribute("aria-disabled", "true");
            expect(first).toHaveAttribute("aria-selected", "true");
            expect(second).toHaveTextContent(/^Open front ensemble/);
            expect(optionLabels()).toHaveLength(2);

            fireEvent.keyDown(input, { key: "Enter" });
            // Still open: nothing ran, and nothing will once it closes
            expect(screen.getByRole("combobox")).toBe(input);
            for (const run of [front, ...others])
                expect(run).not.toHaveBeenCalled();

            fireEvent.keyDown(input, { key: "ArrowDown" });
            expect(second).toHaveAttribute("aria-selected", "true");
            fireEvent.keyDown(input, { key: "ArrowUp" });
            expect(first).toHaveAttribute("aria-selected", "true");
        });

        it("puts Front first however often Back is used", () => {
            handle("facingFront");
            handle("facingBack");
            for (let i = 0; i < 20; i++)
                recordPaletteUsage("action:facingBack");
            search();
            expect(optionLabels()).toEqual([
                expect.stringMatching(/^Facing: Front/),
            ]);
        });
    });

    it("doesn't list a disabled action that can't say why", () => {
        handle("exportVideo", false, null);
        handle("exportDrillCharts");
        const input = renderPalette();
        fireEvent.change(input, { target: { value: "export" } });
        expect(
            screen.queryByRole("option", { name: /Export video/ }),
        ).toBeNull();
        expect(
            screen.getByRole("option", { name: /Export drill charts/ }),
        ).toBeTruthy();
    });

    it("includes items from registered sources", async () => {
        const run = vi.fn();
        offs.push(
            registerPaletteSource({
                id: "test",
                getItems: () => [
                    {
                        id: "page:3",
                        label: "Go to page 3",
                        group: "Pages",
                        run,
                    },
                ],
            }),
        );
        const input = renderPalette();
        fireEvent.change(input, { target: { value: "page 3" } });
        fireEvent.keyDown(input, { key: "Enter" });
        await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    });

    it("opens with curated suggestions first", () => {
        handle("nextPage");
        handle("swapMarchers");
        handle("alignHorizontally");
        renderPalette();
        const suggested = screen.getByRole("group", { name: "Suggested" });
        expect(
            within(suggested)
                .getAllByRole("option")
                .map((o) => o.textContent),
        ).toEqual([
            expect.stringMatching(/^Align horizontally/),
            expect.stringMatching(/^Swap two marchers/),
        ]);
        expect(optionLabels()[2]).toMatch(/^Next page/);
    });

    it("puts runnable suggestions before unavailable ones", () => {
        handle("alignHorizontally", false);
        handle("swapMarchers");
        renderPalette();
        const suggested = screen.getByRole("group", { name: "Suggested" });
        const [first, second] = within(suggested).getAllByRole("option");
        expect(first).toHaveTextContent(/^Swap two marchers/);
        expect(first).toHaveAttribute("aria-selected", "true");
        expect(second).toHaveAttribute("aria-disabled", "true");
    });

    it("has no decorative border ring", () => {
        renderPalette();
        expect(document.querySelector(".palette-ring")).toBeNull();
    });

    it("positions the selection highlight once the portal content mounts", () => {
        handle("swapMarchers");
        renderPalette();
        const highlight =
            document.querySelector<HTMLElement>(".palette-highlight")!;
        expect(highlight.style.transform).toMatch(/^translateY\(/);
        expect(highlight.style.opacity).toBe("1");
    });

    it("puts frequently used commands first", () => {
        handle("nextPage");
        handle("alignHorizontally");
        recordPaletteUsage("action:nextPage");
        recordPaletteUsage("action:nextPage");
        renderPalette();
        const suggested = screen.getByRole("group", { name: "Suggested" });
        expect(within(suggested).getAllByRole("option")[0]).toHaveTextContent(
            /^Next page/,
        );
    });

    it("records usage when a command runs", async () => {
        handle("exportVideo");
        const input = renderPalette();
        fireEvent.change(input, { target: { value: "video" } });
        fireEvent.keyDown(input, { key: "Enter" });
        await vi.waitFor(() =>
            expect(getPaletteUsageScores().get("action:exportVideo")).toBe(100),
        );
    });
});

describe("palette usage", () => {
    it("weights recent use above old use", () => {
        const now = Date.now();
        const day = 24 * 60 * 60 * 1000;
        recordPaletteUsage("old", now - 60 * day);
        recordPaletteUsage("old", now - 60 * day);
        recordPaletteUsage("old", now - 60 * day);
        recordPaletteUsage("recent", now);
        const scores = getPaletteUsageScores(now);
        expect(scores.get("recent")).toBe(100);
        expect(scores.get("old")).toBe(90);
        localStorage.clear();
    });
});
