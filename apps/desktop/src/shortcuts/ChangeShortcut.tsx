import type { ReactElement } from "react";
import * as ContextMenu from "@radix-ui/react-context-menu";
import { GearSixIcon } from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import { twMerge } from "tailwind-merge";
import { Tip } from "@/components/ui/Tip";
import {
    MENU_CONTENT_CLASS,
    MENU_ITEM_CLASS,
} from "@/components/ui/popupClasses";

/*
 * "Change shortcut…" (#1496): a gear on a row and the row's right-click entry, in the command
 * palette and the `?` shortcuts list only (owner, 2026-12-06). Both open Settings › Shortcuts on
 * the action's row, already recording (`openShortcutSettingsAt`), so there is one recorder and
 * one conflict prompt. The host closes itself first, then opens Settings: `onChange`.
 */

/** The gear on a row; the host shows it on hover or selection */
export function ChangeShortcutButton({
    actionLabel,
    onChange,
    className,
    tabbable = true,
}: {
    /** The action's name, for screen readers ("Change shortcut for Metronome") */
    actionLabel: string;
    onChange: () => void;
    className?: string;
    /**
     * False inside a listbox row (the palette), where the keyboard stays in the search box and
     * the highlighted row's menu opens with Shift+F10 or the Menu key. The gear is then a mouse
     * aid only: out of the Tab order and hidden from screen readers, so the row's name stays
     * the command's alone (an option's content makes up its name)
     */
    tabbable?: boolean;
}) {
    const { t } = useTranslate();
    return (
        <Tip label={t("changeShortcut.label")} aboveDialogs>
            <button
                type="button"
                data-testid="change-shortcut-button"
                tabIndex={tabbable ? undefined : -1}
                aria-hidden={tabbable ? undefined : true}
                aria-label={
                    tabbable
                        ? t("changeShortcut.ariaLabel", { action: actionLabel })
                        : undefined
                }
                className={twMerge(
                    "text-text-subtitle hover:text-text focus-visible:ring-accent flex size-24 shrink-0 items-center justify-center rounded-full outline-hidden focus-visible:ring-2",
                    className,
                )}
                onClick={(event) => {
                    // Not the row's own click (the palette runs the action)
                    event.stopPropagation();
                    onChange();
                }}
            >
                <GearSixIcon size={16} aria-hidden />
            </button>
        </Tip>
    );
}

/** The row's right-click menu, with the one entry */
export function ChangeShortcutMenu({
    onChange,
    children,
}: {
    onChange: () => void;
    /** The row: one element that takes a ref */
    children: ReactElement;
}) {
    const { t } = useTranslate();
    return (
        <ContextMenu.Root modal={false}>
            <ContextMenu.Trigger asChild>{children}</ContextMenu.Trigger>
            <ContextMenu.Portal>
                <ContextMenu.Content
                    data-testid="change-shortcut-menu"
                    // Above the palette and dialogs it opens from
                    className={twMerge(
                        MENU_CONTENT_CLASS,
                        "z-[1000] max-h-[var(--radix-context-menu-content-available-height)]",
                    )}
                >
                    <ContextMenu.Item
                        data-testid="change-shortcut-menu-item"
                        className={MENU_ITEM_CLASS}
                        onSelect={onChange}
                    >
                        <GearSixIcon size={16} aria-hidden />
                        {t("changeShortcut.label")}
                    </ContextMenu.Item>
                </ContextMenu.Content>
            </ContextMenu.Portal>
        </ContextMenu.Root>
    );
}
