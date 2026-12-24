import { T, useTranslate } from "@tolgee/react";
import Shortcut from "@/components/ui/Shortcut";
import { useIsTouchMode } from "@/stores/InputModeStore";
import { EDITOR_BAR } from "../editor/EditorBarParts";

/**
 * Under a placed shape's floating editor while it's selected whole (#1442): how to get to one of
 * its marchers, a second click or $mod-click (a second tap on a tablet). A click selects the whole
 * shape, and people didn't find the way in. Not shown from inside the shape, or with one marcher
 * in it.
 */
export function PickOneHint() {
    const touch = useIsTouchMode();
    // The hook, as `<T>` does: the text follows a change of language while it shows
    const { t } = useTranslate();
    return (
        <div
            // At the editor's end, on the side away from the shape. Out of the editor's box, so it
            // doesn't grow and push the tablet's drag pill onto the field's own controls (the split
            // scissors), and taps go through it
            className={`${EDITOR_BAR} text-sub text-text-subtitle pointer-events-none! absolute top-full right-0 mt-4 px-8 [[data-placement=above]_&]:top-auto [[data-placement=above]_&]:bottom-full [[data-placement=above]_&]:mt-0 [[data-placement=above]_&]:mb-4`}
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
