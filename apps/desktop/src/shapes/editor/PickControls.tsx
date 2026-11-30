import { cloneElement, type ReactElement } from "react";
import clsx from "clsx";
import { SegmentedTextSwitch } from "@openmarch/ui";
import tolgee from "@/global/singletons/Tolgee";
import { Tip } from "@/components/ui/Tip";
import { useIsTouchMode } from "@/stores/InputModeStore";
import {
    stopPicking,
    switchPickSide,
    usePickStore,
    type PickSide,
} from "../tool/pickByHand";
import type { ShapeEditTarget } from "./editTargets";
import { Divider, EDITOR_BAR, EditorButton } from "./EditorBarParts";
import { keepFocus } from "./keepFocus";
import { MovePreviewControl } from "./MovePreviewControl";
import { OrderMenu } from "./OrderMenu";

/**
 * While picking or swapping, its own bar in place of the floating editor's rows (owner): the Who
 * goes where option the rest follow, which shape is in front (the source, where the marchers
 * start, or the destination, the new shape's spots), what's paired and waiting, and Done
 */
export function PickBar({
    target,
}: {
    target: Pick<ShapeEditTarget, "order">;
}) {
    const session = usePickStore((s) => s.session);
    const touch = useIsTouchMode();
    if (!session) return null;
    const waitingMarchers = session.marchers.length;
    const waitingSpots = session.spots.length;
    return (
        <div className={clsx(EDITOR_BAR, "gap-6")} data-testid="shape-pick-bar">
            {/* What everyone not picked by hand follows, and how many are */}
            <OrderMenu target={target} />
            <MovePreviewControl />
            <Divider />
            {session.kind === "pick" ? (
                <>
                    <PickSideSwitch front={session.front} />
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
                                : session.front === "marchers"
                                  ? tolgee.t(
                                        "shapes.edit.pick.startMarcher",
                                        "Click a marcher, then the spot it goes to",
                                    )
                                  : tolgee.t(
                                        "shapes.edit.pick.startSpot",
                                        "Click a spot, then the marcher who goes there",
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
 * Which shape clicks pick from, as the open paste's mode switch: Source (the marchers where they
 * start) or Destination (the new shape's spots), its key (Tab) in each segment's tooltip. A press
 * doesn't take the focus, so Enter still ends picking.
 */
function PickSideSwitch({ front }: { front: PickSide }) {
    const option = (value: PickSide, label: string, hint: string) => ({
        value,
        label,
        testId: `shape-pick-${value}`,
        wrap: (item: ReactElement) => (
            <Tip label={label} action="shapePickSwitchSide" hint={hint}>
                {cloneElement(item, {
                    onPointerDown: keepFocus,
                } as Partial<unknown>)}
            </Tip>
        ),
    });
    return (
        <SegmentedTextSwitch
            ariaLabel={tolgee.t("shapes.edit.pick.from", "Pick from")}
            testId="shape-pick-side"
            selected={front}
            setSelected={(value) => switchPickSide(value as PickSide)}
            className="shrink-0"
            options={[
                option(
                    "marchers",
                    tolgee.t("shapes.edit.pick.source", "Source"),
                    tolgee.t(
                        "shapes.edit.pick.sourceTip",
                        "Clicks pick marchers where they start the move",
                    ),
                ),
                option(
                    "spots",
                    tolgee.t("shapes.edit.pick.destination", "Destination"),
                    tolgee.t(
                        "shapes.edit.pick.destinationTip",
                        "Clicks pick spots in the new shape",
                    ),
                ),
            ]}
        />
    );
}
