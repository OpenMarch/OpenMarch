import { act, cleanup, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, vi } from "vitest";
import { describeDbTests } from "@/test/base";
import {
    harnessQueryClient,
    probed,
    setUpFeature,
} from "@/test/featureHarness";
import tolgee from "@/global/singletons/Tolgee";
import { setLocked } from "@/db-functions/lockedItems";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import { EditorActionHandlers } from "@/shortcuts/ActionHandlers";
import { isActionChecked, isActionEnabled } from "@/shortcuts/registry";
import { runActionWhenReady } from "@/test/runActionWhenReady";

/**
 * Clear this page leaves locked marchers, so whether it has anything to clear for the selection
 * doesn't count them; a selection that's all locked keeps it on, to say why (#1288).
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

const CLEAR = "setSelectedMarchersToPreviousPage";

describeDbTests("Clear this page with a locked marcher selected", (it) => {
    it("is done once the unlocked are cleared, and on when all are locked", async ({
        db,
        marchersAndPages,
    }) => {
        const [locked, other] = marchersAndPages.expectedMarchers
            .slice(0, 2)
            .map((m) => m.id);
        await setUpFeature(<EditorActionHandlers />, 3, [locked!, other!]);
        const lock = async (id: number) => {
            await setLocked({ db, marcherIds: [id], locked: true });
            // As the app's lock command does; this write went around it
            await act(() => harnessQueryClient()!.invalidateQueries());
        };
        await lock(locked!);

        await runActionWhenReady(CLEAR);

        await waitFor(() => expect(isActionChecked(CLEAR)).toBe(true));
        expect(isActionEnabled(CLEAR)).toBe(false);

        await lock(other!);
        act(() => {
            probed().setSelectedMarchers(
                probed().marchers!.filter((m) => m.id === other),
            );
        });
        await waitFor(() => expect(isActionEnabled(CLEAR)).toBe(true));
        expect(isActionChecked(CLEAR)).toBe(false);
    });
});
