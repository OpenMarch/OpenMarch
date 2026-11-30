import clsx from "clsx";
import tolgee from "@/global/singletons/Tolgee";
import { useFieldLayerRef } from "@/components/canvas/fieldLayers";
import { useIsTouchMode } from "@/stores/InputModeStore";
import { stopPicking, usePickStore } from "../tool/pickByHand";
import type { ShapeEditTarget } from "./editTargets";
import { Divider, EDITOR_BAR, EditorButton } from "./EditorBarParts";
import { MovePreviewControl } from "./MovePreviewControl";
import { OrderMenu } from "./OrderMenu";

/**
 * While picking or swapping, its own bar in place of the floating editor's rows (owner): the Who
 * goes where option the rest follow, the move's preview, and Done. What to click next is in
 * `PickHint`, at the top of the field
 */
export function PickBar({
    target,
}: {
    target: Pick<ShapeEditTarget, "order">;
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

/**
 * While picking or swapping, what to click next, in the field's task card at the top (as drawing a
 * shape says how to draw it), not in the bar (owner, 2026-11-30: text changing in the toolbar felt
 * out of place)
 */
export function PickHint() {
    const session = usePickStore((s) => s.session);
    const touch = useIsTouchMode();
    const layerRef = useFieldLayerRef<HTMLDivElement>();
    if (!session) return null;
    const waitingMarchers = session.marchers.length;
    const waitingSpots = session.spots.length;
    return (
        <div
            ref={layerRef}
            data-field-layer="task"
            className="rounded-6 border-stroke bg-bg-1 bg-modal text-body text-text shadow-modal touch:z-30 pointer-events-none absolute top-[calc(var(--field-top-inset,0px)+12px)] left-1/2 z-10 -translate-x-1/2 border px-12 py-6"
            data-testid="shape-pick-hint"
        >
            {session.kind === "pick" ? (
                <>
                    <span aria-live="polite" data-testid="shape-pick-status">
                        {/* A press on one already paired isn't picked again: how to take it back */}
                        {session.refused
                            ? touch
                                ? tolgee.t(
                                      "shapes.edit.pick.pairedTouch",
                                      "Already paired: press and hold it to take the pair back",
                                  )
                                : tolgee.t(
                                      "shapes.edit.pick.paired",
                                      "Already paired: right-click it to take the pair back",
                                  )
                            : waitingMarchers > 0
                              ? tolgee.t(
                                    "shapes.edit.pick.nextSpot",
                                    "{count, plural, one {Now click the spot it goes to} other {# marchers wait: click their spots in the same order}}",
                                    { count: waitingMarchers },
                                )
                              : waitingSpots > 0
                                ? tolgee.t(
                                      "shapes.edit.pick.nextMarcher",
                                      "{count, plural, one {Now click the marcher who goes there} other {# spots wait: click their marchers in the same order}}",
                                      { count: waitingSpots },
                                  )
                                : tolgee.t(
                                      "shapes.edit.pick.start",
                                      "Click a marcher and the spot it goes to, in either order",
                                  )}
                    </span>
                </>
            ) : (
                <span aria-live="polite" data-testid="shape-pick-status">
                    {session.first === null
                        ? tolgee.t("shapes.edit.swap.first", "Click a marcher")
                        : tolgee.t(
                              "shapes.edit.swap.second",
                              "Click the marcher to trade with",
                          )}
                </span>
            )}
        </div>
    );
}
