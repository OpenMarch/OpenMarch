import clsx from "clsx";
import tolgee from "@/global/singletons/Tolgee";
import { runAction } from "@/shortcuts/registry";
import { usePickStore } from "../tool/pickByHand";
import { Divider, EDITOR_BAR, EditorButton } from "./EditorBarParts";
import { MovePreviewControl } from "./MovePreviewControl";

/**
 * While picking by hand, its own bar in place of the floating editor's rows (owner): the move's
 * preview and Done. No Who goes where menu (owner, 2026-12-01: it's By hand while picking), and no
 * words say what to click (owner, 2026-11-30): the field shows what's waiting and what's needed next
 */
export function PickBar() {
    const session = usePickStore((s) => s.session);
    if (!session) return null;
    return (
        <div className={clsx(EDITOR_BAR, "gap-6")} data-testid="shape-pick-bar">
            <MovePreviewControl />
            <Divider />
            <EditorButton
                // Done is the Enter action while picking (it ends picking)
                onClick={() => runAction("applyShape")}
                testId="shape-pick-done"
                tip={{
                    label: tolgee.t("shapes.edit.pick.done", "Done"),
                    action: "applyShape",
                    oneLine: true,
                }}
            >
                {tolgee.t("shapes.edit.pick.done", "Done")}
            </EditorButton>
        </div>
    );
}
