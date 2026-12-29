import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { SelectionPivot } from "../FieldOverlay";

describe("SelectionPivot", () => {
    afterEach(cleanup);

    it.each([true, false])(
        "stands out with $mod held over it, so a drag pulls it out (out of the center: %s)",
        (own) => {
            const drawn = (hover: "center" | "armed") => {
                render(
                    <svg>
                        <SelectionPivot
                            pivot={{
                                at: { x: 10, y: 10 },
                                own,
                                key: own ? "w" : "c",
                                hover,
                            }}
                        />
                    </svg>,
                );
                const mark = screen.getByTestId("fieldSelectionPivot");
                const { armed } = mark.dataset;
                const circles = mark.querySelectorAll("circle").length;
                cleanup();
                return { armed, circles };
            };
            const resting = drawn("center");
            expect(resting.armed).toBe("false");
            // One more circle: the halo
            expect(drawn("armed")).toEqual({
                armed: "true",
                circles: resting.circles + 1,
            });
        },
    );
});
