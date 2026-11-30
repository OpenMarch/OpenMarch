import { cloneElement, type ReactElement } from "react";
import clsx from "clsx";
import { SegmentedTextSwitch } from "@openmarch/ui";
import {
    ArrowsLeftRightIcon,
    HandPointingIcon,
    XIcon,
} from "@phosphor-icons/react";
import tolgee from "@/global/singletons/Tolgee";
import { Tip } from "@/components/ui/Tip";
import { currentShapeField, shapeContextFor } from "../field/shapeFieldContext";
import {
    setPairLabels,
    stopPicking,
    switchPickSide,
    togglePicking,
    usePickStore,
    type PairLabels,
    type PickSide,
} from "../tool/pickByHand";
import { updateTool, useShapeToolStore } from "../tool/shapeToolStore";
import { clearPins } from "../tool/toolMachine";
import type { ShapeEditTarget } from "./editTargets";
import { Divider, EDITOR_BAR, EditorButton } from "./EditorBarParts";
import { keepFocus } from "./keepFocus";
import { MovePreviewControl } from "./MovePreviewControl";
import { OrderMenu } from "./OrderMenu";

const BUTTON =
    "rounded-4 hover:bg-text/10 flex min-h-24 items-center gap-4 px-4 py-2";
const ON = "bg-fg-2 text-accent";

/**
 * Who goes where by hand (09-who-goes-where.md), in the floating editor: Pick by hand and Swap
 * two, and on the open shape Clear hand picks while there are any. While picking, `PickBar` says
 * which shape picks come from. On a placed shape where nobody walks into it, greyed with the
 * reason (`refusal`) in their tooltips.
 */
export function PickControls({ refusal = null }: { refusal?: string | null }) {
    const session = usePickStore((s) => s.session);
    const pins = useShapeToolStore((s) => s.tool?.pins?.length ?? 0);
    const picking = session?.kind === "pick";
    const swapping = session?.kind === "swap";
    const refused = refusal !== null;
    return (
        <span className="flex items-center gap-4" data-testid="shape-pick">
            <Tip
                label={tolgee.t("shapes.edit.pick.button", "Pick by hand")}
                action="shapePickByHand"
                hint={
                    refusal ??
                    tolgee.t(
                        "shapes.edit.pick.tip",
                        "Click or drag through marchers and spots. The 1st marcher you pick takes the 1st spot you pick.",
                    )
                }
            >
                <button
                    type="button"
                    aria-pressed={picking}
                    aria-disabled={refused || undefined}
                    onClick={() => !refused && togglePicking("pick")}
                    className={clsx(
                        BUTTON,
                        picking && ON,
                        refused && "opacity-40",
                    )}
                    data-testid="shape-pick-by-hand"
                >
                    <HandPointingIcon size={14} />
                    <span>
                        {tolgee.t("shapes.edit.pick.button", "Pick by hand")}
                    </span>
                </button>
            </Tip>
            <Tip
                label={tolgee.t("shapes.edit.swap.button", "Swap two")}
                action="shapeSwapTwo"
                hint={
                    refusal ??
                    tolgee.t(
                        "shapes.edit.swap.tip",
                        "Click two marchers to trade their spots.",
                    )
                }
            >
                <button
                    type="button"
                    aria-pressed={swapping}
                    aria-disabled={refused || undefined}
                    onClick={() => !refused && togglePicking("swap")}
                    className={clsx(
                        BUTTON,
                        swapping && ON,
                        refused && "opacity-40",
                    )}
                    data-testid="shape-swap-two"
                >
                    <ArrowsLeftRightIcon size={14} />
                    <span>
                        {tolgee.t("shapes.edit.swap.button", "Swap two")}
                    </span>
                </button>
            </Tip>
            {pins > 0 && !session && (
                <Tip
                    label={tolgee.t(
                        "shapes.edit.pick.clear",
                        "Clear hand picks",
                    )}
                    hint={tolgee.t(
                        "shapes.edit.pick.clearTip",
                        "Everyone goes back to the spot Who goes where gives them.",
                    )}
                >
                    <button
                        type="button"
                        aria-label={tolgee.t(
                            "shapes.edit.pick.clear",
                            "Clear hand picks",
                        )}
                        onClick={() => {
                            const field = currentShapeField();
                            if (field)
                                updateTool((t) =>
                                    clearPins(t, shapeContextFor(field)),
                                );
                        }}
                        className={BUTTON}
                        data-testid="shape-pick-clear"
                    >
                        <XIcon size={12} />
                    </button>
                </Tip>
            )}
        </span>
    );
}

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
    if (!session) return null;
    const waitingMarchers = session.marchers.length;
    const waitingSpots = session.spots.length;
    return (
        <div className={clsx(EDITOR_BAR, "gap-6")} data-testid="shape-pick-bar">
            {/* What everyone not picked by hand follows, and how many are */}
            {target.order && (
                <>
                    <OrderMenu target={target} />
                    <MovePreviewControl />
                    <Divider />
                </>
            )}
            {session.kind === "pick" ? (
                <>
                    <PickSideSwitch front={session.front} />
                    <PairLabelSwitch />
                    <span aria-live="polite" data-testid="shape-pick-status">
                        {waitingMarchers > 0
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

/**
 * What each pair made is labeled with (owner, 2026-11-30): Order, its pick number at both ends,
 * or Drill number, who goes there at its spot. One at a time, so the field doesn't fill with text.
 */
function PairLabelSwitch() {
    const labels = usePickStore((s) => s.labels);
    const option = (value: PairLabels, label: string, hint: string) => ({
        value,
        label,
        testId: `shape-pick-labels-${value}`,
        wrap: (item: ReactElement) => (
            <Tip label={label} hint={hint}>
                {cloneElement(item, {
                    onPointerDown: keepFocus,
                } as Partial<unknown>)}
            </Tip>
        ),
    });
    return (
        <SegmentedTextSwitch
            ariaLabel={tolgee.t("shapes.edit.pick.labels", "Label pairs by")}
            testId="shape-pick-labels"
            selected={labels}
            setSelected={(value) => setPairLabels(value as PairLabels)}
            className="shrink-0"
            options={[
                option(
                    "order",
                    tolgee.t("shapes.edit.pick.labelOrder", "Order"),
                    tolgee.t(
                        "shapes.edit.pick.labelOrderTip",
                        "Number each pair at both ends in the order you picked",
                    ),
                ),
                option(
                    "drill",
                    tolgee.t("shapes.edit.pick.labelDrill", "Drill number"),
                    tolgee.t(
                        "shapes.edit.pick.labelDrillTip",
                        "Show who goes to each spot you picked",
                    ),
                ),
            ]}
        />
    );
}
