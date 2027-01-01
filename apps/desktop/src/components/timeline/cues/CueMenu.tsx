/**
 * A cue's menu (docs/timeline/ui.md, UI-32): the commands for one picked cue, and selecting its
 * performers. One definition, opened two ways: the lanes show it where a cue is right-clicked or
 * long-pressed (`CueMenuAt`), and the picked cue's settings line opens it from its More button
 * (`CueMenuContent` under the button's own trigger).
 *
 * Every entry acts on the picked cue, so whoever opens the menu picks the cue first. Most are
 * actions; what belongs to the cue's own line and has no room there in a narrow window is here
 * too, by the cue's commands (UI-41): the change into something held for counts, and how its
 * value is set (Horns up's angle).
 *
 * A cue that can be either sort converts here: "Hold from here on" makes one that lasts some
 * counts last until the next change, and "Last N counts, then back" the other way. A toss or a
 * spin is always its own counts, and a Facing turn always lasts.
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
import { cueLibraryValue } from "@openmarch/core";
import { useSay } from "@/components/toolbar/cues/useCueWords";
import type { CueKind } from "@/cues/cueChoice";
import { latestCueCommands } from "@/cues/latestCueCommands";
import {
    isLibraryKind,
    isMomentaryValue,
    leadCounts,
    transitionForLead,
} from "@/cues/libraryCues";
import { settingName, settingOptionName } from "@/cues/libraryValueName";
import { setValueSetting, valueSettingsOf } from "@/cues/valueSettings";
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

/** The lengths "Last N counts, then back" is offered in; the cue's line then steps it by one */
export const MOMENTARY_LENGTHS = [2, 4, 8] as const;

/** The counts the change into something held for counts can take, from the menu: 0 is at once */
const LEAD_COUNTS = [0, 1, 2, 4] as const;

/** Every command a cue's menu can offer, whatever its kind */
const CUE_MENU_ACTIONS: readonly ActionId[] = [
    "cueEditTurn",
    "cueAddSelected",
    "cueRemoveSelected",
    "cueMoveToPlayhead",
    "cueMoveToCount",
    "cueCopyToPlayhead",
    "cueSameAgain",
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
    const say = useSay();
    const facing = kind === "facing";
    const lengths = kind === "equipment";
    // Read as the handlers last saw them: the menu draws again whenever they change
    const commands = latestCueCommands();
    const value = cue ? cueLibraryValue(cue.value) : undefined;
    // What can last from here on or for some counts: anything but a toss or a spin, which is
    // always its own counts, and a Facing turn, which always lasts (#993)
    const either =
        cue != null &&
        !facing &&
        !(isLibraryKind(kind) && isMomentaryValue(value));
    // Something held for counts changes at once unless asked otherwise here: its line has
    // the counts it lasts (UI-41)
    const lead =
        cue != null && either && isLibraryKind(kind) && cue.length !== null
            ? leadCounts(value, cue.transition)
            : null;
    const leadRoom = lead === null ? null : (commands?.leadRoom() ?? null);
    const settings =
        cue && commands?.cue?.id === cue.id ? valueSettingsOf(commands) : null;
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
                    {/* Worded by who: "Take G1 out of this toss" */}
                    {item("cueRemoveSelected", { live: true })}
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
                    {/* A toss or spin once more, right after it (UI-40) */}
                    {cue?.length != null &&
                        isLibraryKind(kind) &&
                        item("cueSameAgain", { live: true })}
                    {(facing || lengths) && item("cueEndAtPlayhead")}
                    {either && (
                        <DropdownMenu.Separator
                            className={MENU_SEPARATOR_CLASS}
                        />
                    )}
                    {either && cue.length !== null && item("cueMakeLasting")}
                    {(either && cue.length === null
                        ? MOMENTARY_LENGTHS
                        : []
                    ).map((length) => (
                        // Greyed out, the reason says why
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
                            onSelect={() =>
                                runAction("cueMakeMomentary", { length })
                            }
                        >
                            {t("cues.lane.lastCounts", { count: length })}
                        </MenuItemWithReason>
                    ))}
                    {lead !== null && (
                        <DropdownMenu.Label className={MENU_LABEL_CLASS}>
                            {t("cues.lane.changesOver")}
                        </DropdownMenu.Label>
                    )}
                    {(lead === null ? [] : LEAD_COUNTS).map((counts) => (
                        // The one in effect shows chosen; one with no room before the cue
                        // says why
                        <MenuItemWithReason
                            key={counts}
                            testId={`${id}-lead-${counts}`}
                            reason={
                                counts !== lead &&
                                leadRoom !== null &&
                                counts > leadRoom
                                    ? t("cues.reason.leadLimit")
                                    : null
                            }
                            reasonTestId={`${id}-lead-${counts}-reason`}
                            checked={counts === lead || undefined}
                            onSelect={() =>
                                counts !== lead &&
                                latestCueCommands()?.setTransition(
                                    transitionForLead(counts),
                                )
                            }
                        >
                            {counts === 0
                                ? t("toolbar.cues.atOnce")
                                : t("cues.lane.leadCounts", { count: counts })}
                        </MenuItemWithReason>
                    ))}
                    {(settings?.fields ?? []).map((field) =>
                        field.kind !== "choice" ? null : (
                            <div key={field.key} className="contents">
                                <DropdownMenu.Label
                                    className={MENU_LABEL_CLASS}
                                >
                                    {settingName(field.key, say)}
                                </DropdownMenu.Label>
                                {field.options.map((option) => (
                                    <MenuItemWithReason
                                        key={option}
                                        testId={`${id}-setting-${field.key}-${option}`}
                                        reason={null}
                                        reasonTestId={`${id}-setting-${field.key}-${option}-reason`}
                                        checked={
                                            settings?.current[field.key] ===
                                                option || undefined
                                        }
                                        onSelect={() => {
                                            const now = latestCueCommands();
                                            if (now)
                                                setValueSetting(
                                                    now,
                                                    field,
                                                    option,
                                                );
                                        }}
                                    >
                                        {settingOptionName(
                                            field.key,
                                            option,
                                            say,
                                        )}
                                    </MenuItemWithReason>
                                ))}
                            </div>
                        ),
                    )}
                    <DropdownMenu.Separator className={MENU_SEPARATOR_CLASS} />
                    {item("cuePickAlike", { live: true })}
                    <DropdownMenu.Separator className={MENU_SEPARATOR_CLASS} />
                    {/* The cue, whoever is selected. Taking the selected out is far above it,
                        in its own group */}
                    {item("cueDelete", { live: true })}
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
