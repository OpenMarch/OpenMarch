import {
    cloneElement,
    createContext,
    useContext,
    type ReactElement,
    type ReactNode,
} from "react";
import {
    ShortcutTooltip,
    TransportTooltipProvider,
} from "@/components/timeline/ShortcutTooltip";
import type { ActionId } from "@/shortcuts/definitions";
import clsx from "clsx";

const InRichTips = createContext(false);

/**
 * How wide a control's tooltip grows before its text wraps: a name, its shortcut and one short
 * line, never a sentence running across the field (owner, 2026-11-17)
 */
export const TIP_MAX_WIDTH = "max-w-[320px]";

/**
 * What a {@link Tip} writes on its control for the app's long press (`LongPressGuard`), which
 * explains a control to a finger or pen: hover never reaches a tablet, so the long press shows
 * the tooltip's label, shortcut and hint line instead.
 */
export const TIP_DATA = {
    label: "data-tip-label",
    hint: "data-tip-hint",
    action: "data-tip-action",
    shortcut: "data-tip-shortcut",
} as const;

/**
 * One tooltip timing for the controls inside, as the timeline's transport has: moving along a
 * row reads each control in turn (the floating editor). {@link Tip} works without it too.
 */
export function RichTips({ children }: { children: ReactNode }) {
    return (
        <TransportTooltipProvider disableHoverableContent>
            <InRichTips.Provider value={true}>{children}</InRichTips.Provider>
        </TransportTooltipProvider>
    );
}

/**
 * A control's tooltip: the app's own (the timeline's `ShortcutTooltip`), never
 * a browser `title` (owner, #429). It never shows while the control is pressed, so a number's
 * drag goes on undisturbed. `children` is one element that takes a ref, such as a `<button>`;
 * with no `label` it has no tooltip. `action` adds that action's shortcut (as the user has bound
 * it), `shortcut` a binding of keys that aren't an action, and `hint` a second line.
 *
 * A finger or pen reads the same tooltip with a long press (`LongPressGuard`, tablet plan 4.2).
 * Wrap a disabled control in an element and put the Tip on that, with the reason in its label:
 * a disabled control gets no hover, and the long press on it reads the wrapper's Tip.
 */
export function Tip({
    label,
    shortcut,
    action,
    hint,
    hintText,
    oneLine,
    disabled,
    side,
    aboveDialogs,
    children,
}: {
    label: string | undefined;
    /** A binding ("Shift + Space") for keys that aren't an action */
    shortcut?: string;
    /** The action whose shortcut the tooltip shows */
    action?: ActionId;
    /**
     * A second, quieter line: the whole of a description shown cut short. Rich content (a
     * keycap in it) shows on hover only: the long press reads `hintText` instead
     */
    hint?: ReactNode;
    /** What the long press reads for a rich `hint` */
    hintText?: string;
    /**
     * A rich `hint` kept on one line, wider than the usual cap if it must be: a short line
     * whose keycap would otherwise push it onto two (Place's Shift line)
     */
    oneLine?: boolean;
    /** Never opens, while keeping the control's place in the tree */
    disabled?: boolean;
    /** Where it opens; above the control by default */
    side?: "top" | "bottom" | "left" | "right";
    /** Drawn over the command palette and dialogs, for a control inside one */
    aboveDialogs?: boolean;
    children: ReactElement;
}) {
    const shared = useContext(InRichTips);
    if (!label) return children;
    // The long press reads these (a Tip that never opens keeps the control's own name)
    const control = disabled
        ? children
        : cloneElement(children, {
              [TIP_DATA.label]: label,
              [TIP_DATA.hint]: typeof hint === "string" ? hint : hintText,
              [TIP_DATA.action]: action,
              [TIP_DATA.shortcut]: shortcut,
          } as Record<string, string | undefined>);
    const tip = (
        <ShortcutTooltip
            label={label}
            shortcut={shortcut}
            action={action}
            hint={hint}
            disabled={disabled}
            side={side}
            closeOnPress
            className={clsx(
                aboveDialogs && "z-[1000]",
                oneLine ? "max-w-none" : TIP_MAX_WIDTH,
            )}
        >
            {control}
        </ShortcutTooltip>
    );
    return shared ? (
        tip
    ) : (
        <TransportTooltipProvider disableHoverableContent>
            {tip}
        </TransportTooltipProvider>
    );
}
