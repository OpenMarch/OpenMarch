import { act, cleanup, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, vi } from "vitest";
import { describeDbTests } from "@/test/base";
import {
    harnessQueryClient,
    probed,
    setUpFeature,
} from "@/test/featureHarness";
import tolgee from "@/global/singletons/Tolgee";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import { updateMarchers } from "@/db-functions";
import { marcherKeys } from "@/hooks/queries/useMarchers";
import MarcherEditor from "../MarcherEditor";

/**
 * The marcher section after the selected marcher is edited (the Marchers panel's Edit form, an
 * agent, or undo of either), with the selection left as it is.
 */

const app = vi.hoisted(() => ({ client: (): unknown => null }));
vi.mock("@/global/queryClient", () => ({
    get queryClient() {
        return app.client();
    },
}));
app.client = harnessQueryClient;
// Rotation needs the field canvas, which this test doesn't mount
vi.mock("../marcher/MarcherRotationInput", () => ({ default: () => null }));

beforeAll(async () => {
    await tolgee.run();
});

afterEach(() => {
    cleanup();
    stopTimelineResolver();
});

describeDbTests("the marcher section after its marcher is edited", (it) => {
    it("shows the marcher's new name, section and drill number", async ({
        db,
        marchersAndPages,
    }) => {
        const id = marchersAndPages.expectedMarchers[0]!.id;
        const { qc, result } = await setUpFeature(<MarcherEditor />, 3, [id]);
        await waitFor(() =>
            expect(result.queryByTestId("inspector-marcher-x")).not.toBeNull(),
        );

        await act(async () => {
            await updateMarchers({
                db,
                modifiedMarchers: [
                    {
                        id,
                        name: "Renamed",
                        section: "Tuba",
                        drill_prefix: "ZZ",
                        drill_order: 77,
                    },
                ],
            });
            await qc.invalidateQueries({ queryKey: marcherKeys.all() });
        });
        // The app has read the edit
        await waitFor(() =>
            expect(
                probed().marchers!.find((m) => m.id === id)!.drill_number,
            ).toBe("ZZ77"),
        );

        expect(probed().selectedMarchers.map((m) => m.id)).toEqual([id]);
        await waitFor(() =>
            expect(result.container.textContent).toContain("ZZ77"),
        );
        expect(result.container.textContent).toContain("Renamed");
        expect(result.container.textContent).toContain("Tuba");
    });
});
