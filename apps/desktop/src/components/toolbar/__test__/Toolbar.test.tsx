import {
    act,
    fireEvent,
    render,
    screen,
    waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TolgeeProvider } from "@tolgee/react";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import tolgee from "@/global/singletons/Tolgee";
import { useInputModeStore } from "@/stores/InputModeStore";
import {
    DEFAULT_TOOLBAR_PANEL,
    useToolbarPanelStore,
} from "@/stores/ToolbarPanelStore";
import { setToolbarTabsSlot } from "@/components/titlebar/toolbarSlot";
import { PreviewModeHost } from "@/components/preview/PreviewMode";
import { useCueSelectionStore } from "@/cues/cueSelectionStore";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import { useToolbarTabStore } from "@/stores/ToolbarTabStore";
import {
    useWorkspaceModeStore,
    workspaceMode,
} from "@/stores/WorkspaceModeStore";
import Toolbar, { PreviewToolbar } from "../Toolbar";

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

vi.mock("@/pathways/PathsTab", () => ({
    default: () => <p>Paths controls</p>,
}));
vi.mock("../cues/CueTab", () => ({
    default: ({ kind }: { kind: string }) => <p>{kind} cue controls</p>,
}));

vi.mock("../who/WhoButton", () => ({ default: () => <p>Who</p> }));
/** The show's cues, as the toolbar reads them to name a picked cue's kind */
const showCues = vi.hoisted(() => ({
    list: [] as { id: number; createdAt: string; type: string }[],
}));
vi.mock("@/hooks/queries/useCues", async (original) => ({
    ...(await original<object>()),
    allCuesQueryOptions: () => ({
        queryKey: ["cues"],
        queryFn: () => showCues.list,
    }),
}));

let slot: HTMLElement;

const Providers = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>
        <TolgeeProvider tolgee={tolgee} fallback="">
            <TooltipProvider>{children}</TooltipProvider>
        </TolgeeProvider>
    </QueryClientProvider>
);
let queryClient: QueryClient;

beforeEach(() => {
    localStorage.clear();
    queryClient = new QueryClient();
    useToolbarPanelStore.setState({
        ...DEFAULT_TOOLBAR_PANEL,
        animateSelect: false,
    });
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
    showCues.list = [];
    useCueSelectionStore.getState().pick(null);
    usePreviewModeStore.setState({ isPreview: false });
    useWorkspaceModeStore.setState({ workMode: "write" });
    useToolbarTabStore.setState({ writeTab: "alignment", cueTab: "position" });
});

const renderWith = (ui: React.ReactNode) => render(<Providers>{ui}</Providers>);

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
            <Providers>
                <Toolbar tempoMode={false} tempoModeClass="" />
            </Providers>,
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

    describe("in Animate", () => {
        beforeEach(() =>
            useWorkspaceModeStore.setState({ workMode: "animate" }),
        );
        /** Equipment holds its long and its short name, so a tab is read by the name it is given */
        const tabNames = () =>
            screen
                .getAllByRole("tab")
                .map(
                    (item) =>
                        item.getAttribute("aria-label") ?? item.textContent,
                );

        it("has a tab for each kind of cue, then Select, on Position", () => {
            renderWith(<Toolbar />);
            expect(tabNames()).toEqual([
                "Position",
                "Posture",
                "Facing",
                "Equipment",
                "Visible",
                "Select",
            ]);
            expect(tab("Position")).toHaveAttribute("aria-selected", "true");
            expect(screen.getByTestId("toolbar-panel")).not.toBeVisible();
        });

        it("a tap opens a cue tab's controls, and a tap on the open tab closes them", () => {
            renderWith(<Toolbar />);
            tapTab("Facing");
            expect(useToolbarTabStore.getState().cueTab).toBe("facing");
            expect(useToolbarPanelStore.getState().open).toBe(true);
            expect(screen.getByText("facing cue controls")).toBeVisible();
            tapTab("Facing");
            expect(useToolbarPanelStore.getState().open).toBe(false);
        });

        it("Select opens over the cue tab, which Write's tab and the cue tab outlast", () => {
            useToolbarPanelStore.setState({ tab: "shapes" });
            renderWith(<Toolbar />);
            tapTab("Visible");
            tapTab("Select");
            expect(screen.getByText("Select controls")).toBeVisible();
            expect(useToolbarPanelStore.getState().tab).toBe("shapes");
            expect(useToolbarTabStore.getState().cueTab).toBe("visible");
            tapTab("Visible");
            expect(screen.getByText("visible cue controls")).toBeVisible();
            act(() => {
                useWorkspaceModeStore.setState({ workMode: "write" });
            });
            expect(tab("Shapes")).toHaveAttribute("aria-selected", "true");
        });

        it("the field shows what the open cue tab is about, but not while Select is open", () => {
            renderWith(<Toolbar />);
            expect(useToolbarTabStore.getState().mounted).toBe(true);
            tapTab("Select");
            expect(useToolbarTabStore.getState().mounted).toBe(false);
            tapTab("Equipment");
            expect(useToolbarTabStore.getState().mounted).toBe(true);
        });
    });

    it("a picked cue shows Animate and opens its kind's tab, where its settings are", async () => {
        showCues.list = [{ id: 7, createdAt: "then", type: "facing" }];
        renderWith(
            <>
                <PreviewModeHost />
                <Toolbar />
            </>,
        );
        expect(workspaceMode()).toBe("write");
        act(() => {
            useCueSelectionStore.getState().pick(showCues.list[0]!);
        });
        await waitFor(() => expect(workspaceMode()).toBe("animate"));
        expect(tab("Facing")).toHaveAttribute("aria-selected", "true");
        expect(useToolbarPanelStore.getState().open).toBe(true);
        expect(screen.getByText("facing cue controls")).toBeVisible();
    });
});

describe("mouse toolbar", () => {
    beforeEach(() => useInputModeStore.setState({ mode: "pointer" }));

    /** The toolbar with the modes' actions handled, as in the app */
    const renderMouse = () =>
        renderWith(
            <>
                <PreviewModeHost />
                <Toolbar />
            </>,
        );
    const tabNames = () =>
        screen.getAllByRole("tab").map((item) => item.textContent);
    const showMode = (mode: "write" | "animate") =>
        fireEvent.click(screen.getByTestId(`workspace-view-${mode}`));
    /** Radix selects a tab as the press begins */
    const openTab = (name: string) =>
        fireEvent.mouseDown(tab(name), { button: 0 });

    it("keeps the tabs and their controls in place, on Alignment", () => {
        renderWith(<Toolbar />);
        expect(slot).toBeEmptyDOMElement();
        expect(tab("Alignment")).toHaveAttribute("aria-selected", "true");
        expect(screen.getByText("Alignment controls")).toBeVisible();
        expect(screen.queryByTestId("toolbar-panel")).not.toBeInTheDocument();
    });

    it("Write has the tabs that place performers, and no cue tab", () => {
        renderMouse();
        expect(tabNames()).toEqual(["File", "Alignment", "Shapes", "Paths"]);
        expect(screen.getByText("Who")).toBeVisible();
    });

    it("Animate has the cue tabs alone, on Position, and keeps the who button", () => {
        renderMouse();
        showMode("animate");
        expect(tabNames()).toEqual([
            "Position",
            "Posture",
            "Facing",
            "Equipment",
            "Visible",
        ]);
        expect(tab("Position")).toHaveAttribute("aria-selected", "true");
        expect(screen.getByText("position cue controls")).toBeVisible();
        expect(screen.queryByText("Alignment controls")).toBeNull();
        expect(screen.getByText("Who")).toBeVisible();
    });

    it("each mode remembers its open tab", () => {
        renderMouse();
        openTab("Shapes");
        expect(screen.getByText("Shapes controls")).toBeVisible();
        showMode("animate");
        openTab("Visible");
        expect(screen.getByText("visible cue controls")).toBeVisible();
        showMode("write");
        expect(tab("Shapes")).toHaveAttribute("aria-selected", "true");
        showMode("animate");
        expect(tab("Visible")).toHaveAttribute("aria-selected", "true");
    });

    it("a picked cue shows Animate and its kind's tab", async () => {
        showCues.list = [{ id: 7, createdAt: "then", type: "facing" }];
        renderMouse();
        expect(workspaceMode()).toBe("write");
        act(() => {
            useCueSelectionStore.getState().pick(showCues.list[0]!);
        });
        await waitFor(() => expect(workspaceMode()).toBe("animate"));
        expect(tab("Facing")).toHaveAttribute("aria-selected", "true");
    });

    it("going back to Write lets go of the picked cue, so Write stays", async () => {
        showCues.list = [{ id: 7, createdAt: "then", type: "visible" }];
        renderMouse();
        act(() => {
            useCueSelectionStore.getState().pick(showCues.list[0]!);
        });
        await waitFor(() => expect(workspaceMode()).toBe("animate"));
        showMode("write");
        expect(workspaceMode()).toBe("write");
        expect(useCueSelectionStore.getState().cueId).toBeNull();
        expect(tabNames()).toEqual(["File", "Alignment", "Shapes", "Paths"]);
    });
});
