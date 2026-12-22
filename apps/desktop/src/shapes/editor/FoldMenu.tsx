import { useState, type ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import { CaretDownIcon } from "@phosphor-icons/react";
import { twMerge } from "tailwind-merge";
import { POPOVER_CLASS } from "@/components/ui/popupClasses";
import { Tip } from "@/components/ui/Tip";
import { EditorMenuNested, useEditorMenu, useMenuFocus } from "./menuFocus";

/**
 * A group of the floating editor's controls folded into one button where the field is too narrow
 * for them on the shape's row (owner, 2026-12-01: two rows at every width, Fable's idea 1): the
 * turn as "↻ 0°", a Line's menus as "Line". Its panel lists the same controls, each named, and
 * opens past the editor's edge so the move's row, and Place, stay in view. The controls keep
 * their own state and reasons; the button itself is never greyed out.
 */
export function FoldMenu({
    label,
    face,
    testId,
    children,
}: {
    /** What the group is, for the tooltip and screen readers */
    label: string;
    /** What the button shows: the group's state ("↻ 0°", "Line") */
    face: ReactNode;
    testId: string;
    children: ReactNode;
}) {
    const [open, setOpen] = useEditorMenu();
    const focus = useMenuFocus((el) =>
        el.querySelector<HTMLElement>("button:not([disabled]), [tabindex='0']"),
    );
    // Opened past the editor's edge, not just past the button: the row under it stays clear
    const [offset, setOffset] = useState(6);
    const openChange = (next: boolean) => {
        const button = focus.trigger.ref.current;
        const surface = button?.closest("[data-editor-surface]");
        if (next && button && surface)
            setOffset(
                surface.getBoundingClientRect().bottom -
                    button.getBoundingClientRect().bottom +
                    6,
            );
        setOpen(next);
    };
    return (
        <Popover.Root open={open} onOpenChange={openChange}>
            <Tip label={label}>
                <Popover.Trigger asChild>
                    <button
                        type="button"
                        aria-label={label}
                        {...focus.trigger}
                        data-testid={testId}
                        className="rounded-4 hover:bg-text/10 flex min-h-24 items-center gap-4 px-4 py-2"
                    >
                        {face}
                        <CaretDownIcon size={10} />
                    </button>
                </Popover.Trigger>
            </Tip>
            <Popover.Portal>
                <Popover.Content
                    side="bottom"
                    align="center"
                    sideOffset={offset}
                    {...focus.content}
                    onPointerDown={(e) => e.stopPropagation()}
                    // The app's popover surface; its controls are the editor's own, at the bar's size
                    className={twMerge(POPOVER_CLASS, "z-50 p-8")}
                    data-testid={`${testId}-content`}
                >
                    <EditorMenuNested.Provider value>
                        <div className="grid grid-cols-[auto_auto] items-center gap-x-12 gap-y-6">
                            {children}
                        </div>
                    </EditorMenuNested.Provider>
                </Popover.Content>
            </Popover.Portal>
        </Popover.Root>
    );
}

/** One named control, or set of controls, in a {@link FoldMenu}'s panel */
export function FoldRow({
    label,
    children,
}: {
    label: string;
    children: ReactNode;
}) {
    return (
        <>
            <span className="text-text/60">{label}</span>
            <span className="flex items-center gap-2">{children}</span>
        </>
    );
}
