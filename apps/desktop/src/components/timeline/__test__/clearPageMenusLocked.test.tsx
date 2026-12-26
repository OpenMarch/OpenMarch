import {
    act,
    cleanup,
    fireEvent,
    screen,
    waitFor,
} from "@testing-library/react";
import { afterEach, beforeAll, expect, vi } from "vitest";
import { describeDbTests } from "@/test/base";
import {
    harnessQueryClient,
    probed,
    setUpFeature,
} from "@/test/featureHarness";
import tolgee from "@/global/singletons/Tolgee";
import { setLocked } from "@/db-functions/lockedItems";
import type { DbConnection } from "@/db-functions/types";
import { clearPageOn } from "@/timeline/timelineClearPage";
import {
    stopTimelineResolver,
    timelineResolverSettled,
} from "@/timeline/timelineStore";
import ClearPageMenuItems from "@/components/toolbar/ClearPageMenuItems";
import TimelineModePanel from "../TimelineModePanel";

/**
 * The inspector's "Selected marchers ▾" menu and the page box menu with a locked marcher among the
 * selected: Clear Page leaves them, so they neither name a later page that would move back nor
 * keep the entry from being ticked (#1288).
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

/**
 * The third page and two marchers selected on it; the fourth is Not defined for the first one, so
 * clearing the third would move it back there. `lock` locks that first one.
 */
const setUp = async (
    db: DbConnection,
    ids: number[],
    children: React.ReactNode,
) => {
    const { page } = await setUpFeature(children, 2, ids);
    await act(async () => {
        await clearPageOn({
            page: probed().pages[3]!,
            pages: probed().pages,
            scope: "selected",
            marcherIds: [ids[0]!],
            followBack: false,
        });
        await timelineResolverSettled();
    });
    const lock = async () => {
        await setLocked({ db, marcherIds: [ids[0]!], locked: true });
        // As the app's lock command does; this write went around it
        await act(() => harnessQueryClient()!.invalidateQueries());
    };
    return { page, lock };
};

describeDbTests("Clear Page's menus with a locked marcher selected", (it) => {
    it("the inspector's menu names no page moving back for them", async ({
        db,
        marchersAndPages,
    }) => {
        const ids = marchersAndPages.expectedMarchers
            .slice(0, 2)
            .map((m) => m.id);
        const { lock } = await setUp(
            db,
            ids,
            <ClearPageMenuItems
                scope="selected"
                onRun={() => {}}
                className=""
            />,
        );
        const followBack = () =>
            screen.queryByTestId("clear-page-selected-follow-back");
        await waitFor(() => expect(followBack()).not.toBeNull());

        await lock();

        await waitFor(() => expect(followBack()).toBeNull());
    });

    it("the page box menu names no page for them, and ticks once the rest are cleared", async ({
        db,
        marchersAndPages,
    }) => {
        const ids = marchersAndPages.expectedMarchers
            .slice(0, 2)
            .map((m) => m.id);
        const { page, lock } = await setUp(db, ids, <TimelineModePanel />);
        await lock();
        const open = async () => {
            fireEvent.contextMenu(
                await screen.findByRole("button", {
                    name: `Page ${page.name}`,
                }),
            );
            return screen.getByTestId("timeline-range-menu-clear-page");
        };

        const clear = await open();
        expect(clear.getAttribute("aria-checked")).not.toBe("true");
        expect(
            screen.queryByTestId("timeline-range-menu-clear-page-follow-back"),
        ).toBeNull();
        fireEvent.keyDown(clear, { key: "Escape" });

        await act(async () => {
            await clearPageOn({
                page,
                pages: probed().pages,
                scope: "selected",
                marcherIds: [ids[1]!],
                followBack: false,
            });
            await timelineResolverSettled();
        });

        await waitFor(async () =>
            expect((await open()).getAttribute("aria-checked")).toBe("true"),
        );
    });
});
