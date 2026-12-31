import { useCallback, useEffect, useId, useRef, useState } from "react";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { CheckIcon } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { useTranslate } from "@tolgee/react";
import { drillNumber, itemLabel } from "@/components/items/ItemRows";
import { KEEP_MENU_EVENTS } from "@/components/timeline/TimelineRangeMenu";
import {
    MENU_CONTENT_CLASS,
    MENU_ITEM_CLASS,
    MENU_LABEL_CLASS,
    POINT_MENU_PLACEMENT,
} from "@/components/ui/popupClasses";
import type { StackedItems } from "@/field/editor/fieldEditor";
import { allItemsQueryOptions } from "@/hooks/queries";

/** How far from the click it opens, in CSS px: clear of the pointer, and further from a finger */
const POINTER_GAP = 10;
const FINGER_GAP = 20;

/**
 * The picker a click opens where two or more props overlap (#870): each prop there, the topmost
 * first, by the name the Props panel gives it, the selected ones checked. Choosing one makes the
 * click on it; with Shift (or Add on the touch pill) that adds it, or removes a selected one.
 * Escape and a press anywhere else close it with the selection as it was. A menu like the
 * field's own (`FieldContextMenu`), so arrow keys, Enter and typing a name work in it.
 */
export default function StackedPropPicker({
    stack,
    selectedIds,
    onClose,
}: {
    /** The props to choose from; null while closed */
    stack: StackedItems | null;
    selectedIds: readonly number[];
    onClose: () => void;
}) {
    return stack && <OpenPicker {...{ stack, selectedIds, onClose }} />;
}

function OpenPicker({
    stack,
    selectedIds,
    onClose,
}: {
    stack: StackedItems;
    selectedIds: readonly number[];
    onClose: () => void;
}) {
    const { t } = useTranslate();
    const titleId = useId();
    const { data: itemRows } = useQuery(allItemsQueryOptions());
    const stacked = stack.ids.flatMap(
        (id) => itemRows?.find((item) => item.marcher_id === id) ?? [],
    );
    const names = stacked.map(itemLabel);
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
                    style={{ left: stack.at.screen.x, top: stack.at.screen.y }}
                />
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal>
                <DropdownMenu.Content
                    data-testid="stacked-prop-picker"
                    aria-labelledby={titleId}
                    {...POINT_MENU_PLACEMENT}
                    sideOffset={
                        stack.at.kind === "touch" ? FINGER_GAP : POINTER_GAP
                    }
                    // The trigger is a hidden point: focus falls to the page, as after the
                    // field's menu, where the field's keys work
                    onCloseAutoFocus={(event) => event.preventDefault()}
                    {...KEEP_MENU_EVENTS}
                    className={MENU_CONTENT_CLASS}
                >
                    <DropdownMenu.Label
                        id={titleId}
                        className={MENU_LABEL_CLASS}
                    >
                        {stack.adds
                            ? t("field.stackedProps.titleAdd")
                            : t("field.stackedProps.title")}
                    </DropdownMenu.Label>
                    {stacked.map((item, i) => (
                        <DropdownMenu.CheckboxItem
                            key={item.marcher_id}
                            data-testid={`stacked-prop-${item.marcher_id}`}
                            checked={selectedIds.includes(item.marcher_id)}
                            onSelect={() => stack.choose(item.marcher_id)}
                            textValue={names[i]}
                            className={MENU_ITEM_CLASS}
                        >
                            <span className="flex w-[14px] shrink-0 justify-center">
                                <DropdownMenu.ItemIndicator className="flex">
                                    <CheckIcon size={14} />
                                </DropdownMenu.ItemIndicator>
                            </span>
                            <span className="max-w-[240px] truncate">
                                {names[i]}
                            </span>
                            {/* Two of the same name: the drill number tells them apart */}
                            {names.indexOf(names[i]) !==
                                names.lastIndexOf(names[i]) && (
                                <span className="text-sub text-text-subtitle ml-auto pl-8">
                                    {drillNumber(item)}
                                </span>
                            )}
                        </DropdownMenu.CheckboxItem>
                    ))}
                </DropdownMenu.Content>
            </DropdownMenu.Portal>
        </DropdownMenu.Root>
    );
}

/** What says when the field draws something else (`FieldMarchers`, `FieldItems`) */
type Drawn = { subscribe(listener: () => void): () => void };

/**
 * The stack the picker is open on. It closes when the show plays, the page changes, Preview turns
 * on, or its props aren't what's drawn there any more (one moved, hidden, locked or deleted).
 * `takePress` is the field's: a press there while it's open closes it and does nothing more, as
 * with the field's menu (`useFieldMenu`).
 */
export function useStackedPropPicker({
    marchers,
    items,
    isPlaying,
    previewing,
    pageId,
}: {
    marchers: Drawn;
    items: Drawn;
    isPlaying: boolean;
    previewing: boolean;
    pageId: number | null;
}) {
    const [stack, setStack] = useState<StackedItems | null>(null);
    // Whether it's open as last drawn, read by the field's presses
    const shown = useRef(false);
    shown.current = stack !== null;
    const close = useCallback(() => setStack(null), []);
    const takePress = useCallback(() => {
        if (!shown.current) return false;
        setStack(null);
        return true;
    }, []);
    useEffect(close, [close, isPlaying, previewing, pageId]);
    useEffect(() => {
        if (!stack) return;
        const check = () => {
            if (!stack.isCurrent()) close();
        };
        const stops = [marchers.subscribe(check), items.subscribe(check)];
        return () => stops.forEach((stop) => stop());
    }, [stack, marchers, items, close]);
    return { stack, open: setStack, close, takePress };
}
