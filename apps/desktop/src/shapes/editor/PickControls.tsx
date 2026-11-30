import clsx from "clsx";
import tolgee from "@/global/singletons/Tolgee";
import { stopPicking, usePickStore } from "../tool/pickByHand";
import type { ShapeEditTarget } from "./editTargets";
import { Divider, EDITOR_BAR, EditorButton } from "./EditorBarParts";
import { MovePreviewControl } from "./MovePreviewControl";
import { OrderMenu } from "./OrderMenu";

/**
 * While picking or swapping, its own bar in place of the floating editor's rows (owner): the Who
 * goes where option the rest follow, the move's preview, and Done. No words say what to click
 * (owner, 2026-11-30): the field shows what's waiting and what's needed next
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
            {/* What everyone not picked by hand follows, and how many are */}
            <OrderMenu target={target} />
            <MovePreviewControl />
            <Divider />
            <EditorButton
                onClick={stopPicking}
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
