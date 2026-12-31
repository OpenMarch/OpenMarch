import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useTranslate } from "@tolgee/react";
import * as RadixDialog from "@radix-ui/react-dialog";
import { ignoreToasterInteraction } from "@openmarch/ui";
import {
    CaretRightIcon,
    MagnifyingGlassIcon,
    XIcon,
} from "@phosphor-icons/react";
import { useIsTouchMode } from "@/stores/InputModeStore";
import { useShowShortcutHints } from "@/stores/KeyboardSeenStore";
import { useShortcutOverridesStore } from "@/stores/ShortcutOverridesStore";
import { bindingFromEvent, platformBinding } from "../bindings";
import { getEffectiveBindings } from "../keymap";
import type { Translate } from "../labels";
import { isMacPlatform } from "../platform";
import { clearBestMatch, searchItems } from "../search";
import { useActionHandler } from "../useActionHandler";
import { getActionPaletteItems } from "./actionSource";
import {
    closePalette,
    dockCommand,
    flattenTree,
    itemsAt,
    oneLinerAnswers,
    openPalette,
    closeDockedCommand,
    useCommandBarStore,
} from "./commandBar";
import {
    getPaletteItems,
    subscribeToPaletteSources,
    usePaletteSource,
    type PaletteItem,
} from "./sources";
import { getPaletteUsageScores, recordPaletteUsage } from "./usage";
import Shortcut from "@/components/ui/Shortcut";
import { reportPaletteSearchFoundNothing } from "@/analytics/usageEvents";
import { reportRefusedAction } from "../registry";
import type { ActionId } from "../definitions";
import { ChangeShortcutButton, ChangeShortcutMenu } from "../ChangeShortcut";
import { openShortcutSettingsAt } from "@/settings/openSettingsAt";
import "./CommandPalette.css";

interface Section {
    heading?: string;
    items: { item: PaletteItem; index: number }[];
}

const SUGGESTED_COUNT = 6;

/** Runnable first; within that, most used, then the sources' curated suggestions. */
function pickSuggested(
    all: readonly PaletteItem[],
    usage: ReadonlyMap<string, number>,
): PaletteItem[] {
    return all
        .filter(
            (item) =>
                (usage.get(item.id) ?? 0) > 0 ||
                item.suggestedRank !== undefined,
        )
        .sort(
            (a, b) =>
                // Runnable suggestions first, so the palette opens on something that works now.
                Number(!!a.disabled) - Number(!!b.disabled) ||
                (usage.get(b.id) ?? 0) - (usage.get(a.id) ?? 0) ||
                (a.suggestedRank ?? Infinity) - (b.suggestedRank ?? Infinity),
        )
        .slice(0, SUGGESTED_COUNT);
}

/** How a listed item is chosen, beyond the item itself */
interface Choice {
    /** The branch ids above it, when search found it below the branch shown */
    path?: readonly string[];
    /** A one-liner's answers, filled ahead into its command's steps */
    prefill?: readonly string[];
}

/**
 * Browsing: "Suggested" (at the top level), then every other item under its group heading.
 * Searching: one ranked list of the whole tree below the branch shown, runnable items first, a
 * one-liner ("box 4x3 2") ahead of everything. An item that can't run still leads when it's
 * clearly the one searched for, so Enter doesn't run the row after it ("face front" turning marchers
 * who already face front to the back). Indexes are positions in the returned `items`.
 */
function arrange(
    all: readonly PaletteItem[],
    query: string,
    usage: ReadonlyMap<string, number>,
    suggestedHeading: string,
    browsingBranch: boolean,
): {
    items: PaletteItem[];
    sections: Section[];
    choices: Map<PaletteItem, Choice>;
    /** The item listed first though it can't run: highlighted, and Enter does nothing */
    blockedLead?: PaletteItem;
} {
    const choices = new Map<PaletteItem, Choice>();
    if (query.trim() !== "") {
        const tree = flattenTree(all);
        tree.forEach(({ item, path }) => choices.set(item, { path }));
        const oneLiners = tree.flatMap(({ item, path, name }) => {
            if (!item.command) return [];
            const prefill = oneLinerAnswers(query, [
                name,
                ...(item.keywords ?? []),
            ]);
            if (!prefill || item.command.takes?.(prefill) === false) return [];
            const filled = {
                ...item,
                id: `${item.id}:filled`,
                label: `${item.label} ${prefill.join(" · ")}`,
            };
            choices.set(filled, { path, prefill });
            return [filled];
        });
        const searched = tree.map((f) => f.item);
        const fields = (item: PaletteItem) => [
            item.label,
            item.group,
            ...(item.keywords ?? []),
        ];
        const matches = searchItems(searched, query, fields, (item) =>
            Math.min(3, Math.log10(1 + (usage.get(item.id) ?? 0))),
        );
        const runnableOneLiners = oneLiners.filter((item) => !item.disabled);
        const best = clearBestMatch(searched, query, fields);
        const blockedLead =
            best?.disabled && runnableOneLiners.length === 0 ? best : undefined;
        const items = [
            ...(blockedLead ? [blockedLead] : []),
            ...runnableOneLiners,
            ...matches.filter((item) => !item.disabled),
            ...matches.filter((item) => item.disabled && item !== blockedLead),
            ...oneLiners.filter((item) => item.disabled),
        ];
        return {
            items,
            sections: [
                { items: items.map((item, index) => ({ item, index })) },
            ],
            choices,
            blockedLead,
        };
    }
    const suggested = browsingBranch ? [] : pickSuggested(all, usage);
    // Each group once, where it first appears: a source's branch joins its actions' group
    const groups = [...new Set(all.map((item) => item.group))];
    const rest = all
        .filter((item) => !suggested.includes(item))
        .sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group));
    const items = [...suggested, ...rest];
    const sections: Section[] = [];
    items.forEach((item, index) => {
        const heading =
            index < suggested.length ? suggestedHeading : item.group;
        const last = sections[sections.length - 1];
        if (last?.heading === heading) last.items.push({ item, index });
        else sections.push({ heading, items: [{ item, index }] });
    });
    return { items, sections, choices };
}

/** Opens with the openCommandPalette action (⌘K / Ctrl+K). Mount once, app-wide. */
// eslint-disable-next-line max-lines-per-function
export default function CommandPalette() {
    const { t: tolgeeT } = useTranslate();
    const t: Translate = (key, params) => tolgeeT(key, params as never);
    const overrides = useShortcutOverridesStore((s) => s.overrides);
    const palette = useCommandBarStore((s) => s.palette);
    const open = palette !== null;
    const path = useMemo(() => palette?.path ?? [], [palette]);
    const [query, setQuery] = useState("");
    const isTouch = useIsTouchMode();
    // Shortcut keycaps only once a keyboard has been used (or with a mouse layout)
    const showHints = useShowShortcutHints();
    // On a tablet with no keyboard used yet, focusing the input would pop the on-screen keyboard
    // over the list: the input waits for a tap (tablet plan 4.3). A keyboard's ⌘K types at once.
    const focusInput = !isTouch || showHints;
    const [activeIndex, setActiveIndex] = useState(0);
    const [sourcesVersion, setSourcesVersion] = useState(0);
    const pendingRun = useRef<(() => void) | null>(null);
    const listRef = useRef<HTMLDivElement>(null);
    // State, not a ref: Radix mounts the portal content a commit after `open` flips,
    // so effects must re-run once the list element actually exists.
    const [inner, setInner] = useState<HTMLDivElement | null>(null);
    const highlightRef = useRef<HTMLDivElement>(null);
    const lastArrangement = useRef<
        ReturnType<typeof arrange> & { trail: readonly PaletteItem[] }
    >({
        items: [],
        sections: [],
        choices: new Map(),
        trail: [],
    });
    const [usage, setUsage] = useState<ReadonlyMap<string, number>>(
        () => new Map(),
    );

    // `/` and ⌘K open the same bar (#354); a command docked at the field is cancelled first
    const openBar = () => {
        const { docked } = useCommandBarStore.getState();
        if (docked) {
            docked.run.cancel();
            closeDockedCommand(docked.run);
        }
        setQuery("");
        setUsage(getPaletteUsageScores());
        openPalette();
    };
    useActionHandler("openCommandPalette", openBar);
    useActionHandler("openCommandBar", openBar);
    usePaletteSource("actions", (context) =>
        getActionPaletteItems(context, overrides),
    );
    // Re-read items if a source mounts or unmounts while the palette is open.
    useEffect(
        () => subscribeToPaletteSources(() => setSourcesVersion((v) => v + 1)),
        [],
    );

    const { items, sections, choices, trail, blockedLead } = useMemo(
        () => {
            // While closing, keep the last results so the exit animation doesn't show an empty list.
            if (!open) return lastArrangement.current;
            const branch = itemsAt(getPaletteItems({ t }), path);
            lastArrangement.current = {
                ...arrange(
                    branch.items,
                    query,
                    usage,
                    t("commandPalette.suggested"),
                    branch.trail.length > 0,
                ),
                trail: branch.trail,
            };
            return lastArrangement.current;
        },
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [open, path, query, usage, overrides, sourcesVersion, tolgeeT],
    );
    // A search that finds nothing, once the typing settles: what people look for and don't find
    useEffect(() => {
        if (!open || items.length > 0 || query.trim() === "") return;
        const timer = setTimeout(
            () => reportPaletteSearchFoundNothing(query),
            1500,
        );
        return () => clearTimeout(timer);
    }, [open, items.length, query]);
    const selectable = useMemo(
        () =>
            items.flatMap((item, index) =>
                item.disabled && item !== blockedLead ? [] : [index],
            ),
        [items, blockedLead],
    );

    useEffect(() => setActiveIndex(selectable[0] ?? 0), [selectable]);

    // Glide the highlight to the active row; place it instantly on open and when results change.
    const animateHighlight = useRef(false);
    useLayoutEffect(() => {
        animateHighlight.current = false;
    }, [inner, items]);
    useLayoutEffect(() => {
        const highlight = highlightRef.current;
        const row = inner?.querySelector<HTMLElement>(
            `[data-index="${activeIndex}"]`,
        );
        if (!highlight) return;
        const visible = !!row && selectable.includes(activeIndex);
        highlight.style.opacity = visible ? "1" : "0";
        if (!row) return;
        highlight.dataset.animate = String(animateHighlight.current);
        highlight.style.transform = `translateY(${row.offsetTop}px)`;
        animateHighlight.current = true;
        // Opening (or new results) starts at the top, group heading included
        if (activeIndex === selectable[0]) {
            if (listRef.current) listRef.current.scrollTop = 0;
        } else row.scrollIntoView?.({ block: "nearest" });
    }, [activeIndex, items, selectable, inner]);

    // The highlighted row shows what it would change (`PaletteItem.preview`) until another row
    // is highlighted or the palette closes
    const previewed = open ? items[activeIndex] : undefined;
    useEffect(() => {
        if (!previewed?.preview || previewed.disabled) return;
        previewed.preview(true);
        return () => previewed.preview?.(false);
    }, [previewed]);

    // Animate the list height as results change (heights can't transition from `auto`).
    useLayoutEffect(() => {
        const list = listRef.current;
        if (!list || !inner || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver(() =>
            list.style.setProperty(
                "--palette-list-height",
                `${inner.offsetHeight}px`,
            ),
        );
        observer.observe(inner);
        return () => observer.disconnect();
    }, [inner]);

    const pendingDock = useRef(false);
    const choose = (item: PaletteItem | undefined) => {
        if (item?.disabled && item.disabledReason)
            reportRefusedAction(
                // The bare action id, as keys and buttons report it
                item.id.replace(/^action:/, "").replace(/:filled$/, ""),
                "palette",
                item.disabledReason,
            );
        if (!item || item.disabled) return;
        const choice = choices.get(item) ?? {};
        const above = choice.path ?? path;
        if (item.children) {
            // Into the branch: Shape › lists the shape kinds
            setQuery("");
            openPalette([...above, item.id]);
            return;
        }
        if (item.command) {
            const run = item.command.begin();
            if (!run) return;
            recordPaletteUsage(item.id.replace(/:filled$/, ""));
            pendingRun.current = () =>
                dockCommand(run, choice.prefill ?? [], above);
            pendingDock.current = true;
            closePalette();
            return;
        }
        recordPaletteUsage(item.id);
        // Run once the palette has closed so focus restoration can't steal focus from what the action opens.
        pendingRun.current = item.run ?? null;
        closePalette();
    };

    // Shortcuts mean nothing until a keyboard is used, as the keycaps (#1496)
    const changeable = (
        item: PaletteItem | undefined,
    ): item is PaletteItem & { actionId: ActionId } =>
        showHints && item?.actionId !== undefined;

    // A row's right-click menu from the keyboard: the menu opens at the row's gear
    const openRowMenu = (index: number) => {
        const row = inner?.querySelector<HTMLElement>(
            `[data-index="${index}"]`,
        );
        if (!row) return;
        const at = (
            row.querySelector(".palette-item-change") ?? row
        ).getBoundingClientRect();
        row.dispatchEvent(
            new MouseEvent("contextmenu", {
                bubbles: true,
                cancelable: true,
                clientX: at.left + at.width / 2,
                clientY: at.top + at.height / 2,
            }),
        );
    };

    // Settings › Shortcuts on this action's row, recording (#1496), once the palette has closed
    const changeShortcut = (id: ActionId) => {
        pendingRun.current = () => openShortcutSettingsAt(id);
        closePalette();
    };

    const isToggleShortcut = (event: React.KeyboardEvent) => {
        const isMac = isMacPlatform();
        const pressed = bindingFromEvent(event.nativeEvent, isMac);
        return (
            pressed !== undefined &&
            getEffectiveBindings("openCommandPalette", overrides).some(
                (b) =>
                    platformBinding(b, isMac) ===
                    platformBinding(pressed, isMac),
            )
        );
    };

    const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
        const position = selectable.indexOf(activeIndex);
        const moveTo = (next: number) => {
            event.preventDefault();
            if (selectable.length === 0) return;
            const wrapped = (next + selectable.length) % selectable.length;
            setActiveIndex(selectable[wrapped]);
        };
        if (event.key === "ArrowDown") moveTo(position + 1);
        else if (event.key === "ArrowUp") moveTo(position - 1);
        else if (
            (event.key === "ContextMenu" ||
                (event.key === "F10" && event.shiftKey)) &&
            changeable(items[activeIndex])
        ) {
            // The highlighted row's menu (Change shortcut…), as a right-click on it opens it
            event.preventDefault();
            openRowMenu(activeIndex);
        } else if (event.key === "Home") moveTo(0);
        else if (event.key === "End") moveTo(selectable.length - 1);
        else if (event.key === "Enter") {
            event.preventDefault();
            choose(items[activeIndex]);
        } else if (
            event.key === "Backspace" &&
            query === "" &&
            path.length > 0
        ) {
            // Out of the branch, back up the tree
            event.preventDefault();
            openPalette(path.slice(0, -1));
        } else if (isToggleShortcut(event)) {
            event.preventDefault();
            closePalette();
        }
    };

    const activeId = items[activeIndex]
        ? `command-palette-item-${activeIndex}`
        : undefined;

    return (
        <RadixDialog.Root
            open={open}
            onOpenChange={(next) => (next ? openPalette(path) : closePalette())}
        >
            {/* Overlay and Content must be direct Portal children so Radix waits for their exit animations. */}
            <RadixDialog.Portal>
                <RadixDialog.Overlay className="command-palette palette-overlay" />
                <RadixDialog.Content
                    className="command-palette palette-shell"
                    aria-describedby={undefined}
                    onInteractOutside={ignoreToasterInteraction}
                    onOpenAutoFocus={(event) => {
                        if (focusInput) return;
                        // Focus the dialog itself, so nothing opens a keyboard
                        event.preventDefault();
                        (event.currentTarget as HTMLElement | null)?.focus();
                    }}
                    onCloseAutoFocus={(event) => {
                        const run = pendingRun.current;
                        pendingRun.current = null;
                        // The docked bar takes the focus, not what had it before
                        if (pendingDock.current) event.preventDefault();
                        pendingDock.current = false;
                        run?.();
                    }}
                >
                    <RadixDialog.Title className="sr-only">
                        {t("commandPalette.title")}
                    </RadixDialog.Title>
                    <div className="palette-panel rounded-6 border-stroke bg-modal shadow-fg-1 backdrop-blur-32 border">
                        <div className="palette-input-row">
                            <MagnifyingGlassIcon size={20} aria-hidden />
                            {trail.map((branch) => (
                                <span
                                    key={branch.id}
                                    className="palette-crumb"
                                    data-testid="palette-crumb"
                                >
                                    {branch.label}
                                    <CaretRightIcon size={12} aria-hidden />
                                </span>
                            ))}
                            <input
                                autoFocus={focusInput}
                                role="combobox"
                                aria-expanded
                                aria-controls="command-palette-list"
                                aria-activedescendant={activeId}
                                aria-autocomplete="list"
                                aria-label={t("commandPalette.placeholder")}
                                placeholder={t("commandPalette.placeholder")}
                                spellCheck={false}
                                autoComplete="off"
                                value={query}
                                onChange={(e) => setQuery(e.target.value)}
                                onKeyDown={onKeyDown}
                                className="palette-input"
                            />
                            {isTouch && (
                                <RadixDialog.Close
                                    aria-label={t("commandPalette.close")}
                                    className="hover:text-text flex size-44 shrink-0 items-center justify-center rounded-full"
                                >
                                    <XIcon size={22} />
                                </RadixDialog.Close>
                            )}
                        </div>
                        <div ref={listRef} className="palette-list">
                            <div
                                ref={setInner}
                                id="command-palette-list"
                                role="listbox"
                                aria-label={t("commandPalette.title")}
                                className="palette-list-inner"
                            >
                                <div
                                    ref={highlightRef}
                                    className="palette-highlight"
                                    aria-hidden
                                />
                                {items.length === 0 && (
                                    <div className="palette-empty">
                                        {t("commandPalette.empty")}
                                    </div>
                                )}
                                {sections.map((section, sectionIndex) => (
                                    <div
                                        key={`${sectionIndex}:${section.heading ?? ""}`}
                                        role="group"
                                        aria-label={section.heading}
                                    >
                                        {section.heading && (
                                            <div
                                                className="palette-group-heading"
                                                aria-hidden
                                            >
                                                {section.heading}
                                            </div>
                                        )}
                                        {section.items.map(
                                            ({ item, index }) => {
                                                const row = (
                                                    <div
                                                        key={item.id}
                                                        id={`command-palette-item-${index}`}
                                                        data-index={index}
                                                        role="option"
                                                        aria-selected={
                                                            index ===
                                                            activeIndex
                                                        }
                                                        aria-disabled={
                                                            item.disabled ||
                                                            undefined
                                                        }
                                                        title={
                                                            item.disabled
                                                                ? (item.disabledReason ??
                                                                  t(
                                                                      "commandPalette.unavailable",
                                                                  ))
                                                                : undefined
                                                        }
                                                        className="palette-item"
                                                        onPointerMove={() => {
                                                            if (!item.disabled)
                                                                setActiveIndex(
                                                                    index,
                                                                );
                                                        }}
                                                        onClick={() =>
                                                            choose(item)
                                                        }
                                                    >
                                                        {item.icon && (
                                                            <span className="palette-item-icon">
                                                                {item.icon}
                                                            </span>
                                                        )}
                                                        <span className="palette-item-label">
                                                            {item.label}
                                                        </span>
                                                        {item.disabled &&
                                                            item.disabledReason && (
                                                                <span
                                                                    className="palette-item-reason"
                                                                    data-testid="palette-item-reason"
                                                                >
                                                                    {
                                                                        item.disabledReason
                                                                    }
                                                                </span>
                                                            )}
                                                        {item.children && (
                                                            <CaretRightIcon
                                                                size={14}
                                                                className="palette-item-branch"
                                                                aria-hidden
                                                            />
                                                        )}
                                                        {!section.heading && (
                                                            <span className="palette-item-group">
                                                                {item.group}
                                                            </span>
                                                        )}
                                                        {showHints &&
                                                            item.shortcut && (
                                                                <Shortcut
                                                                    keys={
                                                                        item.shortcut
                                                                    }
                                                                    size="md"
                                                                />
                                                            )}
                                                        {changeable(item) && (
                                                            <ChangeShortcutButton
                                                                className="palette-item-change"
                                                                tabbable={false}
                                                                actionLabel={
                                                                    item.label
                                                                }
                                                                onChange={() =>
                                                                    changeShortcut(
                                                                        item.actionId,
                                                                    )
                                                                }
                                                            />
                                                        )}
                                                    </div>
                                                );
                                                return changeable(item) ? (
                                                    <ChangeShortcutMenu
                                                        key={item.id}
                                                        onChange={() =>
                                                            changeShortcut(
                                                                item.actionId,
                                                            )
                                                        }
                                                    >
                                                        {row}
                                                    </ChangeShortcutMenu>
                                                ) : (
                                                    row
                                                );
                                            },
                                        )}
                                    </div>
                                ))}
                            </div>
                        </div>
                        {/* Keyboard hints mean nothing without a keyboard */}
                        {!isTouch && (
                            <div className="palette-footer" aria-hidden>
                                <span className="palette-footer-hint">
                                    <Shortcut binding="ArrowUp" />
                                    <Shortcut binding="ArrowDown" />
                                    {t("commandPalette.navigate")}
                                </span>
                                <span className="palette-footer-hint">
                                    <Shortcut binding="Enter" />
                                    {t("commandPalette.run")}
                                </span>
                                <span className="palette-footer-hint">
                                    <Shortcut binding="Escape" />
                                    {t("commandPalette.close")}
                                </span>
                            </div>
                        )}
                    </div>
                </RadixDialog.Content>
            </RadixDialog.Portal>
        </RadixDialog.Root>
    );
}
