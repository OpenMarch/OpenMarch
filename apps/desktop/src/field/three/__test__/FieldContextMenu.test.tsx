import {
    act,
    cleanup,
    fireEvent,
    render,
    renderHook,
    screen,
} from "@testing-library/react";
import { useFieldMenuPointStore } from "../fieldMenuPoint";
import { TolgeeProvider } from "@tolgee/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
    afterEach,
    beforeAll,
    beforeEach,
    describe,
    expect,
    it,
    vi,
} from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import type { ActionId } from "@/shortcuts/definitions";
import { registerActionHandler } from "@/shortcuts/registry";
import {
    allMarchersQueryOptions,
    allMarcherRowsQueryOptions,
    allTagsQueryOptions,
    marcherIdsForAllTagIdsQueryOptions,
} from "@/hooks/queries";
import type { FieldEditor } from "@/field/editor/fieldEditor";
import FieldContextMenu, {
    FIELD_MENU_ACTIONS,
    useFieldMenu,
} from "../FieldContextMenu";
import type { FieldMarchers } from "../fieldMarchers";
import { useInputModeStore } from "@/stores/InputModeStore";
import { useToolbarTabStore } from "@/stores/ToolbarTabStore";
import {
    showWorkMode,
    useWorkspaceModeStore,
    workspaceMode,
} from "@/stores/WorkspaceModeStore";
import { PATH_FIELD_MENU } from "@/pathways/pathPenMode";
import { resetKeyboardSeen } from "@/stores/KeyboardSeenStore";
import {
    MENU_CONTENT_CLASS,
    MENU_LABEL_CLASS,
    POINT_MENU_PLACEMENT,
} from "@/components/ui/popupClasses";

/**
 * The field's right-click menu (#315): registered actions, with their enabled
 * state and live labels, run through the actions layer.
 */

const handlers: (() => void)[] = [];
function handle(
    id: ActionId,
    {
        enabled = true,
        label,
        checked = false,
        reason = "Not now, for a test",
    }: {
        enabled?: boolean;
        label?: string;
        checked?: boolean;
        /** Why it's disabled; null for none (then the menu leaves it out) */
        reason?: string | null;
    } = {},
) {
    const run = vi.fn();
    handlers.push(
        registerActionHandler(id, {
            run,
            isEnabled: () => enabled,
            label: () => label,
            checked: () => checked,
            disabledReason: () => reason ?? undefined,
        }),
    );
    return run;
}

function open({
    selectedCount = 1,
    timelineMode = true,
    onClose = vi.fn(),
    actions = null as readonly ActionId[] | null,
    marcher = null as number | null,
    performers = SHOW_PERFORMERS as readonly Performer[],
} = {}) {
    render(
        <TolgeeProvider tolgee={tolgee} fallback="Loading...">
            <QueryClientProvider client={showQueries(performers)}>
                <FieldContextMenu
                    at={{ x: 120, y: 80 }}
                    actions={actions}
                    marcher={marcher}
                    onClose={onClose}
                    selectedCount={selectedCount}
                    timelineMode={timelineMode}
                />
            </QueryClientProvider>
        </TolgeeProvider>,
    );
    return { onClose };
}

type Performer = { id: number; section: string; drill_prefix: string };
const SHOW_PERFORMERS: readonly Performer[] = [
    { id: 1, section: "Trumpet", drill_prefix: "T" },
    { id: 2, section: "Trumpet", drill_prefix: "T" },
    { id: 3, section: "Flute", drill_prefix: "F" },
];

/**
 * A show's performers and tags, as the Select submenu's lists read them (`useSelectBy`): Soloists
 * is on performer 2, Empty on nobody
 */
function showQueries(performers: readonly Performer[]) {
    const client = new QueryClient({
        defaultOptions: { queries: { staleTime: Infinity, retry: false } },
    });
    client.setQueryData(
        allMarchersQueryOptions().queryKey,
        performers as never,
    );
    client.setQueryData(
        allMarcherRowsQueryOptions().queryKey,
        performers as never,
    );
    client.setQueryData(allTagsQueryOptions().queryKey, [
        { id: 7, name: "Soloists" },
        { id: 8, name: "Empty" },
    ] as never);
    client.setQueryData(
        marcherIdsForAllTagIdsQueryOptions().queryKey,
        new Map([
            [7, [2]],
            [8, []],
        ]) as never,
    );
    return client;
}

/** Opens a submenu by its trigger's test id */
const openSub = (testId: string) =>
    fireEvent.click(screen.getByTestId(`field-menu-${testId}`));

const item = (id: ActionId) => screen.queryByTestId(`field-menu-${id}`);

describe("FieldContextMenu", () => {
    beforeAll(async () => {
        await tolgee.run();
    });
    afterEach(() => {
        useInputModeStore.getState().setPreference("auto");
        cleanup();
        handlers.splice(0).forEach((off) => off());
    });

    it("shows nothing until it's opened at a point", () => {
        render(
            <TolgeeProvider tolgee={tolgee} fallback="Loading...">
                <FieldContextMenu
                    at={null}
                    onClose={vi.fn()}
                    selectedCount={1}
                    timelineMode
                />
            </TolgeeProvider>,
        );
        expect(screen.queryByTestId("field-menu")).toBeNull();
    });

    it("reads no labels or enabled states while closed, as handlers change (#573 re-review)", () => {
        const label = vi.fn(() => "Clear Page 3");
        const isEnabled = vi.fn(() => true);
        handlers.push(
            registerActionHandler("setSelectedMarchersToPreviousPage", {
                run: vi.fn(),
                isEnabled,
                label,
            }),
        );
        render(
            <TolgeeProvider tolgee={tolgee} fallback="Loading...">
                <FieldContextMenu
                    at={null}
                    onClose={vi.fn()}
                    selectedCount={1}
                    timelineMode
                />
            </TolgeeProvider>,
        );
        handle("alignHorizontally");
        expect(label).not.toHaveBeenCalled();
        expect(isEnabled).not.toHaveBeenCalled();
    });

    it("runs the action chosen through the actions layer, then closes", () => {
        const run = handle("setSelectedMarchersToPreviousPage");
        const { onClose } = open();
        fireEvent.click(item("setSelectedMarchersToPreviousPage")!);
        expect(run).toHaveBeenCalledTimes(1);
        expect(onClose).toHaveBeenCalled();
    });

    it("offers only a mode's actions where it gives them: a path's Edit path and Remove path, with icons and no keys", () => {
        const edit = handle("editPath");
        handle("removePath");
        const { onClose } = open({ actions: ["editPath", "removePath"] });
        expect(item("editPath")?.textContent).toContain("Edit path");
        expect(item("removePath")?.textContent).toContain("Remove path");
        // Each with its icon; Remove path has no key, so it can't happen by accident
        expect(item("editPath")?.querySelector("svg")).not.toBeNull();
        expect(item("removePath")?.querySelector("svg")).not.toBeNull();
        expect(item("removePath")?.querySelector("kbd")).toBeNull();
        // None of the field's own
        for (const id of FIELD_MENU_ACTIONS)
            if (id !== "editPath" && id !== "removePath")
                expect(item(id)).toBeNull();
        fireEvent.click(item("editPath")!);
        expect(edit).toHaveBeenCalledTimes(1);
        expect(onClose).toHaveBeenCalled();
    });

    it("keeps the path bar's slots in their places, greyed out with the reason; Detach from group path after the line, before Remove path (round 6)", () => {
        handle("editPath");
        handle("editLine", {
            enabled: false,
            reason: "Click one of them again to pick just that marcher, then edit their line",
        });
        const detach = handle("detachPath", {
            label: "Detach 2 from group path",
        });
        handle("rejoinPath", { enabled: false });
        handle("adjustResetSpot", {
            enabled: false,
            reason: "Click one of them again to pick just that marcher, then match it to the group path",
        });
        handle("refitPath", { enabled: false, reason: "Already centered" });
        handle("detachAllPath", { enabled: false });
        handle("removePath");
        open({ actions: PATH_FIELD_MENU });
        const ids = Array.from(
            screen.getByTestId("field-menu").querySelectorAll("[data-testid]"),
        )
            .map((e) => e.getAttribute("data-testid")!)
            .filter((id) => /^field-menu-[a-zA-Z]+$/.test(id))
            .map((id) => id.replace("field-menu-", ""));
        // The bar's order: Edit group path, Edit <name>'s line, Match group (Rejoin only while it
        // can act); Re-fit only while it can act; Detach all only with the whole group selected
        expect(ids).toEqual([
            "editPath",
            "editLine",
            "adjustResetSpot",
            "detachPath",
            "removePath",
        ]);
        // Detach and Remove path after a line, apart from the routine entries, as under ···
        const separators = screen
            .getByTestId("field-menu")
            .querySelectorAll('[role="separator"]');
        expect(separators).toHaveLength(1);
        expect(separators[0]!.nextElementSibling).toBe(item("detachPath"));
        expect(item("detachPath")!.nextElementSibling).toBe(item("removePath"));
        expect(item("detachPath")!.textContent).toContain(
            "Detach 2 from group path",
        );
        expect(
            screen.getByTestId("field-menu-detachPath-note").textContent,
        ).toBe("Stops following group path changes");
        expect(item("editLine")).toHaveAttribute("aria-disabled", "true");
        expect(item("adjustResetSpot")).toHaveAttribute(
            "aria-disabled",
            "true",
        );
        fireEvent.click(item("detachPath")!);
        expect(detach).toHaveBeenCalledTimes(1);
    });

    it("detached marchers selected: Rejoin before Match group, no Detach (round 6)", () => {
        handle("editPath");
        handle("editLine", { enabled: false, reason: "Own path" });
        handle("detachPath", { enabled: false });
        handle("rejoinPath");
        handle("adjustResetSpot", {
            enabled: false,
            reason: "This marcher is detached: Rejoin puts it back on the group path",
        });
        handle("refitPath", { enabled: false });
        handle("detachAllPath", { enabled: false });
        handle("removePath");
        open({ actions: PATH_FIELD_MENU });
        expect(item("detachPath")).toBeNull();
        expect(item("rejoinPath")!.nextElementSibling).toBe(
            item("adjustResetSpot"),
        );
    });

    it("the whole group selected: no Detach, Detach all after a line beside Remove path, saying what it does (round 5)", () => {
        handle("editPath");
        handle("detachPath", {
            enabled: false,
            reason: "Select some marchers to detach them. To detach everyone, use ··· › Detach all 16 marchers",
        });
        const all = handle("detachAllPath", {
            label: "Detach all 16 marchers",
        });
        handle("removePath");
        open({ actions: PATH_FIELD_MENU });
        expect(item("detachPath")).toBeNull();
        const detachAll = item("detachAllPath")!;
        expect(detachAll.textContent).toContain("Detach all 16 marchers");
        expect(
            screen.getByTestId("field-menu-detachAllPath-note").textContent,
        ).toBe("Ends the group path; each marcher gets their own copy");
        const separator = screen
            .getByTestId("field-menu")
            .querySelector('[role="separator"]')!;
        expect(separator.nextElementSibling).toBe(detachAll);
        expect(detachAll.nextElementSibling).toBe(item("removePath"));
        fireEvent.click(detachAll);
        expect(all).toHaveBeenCalledTimes(1);
    });

    it("on a path's line, shows the Path group's entries only where they apply", () => {
        handle("editPath");
        handle("detachPath", { enabled: false });
        handle("rejoinPath");
        handle("removePath");
        open({
            actions: ["editPath", "detachPath", "rejoinPath", "removePath"],
        });
        expect(item("detachPath")).toBeNull();
        expect(item("rejoinPath")?.textContent).toContain("Rejoin group path");
        expect(item("rejoinPath")?.querySelector("svg")).not.toBeNull();
    });

    it("previews an entry while highlighted, and stops on leaving it or the menu closing", () => {
        const preview = vi.fn();
        handlers.push(
            registerActionHandler("timelineHoldFromPrevious", {
                run: vi.fn(),
                isEnabled: () => true,
                preview,
            }),
        );
        open({ timelineMode: true });
        const entry = item("timelineHoldFromPrevious")!;
        fireEvent.focus(entry);
        expect(preview).toHaveBeenLastCalledWith(true);
        fireEvent.blur(entry);
        expect(preview).toHaveBeenLastCalledWith(false);
        fireEvent.focus(entry);
        cleanup();
        expect(preview).toHaveBeenLastCalledWith(false);
    });

    it("shows an action that can't run with its reason, and running it does nothing", () => {
        const run = handle("pasteFormation", { enabled: false });
        open();
        const paste = item("pasteFormation")!;
        expect(paste).toHaveAttribute("aria-disabled", "true");
        expect(item("pasteFormation-reason-icon")).toBeTruthy();
        fireEvent.click(paste);
        expect(run).not.toHaveBeenCalled();
    });

    it("leaves out an action that can't run and can't say why, or has no handler", () => {
        handle("pasteFormation", { enabled: false, reason: null });
        open();
        expect(item("pasteFormation")).toBeNull();
        expect(item("alignVertically")).toBeNull();
    });

    it("offers editing the item right-clicked, first, only while one is selected", () => {
        for (const id of FIELD_MENU_ACTIONS) handle(id);
        handle("editSelectedItem", { enabled: false });
        open();
        expect(screen.queryByTestId("field-menu-editSelectedItem")).toBeNull();
    });

    it("offers Split here only where it applies: runnable, or greyed with why (#1336)", () => {
        handle("shapeSplitHere", { enabled: false, reason: null });
        open();
        expect(screen.queryByTestId("field-menu-shapeSplitHere")).toBeNull();
        cleanup();
        handle("shapeSplitHere", {
            enabled: false,
            reason: "A closed line can't be split yet",
        });
        open();
        expect(screen.getByTestId("field-menu-shapeSplitHere")).toBeTruthy();
        expect(
            screen.getByTestId("field-menu-shapeSplitHere-reason"),
        ).toBeTruthy();
        cleanup();
        handle("shapeSplitHere");
        open();
        expect(screen.getByTestId("field-menu-shapeSplitHere")).toBeTruthy();
        expect(
            screen.queryByTestId("field-menu-shapeSplitHere-reason"),
        ).toBeNull();
    });

    it("offers Split… in a menu opened from the keyboard, not at a place (#1358)", () => {
        handle("shapeSplit");
        useFieldMenuPointStore.setState({ at: null });
        open();
        expect(screen.getByTestId("field-menu-shapeSplit")).toBeTruthy();
        cleanup();
        handle("shapeSplit");
        useFieldMenuPointStore.setState({ at: { x: 10, y: 10 } });
        open();
        expect(screen.queryByTestId("field-menu-shapeSplit")).toBeNull();
        useFieldMenuPointStore.setState({ at: null });
    });

    it("with a mouse, is short: what the toolbar has a tab for is one entry that opens it", () => {
        for (const id of FIELD_MENU_ACTIONS) handle(id);
        for (const id of [
            "shapeUngroup",
            "shapeSplitHere",
            "shapeSplit",
        ] as const)
            handle(id, { enabled: false, reason: null });
        handle("shapeSplitFromHere", { enabled: false, reason: null });
        for (const id of [...PATH_FIELD_MENU, "reverseTrail"] as const)
            handle(id, { enabled: false, reason: null });
        handle("showFromPlayhead", { enabled: false, checked: true });
        open({ selectedCount: 2 });
        const groups: string[][] = [[]];
        for (const el of Array.from(screen.getByTestId("field-menu").children))
            if (el.getAttribute("role") === "separator") groups.push([]);
            else
                groups[groups.length - 1]!.push(
                    el.getAttribute("data-testid")!.replace("field-menu-", ""),
                );
        expect(groups).toEqual([
            ["editSelectedItem", "resizeSelectedItem", "lockSelectedItem"],
            // Hide or Show: only the one that changes something
            ["tab-equipment", "tab-facing", "hideFromPlayhead"],
            [
                "copyFormation",
                "pasteFormation",
                "pasteFormationInPlace",
                "pasteMirrored",
            ],
            ["selectSameSection", "selectSameEquipment", "selectAllMarchers"],
            ["shapeGroup"],
            [
                "timelineHoldFromPrevious",
                "timelineHoldOverWindow",
                "setSelectedMarchersToPreviousPage",
                "hold-style",
            ],
            ["splitSelectedIntoNewMove", "timelineSplitMoveAtPlayhead"],
            [
                "tab-alignment",
                "order",
                "swapMarchers",
                "setSelectedMarchersToNextPage",
            ],
            ["fieldEditMode"],
        ]);
        openSub("hold-style");
        expect(item("timelineHoldStyleMarkTime")).toHaveTextContent(
            /^Mark time/,
        );
    });

    it("a tab's entry shows the tab's mode, then opens the tab", () => {
        for (const id of FIELD_MENU_ACTIONS) handle(id);
        // The modes' actions, as the app handles them
        for (const mode of ["write", "animate"] as const)
            handlers.push(
                registerActionHandler(
                    mode === "write" ? "showWriteMode" : "showAnimateMode",
                    { run: () => showWorkMode(mode), isEnabled: () => true },
                ),
            );
        open({ selectedCount: 2 });
        expect(workspaceMode()).toBe("write");
        fireEvent.click(screen.getByTestId("field-menu-tab-facing"));
        expect(workspaceMode()).toBe("animate");
        expect(useToolbarTabStore.getState().cueTab).toBe("facing");

        cleanup();
        useToolbarTabStore.setState({ writeTab: "shapes" });
        open({ selectedCount: 2 });
        fireEvent.click(screen.getByTestId("field-menu-tab-alignment"));
        expect(workspaceMode()).toBe("write");
        expect(useToolbarTabStore.getState().writeTab).toBe("alignment");
        // Animate keeps its own tab for the next time
        expect(useToolbarTabStore.getState().cueTab).toBe("facing");
        useWorkspaceModeStore.setState({ workMode: "write" });
        useToolbarTabStore.setState({ cueTab: "equipment" });
    });

    it("with a mouse and nobody selected, leaves picking groups to the who button", () => {
        for (const id of FIELD_MENU_ACTIONS) handle(id);
        open({ selectedCount: 0 });
        expect(item("selectAllMarchers")).toBeTruthy();
        expect(item("selectSameSection")).toBeNull();
        expect(screen.queryByTestId("field-menu-tab-equipment")).toBeNull();
        expect(screen.queryByTestId("field-menu-tab-alignment")).toBeNull();
    });

    it("lists the actions in groups, with the page state commands together (touch layout)", () => {
        useInputModeStore.getState().setPreference("touch");
        for (const id of FIELD_MENU_ACTIONS) handle(id);
        handle("shapeGroup", { enabled: false, reason: null });
        handle("shapeUngroup", { enabled: false, reason: null });
        handle("shapeSplitHere", { enabled: false, reason: null });
        handle("shapeSplitFromHere", { enabled: false, reason: null });
        handle("shapeSplit", { enabled: false, reason: null });
        // The Path group shows only what applies: here Edit path, Edit <name>'s line, then after a
        // line Detach, Detach all and Remove path
        for (const id of [
            "rejoinPath",
            "adjustResetSpot",
            "reverseTrail",
            "refitPath",
        ] as const)
            handle(id, { enabled: false, reason: null });
        // Two selected, so Swap can run, and a line's order shows
        open({ selectedCount: 2 });
        const content = screen.getByTestId("field-menu");
        const groups: string[][] = [[]];
        for (const el of Array.from(content.children)) {
            if (el.getAttribute("role") === "separator") groups.push([]);
            else
                groups[groups.length - 1]!.push(
                    el.getAttribute("data-testid")!.replace("field-menu-", ""),
                );
        }
        expect(groups).toEqual([
            ["editSelectedItem", "resizeSelectedItem", "lockSelectedItem"],
            // Copy and paste (#961), and Paste mirrored
            [
                "copyFormation",
                "pasteFormation",
                "pasteFormationInPlace",
                "pasteMirrored",
            ],
            // The selection's own: Select › and Select all
            ["select", "selectAllMarchers"],
            ["editPath", "editLine"],
            ["detachPath", "detachAllPath", "removePath"],
            [
                "timelineHoldFromPrevious",
                "timelineHoldOverWindow",
                "setSelectedMarchersToPreviousPage",
            ],
            [
                "timelineHoldStyleDefault",
                "timelineHoldStyleStand",
                "timelineHoldStyleMarkTime",
                "timelineHoldStyleHighMarkTime",
            ],
            // #992: what the selection holds and faces, as submenus (selecting by what's held is
            // under Select ›); the picked cue's performers while they can change
            [
                "equipment",
                // Facing (#993)
                "facing",
                // Visible (#1245): the selection off the field from the playhead, or back on
                "hideFromPlayhead",
                "showFromPlayhead",
                "cueAddSelected",
                "cueRemoveSelected",
            ],
            ["splitSelectedIntoNewMove", "timelineSplitMoveAtPlayhead"],
            // Two selected: a line's order
            ["setMarcherOrder", "reverseMarcherOrder", "clearMarcherOrder"],
            [
                "alignHorizontally",
                "alignVertically",
                "evenlyDistributeHorizontally",
                "evenlyDistributeVertically",
                "swapMarchers",
                "setSelectedMarchersToNextPage",
            ],
            ["fieldEditMode"],
        ]);
        expect(item("copyFormation")).toHaveTextContent("Copy");
        expect(item("pasteFormation")).toHaveTextContent("Paste");
        expect(item("pasteFormationInPlace")).toHaveTextContent(
            "Paste exactly",
        );
        expect(item("timelineHoldFromPrevious")).toHaveTextContent(
            "Hold from last keyframe",
        );
        expect(item("setSelectedMarchersToPreviousPage")).toHaveTextContent(
            "Clear this page (selected)",
        );
        expect(item("timelineHoldOverWindow")).toHaveTextContent(
            "Hold from start flag to playhead",
        );
        expect(item("setSelectedMarchersToNextPage")).toHaveTextContent(
            "Move to next page's spots (selected)",
        );
    });

    it("shows Hold style as a group while any of it can run, with the style in effect checked (#775)", () => {
        useInputModeStore.getState().setPreference("touch");
        const styles = [
            "timelineHoldStyleDefault",
            "timelineHoldStyleStand",
            "timelineHoldStyleMarkTime",
            "timelineHoldStyleHighMarkTime",
        ] as const;
        // Nobody Held at the playhead: none can run, and none is in effect
        for (const id of styles) handle(id, { enabled: false });
        open();
        for (const id of styles) expect(item(id)).toBeNull();
        cleanup();
        handlers.splice(0).forEach((off) => off());

        // A Held hold on the show setting: that entry is checked (so off), the others run
        handle("timelineHoldStyleDefault", { enabled: false, checked: true });
        const markTime = handle("timelineHoldStyleMarkTime");
        handle("timelineHoldStyleStand");
        handle("timelineHoldStyleHighMarkTime");
        open();
        expect(item("timelineHoldStyleDefault")).toHaveAttribute(
            "aria-checked",
            "true",
        );
        expect(item("timelineHoldStyleDefault")).toHaveTextContent(
            "Hold style: Show setting",
        );
        expect(item("timelineHoldStyleStand")).toHaveTextContent(
            "Hold style: Stand",
        );
        expect(item("timelineHoldStyleHighMarkTime")).toHaveTextContent(
            "Hold style: High mark time",
        );
        fireEvent.click(item("timelineHoldStyleMarkTime")!);
        expect(markTime).toHaveBeenCalledTimes(1);
    });

    it("keeps room for a check only in front of the page state commands", () => {
        useInputModeStore.getState().setPreference("touch");
        for (const id of FIELD_MENU_ACTIONS) handle(id);
        open();
        // The check slot is a fixed-width span ahead of the words
        const hasCheckSlot = (id: ActionId) =>
            item(id)!.firstElementChild?.classList.contains("w-[14px]") ??
            false;
        expect(hasCheckSlot("timelineHoldFromPrevious")).toBe(true);
        expect(hasCheckSlot("setSelectedMarchersToPreviousPage")).toBe(true);
        // Move to next page's spots is an edit, with the arranging commands
        expect(hasCheckSlot("setSelectedMarchersToNextPage")).toBe(false);
        expect(hasCheckSlot("alignHorizontally")).toBe(false);
    });

    it("shows Hold from start flag to playhead only while it's available (#476)", () => {
        for (const id of FIELD_MENU_ACTIONS) handle(id);
        handle("timelineHoldOverWindow", { enabled: false });
        open();
        expect(item("timelineHoldOverWindow")).toBeNull();
        expect(item("timelineHoldFromPrevious")).not.toBeNull();
    });

    it("shows a split it can't run greyed out with its reason, before it's tried, and hides splits outside timeline mode", () => {
        const split = handle("timelineSplitMoveAtPlayhead", {
            enabled: false,
            reason: "Can't split at a count while a line follows a trail. Remove the trail first.",
        });
        handle("splitSelectedIntoNewMove");
        open();
        const entry = item("timelineSplitMoveAtPlayhead")!;
        expect(entry).toHaveAttribute("aria-disabled", "true");
        fireEvent.click(entry);
        expect(split).not.toHaveBeenCalled();
        expect(screen.getAllByText(/follows a trail/).length).toBeGreaterThan(
            0,
        );
        expect(item("splitSelectedIntoNewMove")).not.toHaveAttribute(
            "aria-disabled",
        );
        cleanup();
        open({ timelineMode: false });
        expect(item("timelineSplitMoveAtPlayhead")).toBeNull();
        expect(item("splitSelectedIntoNewMove")).toBeNull();
    });

    it("runs the hold command through the actions layer, and greys it out where it can't run", () => {
        const blocked = handle("timelineHoldFromPrevious", { enabled: false });
        open();
        fireEvent.click(item("timelineHoldFromPrevious")!);
        expect(blocked).not.toHaveBeenCalled();
        expect(item("timelineHoldFromPrevious")).toHaveAttribute(
            "aria-disabled",
            "true",
        );
        cleanup();
        handlers.splice(0).forEach((off) => off());
        const hold = handle("timelineHoldFromPrevious");
        open();
        expect(item("timelineHoldFromPrevious")).not.toHaveAttribute(
            "aria-disabled",
        );
        fireEvent.click(item("timelineHoldFromPrevious")!);
        expect(hold).toHaveBeenCalledTimes(1);
    });

    it("shows a hold command every selected marcher is already in as checked, and it does nothing", () => {
        // All Held: the handler says checked (and off), as useHoldActionHandlers does
        const hold = handle("timelineHoldFromPrevious", {
            enabled: false,
            checked: true,
        });
        handle("setSelectedMarchersToPreviousPage");
        open();
        const entry = item("timelineHoldFromPrevious")!;
        expect(entry).toHaveAttribute("role", "menuitemcheckbox");
        expect(entry).toHaveAttribute("aria-checked", "true");
        expect(entry).toHaveAttribute("data-disabled");
        expect(entry).toHaveTextContent(/^Hold from last keyframe/);
        fireEvent.click(entry);
        expect(hold).not.toHaveBeenCalled();
        expect(item("setSelectedMarchersToPreviousPage")).not.toHaveAttribute(
            "data-disabled",
        );
    });

    it("shows a mixed selection's count in the label, and runs", () => {
        const hold = handle("timelineHoldFromPrevious", {
            label: "Hold from last keyframe (3 of 5)",
        });
        handle("setSelectedMarchersToPreviousPage", {
            label: "Clear this page (2 of 5 selected)",
        });
        open();
        const entry = item("timelineHoldFromPrevious")!;
        expect(entry).toHaveTextContent("Hold from last keyframe (3 of 5)");
        expect(entry).not.toHaveAttribute("data-disabled");
        expect(item("setSelectedMarchersToPreviousPage")).toHaveTextContent(
            "Clear this page (2 of 5 selected)",
        );
        fireEvent.click(entry);
        expect(hold).toHaveBeenCalledTimes(1);
    });

    it("leaves the hold command out outside timeline mode, but keeps Clear this page", () => {
        handle("timelineHoldFromPrevious");
        handle("setSelectedMarchersToPreviousPage");
        open({ timelineMode: false });
        expect(item("timelineHoldFromPrevious")).toBeNull();
        expect(item("setSelectedMarchersToPreviousPage")).not.toBeNull();
    });

    it("offers Select only this marcher only when opened on a marcher of a box selected whole, and runs it there (tablet 1.5)", () => {
        const run = handle("shapeEnterBox");
        open();
        expect(item("shapeEnterBox")).toBeNull();
        cleanup();
        open({ marcher: 7 });
        fireEvent.click(item("shapeEnterBox")!);
        expect(run).toHaveBeenCalledWith({ marcherId: 7 });
    });

    it("leaves Select only this marcher out while no box is selected whole", () => {
        handle("shapeEnterBox", { enabled: false });
        open({ marcher: 7 });
        expect(item("shapeEnterBox")).toBeNull();
    });

    it("offers Swap only with two marchers selected", () => {
        // Three selected: its handler says it can't
        const off = handle("swapMarchers", {
            enabled: false,
            reason: "Select 2 marchers to swap them",
        });
        open({ selectedCount: 3 });
        expect(item("swapMarchers")).toBeNull();
        cleanup();
        handlers.splice(0).forEach((h) => h());
        void off;
        const run = handle("swapMarchers");
        open({ selectedCount: 2 });
        fireEvent.click(item("swapMarchers")!);
        expect(run).toHaveBeenCalledTimes(1);
    });

    it("opens like a system's context menu, its top corner at the point, sliding to stay on screen and scrolling past the window's height, with a mouse or a finger (#928; owner, 2026-11-18)", () => {
        const fits = (menu: HTMLElement) => {
            expect(menu).toHaveAttribute("data-side", "right");
            expect(menu).toHaveAttribute("data-align", "start");
            // Never taller than the room there: it scrolls instead
            expect(menu.className).toContain(
                "max-h-[var(--radix-dropdown-menu-content-available-height)]",
            );
            expect(menu.className).toContain("overflow-y-auto");
        };
        open();
        fits(screen.getByTestId("field-menu"));
        cleanup();
        const before = useInputModeStore.getState().preference;
        act(() => {
            useInputModeStore.getState().setPreference("touch");
        });
        try {
            open();
            fits(screen.getByTestId("field-menu"));
        } finally {
            act(() => {
                useInputModeStore.getState().setPreference(before);
            });
            localStorage.clear();
        }
    });

    it("every menu built on the shared panel is capped to the room Radix finds, and scrolls", () => {
        expect(MENU_CONTENT_CLASS).toContain(
            "max-h-[var(--radix-dropdown-menu-content-available-height)]",
        );
        expect(MENU_CONTENT_CLASS).toContain("overflow-y-auto");
        expect(POINT_MENU_PLACEMENT).toMatchObject({
            side: "right",
            align: "start",
            sticky: "always",
            avoidCollisions: true,
        });
        expect(POINT_MENU_PLACEMENT.collisionPadding).toBeGreaterThan(0);
    });

    describe("shortcut caps (#880)", () => {
        const caps = () =>
            screen.getByTestId("field-menu").querySelectorAll("kbd.shortcut");

        afterEach(() => {
            act(() => {
                useInputModeStore.getState().setPreference("auto");
            });
            localStorage.clear();
            resetKeyboardSeen();
        });

        it("shows each entry's cap with a mouse layout", () => {
            handle("selectAllMarchers");
            open();
            expect(caps().length).toBeGreaterThan(0);
            expect(
                item("selectAllMarchers")!.querySelector("kbd"),
            ).not.toBeNull();
        });

        it("hides them in the touch layout until a hardware key is pressed, keeping the entries", () => {
            act(() => {
                useInputModeStore.getState().setPreference("touch");
            });
            handle("selectAllMarchers");
            handle("setSelectedMarchersToPreviousPage", {
                label: "Clear Page 3",
            });
            open();
            expect(caps()).toHaveLength(0);
            // The entries, their words and their enabled states are as they were
            expect(item("selectAllMarchers")).toHaveTextContent("Select all");
            expect(item("selectAllMarchers")).not.toHaveAttribute(
                "data-disabled",
            );
            expect(item("setSelectedMarchersToPreviousPage")).toHaveTextContent(
                "Clear Page 3",
            );

            // A hardware keyboard's key, outside a text field
            act(() => {
                fireEvent.keyDown(window, { key: "Shift" });
            });
            expect(caps().length).toBeGreaterThan(0);
            expect(
                item("selectAllMarchers")!.querySelector("kbd"),
            ).not.toBeNull();
        });
    });

    describe("Select › (#1359), in the touch layout", () => {
        beforeEach(() => useInputModeStore.getState().setPreference("touch"));
        /** The direct children of an open submenu, as test ids without the prefix */
        const entries = (testId: string) =>
            Array.from(
                screen.getByTestId(`field-menu-${testId}-content`).children,
            ).map((el) =>
                el.getAttribute("role") === "separator"
                    ? "---"
                    : el
                          .getAttribute("data-testid")!
                          .replace("field-menu-", ""),
            );

        it("holds Select same section and same equipment, the Select tab's lists, then Holding", () => {
            for (const id of FIELD_MENU_ACTIONS) handle(id);
            open();
            openSub("select");
            expect(entries("select")).toEqual([
                "selectSameSection",
                "selectSameEquipment",
                "---",
                "select-section",
                "select-family",
                "select-tag",
                "---",
                "select-holding",
            ]);
            expect(item("selectSameSection")).toHaveTextContent(
                "Select same section",
            );
            expect(item("selectSameEquipment")).toHaveTextContent(
                "Select same equipment",
            );
            expect(item("select-section")).toHaveTextContent("Section");
            expect(item("select-family")).toHaveTextContent("Family");
            expect(item("select-tag")).toHaveTextContent("Tag");
            expect(item("select-holding")).toHaveTextContent("Holding");
            // Nothing in Select can be checked: no room for a check in front of its names, so
            // they line up with Select same section and Select all
            expect(item("select")!.querySelector(".w-\\[14px\\]")).toBeNull();
            expect(
                item("select-section")!.querySelector(".w-\\[14px\\]"),
            ).toBeNull();
            expect(
                item("equipment")!.querySelector(".w-\\[14px\\]"),
            ).not.toBeNull();
            // Select by equipment is gone from the top level
            expect(item("select-holding-guard")).toBeNull();
        });

        it("lists the sections, families and tags someone is in, by the Select tab's names", () => {
            for (const id of FIELD_MENU_ACTIONS) handle(id);
            open();
            openSub("select");
            openSub("select-section");
            expect(entries("select-section")).toEqual([
                "select-section-Flute",
                "select-section-Trumpet",
            ]);
            expect(item("select-section-Trumpet")).toHaveTextContent("Trumpet");
            // Only the families with performers: none that would select nobody (#1384)
            openSub("select-family");
            expect(entries("select-family")).toEqual([
                "select-family-Woodwind",
                "select-family-Brass",
            ]);
            expect(item("select-family-Brass")).toHaveTextContent("Brass");
            // Nobody has the Empty tag
            openSub("select-tag");
            expect(entries("select-tag")).toEqual(["select-tag-7"]);
            expect(item("select-tag-7")).toHaveTextContent("Soloists");
        });

        it("runs Select section, family and tag with the group picked, Shift adding (#1384)", () => {
            for (const id of FIELD_MENU_ACTIONS) handle(id);
            const section = handle("selectSection");
            const family = handle("selectFamily");
            const tag = handle("selectTag");
            open();
            openSub("select");
            openSub("select-section");
            fireEvent.click(item("select-section-Flute")!);
            expect(section).toHaveBeenLastCalledWith({
                section: "Flute",
                add: false,
            });
            cleanup();
            open();
            openSub("select");
            openSub("select-family");
            fireEvent.click(item("select-family-Brass")!, { shiftKey: true });
            expect(family).toHaveBeenLastCalledWith({
                family: "Brass",
                add: true,
            });
            cleanup();
            open();
            openSub("select");
            openSub("select-tag");
            fireEvent.click(item("select-tag-7")!);
            expect(tag).toHaveBeenLastCalledWith({ tag: 7, add: false });
        });

        it("says so in a menu label when a list has nothing to pick", () => {
            for (const id of FIELD_MENU_ACTIONS) handle(id);
            open({ performers: [] });
            openSub("select");
            for (const [by, note] of [
                ["section", "No sections to select found"],
                ["family", "No families to select found"],
                ["tag", "No tags to select found"],
            ]) {
                openSub(`select-${by}`);
                expect(entries(`select-${by}`)).toEqual([`select-${by}-none`]);
                const none = item(`select-${by}-none`)!;
                expect(none).toHaveTextContent(note!);
                // The shared menu label, not a hand-styled note
                expect(none.className).toBe(MENU_LABEL_CLASS);
            }
        });

        it("runs Select same section, and Shift adds the section instead of replacing", () => {
            const run = handle("selectSameSection");
            open();
            openSub("select");
            fireEvent.click(item("selectSameSection")!);
            expect(run).toHaveBeenLastCalledWith({ add: false });
            cleanup();
            open();
            openSub("select");
            fireEvent.click(item("selectSameSection")!, { shiftKey: true });
            expect(run).toHaveBeenLastCalledWith({ add: true });
        });

        it("adds whoever holds a piece with Shift, as the rest of Select does", () => {
            for (const id of FIELD_MENU_ACTIONS) handle(id);
            const run = handle("selectHoldingNone");
            open();
            openSub("select");
            openSub("select-holding");
            fireEvent.click(item("selectHoldingNone")!);
            expect(run).toHaveBeenLastCalledWith(
                expect.objectContaining({ add: false }),
            );
            cleanup();
            open();
            openSub("select");
            openSub("select-holding");
            fireEvent.click(item("selectHoldingNone")!, { shiftKey: true });
            expect(run).toHaveBeenLastCalledWith(
                expect.objectContaining({ add: true }),
            );
        });

        it("runs Select same equipment, Shift adding, in timeline mode only (#1382)", () => {
            for (const id of FIELD_MENU_ACTIONS) handle(id);
            const run = handle("selectSameEquipment");
            open();
            openSub("select");
            fireEvent.click(item("selectSameEquipment")!);
            expect(run).toHaveBeenLastCalledWith({ add: false });
            cleanup();
            open();
            openSub("select");
            fireEvent.click(item("selectSameEquipment")!, { shiftKey: true });
            expect(run).toHaveBeenLastCalledWith({ add: true });
            cleanup();
            open({ timelineMode: false });
            openSub("select");
            expect(item("selectSameEquipment")).toBeNull();
        });

        it("shows Select same equipment greyed out with its reason with nobody selected", () => {
            const run = handle("selectSameEquipment", {
                enabled: false,
                reason: "Select a performer first",
            });
            open({ selectedCount: 0 });
            openSub("select");
            const same = item("selectSameEquipment")!;
            expect(same).toHaveAttribute("aria-disabled", "true");
            fireEvent.click(same);
            expect(run).not.toHaveBeenCalled();
        });

        it("shows Select same section greyed out with its reason with nobody selected", () => {
            const run = handle("selectSameSection", {
                enabled: false,
                reason: "Select a performer first",
            });
            open({ selectedCount: 0 });
            openSub("select");
            const same = item("selectSameSection")!;
            expect(same).toHaveAttribute("aria-disabled", "true");
            fireEvent.click(same);
            expect(run).not.toHaveBeenCalled();
        });

        it("keeps Holding's families, the show's flags and empty hands, in timeline mode only", () => {
            for (const id of FIELD_MENU_ACTIONS) handle(id);
            open();
            openSub("select");
            openSub("select-holding");
            expect(entries("select-holding")).toEqual([
                "select-holding-guard",
                "select-holding-brass",
                "select-holding-woodwinds",
                "select-holding-drums",
                "---",
                "selectHoldingNone",
            ]);
            openSub("select-holding-guard");
            expect(entries("select-holding-guard")[0]).toBe(
                "selectHoldingFamilyGuard",
            );
            cleanup();
            open({ timelineMode: false });
            openSub("select");
            expect(item("select-holding")).toBeNull();
        });

        it("is there on empty field with nobody selected, beside Select all", () => {
            for (const id of FIELD_MENU_ACTIONS) handle(id);
            open({ selectedCount: 0 });
            expect(item("select")).toBeTruthy();
            expect(item("select")!.nextElementSibling).toBe(
                item("selectAllMarchers"),
            );
        });
    });

    it("lists every action it offers by its label", () => {
        useInputModeStore.getState().setPreference("touch");
        for (const id of FIELD_MENU_ACTIONS) handle(id);
        open({ selectedCount: 2 });
        expect(
            screen.getAllByRole("menuitem").map((el) => el.textContent),
        ).toEqual(
            expect.arrayContaining([
                expect.stringContaining("Swap"),
                expect.stringContaining("Align horizontally"),
                expect.stringContaining("Select all"),
            ]),
        );
    });
});

describe("useFieldMenu", () => {
    const menu = () =>
        renderHook(() =>
            useFieldMenu({
                marchers: {} as FieldMarchers,
                editor: { blocksFieldMenu: () => false } as FieldEditor,
                hasSelection: true,
            }),
        );

    afterEach(cleanup);

    it("leaves a press on the field alone while closed", () => {
        const { result } = menu();
        expect(result.current.takePress()).toBe(false);
        expect(result.current.at).toBeNull();
    });

    it("takes a press on the field while open and only closes (#876: a finger's tap on a marcher)", () => {
        const { result } = menu();
        act(() => result.current.openAt({ x: 10, y: 20 }, 2));
        expect(result.current.at).toEqual({ x: 10, y: 20 });

        let taken = false;
        act(() => {
            taken = result.current.takePress();
        });
        expect(taken).toBe(true);
        expect(result.current.at).toBeNull();
        expect(result.current.marcher).toBeNull();
        // Closed, the next press is the field's again
        expect(result.current.takePress()).toBe(false);
    });

    it("takes a press the menu already closed itself on, until it's drawn closed (a mouse's press)", () => {
        const { result } = menu();
        act(() => result.current.openAt({ x: 10, y: 20 }, null));
        // The menu's own close on a press outside it, before the field hears the press
        result.current.close();
        expect(result.current.takePress()).toBe(true);
    });
});
