import type { ReactElement } from "react";
import clsx from "clsx";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuRadioGroup,
    DropdownMenuRadioItem,
    DropdownMenuTrigger,
} from "@radix-ui/react-dropdown-menu";
import { CaretDownIcon } from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import { SegmentedTextSwitch } from "@openmarch/ui";
import {
    MENU_CONTENT_CLASS,
    MENU_ITEM_CLASS,
} from "@/components/ui/popupClasses";
import Shortcut from "@/components/ui/Shortcut";
import { Tip } from "@/components/ui/Tip";
import { useShowShortcutHints } from "@/stores/KeyboardSeenStore";
import type { ActionId } from "@/shortcuts/definitions";
import { getActionLabel } from "@/shortcuts/labels";
import { runAction } from "@/shortcuts/registry";
import {
    useWorkspaceMode,
    type WorkspaceMode,
} from "@/stores/WorkspaceModeStore";

/** Each mode's segment, in the switch's order, and the action that shows it */
const MODES = [
    { mode: "write", labelKey: "workspace.write", action: "showWriteMode" },
    {
        mode: "animate",
        labelKey: "workspace.animate",
        action: "showAnimateMode",
    },
    { mode: "preview", labelKey: "workspace.preview", action: "togglePreview" },
] as const satisfies readonly {
    mode: WorkspaceMode;
    labelKey: string;
    action: ActionId;
}[];

/**
 * The workspace's mode (`WorkspaceModeStore`): Write, which places performers; Animate, the same
 * screen with the cue tools; or Preview, which watches the show without editing it. Each
 * segment's tooltip has its action's name and key.
 *
 * Where the touch title bar's row is under 600 px (an iPad, upright or on its side; under 706 px
 * in Animate) the three segments leave no room for the tabs, so there the switch is one button
 * naming the mode, and a menu of the three.
 */
export default function WorkspaceViewSwitch({
    className,
}: {
    className?: string;
}) {
    const { t } = useTranslate();
    const selected = useWorkspaceMode();
    // In the narrow touch title bar the switch is one button with a menu. Animate has a tab
    // more than Write, so there it gives way sooner (docs/timeline/ui.md, UI-36). Written out
    // in full, so Tailwind finds them
    const narrow =
        selected === "animate"
            ? {
                  segments: "touch:@max-[706px]/row:hidden",
                  menu: "touch:@max-[706px]/row:flex",
              }
            : {
                  segments: "touch:@max-[600px]/row:hidden",
                  menu: "touch:@max-[600px]/row:flex",
              };
    // Preview's toggles, so it runs only to go in; the others only from another mode
    const show = (value: string) => {
        const next = MODES.find((m) => m.mode === value);
        if (next && next.mode !== selected) runAction(next.action);
    };
    return (
        <>
            <SegmentedTextSwitch
                options={MODES.map(({ mode, labelKey, action }) => ({
                    value: mode,
                    label: t(labelKey),
                    testId: `workspace-view-${mode}`,
                    wrap: (item: ReactElement) => (
                        <Tip
                            label={getActionLabel(action, t)}
                            action={action}
                            side="bottom"
                        >
                            {item}
                        </Tip>
                    ),
                }))}
                selected={selected}
                // The same actions as Alt+W, Alt+A, Alt+P and the palette
                // (docs/conventions/tablet-parity.md)
                setSelected={show}
                ariaLabel={t("workspace.label")}
                // One line in the touch title bar; the other switches may wrap
                className={clsx(
                    "touch:flex-nowrap",
                    narrow.segments,
                    className,
                )}
                testId="workspace-view-switch"
            />
            <ModeMenu
                selected={selected}
                show={show}
                className={clsx("hidden", narrow.menu, className)}
            />
        </>
    );
}

/** The switch as one button and a menu, for the narrow touch title bar */
function ModeMenu({
    selected,
    show,
    className,
}: {
    selected: WorkspaceMode;
    show: (mode: string) => void;
    className?: string;
}) {
    const { t } = useTranslate();
    // No Alt+W on a tablet until a keyboard has been used
    const showHints = useShowShortcutHints();
    const labelKey = MODES.find((m) => m.mode === selected)!.labelKey;
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                aria-label={t("workspace.label")}
                data-testid="workspace-view-menu"
                className={clsx(
                    "bg-fg-1 border-stroke text-sub text-text hover:text-accent focus-visible:ring-accent min-h-44 shrink-0 cursor-pointer items-center gap-4 rounded-full border px-12 whitespace-nowrap shadow-inner outline-hidden duration-150 ease-out focus-visible:ring-2",
                    className,
                )}
            >
                {t(labelKey)}
                <CaretDownIcon size={12} />
            </DropdownMenuTrigger>
            <DropdownMenuContent
                align="end"
                sideOffset={8}
                collisionPadding={8}
                className={clsx(MENU_CONTENT_CLASS, "min-w-160")}
            >
                <DropdownMenuRadioGroup value={selected} onValueChange={show}>
                    {MODES.map(({ mode, labelKey, action }) => (
                        <DropdownMenuRadioItem
                            key={mode}
                            value={mode}
                            data-testid={`workspace-view-menu-${mode}`}
                            className={clsx(
                                MENU_ITEM_CLASS,
                                "touch:min-h-44 data-[state=checked]:text-accent justify-between gap-24",
                            )}
                        >
                            <span>{t(labelKey)}</span>
                            {showHints && <Shortcut action={action} />}
                        </DropdownMenuRadioItem>
                    ))}
                </DropdownMenuRadioGroup>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
