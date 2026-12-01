/**
 * The Move field (fork #1381): Move to count… on a Facing diamond, opened from its menu, the
 * palette, Enter on a selected diamond or F2. Type a count of the show ("35"), a page and count
 * ("3.2") or counts later or earlier ("+2"); it says where that lands as you type, in the words
 * the drag's tag and the turn popover use ("Page 3 count 4"). Enter or Move moves it, as one undo
 * step; Escape or Cancel closes it. Its buttons are the tablet's Enter and Escape.
 */
import { useEffect, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { useTranslate } from "@tolgee/react";
import clsx from "clsx";
import { getButtonClassName } from "@openmarch/ui";
import { POPOVER_CLASS } from "@/components/ui/popupClasses";

export function MoveToCountPopover({
    name,
    nowWhere,
    landing,
    anchor,
    onMove,
    onClose,
}: {
    /** Who it moves ("Trumpets", "Trumpets, Mellophones") */
    name: string;
    /** Where it is now ("Page 3 count 1") */
    nowWhere: string;
    /** What a typed answer names: the count and where it is, or null when it names none */
    landing: (text: string) => { count: number; where: string } | null;
    /** Where it opens, in the lane's own pixels: above the diamond */
    anchor: { x: number; y: number };
    /** `viaKeys`: Enter, or a button pressed from the keyboard (focus then goes back to the diamond) */
    onMove: (count: number, viaKeys: boolean) => void;
    onClose: (viaKeys: boolean) => void;
}) {
    const { t } = useTranslate();
    const [text, setText] = useState("");
    const [tried, setTried] = useState(false);
    const input = useRef<HTMLInputElement>(null);
    // Opened from a menu, the menu hands focus back as it closes: take it after that
    useEffect(() => {
        const frame = requestAnimationFrame(() => input.current?.focus());
        return () => cancelAnimationFrame(frame);
    }, []);
    const lands = text.trim() === "" ? null : landing(text);
    const invalid = text.trim() !== "" && lands === null;
    const submit = (viaKeys: boolean) => {
        setTried(true);
        if (lands) onMove(lands.count, viaKeys);
    };
    // Escape closes it from the keyboard; a press outside, from the pointer
    const escaped = useRef(false);
    return (
        <Popover.Root
            open
            onOpenChange={(next) => {
                if (!next) onClose(escaped.current);
            }}
        >
            <Popover.Anchor asChild>
                <div
                    aria-hidden
                    className="pointer-events-none absolute h-0 w-0"
                    style={{ left: anchor.x, top: anchor.y }}
                />
            </Popover.Anchor>
            <Popover.Portal>
                <Popover.Content
                    data-testid="facing-move-popover"
                    side="top"
                    align="start"
                    sideOffset={6}
                    collisionPadding={8}
                    // The lane puts focus back on the diamond itself
                    onCloseAutoFocus={(e) => e.preventDefault()}
                    onEscapeKeyDown={() => {
                        escaped.current = true;
                    }}
                    className={clsx(
                        POPOVER_CLASS,
                        "z-50 flex w-280 flex-col gap-6",
                    )}
                >
                    <div className="text-body font-medium">
                        {t("cues.move.title", { name })}
                    </div>
                    <div className="text-sub text-text-subtitle">
                        {t("cues.move.now", { where: nowWhere })}
                    </div>
                    <label className="text-body flex items-center justify-between gap-8">
                        {t("cues.move.label")}
                        <input
                            ref={input}
                            autoFocus
                            data-testid="facing-move-input"
                            value={text}
                            placeholder={t("cues.move.placeholder")}
                            aria-invalid={(invalid && tried) || undefined}
                            aria-describedby="facing-move-status"
                            onChange={(e) => {
                                setText(e.target.value);
                                setTried(false);
                            }}
                            onKeyDown={(e) => {
                                // Its keys are its own: the app's shortcuts (Enter makes a shape,
                                // the arrows nudge marchers) don't run in it
                                e.stopPropagation();
                                if (e.key === "Enter") {
                                    e.preventDefault();
                                    submit(true);
                                }
                            }}
                            className={clsx(
                                "rounded-6 bg-fg-2 text-body touch:h-44 h-26 w-128 border px-8 text-right",
                                invalid && tried
                                    ? "border-red"
                                    : "border-stroke",
                            )}
                        />
                    </label>
                    <p
                        id="facing-move-status"
                        data-testid="facing-move-status"
                        role="status"
                        className={clsx(
                            "text-sub min-h-16",
                            invalid && tried ? "text-red" : "text-text",
                        )}
                    >
                        {lands
                            ? t("cues.move.lands", { where: lands.where })
                            : invalid && tried
                              ? t("cues.move.invalid")
                              : ""}
                    </p>
                    <p className="text-sub text-text-subtitle">
                        {t("cues.move.hint")}
                    </p>
                    <div className="flex justify-end gap-4">
                        <button
                            type="button"
                            data-testid="facing-move-cancel"
                            onClick={(e) => onClose(e.detail === 0)}
                            className={`${getButtonClassName({ variant: "secondary", size: "compact" })} touch:min-h-44 text-body`}
                        >
                            {t("cues.move.cancel")}
                        </button>
                        <button
                            type="button"
                            data-testid="facing-move-apply"
                            onClick={(e) => submit(e.detail === 0)}
                            className={`${getButtonClassName({ variant: "primary", size: "compact" })} touch:min-h-44 text-body`}
                        >
                            {t("cues.move.apply")}
                        </button>
                    </div>
                </Popover.Content>
            </Popover.Portal>
        </Popover.Root>
    );
}
