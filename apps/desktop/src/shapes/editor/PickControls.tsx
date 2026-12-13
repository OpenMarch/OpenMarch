import clsx from "clsx";
import { ArrowUUpLeftIcon } from "@phosphor-icons/react";
import tolgee from "@/global/singletons/Tolgee";
import { runAction } from "@/shortcuts/registry";
import { canUndoPick, usePickStore } from "../tool/pickByHand";
import {
    Divider,
    EDITOR_BAR,
    EditorButton,
    IconButton,
} from "./EditorBarParts";
import type { ShapeEditTarget } from "./editTargets";
import { MovePreviewControl } from "./MovePreviewControl";
import { OrderMenu } from "./OrderMenu";

/**
 * While picking by hand, its own bar in place of the floating editor's rows (owner): the Who goes
 * where menu, which starts over from an option (2026-12-06), the move's preview, Undo and Done. No
 * words say what to click (owner, 2026-11-30): the field shows what's waiting and what's needed next
 */
export function PickBar({
    target,
}: {
    target: Pick<ShapeEditTarget, "order" | "byHand">;
}) {
    const session = usePickStore((s) => s.session);
    if (!session) return null;
    return (
        <div className={clsx(EDITOR_BAR, "gap-6")} data-testid="shape-pick-bar">
            <OrderMenu target={target} />
            <Divider />
            <MovePreviewControl />
            <Divider />
            <PickUndoButton />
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

/** Undo, as Backspace: the last pick waiting, else the session's last change. Greyed with none */
function PickUndoButton() {
    const none = usePickStore((s) => !canUndoPick(s.session));
    return (
        <IconButton
            label={tolgee.t("shapes.edit.pick.undo", "Undo")}
            action="shapeRemoveLastPoint"
            onClick={() => runAction("shapeRemoveLastPoint")}
            disabled={none}
            testId="shape-pick-undo"
        >
            <ArrowUUpLeftIcon size={16} />
        </IconButton>
    );
}
