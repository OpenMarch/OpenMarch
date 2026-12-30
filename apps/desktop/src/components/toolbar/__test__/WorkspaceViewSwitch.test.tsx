import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { TolgeeProvider } from "@tolgee/react";
import { TooltipProvider } from "@radix-ui/react-tooltip";
import tolgee from "@/global/singletons/Tolgee";
import { PreviewModeHost } from "@/components/preview/PreviewMode";
import { usePreviewModeStore } from "@/stores/PreviewModeStore";
import {
    useWorkspaceModeStore,
    workspaceMode,
} from "@/stores/WorkspaceModeStore";
import WorkspaceViewSwitch from "../WorkspaceViewSwitch";

const renderSwitch = () =>
    render(
        <TolgeeProvider tolgee={tolgee} fallback="">
            <TooltipProvider>
                {/* The modes' actions are handled here, as in the app */}
                <PreviewModeHost />
                <WorkspaceViewSwitch />
            </TooltipProvider>
        </TolgeeProvider>,
    );

const segment = (mode: "write" | "animate" | "preview") =>
    screen.getByTestId(`workspace-view-${mode}`);
const press = (mode: "write" | "animate" | "preview") =>
    fireEvent.click(segment(mode));

afterEach(() => {
    usePreviewModeStore.setState({ isPreview: false });
    useWorkspaceModeStore.setState({ workMode: "write" });
});

describe("the workspace switch", () => {
    it("lists Write, Animate and Preview, on Write", () => {
        renderSwitch();
        expect(
            screen.getAllByRole("radio").map((item) => item.textContent),
        ).toEqual(["Write", "Animate", "Preview"]);
        expect(segment("write")).toBeChecked();
    });

    it("shows the mode a segment names", () => {
        renderSwitch();
        press("animate");
        expect(workspaceMode()).toBe("animate");
        expect(segment("animate")).toBeChecked();
        press("preview");
        expect(workspaceMode()).toBe("preview");
        expect(segment("preview")).toBeChecked();
        press("write");
        expect(workspaceMode()).toBe("write");
    });

    it("goes from Preview straight to Animate", () => {
        renderSwitch();
        press("preview");
        press("animate");
        expect(workspaceMode()).toBe("animate");
    });

    it("a press on the mode that's on keeps it", () => {
        renderSwitch();
        press("preview");
        press("preview");
        expect(workspaceMode()).toBe("preview");
    });
});

// Where the touch title bar is narrow, the switch is this button and its menu (the two are
// swapped in CSS, so both are in the document here)
describe("the workspace switch's menu", () => {
    const menu = () => screen.getByTestId("workspace-view-menu");
    const open = () => fireEvent.keyDown(menu(), { key: "Enter" });

    it("names the mode on screen", () => {
        renderSwitch();
        expect(menu()).toHaveTextContent("Write");
        press("animate");
        expect(menu()).toHaveTextContent("Animate");
    });

    it("lists the three modes, with the one on screen checked, and shows the one chosen", () => {
        renderSwitch();
        open();
        expect(
            screen
                .getAllByRole("menuitemradio")
                // Its name; its key is beside it once a keyboard has been used
                .map((item) => item.firstElementChild?.textContent),
        ).toEqual(["Write", "Animate", "Preview"]);
        expect(screen.getByTestId("workspace-view-menu-write")).toBeChecked();
        fireEvent.click(screen.getByTestId("workspace-view-menu-animate"));
        expect(workspaceMode()).toBe("animate");
        open();
        fireEvent.click(screen.getByTestId("workspace-view-menu-preview"));
        expect(workspaceMode()).toBe("preview");
        open();
        fireEvent.click(screen.getByTestId("workspace-view-menu-write"));
        expect(workspaceMode()).toBe("write");
    });
});
