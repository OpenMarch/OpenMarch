import { cleanup } from "@testing-library/react";
import { afterEach, beforeAll, expect, vi } from "vitest";
import { describeDbTests } from "@/test/base";
import {
    harnessQueryClient,
    probed,
    setUpFeature,
} from "@/test/featureHarness";
import tolgee from "@/global/singletons/Tolgee";
import { setSelectedMarchers } from "@/stores/SelectedMarchersStore";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import { ArrangeSection } from "../ArrangeSection";
import MarcherEditor from "../MarcherEditor";

/**
 * The inspector's sections change in the same render as the selection. The browser picks what a
 * press lands on before any handler runs, so a section that came in a later render would move the
 * buttons between a press and its release, and the click would reach none of them.
 */

const app = vi.hoisted(() => ({ client: (): unknown => null }));
vi.mock("@/global/queryClient", () => ({
    get queryClient() {
        return app.client();
    },
}));
app.client = harnessQueryClient;

type ActGlobal = { IS_REACT_ACT_ENVIRONMENT?: boolean };
const actGlobal = globalThis as ActGlobal;
const actBefore = actGlobal.IS_REACT_ACT_ENVIRONMENT;

beforeAll(async () => {
    await tolgee.run();
});

afterEach(() => {
    actGlobal.IS_REACT_ACT_ENVIRONMENT = actBefore;
    cleanup();
    stopTimelineResolver();
});

/** What React draws at once: `act` would also draw what it had put off */
const urgent = async () => {
    for (let i = 0; i < 5; i++) await Promise.resolve();
};

describeDbTests("the inspector as the selection changes", (it) => {
    it("adds and removes its sections with the selection, not after it", async ({
        db: _,
        marchersAndPages,
    }) => {
        const ids = marchersAndPages.expectedMarchers.map((m) => m.id);
        const { result } = await setUpFeature(
            <>
                <ArrangeSection />
                <MarcherEditor />
            </>,
            1,
            [ids[0]!],
        );
        const pick = (...picked: number[]) =>
            setSelectedMarchers(
                probed().marchers!.filter((m) => picked.includes(m.id)),
            );
        const arrange = () => result.queryByTestId("arrange-section");
        const one = () => result.queryByTestId("inspector-marcher-x");
        expect(arrange()).toBeNull();
        expect(one()).not.toBeNull();
        actGlobal.IS_REACT_ACT_ENVIRONMENT = false;

        pick(ids[0]!, ids[1]!);
        await urgent();
        expect(arrange()).not.toBeNull();
        expect(one()).toBeNull();

        pick(ids[1]!);
        await urgent();
        expect(arrange()).toBeNull();

        pick(...ids);
        await urgent();
        expect(arrange()).not.toBeNull();

        pick();
        await urgent();
        expect(arrange()).toBeNull();
        expect(one()).toBeNull();
    });
});
