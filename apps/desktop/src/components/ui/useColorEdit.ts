import { useEffect, useRef, useState } from "react";
import type { ColorResult, RgbaColor } from "@uiw/react-color";
import { usePendingEdit } from "@/hooks/usePendingEdit";

/** Whether a color is the stored one, so picking it again writes nothing */
export const sameColor = (a: RgbaColor | null, b: RgbaColor | null) =>
    a === b ||
    (a !== null &&
        b !== null &&
        a.r === b.r &&
        a.g === b.g &&
        a.b === b.b &&
        a.a === b.a);

/**
 * A color picker's popover: the color picked in it is saved once, as it closes or on Enter, and
 * dropped by Escape, Discard and the reset button beside it.
 */
export function useColorEdit<Stored extends RgbaColor | null>(
    stored: Stored,
    save: (color: Stored | RgbaColor) => void,
) {
    const [color, setColor] = useState<Stored | RgbaColor>(stored);
    const [open, setOpen] = useState(false);
    const edit = usePendingEdit<RgbaColor>();
    const resetButton = useRef<HTMLButtonElement>(null);

    useEffect(() => {
        if (edit.value() === null) setColor(stored);
    }, [stored, edit]);

    const discard = () => {
        edit.discard();
        setColor(stored);
    };

    return {
        color,
        change: ({ rgba }: ColorResult) => {
            setColor(rgba);
            edit.set(rgba, (picked) => {
                if (!sameColor(picked, stored)) save(picked);
            });
        },
        discard,
        reset: (to: Stored) => {
            edit.discard();
            setOpen(false);
            setColor(to);
            save(to);
        },
        resetButton,
        onKeyDown: (event: React.KeyboardEvent) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            edit.save();
        },
        popover: {
            open,
            onOpenChange: (next: boolean) => {
                if (!next) edit.save();
                setOpen(next);
            },
        },
        content: {
            onEscapeKeyDown: discard,
            // Pressing reset doesn't close the popover: that would save the color it's about to drop
            onInteractOutside: (event: Event) => {
                if (resetButton.current?.contains(event.target as Node))
                    event.preventDefault();
            },
        },
    };
}
