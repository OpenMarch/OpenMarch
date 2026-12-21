import { useEffect, useRef, useState, type ReactNode } from "react";
import {
    noteFieldLayersChanged,
    useFieldLayerRef,
} from "@/components/canvas/fieldLayers";
import clsx from "clsx";
import { useTranslate } from "@tolgee/react";
import { CaretLeftIcon, CaretRightIcon } from "@phosphor-icons/react";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import {
    shouldHintInspector,
    type InspectorLayout,
} from "@/utilities/inspectorLayout";
import { Tip } from "@/components/ui/Tip";
import { runAction } from "@/shortcuts/registry";
import { useActionHandler } from "@/shortcuts/useActionHandler";
import { useRecordModeLock } from "@/pathways/recordModeLock";

const NO_MARCHERS: never[] = [];

/** How long the tab glows after a selection while the Inspector is closed. */
const HINT_MS = 2500;

/**
 * Places the Inspector by `layout` (see utilities/inspectorLayout.ts), with
 * a tab on the right edge, at mid-height, that shows and hides it, within
 * reach of a thumb holding the tablet.
 *
 * - `"fixed"`: just the Inspector beside the field, as on the desktop.
 * - `"side"`: beside the field; the tab hangs on the field's right edge.
 * - `"drawer"`: over the field and the timeline from the right, with a
 *   shade behind it. Tapping the shade only closes it (it never reaches the
 *   field), as do the tab and Escape. Opening it never resizes the field.
 *
 * Render it inside a `relative` box covering the content area (for the
 * drawer), after the field. The shade and drawer are z-50, after the field
 * in the page, so they cover the field's floating controls (z-50 at most);
 * menus and dialogs portaled to the end of the page still open above.
 */
export default function InspectorDock({
    layout,
    onOpenChange,
    className,
    inert,
    children,
}: {
    layout: InspectorLayout;
    onOpenChange: (open: boolean) => void;
    /** Added to the panel and its tab (e.g. dimming). */
    className?: string;
    /** No presses or focus inside it (e.g. while tempo mode is open). */
    inert?: boolean;
    children: ReactNode;
}) {
    const { presentation, open } = layout;
    const drawer = presentation === "drawer";
    const hint = useSelectionHint(layout);
    const { t } = useTranslate();
    // #1500: the tab is a command too (the palette, and a key of the user's own), and runs it.
    // On while the tab can be pressed: the desktop layout has no tab, and says so
    const fixed = presentation === "fixed";
    // Record mode makes the Inspector inert, and the command says so
    const recordLock = useRecordModeLock();
    useActionHandler("toggleInspector", () => onOpenChange(!open), {
        enabled: !fixed && !inert && recordLock === undefined,
        disabledReason: fixed ? t("layout.inspectorAlwaysShown") : recordLock,
        label: fixed
            ? undefined
            : t(open ? "layout.hideInspector" : "layout.showInspector"),
    });

    useEffect(() => {
        if (!drawer || !open) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.key !== "Escape") return;
            event.stopPropagation();
            onOpenChange(false);
        };
        window.addEventListener("keydown", onKeyDown, true);
        return () => window.removeEventListener("keydown", onKeyDown, true);
    }, [drawer, open, onOpenChange]);

    return (
        <>
            {drawer && open && (
                <div
                    data-testid="inspector-scrim"
                    aria-hidden
                    onClick={() => onOpenChange(false)}
                    className="animate-fade-in absolute inset-0 z-50 touch-none bg-black/20"
                />
            )}
            <div
                id="inspector-dock"
                data-presentation={presentation}
                inert={inert}
                className={clsx(
                    // `contents` has no box, so opacity there would do nothing:
                    // in the fixed layout the panel takes the class instead.
                    presentation !== "fixed" && className,
                    presentation === "fixed" && "contents",
                    presentation === "side" &&
                        clsx("relative flex shrink-0", !open && "-ml-8"),
                    drawer &&
                        clsx(
                            // Full height but only its tab and panel take
                            // presses, so it never covers what's under it at
                            // the screen's edge (e.g. the timeline zoom)
                            "pointer-events-none absolute top-0 bottom-8 z-50 flex items-center *:pointer-events-auto",
                            open ? "right-8" : "right-0",
                        ),
                )}
            >
                {presentation !== "fixed" && (
                    <InspectorTab
                        open={open}
                        hint={hint}
                        onToggle={() =>
                            runAction("toggleInspector", undefined, "button")
                        }
                        className={clsx(
                            presentation === "side" &&
                                "absolute top-1/2 right-full z-30 -translate-y-1/2",
                        )}
                    />
                )}
                {/* Hidden rather than unmounted, so edits in it survive */}
                <div
                    id="inspector-panel"
                    className={clsx(
                        presentation === "fixed" && className,
                        !open && "hidden",
                        drawer &&
                            // bg-fg-1 is see-through; the drawer is over the field
                            "shadow-modal rounded-6 bg-bg-1 animate-scale-in h-full self-stretch",
                    )}
                >
                    {children}
                </div>
            </div>
        </>
    );
}

/**
 * Whether to draw attention to the tab: briefly, when marchers get selected
 * while the Inspector is closed, so people find where their details are.
 */
function useSelectionHint(layout: InspectorLayout): boolean {
    const selectedMarchers =
        useSelectedMarchers()?.selectedMarchers ?? NO_MARCHERS;
    const previous = useRef<number[]>([]);
    const [hint, setHint] = useState(false);
    useEffect(() => {
        const ids = selectedMarchers.map((marcher) => marcher.id);
        const show = shouldHintInspector(previous.current, ids, layout);
        previous.current = ids;
        if (!show) return;
        setHint(true);
        const timer = setTimeout(() => setHint(false), HINT_MS);
        return () => clearTimeout(timer);
        // Only a new selection starts a hint
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [selectedMarchers]);
    useEffect(() => {
        if (layout.open) setHint(false);
    }, [layout.open]);
    return hint;
}

function InspectorTab({
    open,
    hint,
    onToggle,
    className,
}: {
    open: boolean;
    hint: boolean;
    onToggle: () => void;
    className?: string;
}) {
    const { t } = useTranslate();
    const label = open
        ? t("layout.hideInspector", "Hide inspector")
        : t("layout.showInspector", "Show inspector");
    const Icon = open ? CaretRightIcon : CaretLeftIcon;
    const layerRef = useFieldLayerRef<HTMLButtonElement>();
    // Opening or closing moves it without changing its size: the field's layers are placed again
    useEffect(() => noteFieldLayersChanged(), [open]);
    return (
        // The button is the finger-sized hit area; the tab inside is what shows.
        <Tip label={label} action="toggleInspector" side="left">
            <button
                ref={layerRef}
                type="button"
                onClick={onToggle}
                aria-label={label}
                aria-expanded={open}
                aria-controls="inspector-panel"
                data-testid="inspector-tab"
                // #927: the shape editor bar and the pill keep off it where it hangs over the field
                data-field-layer="control"
                data-hint={hint || undefined}
                className={clsx(
                    "group touch:min-h-88 touch:w-44 touch:h-auto touch:py-8 flex h-64 w-20 shrink-0 items-center justify-end",
                    className,
                )}
            >
                <span
                    className={clsx(
                        "border-stroke bg-bg-1 bg-fg-1 text-text group-hover:text-accent group-focus-visible:outline-accent touch:h-auto touch:w-32 touch:flex-col touch:gap-6 touch:py-12 rounded-l-8 relative flex h-56 w-20 items-center justify-center border border-r-0 shadow-sm transition-colors",
                        hint &&
                            "border-accent text-accent ring-accent/40 animate-pulse ring-4",
                    )}
                >
                    <Icon size={16} weight="bold" />
                    {hint && (
                        <span className="bg-accent absolute top-6 left-4 size-6 rounded-full" />
                    )}
                </span>
            </button>
        </Tip>
    );
}
