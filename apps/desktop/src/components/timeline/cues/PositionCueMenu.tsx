/**
 * What a Position cue's menu adds to a cue's (fork #1297; the menu itself is `EquipmentLane.tsx`):
 *
 * - **Change to ›** the Position values that fit every performer on the cue, by what each holds
 *   on its count: positions first, then spins and tosses. The one in effect is ticked. A value
 *   that fits only some of them isn't offered: the compile would drop the rest from the cue.
 * - **Toss number**, for a numbered toss: a number field kept whole and inside the toss's own
 *   range (1 to 10 for a rifle or a sabre's hilt toss, 1 to 4 for a flag, 1 to 3 for a blade
 *   toss). Enter, leaving the field or closing the menu writes it, as one undo step. Its row is
 *   a menu entry, so the arrow keys reach it and Enter puts the cursor in the field.
 *
 * While the show plays each says why it can't be changed (`reason`), as the menu's others do.
 *
 * Both run the cue commands (`useCueCommands`), which act on the picked cue: the menu's.
 */
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { CaretRightIcon } from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import { cueSettingNumber, currentCueValueId } from "@openmarch/core";
import {
    KEEP_MENU_EVENTS,
    MenuItemWithReason,
    SUBMENU_TRIGGER_EVENTS,
    TIMELINE_MENU_CONTENT_CLASS,
} from "@/components/timeline/TimelineRangeMenu";
import {
    MENU_ITEM_CLASS,
    MENU_SEPARATOR_CLASS,
} from "@/components/ui/popupClasses";
import type { DatabaseCue } from "@/db-functions/cues";
import { latestCueCommands } from "@/cues/latestCueCommands";
import {
    carriesAt,
    isMove,
    positionKeyOf,
    positionValuesForAll,
    tossNumberOf,
    tossTurnsField,
} from "@/cues/position";
import type { EditorCues } from "@/cues/useShowCues";
import { CueNumberField } from "./CueNumberField";

/** Change to ›: the values that fit the cue's performers, positions then spins and tosses */
export function PositionValueMenu({
    cue,
    show,
    reason,
}: {
    cue: DatabaseCue;
    show: EditorCues;
    /** Why the value can't be changed now, or null */
    reason: string | null;
}) {
    const { t } = useTranslate();
    const count = show.countOfBeat.get(cue.beatId);
    const values =
        count === undefined
            ? []
            : positionValuesForAll(
                  carriesAt(show.compiled, cue.marcherIds, count),
              );
    if (values.length === 0) return null;
    const current = currentCueValueId(cue.value);
    const entries = (momentary: boolean) =>
        values
            .filter((v) => isMove(v.id) === momentary)
            .map((v) => {
                const key = positionKeyOf(v.id)!;
                return (
                    <MenuItemWithReason
                        key={v.id}
                        testId={`cue-menu-position-${key}`}
                        reason={reason}
                        reasonTestId={`cue-menu-position-${key}-reason`}
                        checked={v.id === current}
                        onSelect={() =>
                            v.id !== current &&
                            latestCueCommands()?.setCueValue(v.id)
                        }
                    >
                        {t(`cues.position.${key}`)}
                    </MenuItemWithReason>
                );
            });
    const positions = entries(false);
    const moves = entries(true);
    return (
        <DropdownMenu.Sub>
            <DropdownMenu.SubTrigger
                data-testid="cue-menu-change-to"
                {...SUBMENU_TRIGGER_EVENTS}
                className={MENU_ITEM_CLASS}
            >
                {t("cues.lane.changeTo")}
                <CaretRightIcon size={12} className="ml-auto" />
            </DropdownMenu.SubTrigger>
            <DropdownMenu.Portal>
                <DropdownMenu.SubContent
                    data-testid="cue-menu-change-to-content"
                    sideOffset={4}
                    collisionPadding={8}
                    {...KEEP_MENU_EVENTS}
                    className={TIMELINE_MENU_CONTENT_CLASS}
                >
                    {positions}
                    {positions.length > 0 && moves.length > 0 && (
                        <DropdownMenu.Separator
                            className={MENU_SEPARATOR_CLASS}
                        />
                    )}
                    {moves}
                </DropdownMenu.SubContent>
            </DropdownMenu.Portal>
        </DropdownMenu.Sub>
    );
}

/**
 * A numbered toss's number, typed, kept whole and inside the value's range (`cueSettingNumber`).
 * Nothing for a cue whose value takes no number.
 */
export function TossNumberField({
    cue,
    reason,
}: {
    cue: DatabaseCue;
    /** Why the number can't be changed now, or null */
    reason: string | null;
}) {
    const { t } = useTranslate();
    const field = tossTurnsField(cue.value);
    const number = tossNumberOf(cue);
    if (!field || number === null) return null;
    return (
        <CueNumberField
            testId="cue-menu-toss-number"
            label={t("cues.lane.tossNumber")}
            hint={t("cues.lane.tossRange", {
                min: field.min ?? 1,
                max: field.max ?? 10,
            })}
            value={number}
            min={field.min}
            max={field.max}
            step={field.whole ? 1 : "any"}
            parse={(text) => cueSettingNumber(field, text)}
            write={(turns) => latestCueCommands()?.setTossNumber(turns)}
            reason={reason}
        />
    );
}
