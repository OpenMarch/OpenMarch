import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@radix-ui/react-dropdown-menu";
import { ListIcon } from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import { useSyncExternalStore } from "react";
import type { ActionId } from "@/shortcuts/definitions";
import { getActionLabel } from "@/shortcuts/labels";
import Shortcut from "@/components/ui/Shortcut";
import {
    isActionEnabled,
    runAction,
    subscribeToActionHandlers,
} from "@/shortcuts/registry";
import { useShowShortcutHints } from "@/stores/KeyboardSeenStore";
import { useWebLibraryStore } from "@/stores/WebLibraryStore";
import {
    MENU_CONTENT_CLASS,
    MENU_ITEM_CLASS,
    MENU_SEPARATOR_CLASS,
} from "@/components/ui/popupClasses";
import { twMerge } from "tailwind-merge";

// The shared entry, with its shortcut pushed to the right edge
const itemClass = twMerge(
    MENU_ITEM_CLASS,
    "justify-between gap-24 data-[disabled]:pointer-events-none",
);

const FILE_ACTIONS: ActionId[] = [
    "launchNewFileDialogue",
    "launchLoadFileDialogue",
    "launchSaveFileDialogue",
    "importDrillIntoShow",
    "importPagesFromCsv",
    "closeFile",
    "openSettings",
    "openHelp",
];

/**
 * The web build's stand-in for the native app menu: the file actions, with
 * "Save a copy" as Back up (share or download the file: the show is already
 * saved in the browser) and the show's Versions. Help is here too: on a tablet the
 * title bar's ? gives its room to the toolbar tabs (fork #1075).
 */
export default function WebFileMenu() {
    const { t } = useTranslate();
    // No ⌘O / Ctrl+, on a tablet until a keyboard has been used
    const showHints = useShowShortcutHints();
    const openId = useWebLibraryStore((state) => state.library?.openId ?? null);
    const setLibrary = useWebLibraryStore((state) => state.set);
    // Re-render when actions become available, e.g. Close once a show opens.
    useSyncExternalStore(subscribeToActionHandlers, () =>
        FILE_ACTIONS.map(isActionEnabled).join(),
    );

    const item = (action: ActionId, label = getActionLabel(action, t)) => (
        <DropdownMenuItem
            key={action}
            disabled={!isActionEnabled(action)}
            className={itemClass}
            onSelect={() => runAction(action)}
        >
            <span>{label}</span>
            {showHints && <Shortcut action={action} />}
        </DropdownMenuItem>
    );

    return (
        <DropdownMenu>
            <DropdownMenuTrigger asChild>
                <button
                    type="button"
                    aria-label={t("web.fileMenu")}
                    title={t("web.fileMenu")}
                    className="titlebar-button hover:text-accent touch:flex touch:size-44 touch:items-center touch:justify-center cursor-pointer outline-hidden duration-150 ease-out focus-visible:-translate-y-4"
                >
                    <ListIcon size={18} />
                </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
                align="start"
                sideOffset={8}
                className={`${MENU_CONTENT_CLASS} min-w-220`}
            >
                {item("launchNewFileDialogue")}
                {item("launchLoadFileDialogue")}
                {item("launchSaveFileDialogue", t("web.backUp"))}
                {item("importDrillIntoShow")}
                {item("importPagesFromCsv")}
                {openId && (
                    <DropdownMenuItem
                        className={itemClass}
                        onSelect={() => setLibrary({ versionsFor: openId })}
                    >
                        <span>{t("web.versionsMenu")}</span>
                    </DropdownMenuItem>
                )}
                {item("exportCoordinateSheets")}
                {item("exportDrillCharts")}
                {item("exportVideo")}
                {item("exportToMobile")}
                {item("closeFile")}
                <DropdownMenuSeparator className={MENU_SEPARATOR_CLASS} />
                {item("openSettings")}
                {item("openHelp")}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
