import clsx from "clsx";
import { useEffect, useId, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import * as Tooltip from "@radix-ui/react-tooltip";
import { TooltipClassName } from "@openmarch/ui";
import { CaretDownIcon, InfoIcon, QuestionIcon } from "@phosphor-icons/react";
import tolgee from "@/global/singletons/Tolgee";
import { ORDER_CHOICES, type MenuChoice, type OrderChoice } from "../assign";
import type { OrderWhy, ShapeEditTarget } from "./editTargets";
import { arrowFocus, useEditorMenu, useMenuFocus } from "./menuFocus";
import { HandAnimation } from "./HandAnimation";
import { OrderAnimation } from "./OrderAnimation";
import { Tip, TIP_DATA } from "@/components/ui/Tip";
import Shortcut from "@/components/ui/Shortcut";
import type { ActionId } from "@/shortcuts/definitions";
import {
    layOutPicks,
    pairsMade,
    togglePicking,
    usePickStore,
} from "../tool/pickByHand";

/** A choice's name */
export function orderLabel(choice: OrderChoice): string {
    switch (choice) {
        case "fit":
            return tolgee.t("shapes.edit.order.fit", "Best fit");
        case "nearest":
            return tolgee.t("shapes.edit.order.nearest", "Least travel");
        case "keep":
            return tolgee.t("shapes.edit.order.keep", "Keep order");
        case "reverse":
            return tolgee.t("shapes.edit.order.reverse", "Reverse order");
        case "inside":
            return tolgee.t("shapes.edit.order.inside", "Inside out");
        case "zipper":
            return tolgee.t("shapes.edit.order.zipper", "Zipper");
        case "sections":
            return tolgee.t("shapes.edit.order.sections", "Within sections");
        case "hand":
            return tolgee.t("shapes.edit.order.hand", "By hand");
    }
}

/** What a choice does, in words, for the tip beside it (09-who-goes-where.md) */
function orderDescription(choice: OrderChoice): string {
    switch (choice) {
        case "fit":
            return tolgee.t(
                "shapes.edit.order.fitHint",
                "Turns the form to face the new shape, then takes the shortest walks. Skips answers where marchers would walk through each other.",
            );
        case "nearest":
            return tolgee.t(
                "shapes.edit.order.nearestHint",
                "Each marcher takes a spot that keeps everyone's walk short",
            );
        case "keep":
            return tolgee.t(
                "shapes.edit.order.keepHint",
                "The marchers' order runs along the shape, the first marcher on the first spot",
            );
        case "reverse":
            return tolgee.t(
                "shapes.edit.order.reverseHint",
                "The marchers' order runs back along the shape, the last marcher on the first spot",
            );
        case "inside":
            return tolgee.t(
                "shapes.edit.order.insideHint",
                "The middle of the line goes to the ends of the shape",
            );
        case "zipper":
            return tolgee.t(
                "shapes.edit.order.zipperHint",
                "Two lines merge into one, taking turns",
            );
        case "sections":
            return tolgee.t(
                "shapes.edit.order.sectionsHint",
                "Each section stays together, least travel inside it",
            );
        case "hand":
            return tolgee.t(
                "shapes.edit.order.handHint",
                "Manually defined: click or drag through marchers, then through their spots in the same order. Right-click a pair to take it back.",
            );
    }
}

/** Why a choice is greyed out, in words */
export function orderWhyText(why: OrderWhy): string {
    switch (why) {
        case "noOrder":
            return tolgee.t(
                "shapes.edit.order.why.noOrder",
                "These marchers have no order yet (drill numbers aren't one). Use Set order on them first, or pick by hand.",
            );
        case "twoLines":
            return tolgee.t(
                "shapes.edit.order.why.twoLines",
                "These marchers come from two lines. Use Zipper, or set one order on them first.",
            );
        case "notTwoLines":
            return tolgee.t(
                "shapes.edit.order.why.notTwoLines",
                "Needs marchers from two lines, each with an order.",
            );
        case "oneSection":
            return tolgee.t(
                "shapes.edit.order.why.oneSection",
                "Everyone here is in one section.",
            );
    }
}

/** One of the menu's rows */
export interface OrderOption {
    value: OrderChoice;
    label: string;
    hint: string;
    refusal: string | null;
}

/** The menu's rows: every choice the kind lists, with why it's greyed out when it is */
export function orderOptions(
    why: (choice: OrderChoice) => OrderWhy | null,
    choices: readonly MenuChoice[] = ORDER_CHOICES,
): OrderOption[] {
    return choices.map((value) => {
        const refused = why(value);
        return {
            value,
            label: orderLabel(value),
            hint: orderDescription(value),
            refusal: refused ? orderWhyText(refused) : null,
        };
    });
}

/** Whether `el` has the focus from the keys, not from a click or the menu opening */
function keyFocus(el: HTMLElement): boolean {
    try {
        return el.matches(":focus-visible");
    } catch {
        return true;
    }
}

/**
 * One answer in the menu. What it does waits in a tip beside it, a walking picture over the words,
 * shown while the row is under the pointer, has the keys or is pressed, the way the timeline menus show an unavailable entry's
 * reason; an (i) at the row's end says it's there. One that doesn't fit these marchers dims, does
 * nothing and has a **?** instead, and its tip also says why. Screen readers hear the tip as the
 * row's description. Escape closes the tip and the menu together.
 */
function OrderRow({
    option,
    current,
    onPick,
    onClose,
    action,
}: {
    option: OrderOption;
    current: boolean;
    onPick: () => void;
    /** Closes the menu: an open tip is the top layer and gets Escape first */
    onClose: () => void;
    /** The key that chooses it too, shown at the row's end */
    action?: ActionId;
}) {
    const tipId = useId();
    const [open, setOpen] = useState(false);
    // Leaving the row closes the tip a moment later, so the pointer can cross onto the tip and
    // stay there to read it (WCAG 1.4.13, hoverable)
    const closing = useRef<ReturnType<typeof setTimeout> | null>(null);
    const keepOpen = () => {
        if (closing.current) clearTimeout(closing.current);
        closing.current = null;
    };
    const closeSoon = () => {
        keepOpen();
        closing.current = setTimeout(() => setOpen(false), 150);
    };
    useEffect(() => keepOpen, []);
    const refused = option.refusal !== null;
    const testId = `shape-order-${option.value}`;
    const Icon = refused ? QuestionIcon : InfoIcon;
    return (
        <>
            <button
                type="button"
                role="menuitemradio"
                aria-checked={current}
                aria-disabled={refused ? true : undefined}
                aria-describedby={tipId}
                // A finger's long press shows the tip too (LongPressGuard, #928)
                {...{ [TIP_DATA.label]: option.refusal ?? option.hint }}
                onClick={() => (refused ? setOpen(true) : onPick())}
                onPointerEnter={() => {
                    keepOpen();
                    setOpen(true);
                }}
                onPointerLeave={closeSoon}
                // Focus from the keys only: opening the menu focuses the current answer
                onFocus={(e) => setOpen(keyFocus(e.currentTarget))}
                onBlur={() => setOpen(false)}
                data-testid={testId}
                className={clsx(
                    "rounded-4 flex min-h-24 items-center gap-8 px-4 py-2 text-left",
                    refused
                        ? "cursor-not-allowed"
                        : current
                          ? "bg-fg-2 text-accent"
                          : "hover:text-accent",
                )}
            >
                <span
                    className={clsx(
                        "flex items-center gap-8",
                        refused && "opacity-40",
                    )}
                >
                    <span data-label>{option.label}</span>
                </span>
                {action && (
                    <span className="ml-auto pl-16">
                        <Shortcut action={action} />
                    </span>
                )}
                <Tooltip.Provider delayDuration={0}>
                    {/* Only the row opens and closes it, so it doesn't close as the pointer
                        crosses the icon */}
                    <Tooltip.Root open={open} onOpenChange={() => {}}>
                        <Tooltip.Trigger asChild>
                            <span
                                aria-hidden="true"
                                data-testid={`${testId}-tip-icon`}
                                data-refused={refused || undefined}
                                className={clsx(
                                    "text-text/60",
                                    action ? "pl-8" : "ml-auto pl-16",
                                )}
                            >
                                <Icon size={14} />
                            </span>
                        </Tooltip.Trigger>
                        <Tooltip.Portal>
                            <Tooltip.Content
                                side="right"
                                sideOffset={8}
                                onEscapeKeyDown={onClose}
                                onPointerEnter={keepOpen}
                                onPointerLeave={closeSoon}
                                // The tip sits in the row's tree: a click on it isn't a pick
                                onClick={(e) => e.stopPropagation()}
                                data-testid={`${testId}-tip`}
                                className={`${TooltipClassName} text-body flex max-w-240 flex-col gap-4`}
                            >
                                {option.value === "hand" ? (
                                    <HandAnimation
                                        testId={`${testId}-animation`}
                                    />
                                ) : (
                                    <OrderAnimation
                                        choice={option.value}
                                        testId={`${testId}-animation`}
                                    />
                                )}
                                <span>{option.hint}</span>
                                {option.refusal && (
                                    <span className="italic">
                                        {option.refusal}
                                    </span>
                                )}
                            </Tooltip.Content>
                        </Tooltip.Portal>
                    </Tooltip.Root>
                </Tooltip.Provider>
            </button>
            <span id={tipId} data-testid={`${testId}-tip-text`} hidden>
                {option.refusal
                    ? `${option.hint}. ${option.refusal}`
                    : option.hint}
            </span>
        </>
    );
}

/**
 * Who goes where (#528; 09-who-goes-where.md): on a kind with an order along it (a Line), Best fit,
 * Least travel, Keep order, Reverse order, Inside out, Zipper or Within sections; on one without (a
 * box, a circle), Best fit or Least travel; then By hand, an option of its own (owner, 2026-12-01). A choice that
 * doesn't fit these marchers is greyed out and says why in its tip. Like the kind's own menus, its
 * button names the answer the shape has, and picking another lays the marchers out again as one
 * change. Every row is its name alone, alike (owner, 2026-11-30), and says what it does in its tip,
 * walking. Choosing By hand (or W) sets it, everyone held where they stand, and starts picking.
 * (Swap two, below the answers, was removed by the owner on 2026-12-01: picking a marcher for
 * another's spot trades them.) While picking by hand the menu is in the pick bar (owner,
 * 2026-12-06): an option chosen there lays everyone out by it again and picking goes on, the
 * shape still By hand, and the button says how many pairs were made. On an open shape a line under it all says what the current answer gives: its biggest step, how many walks cross and how many pairs pass within a step of each other.
 */
export function OrderMenu({
    target,
    refusal = null,
}: {
    target: Pick<ShapeEditTarget, "order" | "byHand">;
    /**
     * Why By hand can't be used here (a placed shape nobody walks into), or null
     */
    refusal?: string | null;
}) {
    const [open, setOpen] = useEditorMenu();
    const focus = useMenuFocus(
        (el) =>
            el.querySelector<HTMLElement>(
                '[role="menuitemradio"][aria-checked="true"]',
            ) ?? el.querySelector<HTMLElement>('[role^="menuitem"]'),
    );
    const picking = usePickStore((s) => s.session !== null);
    // While picking: how many pairs were made, said on the button
    const set = usePickStore((s) => pairsMade(s.session));
    const order = target.order;
    const label = tolgee.t("shapes.edit.order.label", "Who goes where");
    // Picking by hand, it's By hand, also before the first pair is made (picking begun by a press
    // on a marcher sets it with that pair, and undoing the pair takes it back)
    const byHand =
        picking || target.byHand !== undefined || order?.current === "hand";
    const current: OrderChoice = byHand
        ? "hand"
        : (order?.current ?? "nearest");
    // A kind with no order along it has Best fit, Least travel and By hand
    const options: OrderOption[] = [
        ...(order
            ? orderOptions(order.why, order.choices)
            : [
                  {
                      value: "nearest" as const,
                      label: orderLabel("nearest"),
                      hint: orderDescription("nearest"),
                      refusal: null,
                  },
              ]),
        {
            value: "hand",
            label: orderLabel("hand"),
            hint: orderDescription("hand"),
            refusal,
        },
    ];
    const pick = (value: OrderChoice) => {
        setOpen(false);
        if (value === "hand") {
            if (!picking) togglePicking();
            return;
        }
        // Picking by hand, an option starts over from it: laid out again, still By hand
        if (picking) {
            if (!order?.why(value)) layOutPicks(value);
            return;
        }
        if (value === current) return;
        if (order) {
            if (!order.why(value)) order.pick(value);
        } else target.byHand?.clear();
    };
    const readout = order?.readout;
    const shown =
        picking && set > 0
            ? tolgee.t("shapes.edit.order.handSet", "By hand · {count} set", {
                  count: set,
              })
            : orderLabel(current);
    return (
        <Popover.Root open={open} onOpenChange={setOpen}>
            <Tip label={label}>
                <Popover.Trigger asChild>
                    <button
                        type="button"
                        aria-label={`${label}: ${shown}`}
                        {...focus.trigger}
                        data-testid="shape-order"
                        data-value={order?.current}
                        className="rounded-4 hover:bg-text/10 flex min-h-24 items-center gap-4 px-4 py-2"
                    >
                        <span>{shown}</span>
                        <CaretDownIcon size={10} />
                    </button>
                </Popover.Trigger>
            </Tip>
            <Popover.Portal>
                <Popover.Content
                    side="bottom"
                    align="start"
                    sideOffset={6}
                    {...focus.content}
                    onPointerDown={(e) => e.stopPropagation()}
                    className="rounded-6 border-stroke bg-bg-1 bg-modal text-sub text-text shadow-modal z-50 border p-6"
                    data-testid="shape-order-content"
                >
                    <div
                        className="flex flex-col gap-1"
                        role="menu"
                        aria-label={label}
                        onKeyDown={(e) =>
                            arrowFocus(e, [
                                ...e.currentTarget.querySelectorAll<HTMLElement>(
                                    '[role^="menuitem"]',
                                ),
                            ])
                        }
                    >
                        {options.map((option) => (
                            <OrderRow
                                key={option.value}
                                option={option}
                                current={option.value === current}
                                onPick={() => pick(option.value)}
                                onClose={() => setOpen(false)}
                                action={
                                    option.value === "hand"
                                        ? "shapePickByHand"
                                        : undefined
                                }
                            />
                        ))}
                    </div>
                    {readout && (
                        <p
                            className="border-stroke text-text/60 mt-4 border-t px-4 pt-6"
                            data-testid="shape-order-readout"
                        >
                            {readout.biggest
                                ? tolgee.t(
                                      "shapes.edit.order.readout",
                                      "Biggest step {biggest} · {crossings, plural, =0 {no paths cross} one {# pair of paths crosses} other {# pairs of paths cross}}",
                                      {
                                          biggest: readout.biggest,
                                          crossings: readout.crossings,
                                      },
                                  )
                                : tolgee.t(
                                      "shapes.edit.order.readoutNoSteps",
                                      "{crossings, plural, =0 {No paths cross} one {# pair of paths crosses} other {# pairs of paths cross}}",
                                      { crossings: readout.crossings },
                                  )}
                            {/* A line of its own: a sentence, not a piece joined on */}
                            <span
                                className="block"
                                data-testid="shape-order-readout-collisions"
                            >
                                {tolgee.t(
                                    "shapes.edit.order.readoutCollisions",
                                    "{collisions, plural, =0 {Nobody passes within a step of anyone} one {# pair passes within a step of each other} other {# pairs pass within a step of each other}}",
                                    { collisions: readout.collisions },
                                )}
                            </span>
                        </p>
                    )}
                </Popover.Content>
            </Popover.Portal>
        </Popover.Root>
    );
}
