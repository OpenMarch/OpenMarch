import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, describe, expect, vi } from "vitest";
import { describeDbTests } from "@/test/base";
import {
    harnessQueryClient,
    positionOn,
    setUpFeature,
} from "@/test/featureHarness";
import tolgee from "@/global/singletons/Tolgee";
import { moveMarchersOnPage } from "@/db-functions/timelineMoves";
import { setLocked } from "@/db-functions/lockedItems";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import { ArrangeButtons } from "../MarcherEditor";

/**
 * The inspector's Distribute with a locked marcher among the selected. Align, distribute and flip
 * leave a locked one out (`useAlignmentActionHandlers`), so the others are spaced evenly.
 */

const app = vi.hoisted(() => ({ client: (): unknown => null }));
vi.mock("@/global/queryClient", () => ({
    get queryClient() {
        return app.client();
    },
}));
app.client = harnessQueryClient;

beforeAll(async () => {
    await tolgee.run();
});

afterEach(() => {
    cleanup();
    stopTimelineResolver();
});

/** The selected marchers' start along the line; the second, 10 px from the first, is locked */
const start = [500, 510, 540, 800];

describeDbTests("the inspector's Distribute", (it) => {
    describe.each([
        { axis: "x", button: "distributeHorizontally" },
        { axis: "y", button: "distributeVertically" },
    ])("$button", ({ axis, button: key }) => {
        it.for([
            { name: "evenly", steps: "", expected: [500, 510, 650, 800] },
            // The test field has 11.25 px a step, so 10 steps are 112.5 px
            {
                name: "by steps",
                steps: "10",
                expected: [500, 510, 612.5, 725],
            },
        ])(
            "spaces the unlocked marchers $name when one selected is locked",
            async ({ steps, expected }, { db, marchersAndPages }) => {
                const ids = marchersAndPages.expectedMarchers
                    .slice(0, 4)
                    .map((m) => m.id);
                const { page, result } = await setUpFeature(
                    <ArrangeButtons rotate={null} />,
                    3,
                    ids,
                );
                await moveMarchersOnPage({
                    db,
                    page,
                    moves: ids.map((marcherId, i) => ({
                        marcherId,
                        x: axis === "x" ? start[i]! : 300,
                        y: axis === "y" ? start[i]! : 300,
                    })),
                });
                await setLocked({ db, marcherIds: [ids[1]!], locked: true });
                // The app's lock command reads the marchers again; this write went around it
                await act(() => harnessQueryClient()!.invalidateQueries());

                const button = await result.findByRole("button", {
                    name: tolgee.t(`actions.alignment.${key}`),
                });
                await waitFor(() => expect(button).toBeEnabled());
                if (steps) {
                    const inputs = result.getAllByRole("spinbutton");
                    fireEvent.change(inputs[axis === "x" ? 0 : 1]!, {
                        target: { value: steps },
                    });
                }
                const along = () =>
                    Promise.all(
                        ids.map(
                            async (id) =>
                                (await positionOn(db, page, id))[
                                    axis === "x" ? 0 : 1
                                ]!,
                        ),
                    );
                fireEvent.click(button);
                await waitFor(async () =>
                    expect((await along())[2]).not.toBe(540),
                );

                const after = await along();
                expected.forEach((value, i) =>
                    expect(after[i]).toBeCloseTo(value, 3),
                );
            },
        );
    });
});
