/**
 * A cue's menu (docs/timeline/ui.md, UI-32): the commands for one picked cue, and selecting its
 * performers. One definition, opened two ways: the lanes show it where a cue is right-clicked or
 * long-pressed (`CueMenuAt`), and the picked cue's settings line opens it from its More button
 * (`CueMenuContent` under the button's own trigger).
 *
 * Every entry is an action on the picked cue, so whoever opens the menu picks the cue first.
 */
import { useSyncExternalStore } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useTranslate } from "@tolgee/react";
import {
    KEEP_MENU_EVENTS,
    MenuItemWithReason,
    TIMELINE_MENU_CONTENT_CLASS,
    TimelineMenuClose,
} from "@/components/timeline/TimelineRangeMenu";
import {
    MENU_ITEM_CLASS,
    MENU_LABEL_CLASS,
    MENU_SEPARATOR_CLASS,
} from "@/components/ui/popupClasses";
import type { CueKind } from "@/cues/cueChoice";
import { isLibraryKind } from "@/cues/libraryCues";
import type { DatabaseCue } from "@/db-functions/cues";
import { activeFieldEditor } from "@/field/editor/activeFieldEditor";
import type { ActionArgs, ActionId } from "@/shortcuts/definitions";
import { getActionLabel } from "@/shortcuts/labels";
import {
    actionDisabledReason,
    actionLabelNow,
    isActionChecked,
    isActionEnabled,
    runAction,
    subscribeToActionHandlers,
} from "@/shortcuts/registry";

/** The lengths the menu offers a momentary cue, in counts */
export const MOMENTARY_LENGTHS = [1, 2, 4, 8, 16] as const;

/** Every command a cue's menu can offer, whatever its kind */
const CUE_MENU_ACTIONS: readonly ActionId[] = [
    "cueEditTurn",
    "cueAddSelected",
    "cueRemoveSelected",
    "cueMoveToPlayhead",
    "cueMoveToCount",
    "cueCopyToPlayhead",
    "cueRepeat",
    "cueEndAtPlayhead",
    "cueMakeLasting",
    "cueMakeMomentary",
    "cuePickAlike",
    "cueDelete",
];

/** Each command's state as one string, so a change draws the menu again */
const cueMenuSnapshot = () =>
    CUE_MENU_ACTIONS.map(
        (id) =>
            `${isActionEnabled(id) ? 1 : 0}${isActionChecked(id) ? 1 : 0}${actionLabelNow(id) ?? ""}\t${actionDisabledReason(id) ?? ""}`,
    ).join("\n");

export interface CueMenuProps {
    /** The picked cue's kind: a Facing cue has a turn, an Equipment cue a length */
    kind: CueKind;
    /** The cue the menu is for; its commands act on the picked cue, which is this one */
    cue: DatabaseCue | undefined;
    /** What the cue sets and for whom ("Flag · Rifles"), where the menu itself must say it */
    heading?: string;
    /** "Page 3 count 1 · 2 groups": which count a long press landed on */
    where?: string | null;
    /** Where focus goes when it closes, when that isn't back to what opened it */
    onCloseAutoFocus?: (e: Event) => void;
    /** Closes the menu: Escape on an entry's open reason then closes the two together */
    onClose: () => void;
}

/**
 * The menu's content, under whatever `DropdownMenu.Root` and trigger open it. Its test ids start
 * with `facing-menu` for a Facing cue and `cue-menu` for the others, as the lanes' menus did.
 */
export function CueMenuContent({
    kind,
    cue,
    heading,
    where,
    onCloseAutoFocus,
    onClose,
    align = "start",
}: CueMenuProps & { align?: "start" | "end" }) {
    const { t } = useTranslate();
    // Opened by the same press that picks the cue: the commands catch up with the pick a moment
    // later, so the menu follows them rather than showing them as they were (greyed out)
    useSyncExternalStore(subscribeToActionHandlers, cueMenuSnapshot);
    const id = kind === "facing" ? "facing-menu" : "cue-menu";
    const facing = kind === "facing";
    // An Equipment cue lasts until the next or for some counts; the others have no such choice
    const lengths = kind === "equipment";
    /** A command's name: what its handler says it does now ("Pick all 3 like this"), if it says */
    const label = (action: ActionId, live = false) =>
        (live ? actionLabelNow(action) : undefined) ??
        getActionLabel(action, (key, params) => t(key, params as never));
    /** A cue command: runnable, greyed out with its reason (#1039), or left out without one */
    const item = (
        action: ActionId,
        { args, live }: { args?: ActionArgs; live?: boolean } = {},
    ) => {
        // In effect (a lasting cue's Make cue lasting) it shows chosen, not greyed out
        const checked = isActionChecked(action);
        const reason =
            isActionEnabled(action) || checked
                ? null
                : (actionDisabledReason(action) ?? undefined);
        if (reason === undefined) return null;
        return (
            <MenuItemWithReason
                key={`${action}${args ? JSON.stringify(args) : ""}`}
                testId={`${id}-${action}`}
                reason={reason}
                reasonTestId={`${id}-${action}-reason`}
                checked={checked || undefined}
                onSelect={() => !checked && runAction(action, args)}
            >
                {label(action, live)}
            </MenuItemWithReason>
        );
    };
    return (
        <DropdownMenu.Portal>
            <DropdownMenu.Content
                data-testid={id}
                onCloseAutoFocus={onCloseAutoFocus}
                align={align}
                collisionPadding={8}
                {...KEEP_MENU_EVENTS}
                className={TIMELINE_MENU_CONTENT_CLASS}
            >
                <TimelineMenuClose.Provider value={onClose}>
                    {cue && heading && (
                        <DropdownMenu.Label
                            data-testid={`${id}-heading`}
                            className={MENU_LABEL_CLASS}
                        >
                            {heading}
                        </DropdownMenu.Label>
                    )}
                    {cue && where && (
                        <DropdownMenu.Label
                            data-testid={`${id}-where`}
                            className={MENU_LABEL_CLASS}
                        >
                            {where}
                        </DropdownMenu.Label>
                    )}
                    {facing && item("cueEditTurn")}
                    {facing && (
                        <DropdownMenu.Separator
                            className={MENU_SEPARATOR_CLASS}
                        />
                    )}
                    {item("cueAddSelected")}
                    {item("cueRemoveSelected")}
                    <DropdownMenu.Item
                        data-testid={`${id}-select`}
                        disabled={!cue}
                        onSelect={() =>
                            cue && activeFieldEditor()?.select(cue.marcherIds)
                        }
                        className={MENU_ITEM_CLASS}
                    >
                        {t("cues.lane.selectPerformers")}
                    </DropdownMenu.Item>
                    <DropdownMenu.Separator className={MENU_SEPARATOR_CLASS} />
                    {item("cueMoveToPlayhead")}
                    {facing && item("cueMoveToCount")}
                    {item("cueCopyToPlayhead", { live: true })}
                    {/* A toss or spin, again and again (UI-37): asks how many times */}
                    {cue?.length != null &&
                        isLibraryKind(kind) &&
                        item("cueRepeat", { live: true })}
                    {(facing || lengths) && item("cueEndAtPlayhead")}
                    {lengths && item("cueMakeLasting")}
                    {lengths && (
                        <DropdownMenu.Label className={MENU_LABEL_CLASS}>
                            {label("cueMakeMomentary")}
                        </DropdownMenu.Label>
                    )}
                    {(lengths ? MOMENTARY_LENGTHS : []).map((length) => (
                        // The length in effect shows chosen; greyed out, the reason says why
                        <MenuItemWithReason
                            key={length}
                            testId={`${id}-momentary-${length}`}
                            reason={
                                isActionEnabled("cueMakeMomentary")
                                    ? null
                                    : (actionDisabledReason(
                                          "cueMakeMomentary",
                                      ) ?? null)
                            }
                            reasonTestId={`${id}-momentary-${length}-reason`}
                            checked={cue?.length === length}
                            onSelect={() =>
                                cue?.length !== length &&
                                runAction("cueMakeMomentary", { length })
                            }
                        >
                            {t("cues.lane.forCounts", { count: length })}
                        </MenuItemWithReason>
                    ))}
                    <DropdownMenu.Separator className={MENU_SEPARATOR_CLASS} />
                    {item("cuePickAlike", { live: true })}
                    <DropdownMenu.Separator className={MENU_SEPARATOR_CLASS} />
                    {/* The cue, whoever is selected: Remove selected is above it */}
                    {item("cueDelete", { args: { whole: true } })}
                </TimelineMenuClose.Provider>
            </DropdownMenu.Content>
        </DropdownMenu.Portal>
    );
}

/** The menu at a point in a lane (`x`, `y` from the lane's corner): a right-click or long press */
export function CueMenuAt({
    x,
    y,
    onClose,
    ...menu
}: CueMenuProps & { x: number; y: number }) {
    return (
        <DropdownMenu.Root
            open
            onOpenChange={(next) => {
                if (!next) onClose();
            }}
        >
            <DropdownMenu.Trigger asChild>
                <div
                    aria-hidden
                    className="pointer-events-none absolute h-0 w-0"
                    style={{ left: x, top: y }}
                />
            </DropdownMenu.Trigger>
            <CueMenuContent {...menu} onClose={onClose} />
        </DropdownMenu.Root>
    );
}
