import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { TolgeeProvider } from "@tolgee/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import MarchersModal from "@/components/marcher/MarchersModal";
import MetronomeModal from "@/components/music/MetronomeModal";
import AppearanceModal from "@/components/marcher/appearance/AppearanceModal";
import PropsModal from "@/components/items/PropsModal";
import WorkspaceSettingsModal from "@/components/sidebar/WorkspaceSettingsModal";
import type { ActionId } from "@/shortcuts/definitions";
import {
    actionDisabledReason,
    hasActionHandler,
    isActionEnabled,
    runAction,
} from "@/shortcuts/registry";
import { useRecordPathStore } from "@/pathways/recordPathStore";
import { useSidebarModalStore } from "@/stores/SidebarModalStore";
import { TIP_DATA } from "@/components/ui/Tip";

/** The sidebar's panel buttons, the command of each (#1500) and the panel it opens */
const PANELS: Array<[ActionId, string, string]> = [
    ["sidebarMarchers", "Marchers", "marchers"],
    ["sidebarMetronome", "Metronome", "@openmarch/metronome"],
    ["sidebarAppearance", "Appearance", "marcher-appearance"],
    ["sidebarProps", "Props", "props"],
    ["sidebarShowSettings", "Show settings", "workspace-settings"],
];

const renderButtons = () =>
    render(
        <TolgeeProvider tolgee={tolgee} fallback="">
            <MarchersModal />
            <MetronomeModal />
            <AppearanceModal />
            <PropsModal />
            <WorkspaceSettingsModal />
        </TolgeeProvider>,
    );

const sidebar = () => useSidebarModalStore.getState();
const button = (panel: string) =>
    document.getElementById("sidebar-launcher-" + panel)!;

describe("the sidebar's panel commands (#1500)", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    beforeEach(() => {
        useSidebarModalStore.setState({ isOpen: false, contentId: "" });
    });
    afterEach(cleanup);

    it.each(PANELS)(
        "%s opens the %s panel, and closes it when it is the one open, as its button does",
        (action, name, panel) => {
            renderButtons();
            expect(button(panel).getAttribute("aria-label")).toBe(name);
            // The tooltip is the command's palette name, with its key once it has one
            expect(button(panel).getAttribute(TIP_DATA.label)).toBe(
                `${name} panel`,
            );
            expect(button(panel).getAttribute(TIP_DATA.action)).toBe(action);
            expect(button(panel).hasAttribute("title")).toBe(false);

            act(() => {
                expect(runAction(action)).toBe(true);
            });
            expect(sidebar()).toMatchObject({ isOpen: true, contentId: panel });
            const fromCommand = sidebar().content;
            act(() => {
                runAction(action);
            });
            expect(sidebar().isOpen).toBe(false);

            fireEvent.click(button(panel));
            expect(sidebar()).toMatchObject({ isOpen: true, contentId: panel });
            // The same panel either way
            expect((sidebar().content as { type: unknown }).type).toBe(
                (fromCommand as { type: unknown }).type,
            );
            fireEvent.click(button(panel));
            expect(sidebar().isOpen).toBe(false);
        },
    );

    it("goes from one panel straight to another", () => {
        renderButtons();
        act(() => {
            runAction("sidebarMarchers");
        });
        act(() => {
            runAction("sidebarProps");
        });
        expect(sidebar()).toMatchObject({ isOpen: true, contentId: "props" });
    });

    it("Record mode, which makes the sidebar inert, turns the commands off and says why", () => {
        renderButtons();
        act(() => {
            useRecordPathStore.setState({ phase: "recording" });
        });
        try {
            for (const [action] of PANELS) {
                expect(isActionEnabled(action)).toBe(false);
                expect(actionDisabledReason(action)).toBe(
                    "Not in Record mode — select Done to go back",
                );
            }
            act(() => {
                expect(runAction("sidebarMarchers")).toBe(false);
            });
            expect(sidebar().isOpen).toBe(false);
        } finally {
            act(() => {
                useRecordPathStore.setState({ phase: "idle" });
            });
        }
        for (const [action] of PANELS)
            expect(isActionEnabled(action)).toBe(true);
    });

    it("has no command while the sidebar is off screen", () => {
        renderButtons();
        for (const [action] of PANELS)
            expect(hasActionHandler(action)).toBe(true);
        cleanup();
        for (const [action] of PANELS)
            expect(hasActionHandler(action)).toBe(false);
    });
});
