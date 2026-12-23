import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TolgeeProvider } from "@tolgee/react";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import tolgee from "@/global/singletons/Tolgee";
import { useInputModeStore } from "@/stores/InputModeStore";
import {
    DEFAULT_TOOLBAR_PANEL,
    useToolbarPanelStore,
} from "@/stores/ToolbarPanelStore";
import { setToolbarTabsSlot } from "@/components/titlebar/toolbarSlot";
import Toolbar, { PreviewToolbar } from "../Toolbar";
import {
    actionDisabledReason,
    hasActionHandler,
    isActionEnabled,
    runAction,
} from "@/shortcuts/registry";
import { useRecordPathStore } from "@/pathways/recordPathStore";
import { useShortcutOverridesStore } from "@/stores/ShortcutOverridesStore";
import { TIP_DATA } from "@/components/ui/Tip";

// The tabs' own controls need the database; these tests are about the touch toolbar's frame
vi.mock("../tabs/FileTab", () => ({ FileTab: () => <p>File controls</p> }));
vi.mock("../tabs/AlignmentTab", () => ({
    default: () => <p>Alignment controls</p>,
}));
vi.mock("../tabs/SelectTab", () => ({
    default: () => <p>Select controls</p>,
}));
vi.mock("@/shapes/tool/ShapesTab", () => ({
    default: () => <p>Shapes controls</p>,
}));

let slot: HTMLElement;

beforeEach(() => {
    localStorage.clear();
    useToolbarPanelStore.setState(DEFAULT_TOOLBAR_PANEL);
    useInputModeStore.setState({ mode: "touch" });
    // Stands in for the title bar's slot
    slot = document.createElement("div");
    slot.dataset.testid = "slot";
    document.body.append(slot);
    act(() => {
        setToolbarTabsSlot(slot);
    });
});

afterEach(() => {
    act(() => {
        setToolbarTabsSlot(null);
    });
    slot.remove();
    useInputModeStore.setState({ mode: "pointer" });
});

const renderWith = (ui: React.ReactNode) =>
    render(
        <TolgeeProvider tolgee={tolgee} fallback="">
            <TooltipProvider>{ui}</TooltipProvider>
        </TolgeeProvider>,
    );

const tab = (name: string) => screen.getByRole("tab", { name });

/** A finger's tap: the press, then the click it ends in */
const tapTab = (name: string) => {
    fireEvent.pointerDown(tab(name));
    fireEvent.mouseDown(tab(name));
    fireEvent.click(tab(name));
};

describe("touch toolbar", () => {
    it("puts the tabs in the title bar's slot, with the panel closed", () => {
        renderWith(<Toolbar />);
        expect(slot).toContainElement(tab("Alignment"));
        expect(screen.getByTestId("touch-toolbar")).not.toContainElement(
            tab("Alignment"),
        );
        expect(screen.getByTestId("toolbar-panel")).not.toBeVisible();
    });

    it("locks the title bar row in tempo mode, as App locks the rest", () => {
        const { rerender } = renderWith(
            <Toolbar
                tempoMode
                tempoModeClass="pointer-events-none opacity-30"
            />,
        );
        const row = screen.getByTestId("touch-toolbar-row");
        expect(row).toHaveAttribute("inert");
        expect(row).toHaveClass("pointer-events-none", "opacity-30");
        expect(slot).toContainElement(row);

        rerender(
            <TolgeeProvider tolgee={tolgee} fallback="">
                <TooltipProvider>
                    <Toolbar tempoMode={false} tempoModeClass="" />
                </TooltipProvider>
            </TolgeeProvider>,
        );
        expect(screen.getByTestId("touch-toolbar-row")).not.toHaveAttribute(
            "inert",
        );
    });

    it("a tap opens a tab, and a tap on the open tab closes it", () => {
        renderWith(<Toolbar />);
        tapTab("Select");
        expect(useToolbarPanelStore.getState()).toMatchObject({
            tab: "select",
            open: true,
        });
        tapTab("Select");
        expect(useToolbarPanelStore.getState().open).toBe(false);
    });

    it("a cancelled press doesn't carry over to the next tap", () => {
        useToolbarPanelStore.setState({ tab: "file", open: true });
        renderWith(<Toolbar />);
        // A press on the open tab that the system takes over (the row scrolled)
        fireEvent.pointerDown(tab("File"));
        fireEvent.pointerCancel(tab("File"));
        // Then the panel closes from the chevron, and a keyboard click opens the tab again
        fireEvent.click(screen.getByTestId("toolbar-panel-toggle"));
        fireEvent.click(tab("File"));
        expect(useToolbarPanelStore.getState().open).toBe(true);
    });

    it("Preview's switch takes the same title bar row", () => {
        renderWith(<PreviewToolbar />);
        expect(slot).toContainElement(
            screen.getByTestId("workspace-view-switch"),
        );
    });
});

describe("mouse toolbar", () => {
    it("keeps the tabs and their controls in place, on Alignment", () => {
        useInputModeStore.setState({ mode: "pointer" });
        renderWith(<Toolbar />);
        expect(slot).toBeEmptyDOMElement();
        expect(tab("Alignment")).toHaveAttribute("aria-selected", "true");
        expect(screen.getByText("Alignment controls")).toBeVisible();
        expect(screen.queryByTestId("toolbar-panel")).not.toBeInTheDocument();
    });
});

describe("the toolbar tabs' commands (#1500)", () => {
    afterEach(() => {
        useShortcutOverridesStore.setState({ overrides: {} });
    });

    it("mouse layout: a command shows its tab, as a click on the tab does", () => {
        useInputModeStore.setState({ mode: "pointer" });
        renderWith(<Toolbar />);
        act(() => {
            expect(runAction("toolbarTabSelect")).toBe(true);
        });
        expect(tab("Select")).toHaveAttribute("aria-selected", "true");
        expect(screen.getByText("Select controls")).toBeVisible();

        // Radix selects a tab on mouse down
        fireEvent.mouseDown(tab("File"), { button: 0 });
        expect(tab("File")).toHaveAttribute("aria-selected", "true");
        expect(screen.getByText("File controls")).toBeVisible();

        act(() => {
            runAction("toolbarTabShapes");
        });
        expect(screen.getByText("Shapes controls")).toBeVisible();
        act(() => {
            runAction("toolbarTabAlignment");
        });
        expect(screen.getByText("Alignment controls")).toBeVisible();
    });

    it("tablet layout: a command opens its tab's panel, and closes it when it is the one open, as a tap does", () => {
        renderWith(<Toolbar />);
        act(() => {
            runAction("toolbarTabSelect");
        });
        expect(useToolbarPanelStore.getState()).toMatchObject({
            tab: "select",
            open: true,
        });
        act(() => {
            runAction("toolbarTabFile");
        });
        expect(useToolbarPanelStore.getState()).toMatchObject({
            tab: "file",
            open: true,
        });
        act(() => {
            runAction("toolbarTabFile");
        });
        expect(useToolbarPanelStore.getState()).toMatchObject({
            tab: "file",
            open: false,
        });
        // And the tap still does the same
        tapTab("File");
        expect(useToolbarPanelStore.getState().open).toBe(true);
    });

    it("a tab has a tooltip only once its command has a key", () => {
        useInputModeStore.setState({ mode: "pointer" });
        renderWith(<Toolbar />);
        expect(tab("Select").hasAttribute(TIP_DATA.label)).toBe(false);
        act(() => {
            useShortcutOverridesStore.setState({
                overrides: { toolbarTabSelect: ["Alt+Shift+S"] },
            });
        });
        expect(tab("Select").getAttribute(TIP_DATA.label)).toBe("Select tab");
        expect(tab("Select").getAttribute(TIP_DATA.action)).toBe(
            "toolbarTabSelect",
        );
        expect(tab("File").hasAttribute(TIP_DATA.label)).toBe(false);
    });

    it("mouse layout: Record mode, which makes the toolbar inert, turns the commands off and says why", () => {
        useInputModeStore.setState({ mode: "pointer" });
        renderWith(<Toolbar />);
        act(() => {
            useRecordPathStore.setState({ phase: "armed" });
        });
        try {
            expect(isActionEnabled("toolbarTabSelect")).toBe(false);
            expect(actionDisabledReason("toolbarTabSelect")).toBe(
                "Not in Record mode — select Done to go back",
            );
            act(() => {
                expect(runAction("toolbarTabSelect")).toBe(false);
            });
            expect(tab("Alignment")).toHaveAttribute("aria-selected", "true");
        } finally {
            act(() => {
                useRecordPathStore.setState({ phase: "idle" });
            });
        }
        expect(isActionEnabled("toolbarTabSelect")).toBe(true);
    });

    it("tablet layout: the tabs sit in the title bar, which Record mode leaves alone, so the commands stay on", () => {
        renderWith(<Toolbar />);
        act(() => {
            useRecordPathStore.setState({ phase: "armed" });
        });
        try {
            expect(isActionEnabled("toolbarTabSelect")).toBe(true);
            tapTab("Select");
            expect(useToolbarPanelStore.getState()).toMatchObject({
                tab: "select",
                open: true,
            });
        } finally {
            act(() => {
                useRecordPathStore.setState({ phase: "idle" });
            });
        }
    });

    it.each(["pointer", "touch"] as const)(
        "%s layout: a tab with a key is still marked as the selected one",
        (mode) => {
            useInputModeStore.setState({ mode });
            useShortcutOverridesStore.setState({
                overrides: {
                    toolbarTabAlignment: ["Alt+Shift+A"],
                    toolbarTabSelect: ["Alt+Shift+S"],
                },
            });
            renderWith(<Toolbar />);
            // The tooltip's own data-state ("closed") must not take the tab's place
            expect(tab("Alignment")).toHaveAttribute("data-state", "active");
            expect(tab("Select")).toHaveAttribute("data-state", "inactive");
            expect(tab("Alignment").getAttribute(TIP_DATA.label)).toBe(
                "Alignment tab",
            );
            expect(
                document.querySelector('[role="tab"][data-state="active"]'),
            ).toBe(tab("Alignment"));

            if (mode === "touch") tapTab("Select");
            else fireEvent.mouseDown(tab("Select"), { button: 0 });
            expect(tab("Select")).toHaveAttribute("data-state", "active");
            expect(tab("Alignment")).toHaveAttribute("data-state", "inactive");
            // Hovering opens the tooltip, and the tab is still the selected one
            fireEvent.pointerMove(tab("Select"), { pointerType: "mouse" });
            fireEvent.focus(tab("Select"));
            expect(tab("Select")).toHaveAttribute("data-state", "active");
            if (mode === "touch")
                expect(useToolbarPanelStore.getState()).toMatchObject({
                    tab: "select",
                    open: true,
                });
        },
    );

    it("has no tab commands in Preview, which has no tabs", () => {
        renderWith(<PreviewToolbar />);
        expect(hasActionHandler("toolbarTabFile")).toBe(false);
    });
});
