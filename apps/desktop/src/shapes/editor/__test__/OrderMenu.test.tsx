import { afterEach, describe, expect, it, vi } from "vitest";
import {
    act,
    cleanup,
    fireEvent,
    render,
    screen,
} from "@testing-library/react";
import {
    ORDER_CHOICES,
    UNORDERED_CHOICES,
    type MenuChoice,
    type OrderChoice,
} from "../../assign";
import { OrderMenu } from "../OrderMenu";
import {
    pressPick,
    releasePick,
    setPlacedPickSubject,
    stopPicking,
    togglePicking,
    type PickSubject,
} from "../../tool/pickByHand";

/**
 * Who goes where on the floating editor (#528, 09-who-goes-where.md): one menu of Best fit, Least
 * travel, Keep order, Reverse order, Inside out, Zipper and Within sections, each named in words alike (no
 * number pictures since 2026-11-30, owner) and shown walking in its tip. A choice that doesn't fit
 * is greyed out and says why.
 */

afterEach(() => {
    cleanup();
    stopPicking();
    setPlacedPickSubject(null);
});

const renderMenu = (
    current: OrderChoice,
    keepOffered = true,
    readout?: { biggest: string | null; crossings: number; collisions: number },
    choices: readonly MenuChoice[] = ORDER_CHOICES,
) => {
    const pick = vi.fn();
    render(
        <OrderMenu
            target={{
                order: {
                    current,
                    choices,
                    why: (choice) =>
                        !keepOffered &&
                        (choice === "keep" || choice === "inside")
                            ? "noOrder"
                            : null,
                    pick,
                    ...(readout && { readout }),
                    key: current,
                },
            }}
        />,
    );
    return pick;
};
const openMenu = () => fireEvent.click(screen.getByTestId("shape-order"));

describe("who goes where's menu", () => {
    it("lists every answer, with no toggle beside it", () => {
        renderMenu("keep");
        openMenu();
        const items = screen.getAllByRole("menuitemradio");
        expect(items.map((item) => item.getAttribute("data-testid"))).toEqual([
            "shape-order-fit",
            "shape-order-nearest",
            "shape-order-keep",
            "shape-order-reverse",
            "shape-order-inside",
            "shape-order-zipper",
            "shape-order-sections",
            "shape-order-hand",
        ]);
        // Each row is named by its label
        expect(
            items.map(
                (item) => item.querySelector("[data-label]")?.textContent,
            ),
        ).toEqual([
            "Best fit",
            "Least travel",
            "Keep order",
            "Reverse order",
            "Inside out",
            "Zipper",
            "Within sections",
            "By hand",
        ]);
        expect(screen.queryByRole("button", { pressed: true })).toBeNull();
    });

    it("says what every answer does in a tip, not under its name", () => {
        renderMenu("keep");
        openMenu();
        expect(screen.queryByTestId("shape-order-inside-note")).toBeNull();
        expect(
            screen.getByTestId("shape-order-inside"),
        ).toHaveAccessibleDescription(
            "The middle of the line goes to the ends of the shape",
        );
        expect(
            screen.getByTestId("shape-order-nearest"),
        ).toHaveAccessibleDescription(
            "Each marcher takes a spot that keeps everyone's walk short",
        );
        expect(screen.queryByTestId("shape-order-zipper-tip")).toBeNull();
        fireEvent.pointerEnter(screen.getByTestId("shape-order-zipper"));
        expect(
            screen.getAllByTestId("shape-order-zipper-tip")[0],
        ).toHaveTextContent("Two lines merge into one, taking turns");
        expect(
            screen.getByTestId("shape-order-zipper-tip-icon"),
        ).not.toHaveAttribute("data-refused");
    });

    it("shows a walking picture above the words in every tip, refused ones too", () => {
        renderMenu("nearest", false);
        openMenu();
        fireEvent.pointerEnter(screen.getByTestId("shape-order-inside"));
        const picture = screen.getAllByTestId(
            "shape-order-inside-animation",
        )[0]!;
        expect(picture).toHaveAttribute("aria-hidden", "true");
        expect(picture.getAttribute("data-sequence")).toBe("3 2 1 4 7 6 5");
        expect(
            picture.querySelectorAll(
                '[data-testid="shape-order-inside-animation-marcher"]',
            ).length,
        ).toBe(7);
        // No drill numbers on the dots, so they can't pass for the show's own marchers; Inside
        // out's two ends are ringed instead
        expect(picture.querySelectorAll("text")).toHaveLength(0);
        expect(picture.querySelectorAll("[data-lead]")).toHaveLength(2);
        // Screen readers still hear just the words
        expect(
            screen.getByTestId("shape-order-inside"),
        ).toHaveAccessibleDescription(
            /^The middle of the line goes to the ends of the shape\. These marchers have no order yet/,
        );
    });

    it("greys out an answer that doesn't fit, says why, and won't pick it", () => {
        const pick = renderMenu("nearest", false);
        openMenu();
        const keep = screen.getByTestId("shape-order-keep");
        expect(keep).toHaveAttribute("aria-disabled", "true");
        // The reason waits behind a ? instead of showing under the name
        expect(screen.queryByTestId("shape-order-keep-note")).toBeNull();
        expect(screen.getByTestId("shape-order-keep-tip-icon")).toHaveAttribute(
            "data-refused",
            "true",
        );
        expect(keep).toHaveAccessibleDescription(
            /These marchers have no order yet/,
        );
        expect(screen.queryByTestId("shape-order-keep-tip")).toBeNull();
        fireEvent.click(keep);
        expect(pick).not.toHaveBeenCalled();
        // A press shows what it does and why it doesn't fit, beside the row
        expect(
            screen.getAllByTestId("shape-order-keep-tip")[0],
        ).toHaveTextContent(
            /The marchers' order runs along the shape.*These marchers have no order yet/,
        );
        // Reverse order fits any line, as before
        expect(screen.getByTestId("shape-order-reverse")).not.toHaveAttribute(
            "aria-disabled",
        );
    });

    it("lists Best fit and Least travel, then By hand, on a kind with no order along it", () => {
        const pick = renderMenu("fit", true, undefined, UNORDERED_CHOICES);
        expect(screen.getByTestId("shape-order")).toHaveAccessibleName(
            "Who goes where: Best fit",
        );
        openMenu();
        expect(
            screen
                .getAllByRole("menuitemradio")
                .map((item) => item.getAttribute("data-testid")),
        ).toEqual([
            "shape-order-fit",
            "shape-order-nearest",
            "shape-order-hand",
        ]);
        expect(screen.getByTestId("shape-order-fit")).toHaveAttribute(
            "aria-checked",
            "true",
        );
        fireEvent.click(screen.getByTestId("shape-order-nearest"));
        expect(pick).toHaveBeenCalledExactlyOnceWith("nearest");
    });

    it("says what Best fit does over its walking picture, a line turned a quarter turn in order", () => {
        const pick = renderMenu("nearest");
        openMenu();
        expect(
            screen.getByTestId("shape-order-fit"),
        ).toHaveAccessibleDescription(
            "Turns the form to face the new shape, then takes the shortest walks. Skips answers where marchers would walk through each other.",
        );
        fireEvent.pointerEnter(screen.getByTestId("shape-order-fit"));
        const picture = screen.getAllByTestId("shape-order-fit-animation")[0]!;
        expect(picture.getAttribute("data-sequence")).toBe("1 2 3 4 5 6 7");
        expect(picture.querySelectorAll("[data-lead]")).toHaveLength(1);
        fireEvent.click(screen.getByTestId("shape-order-fit"));
        expect(pick).toHaveBeenCalledExactlyOnceWith("fit");
    });

    it("says what the current answer gives: the biggest step, paths crossing and collisions", () => {
        renderMenu("keep", true, {
            biggest: "6 to 5",
            crossings: 2,
            collisions: 3,
        });
        openMenu();
        expect(screen.getByTestId("shape-order-readout")).toHaveTextContent(
            "Biggest step 6 to 5 · 2 pairs of paths cross",
        );
        expect(
            screen.getByTestId("shape-order-readout-collisions"),
        ).toHaveTextContent("3 pairs pass within a step of each other");
        cleanup();
        renderMenu("keep", true, {
            biggest: null,
            crossings: 0,
            collisions: 1,
        });
        openMenu();
        expect(screen.getByTestId("shape-order-readout")).toHaveTextContent(
            "No paths cross",
        );
        expect(
            screen.getByTestId("shape-order-readout-collisions"),
        ).toHaveTextContent("1 pair passes within a step of each other");
        cleanup();
        renderMenu("keep", true, {
            biggest: null,
            crossings: 0,
            collisions: 0,
        });
        openMenu();
        expect(
            screen.getByTestId("shape-order-readout-collisions"),
        ).toHaveTextContent("Nobody passes within a step of anyone");
        cleanup();
        renderMenu("keep");
        openMenu();
        expect(screen.queryByTestId("shape-order-readout")).toBeNull();
    });

    it("names Reverse order on a line saved reversed", () => {
        renderMenu("reverse");
        const button = screen.getByTestId("shape-order");
        expect(button).toHaveAttribute("data-value", "reverse");
        expect(button).toHaveAccessibleName("Who goes where: Reverse order");
        openMenu();
        expect(screen.getByTestId("shape-order-reverse")).toHaveAttribute(
            "aria-checked",
            "true",
        );
    });

    it("changes nothing when the answer it's on is picked", () => {
        for (const current of ["fit", "nearest", "keep", "reverse"] as const) {
            const pick = renderMenu(current);
            openMenu();
            fireEvent.click(screen.getByTestId(`shape-order-${current}`));
            expect(pick, current).not.toHaveBeenCalled();
            cleanup();
        }
    });

    it("picks another answer as one change", () => {
        const pick = renderMenu("keep");
        openMenu();
        fireEvent.click(screen.getByTestId("shape-order-reverse"));
        expect(pick).toHaveBeenCalledExactlyOnceWith("reverse");
        cleanup();
        const fromReverse = renderMenu("reverse");
        openMenu();
        fireEvent.click(screen.getByTestId("shape-order-nearest"));
        expect(fromReverse).toHaveBeenCalledExactlyOnceWith("nearest");
    });

    it("while picking by hand, says how many pairs are made and starts over from an option chosen", () => {
        const marchers = [
            { x: 0, y: 0 },
            { x: 100, y: 0 },
        ];
        const layOut = vi.fn(() => true);
        let assignment = [0, 1];
        const subject: PickSubject = {
            about: "placed",
            points: () => ({
                marchers,
                spots: [
                    { x: 0, y: 400 },
                    { x: 100, y: 400 },
                ],
            }),
            assignment: () => assignment,
            ids: () => [1, 2],
            // The pair trades the two: the count is of pairs that hold
            pair: ([[m, slot]]) => {
                assignment = m === 0 ? [slot!, 1 - slot!] : [1 - slot!, slot!];
                return true;
            },
            undo: () => {},
            redo: () => {},
            hand: () => false,
            layOut,
        };
        setPlacedPickSubject(() => subject);
        togglePicking();
        // The shape is By hand while picking
        const pick = renderMenu("hand");
        expect(screen.getByTestId("shape-order")).toHaveTextContent("By hand");
        // One pair: a marcher, then a spot
        act(() => {
            pressPick(marchers[0]!);
            releasePick();
            pressPick({ x: 100, y: 400 });
            releasePick();
        });
        expect(screen.getByTestId("shape-order")).toHaveTextContent(
            "By hand · 1 set",
        );
        openMenu();
        fireEvent.click(screen.getByTestId("shape-order-reverse"));
        // Laid out again through the session, which keeps the shape By hand: not the menu's own
        // pick, which would leave By hand
        expect(layOut).toHaveBeenCalledExactlyOnceWith("reverse");
        expect(pick).not.toHaveBeenCalled();
        expect(screen.getByTestId("shape-order")).toHaveTextContent("By hand");
        expect(screen.getByTestId("shape-order")).not.toHaveTextContent("set");
    });
});
