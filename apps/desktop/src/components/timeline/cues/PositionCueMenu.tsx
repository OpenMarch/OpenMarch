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
import { useEffect, useRef, useState } from "react";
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
 * A numbered toss's number, typed. Nothing for a cue whose value takes no number. What's typed is
 * kept whole and inside the value's range (`cueSettingNumber`); text that isn't a number goes
 * back to the number it has. Written on Enter, on leaving the field, and when the menu closes
 * with a number still typed (a click outside closes it without a blur).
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
    const [text, setText] = useState(String(number ?? ""));
    const input = useRef<HTMLInputElement>(null);
    /** The number the typed text means, or null when it isn't one */
    const typed = (value: string): number | null => {
        const trimmed = value.trim();
        return !field || trimmed === "" || !Number.isFinite(Number(trimmed))
            ? null
            : cueSettingNumber(field, trimmed);
    };
    // What closing would still have to write: the typed number, until it's written
    const pending = useRef<number | null>(null);
    pending.current = typed(text);
    const written = useRef(number);
    const commit = (next: number | null) => {
        if (reason !== null || next === null || next === written.current)
            return;
        written.current = next;
        latestCueCommands()?.setTossNumber(next);
    };
    // The number written (or changed elsewhere) is what the field shows, the cursor staying in
    // it. So is it when the show starts playing: a number still being typed is dropped
    useEffect(() => {
        written.current = number;
        setText(String(number ?? ""));
    }, [number, reason]);
    const onClose = useRef(commit);
    onClose.current = commit;
    useEffect(() => () => onClose.current(pending.current), []);
    if (!field || number === null) return null;
    const write = () => {
        const next = typed(text);
        setText(String(next ?? number));
        commit(next);
    };
    return (
        <div className="flex items-center gap-8 pr-8">
            <MenuItemWithReason
                testId="cue-menu-toss-number-row"
                reason={reason}
                reasonTestId="cue-menu-toss-number-reason"
                // Enter on the row (the arrow keys reach it) goes into the field
                onSelect={(event) => {
                    event.preventDefault();
                    input.current?.focus();
                    input.current?.select();
                }}
                className={`${MENU_ITEM_CLASS} min-w-0 flex-1`}
            >
                <span className="flex flex-col">
                    {t("cues.lane.tossNumber")}
                    <span className="text-sub text-text-subtitle">
                        {t("cues.lane.tossRange", {
                            min: field.min ?? 1,
                            max: field.max ?? 10,
                        })}
                    </span>
                </span>
            </MenuItemWithReason>
            <input
                ref={input}
                disabled={reason !== null}
                data-testid="cue-menu-toss-number"
                aria-label={t("cues.lane.tossNumber")}
                type="number"
                inputMode="numeric"
                min={field.min}
                max={field.max}
                step={field.whole ? 1 : "any"}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onBlur={write}
                // Typing stays in the field: the menu's own keys (type-ahead) would take it
                onKeyDown={(e) => {
                    if (e.key === "Escape") return;
                    e.stopPropagation();
                    if (e.key === "Enter") write();
                }}
                className="rounded-6 border-stroke bg-fg-2 text-body touch:h-44 h-26 w-64 border px-8 text-right disabled:opacity-50"
            />
        </div>
    );
}
