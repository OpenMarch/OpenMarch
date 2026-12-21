import { T } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import Shortcut from "@/components/ui/Shortcut";
import { useIsTouchMode } from "@/stores/InputModeStore";
import { EDITOR_BAR } from "../editor/EditorBarParts";

/**
 * Under a placed shape's floating editor while it's selected whole (#1442): how to get to one of
 * its marchers, a second click or $mod-click (a second tap on a tablet). A click selects the whole
 * shape, and people didn't find the way in. Inside the shape the editor goes, and this with it.
 */
export function PickOneHint() {
    const touch = useIsTouchMode();
    return (
        <div
            // At the editor's end, where a paste's notice sits under an open shape
            className={`${EDITOR_BAR} text-sub text-text-subtitle self-end px-8`}
            data-testid="placed-shape-pick-hint"
        >
            {touch ? (
                <span>
                    {tolgee.t(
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
