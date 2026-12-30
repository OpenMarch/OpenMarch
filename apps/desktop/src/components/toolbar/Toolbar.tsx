import { Tabs, TabContent, TabItem, TabsList } from "@openmarch/ui";
import { useFieldLayerRef } from "@/components/canvas/fieldLayers";
import { FileTab } from "./tabs/FileTab";
import AlignmentTab from "./tabs/AlignmentTab";
import ShapesTab from "@/shapes/tool/ShapesTab";
import PathsTab from "@/pathways/PathsTab";
import { useEffect, useRef, useState } from "react";
import clsx from "clsx";
import { createPortal } from "react-dom";
import { T, useTranslate } from "@tolgee/react";
import { CaretDownIcon, CaretUpIcon } from "@phosphor-icons/react";
import SelectTab from "./tabs/SelectTab";
import WorkspaceViewSwitch from "./WorkspaceViewSwitch";
import DirectorModeButton from "@/cameraLane/DirectorModeButton";
import View3dButton from "./View3dButton";
import { useIsTouchMode } from "@/stores/InputModeStore";
import { useToolbarTabsSlot } from "@/components/titlebar/toolbarSlot";
import {
    TOOLBAR_TABS,
    type ToolbarTab,
    useToolbarPanelStore,
} from "@/stores/ToolbarPanelStore";
import { usePanelInsets } from "./touchPanelInsets";
import { useQuery } from "@tanstack/react-query";
import type { CueKind } from "@/cues/cueChoice";
import { pickedCueIn, useCueSelectionStore } from "@/cues/cueSelectionStore";
import { allCuesQueryOptions } from "@/hooks/queries/useCues";
import {
    CUE_TABS,
    isCueTab,
    MOUSE_TOOLBAR_TABS,
    useToolbarTab,
    useToolbarTabStore,
    type MouseToolbarTab,
} from "@/stores/ToolbarTabStore";
import { isAnimateMode, useIsAnimateMode } from "@/stores/WorkspaceModeStore";
import { runAction } from "@/shortcuts/registry";
import CueTab from "./cues/CueTab";
import WhoButton from "./who/WhoButton";

/**
 * Touch layout: each tab's controls wrap onto another line where the panel is too narrow for
 * them (iPad portrait, tablet plan 2.2), so none is cut off at its edge. The panel floats over
 * the field, so a taller panel moves nothing.
 */
const touchTabRowClassName = "[&>div]:flex-wrap [&>div>*]:max-w-full";

/**
 * The touch title bar row is a size container (`row`). The row's end gives way first: below
 * 680 px the 3D View button is its icon alone, and below 600 px the workspace switch is one
 * button with a menu (`WorkspaceViewSwitch`). Below 500 px all the tabs, the chevron and that
 * shorter end still don't fit side by side, so the tabs get shorter (Alignment → Align,
 * smaller text, less padding) and the chevron goes: tapping a tab opens the panel, and tapping
 * the open tab closes it. On the iPad web build (no window buttons) the row is about 400 px at
 * 744 px portrait and 467 px at 1024 px landscape, where the full tabs miss by a few pixels.
 *
 * Animate has six tabs where Write has five, about 106 px more of them, so there each step
 * comes that much sooner (docs/timeline/ui.md, UI-36): the 3D View button is its icon below
 * 786 px, the switch is one button below 706 px, and below 606 px the tabs get shorter
 * (Equipment → Equip, smaller text, less padding still) and the chevron goes.
 */
// Written out in full in each class, so Tailwind finds them
const narrowTabsClassName =
    "@max-[500px]/row:[&>button]:px-6 @max-[500px]/row:[&>button]:text-sub";
const narrowCueTabsClassName =
    "@max-[606px]/row:[&>button]:px-4 @max-[606px]/row:[&>button]:text-sub";

const isToolbarTab = (value: string): value is ToolbarTab =>
    TOOLBAR_TABS.includes(value as ToolbarTab);

/**
 * A tab of the touch toolbar: Write's (`ToolbarPanelStore`), or in Animate a cue tab or Select.
 * The touch layout has no who button, so Select stays a tab in both modes.
 */
type TouchTab = ToolbarTab | CueKind;

const isTouchTab = (value: string): value is TouchTab =>
    isToolbarTab(value) || isCueTab(value);

/** The touch toolbar's open tab in the mode on screen */
function touchTab(): TouchTab {
    const panel = useToolbarPanelStore.getState();
    if (!isAnimateMode()) return panel.tab;
    return panel.animateSelect
        ? "select"
        : useToolbarTabStore.getState().cueTab;
}

/** Shows a tab of the touch toolbar, without opening or closing its panel */
function showTouchTab(value: TouchTab): void {
    const panel = useToolbarPanelStore.getState();
    if (isCueTab(value)) {
        useToolbarTabStore.getState().setTab(value);
        panel.setAnimateSelect(false);
    } else if (isAnimateMode()) {
        // Select: Animate's only tab that isn't a cue's
        panel.setAnimateSelect(true);
    } else panel.setTab(value);
}

/** A tab of the touch toolbar was tapped: it opens on that tab, or closes if it was open on it */
function pressTouchTab(value: TouchTab, wasOpenOnIt: boolean): void {
    const panel = useToolbarPanelStore.getState();
    if (!isAnimateMode() && isToolbarTab(value)) {
        panel.pressTab(value, wasOpenOnIt);
        return;
    }
    showTouchTab(value);
    panel.setOpen(!wasOpenOnIt);
}

function ToolbarTabsList({
    tabProps,
    touch = false,
    animate = false,
}: {
    tabProps?: (
        value: TouchTab,
    ) => Omit<React.ComponentProps<typeof TabItem>, "value" | "children">;
    /** In the touch title bar: shorter tabs when the row is narrow */
    touch?: boolean;
    /** Animate's tabs: one for each kind of cue, then Select */
    animate?: boolean;
}) {
    const { t } = useTranslate();
    const props = (value: TouchTab) => (tabProps ? tabProps(value) : undefined);
    if (animate)
        return (
            <TabsList
                className={clsx(
                    "gap-0 border-none",
                    touch && narrowCueTabsClassName,
                )}
            >
                {CUE_TABS.map((kind) =>
                    touch && kind === "equipment" ? (
                        // The longest name: short where the row is narrow, as Alignment is in
                        // Write. The tab keeps its full name
                        <TabItem
                            key={kind}
                            value={kind}
                            data-testid={`toolbar-${kind}-tab`}
                            aria-label={t("cues.lane.equipment")}
                            {...props(kind)}
                        >
                            <span className="@max-[606px]/row:hidden">
                                {t("cues.lane.equipment")}
                            </span>
                            <span className="hidden @max-[606px]/row:inline">
                                <T keyName="toolbar.equipmentTabShort" />
                            </span>
                        </TabItem>
                    ) : (
                        <TabItem
                            key={kind}
                            value={kind}
                            data-testid={`toolbar-${kind}-tab`}
                            {...props(kind)}
                        >
                            {t(`cues.lane.${kind}`)}
                        </TabItem>
                    ),
                )}
                <TabItem value="select" {...props("select")}>
                    <T keyName="inspector.shape.selectTab" />
                </TabItem>
            </TabsList>
        );
    return (
        <TabsList
            className={clsx("gap-0 border-none", touch && narrowTabsClassName)}
        >
            <TabItem value="file" {...props("file")}>
                <T keyName="inspector.shape.fileTab" />
            </TabItem>
            {touch ? (
                // The short name only where the row is narrow; the tab keeps its full name
                <TabItem
                    value="alignment"
                    aria-label={t("inspector.shape.alignmentTab")}
                    {...props("alignment")}
                >
                    <span className="@max-[500px]/row:hidden">
                        <T keyName="inspector.shape.alignmentTab" />
                    </span>
                    <span className="hidden @max-[500px]/row:inline">
                        <T keyName="toolbar.alignmentTabShort" />
                    </span>
                </TabItem>
            ) : (
                <TabItem value="alignment" {...props("alignment")}>
                    <T keyName="inspector.shape.alignmentTab" />
                </TabItem>
            )}
            <TabItem
                value="shapes"
                data-testid="toolbar-shapes-tab"
                {...props("shapes")}
            >
                <T keyName="inspector.shape.shapesTab" />
            </TabItem>
            {/* Pathways: how a marcher walks its move, apart from shapes */}
            <TabItem
                value="paths"
                data-testid="toolbar-paths-tab"
                {...props("paths")}
            >
                <T keyName="toolbar.pathsTab" defaultValue="Paths" />
            </TabItem>
            <TabItem value="select" {...props("select")}>
                <T keyName="inspector.shape.selectTab" />
            </TabItem>
        </TabsList>
    );
}

function ToolbarTabContents({
    className,
    animate = false,
}: {
    className?: string;
    /** Animate's tabs (touch): the cue tabs, then Select */
    animate?: boolean;
}) {
    if (animate)
        return (
            <>
                {CUE_TABS.map((kind) => (
                    <TabContent key={kind} value={kind} className={className}>
                        <CueTab kind={kind} />
                    </TabContent>
                ))}
                <TabContent value="select" className={className}>
                    <SelectTab />
                </TabContent>
            </>
        );
    return (
        <>
            <TabContent value="file" className={className}>
                <FileTab />
            </TabContent>

            <TabContent value="alignment" className={className}>
                <AlignmentTab />
            </TabContent>

            <TabContent value="shapes" className={className}>
                <ShapesTab />
            </TabContent>

            <TabContent value="paths" className={className}>
                <PathsTab />
            </TabContent>

            <TabContent value="select" className={className}>
                <SelectTab />
            </TabContent>
        </>
    );
}

/**
 * The 3D View button and the workspace switch (Write, Animate, Preview), at the toolbar's right end. In the touch
 * title bar the 3D View button keeps its icon however narrow the row (tablet plan 2.2)
 */
function ToolbarEnd({
    className,
    touch = false,
}: {
    className?: string;
    touch?: boolean;
}) {
    const animate = useIsAnimateMode();
    return (
        <div className={className}>
            {/* Its words go first, then the whole button, so it never covers the tabs at the
                narrowest window (the shortcut and ⌘K still open the 3D View) */}
            <View3dButton
                className={touch ? undefined : "@max-[480px]:hidden"}
                labelClassName={
                    !touch
                        ? "@max-[1000px]:sr-only"
                        : // Animate's six tabs need the room sooner (UI-36)
                          animate
                          ? "@max-[786px]:sr-only"
                          : "@max-[680px]:sr-only"
                }
            />
            <WorkspaceViewSwitch />
        </div>
    );
}

/** What the tablet layout's title bar row gets to lock it in tempo mode, as App locks the rest */
type TempoLock = {
    /** Tempo mode (Edit music) is on: nothing but the tempo lanes takes input */
    tempoMode?: boolean;
    /** App's class for what steps back in tempo mode */
    tempoModeClass?: string;
};

/** The touch toolbar's row in the title bar: a tablet's toolbar takes no room above the field */
function useTouchSlot() {
    const isTouch = useIsTouchMode();
    const slot = useToolbarTabsSlot();
    // Without the title bar slot (it isn't shown), the toolbar keeps the mouse layout
    return isTouch ? slot : null;
}

export default function Topbar(props: TempoLock) {
    const slot = useTouchSlot();
    if (slot) return <TouchToolbar tabsSlot={slot} {...props} />;
    return <MouseToolbar />;
}

/**
 * Preview's only controls: the workspace switch, to go back, and the 3D View. In the tablet
 * layout they take the title bar row as the editor's toolbar does, so switching between the
 * two never moves the field.
 */
export function PreviewToolbar() {
    const slot = useTouchSlot();
    if (slot)
        return (
            <>
                {/* Holds the editor toolbar's place in the column, so the field stays put */}
                <div className="h-0" />
                {createPortal(
                    <div
                        className="@container flex w-full min-w-0 items-center justify-end gap-8"
                        data-testid="touch-preview-toolbar"
                    >
                        <DirectorModeButton />
                        <ToolbarEnd
                            touch
                            className="flex shrink-0 items-center gap-8"
                        />
                    </div>,
                    slot,
                )}
            </>
        );
    return (
        <div className="flex items-center justify-end gap-8">
            <DirectorModeButton />
            <View3dButton />
            <WorkspaceViewSwitch />
        </div>
    );
}

/**
 * The mouse toolbar, in the order it's read: who is selected, then what they do, by the workspace's
 * mode (`WorkspaceModeStore`). Write has the tabs that place them (File, Alignment, Shapes,
 * Paths); Animate has one tab for each kind of cue, the same list as the timeline's cue lanes.
 * Each mode keeps its own open tab. A cue picked on the timeline opens its kind's tab, and
 * Animate with it.
 */
function MouseToolbar() {
    const { t } = useTranslate();
    const animate = useIsAnimateMode();
    const tab = useToolbarTab();
    const { setTab, setMounted } = useToolbarTabStore.getState();
    useEffect(() => {
        setMounted(true);
        return () => setMounted(false);
    }, [setMounted]);
    useShowPickedCueTab();
    const tabRow = useSelectedTabInView(tab);
    // The Collisions tab (CollisionsTab.tsx) is hidden for now, with collision detection
    // unmounted (TimelineResolverHost): the field never drew the markers it reviews.

    return (
        <Tabs
            value={tab}
            onValueChange={(value) => {
                if (isMouseTab(value)) setTab(value);
            }}
            className="group @container flex flex-col gap-0"
        >
            <div className="flex min-w-0 items-center gap-8">
                <WhoButton />
                <div
                    ref={tabRow}
                    className="min-w-0 flex-1 overflow-x-auto [scrollbar-width:none]"
                >
                    <TabsList className="w-max gap-0 border-none @max-[900px]:[&>button]:px-6">
                        {animate ? (
                            CUE_TABS.map((kind) => (
                                <TabItem
                                    key={kind}
                                    value={kind}
                                    data-testid={`toolbar-${kind}-tab`}
                                >
                                    {t(`cues.lane.${kind}`)}
                                </TabItem>
                            ))
                        ) : (
                            <>
                                <TabItem value="file">
                                    <T keyName="inspector.shape.fileTab" />
                                </TabItem>
                                <TabItem value="alignment">
                                    <T keyName="inspector.shape.alignmentTab" />
                                </TabItem>
                                <TabItem
                                    value="shapes"
                                    data-testid="toolbar-shapes-tab"
                                >
                                    <T keyName="inspector.shape.shapesTab" />
                                </TabItem>
                                {/* Pathways: how a marcher walks its move, apart from shapes */}
                                <TabItem
                                    value="paths"
                                    data-testid="toolbar-paths-tab"
                                >
                                    <T
                                        keyName="toolbar.pathsTab"
                                        defaultValue="Paths"
                                    />
                                </TabItem>
                            </>
                        )}
                    </TabsList>
                </div>
                <ToolbarEnd className="flex shrink-0 items-center gap-8" />
            </div>
            {animate ? (
                CUE_TABS.map((kind) => (
                    <TabContent key={kind} value={kind}>
                        <CueTab kind={kind} />
                    </TabContent>
                ))
            ) : (
                <ToolbarTabContents />
            )}
        </Tabs>
    );
}

/** The tab row scrolls when it's narrow: this keeps the selected tab in view */
function useSelectedTabInView(tab: string) {
    const tabRow = useRef<HTMLDivElement>(null);
    useEffect(() => {
        const selected = tabRow.current?.querySelector<HTMLElement>(
            '[role="tab"][data-state="active"]',
        );
        selected?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    }, [tab]);
    return tabRow;
}

const isMouseTab = (value: string): value is MouseToolbarTab =>
    (MOUSE_TOOLBAR_TABS as readonly string[]).includes(value);

/**
 * A cue picked on the timeline opens its kind's tab, and Animate with it. `onShown` runs after,
 * each time a cue is picked: it must be the same function every render.
 */
function useShowPickedCueTab(onShown?: () => void) {
    const picked = usePickedCueKind();
    useEffect(() => {
        if (!picked.kind) return;
        useToolbarTabStore.getState().setTab(picked.kind);
        // The mode's own action, as the switch runs (docs/conventions/tablet-parity.md)
        if (!isAnimateMode()) runAction("showAnimateMode");
        onShown?.();
    }, [picked.kind, picked.cueId, onShown]);
}

/** The touch toolbar's panel opens on the picked cue's tab: its settings are in there */
function openTouchCuePanel(): void {
    const panel = useToolbarPanelStore.getState();
    panel.setAnimateSelect(false);
    panel.setOpen(true);
}

/** The kind of the cue picked on the timeline, when a tab changes it */
function usePickedCueKind(): { kind: CueKind | null; cueId: number | null } {
    const cueId = useCueSelectionStore((s) => s.cueId);
    const createdAt = useCueSelectionStore((s) => s.createdAt);
    const cues = useQuery(allCuesQueryOptions()).data;
    const type = pickedCueIn(cues ?? [], { cueId, createdAt })?.type;
    return { kind: type && isCueTab(type) ? type : null, cueId };
}

/**
 * Tablet layout (ported from upstream #1060): the tab row moves into the title bar, so the
 * top of the screen is one row, and the tab's controls are a panel over the top of the field.
 * Tap a tab to open its panel, tap the open tab or the chevron to close it. The panel takes
 * no layout space, so opening it never resizes the field, and it covers the field only,
 * short of the field display bar, so the sidebar and the display bar stay reachable. The
 * controls inside are the same as the mouse toolbar's and run the same actions.
 *
 * The tabs go by the workspace's mode as the mouse toolbar's do: Write's, or in Animate one for
 * each kind of cue. Select is a tab in both, where the mouse toolbar has the who button. A cue
 * picked on the timeline opens the panel on its kind's tab.
 */
// eslint-disable-next-line max-lines-per-function
function TouchToolbar({
    tabsSlot,
    tempoMode = false,
    tempoModeClass,
}: { tabsSlot: HTMLElement } & TempoLock) {
    const { t } = useTranslate();
    const animate = useIsAnimateMode();
    const writeTab = useToolbarPanelStore((s) => s.tab);
    const animateSelect = useToolbarPanelStore((s) => s.animateSelect);
    const cueTab = useToolbarTabStore((s) => s.cueTab);
    const tab: TouchTab = !animate
        ? writeTab
        : animateSelect
          ? "select"
          : cueTab;
    const open = useToolbarPanelStore((s) => s.open);
    const { setOpen } = useToolbarPanelStore.getState();
    // The field shows what the open cue tab is about, as with a mouse; not while Select is open
    const { setMounted } = useToolbarTabStore.getState();
    useEffect(() => {
        setMounted(!animateSelect);
        return () => setMounted(false);
    }, [setMounted, animateSelect]);
    useShowPickedCueTab(openTouchCuePanel);
    const [root, setRoot] = useState<HTMLDivElement | null>(null);
    const insets = usePanelInsets(root, open);
    const panelLayerRef = useFieldLayerRef<HTMLDivElement>();

    // The tab list selects a tab as the press begins, so whether the tapped tab was already
    // open is read then, before the tap ends
    const pressedOpenTab = useRef<boolean | null>(null);
    const isOpenOn = (value: TouchTab) =>
        useToolbarPanelStore.getState().open && touchTab() === value;
    const tabProps = (value: TouchTab) => ({
        "aria-expanded": open && tab === value,
        onPointerDown: () => {
            pressedOpenTab.current = isOpenOn(value);
        },
        // A press the system takes over (a scroll of the tab row) is no tap
        onPointerCancel: () => {
            pressedOpenTab.current = null;
        },
        onClick: () => {
            // A keyboard click (Enter, Space) has no press before it
            pressTouchTab(value, pressedOpenTab.current ?? isOpenOn(value));
            pressedOpenTab.current = null;
        },
    });

    const tabRow = useSelectedTabInView(tab);

    return (
        // Takes no height: the panel floats over the field
        <div ref={setRoot} className="relative h-0" data-testid="touch-toolbar">
            <Tabs
                value={tab}
                onValueChange={(value) => {
                    if (isTouchTab(value)) showTouchTab(value);
                }}
                className="gap-0"
            >
                {createPortal(
                    // The whole toolbar row, as on the desktop: the tabs, then the 3D View button and
                    // the workspace switch at the end (the field's top right is its display bar's).
                    // When the row is short of room the tabs scroll sideways
                    <div
                        className={clsx(
                            "@container/row flex w-full min-w-0 items-center gap-8",
                            tempoModeClass,
                        )}
                        inert={tempoMode}
                        data-testid="touch-toolbar-row"
                    >
                        <div className="flex min-w-0 items-center">
                            <div
                                ref={tabRow}
                                className="min-w-0 overflow-x-auto [scrollbar-width:none]"
                            >
                                <ToolbarTabsList
                                    tabProps={tabProps}
                                    touch
                                    animate={animate}
                                />
                            </div>
                            <button
                                type="button"
                                aria-expanded={open}
                                aria-controls="toolbar-panel"
                                aria-label={t(
                                    open
                                        ? "toolbar.hideControls"
                                        : "toolbar.showControls",
                                )}
                                onClick={() => setOpen(!open)}
                                data-testid="toolbar-panel-toggle"
                                className={clsx(
                                    "hover:text-accent text-text focus-visible:text-accent flex size-44 shrink-0 cursor-pointer items-center justify-center rounded-full outline-hidden duration-150 ease-out",
                                    animate
                                        ? "@max-[606px]/row:hidden"
                                        : "@max-[500px]/row:hidden",
                                )}
                            >
                                {open ? (
                                    <CaretUpIcon size={18} />
                                ) : (
                                    <CaretDownIcon size={18} />
                                )}
                            </button>
                        </div>
                        <ToolbarEnd
                            touch
                            className="ml-auto flex shrink-0 items-center gap-8"
                        />
                    </div>,
                    tabsSlot,
                )}
                <div
                    ref={panelLayerRef}
                    id="toolbar-panel"
                    data-testid="toolbar-panel"
                    // #927: the pill keeps off it, and the field's bars move down below it
                    data-field-layer="cover"
                    // Until it's measured, nothing: it would cover the sidebar for a frame
                    hidden={!open || !insets}
                    style={insets ?? undefined}
                    // Under an open sidebar panel, which sits over the field's left side
                    className="rounded-6 border-stroke bg-modal backdrop-blur-32 shadow-modal absolute top-0 z-40 border p-8"
                >
                    <ToolbarTabContents
                        className={touchTabRowClassName}
                        animate={animate}
                    />
                </div>
            </Tabs>
        </div>
    );
}
