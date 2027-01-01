/**
 * A number typed in a cue's menu (a toss's number, the way a lunge goes). What's typed is kept to
 * what the cue takes (`parse`); text that isn't a number goes back to the number it has. Written
 * on Enter, on leaving the field, and when the menu closes with a number still typed (a click
 * outside closes it without a blur). Its row is a menu entry, so the arrow keys reach it and
 * Enter puts the cursor in the field.
 */
import { useEffect, useRef, useState } from "react";
import { MenuItemWithReason } from "@/components/timeline/TimelineRangeMenu";
import { MENU_ITEM_CLASS } from "@/components/ui/popupClasses";

export function CueNumberField({
    testId,
    label,
    hint,
    value,
    min,
    max,
    step,
    parse,
    write,
    reason,
}: {
    testId: string;
    label: string;
    /** Small words under the label: what it may be */
    hint: string;
    value: number;
    min?: number;
    max?: number;
    step: number | "any";
    /** The number that typed text, already trimmed and a number, means for this cue */
    parse: (text: string) => number;
    write: (value: number) => void;
    /** Why the number can't be changed now, or null */
    reason: string | null;
}) {
    const [text, setText] = useState(String(value));
    const input = useRef<HTMLInputElement>(null);
    /** The number the typed text means, or null when it isn't one */
    const typed = (value: string): number | null => {
        const trimmed = value.trim();
        return trimmed === "" || !Number.isFinite(Number(trimmed))
            ? null
            : parse(trimmed);
    };
    // What closing would still have to write: the typed number, until it's written
    const pending = useRef<number | null>(null);
    pending.current = typed(text);
    const written = useRef(value);
    const commit = (next: number | null) => {
        if (reason !== null || next === null || next === written.current)
            return;
        written.current = next;
        write(next);
    };
    // The number written (or changed elsewhere) is what the field shows, the cursor staying in
    // it. So is it when the show starts playing: a number still being typed is dropped
    useEffect(() => {
        written.current = value;
        setText(String(value));
    }, [value, reason]);
    const onClose = useRef(commit);
    onClose.current = commit;
    useEffect(() => () => onClose.current(pending.current), []);
    const enter = () => {
        const next = typed(text);
        setText(String(next ?? value));
        commit(next);
    };
    return (
        <div className="flex items-center gap-8 pr-8">
            <MenuItemWithReason
                testId={`${testId}-row`}
                reason={reason}
                reasonTestId={`${testId}-reason`}
                // Enter on the row (the arrow keys reach it) goes into the field
                onSelect={(event) => {
                    event.preventDefault();
                    input.current?.focus();
                    input.current?.select();
                }}
                className={`${MENU_ITEM_CLASS} min-w-0 flex-1`}
            >
                <span className="flex flex-col">
                    {label}
                    <span className="text-sub text-text-subtitle">{hint}</span>
                </span>
            </MenuItemWithReason>
            <input
                ref={input}
                disabled={reason !== null}
                data-testid={testId}
                aria-label={label}
                type="number"
                inputMode="numeric"
                min={min}
                max={max}
                step={step}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onBlur={enter}
                // Typing stays in the field: the menu's own keys (type-ahead) would take it
                onKeyDown={(e) => {
                    if (e.key === "Escape") return;
                    e.stopPropagation();
                    if (e.key === "Enter") enter();
                }}
                className="rounded-6 border-stroke bg-fg-2 text-body touch:h-44 h-26 w-64 border px-8 text-right disabled:opacity-50"
            />
        </div>
    );
}
