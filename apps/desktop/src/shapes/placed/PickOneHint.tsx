import { useLayoutEffect, useRef } from "react";
import { T, useTranslate } from "@tolgee/react";
import Shortcut from "@/components/ui/Shortcut";
import { useIsTouchMode } from "@/stores/InputModeStore";
import { EDITOR_BAR } from "../editor/EditorBarParts";

/** Between the editor and the hint, in CSS px: its `mt-4` or `mb-4` */
const GAP_PX = 4;

/**
 * Under a placed shape's floating editor while it's selected whole (#1442): how to get to one of
 * its marchers, a second click or $mod-click (a second tap on a tablet). A click selects the whole
 * shape, and people didn't find the way in. Not shown from inside the shape, or with one marcher
 * in it.
 *
 * `over` puts it over the editor rather than under it. `onHang` hears how far it hangs off the
 * editor, and 0 once it's gone, so the editor is placed with room for it.
 */
export function PickOneHint({
    over = false,
    onHang,
}: {
    over?: boolean;
    onHang?: (px: number) => void;
}) {
    const touch = useIsTouchMode();
    // The hook, as `<T>` does: the text follows a change of language while it shows
    const { t } = useTranslate();
    const ref = useRef<HTMLDivElement>(null);
    useLayoutEffect(() => {
        const el = ref.current;
        if (!el || !onHang) return;
        const measure = () => onHang(el.offsetHeight + GAP_PX);
        measure();
        // A longer translation can wrap onto a second line
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        return () => {
            observer.disconnect();
            onHang(0);
        };
    }, [onHang]);
    return (
        <div
            ref={ref}
            // At the editor's end, on the side away from the shape where there's room. Out of the
            // editor's box, so it doesn't grow and push the tablet's drag pill onto the field's own
            // controls (the split scissors), and taps go through it
            className={`${EDITOR_BAR} text-sub text-text-subtitle pointer-events-none! absolute right-0 px-8 ${over ? "bottom-full mb-4" : "top-full mt-4"}`}
            data-testid="placed-shape-pick-hint"
        >
            {touch ? (
                <span>
                    {t(
                        "shapes.placed.pickOneHintTouch",
                        "To pick one marcher, tap it again",
                    )}
                </span>
            ) : (
                <span>
                    <T
                        keyName="shapes.placed.pickOneHint"
                        defaultValue="To pick one marcher, click it again or <keys></keys>"
                        params={{
                            keys: () => <Shortcut binding="Mod + Click" />,
                        }}
                    />
                </span>
            )}
        </div>
    );
}
