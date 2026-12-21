import { act, cleanup, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, vi } from "vitest";
import { describeDbTests } from "@/test/base";
import {
    harnessQueryClient,
    positionsOn,
    setUpFeature,
} from "@/test/featureHarness";
import tolgee from "@/global/singletons/Tolgee";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import { EditorActionHandlers } from "@/shortcuts/ActionHandlers";
import { NUDGE_ACTION_IDS, type ActionId } from "@/shortcuts/definitions";
import {
    actionDisabledReason,
    isActionEnabled,
    runAction,
} from "@/shortcuts/registry";
import { setIsPlaying } from "@/stores/IsPlayingStore";
import {
    clearPicture,
    useCopiedPictureStore,
} from "@/shapes/clipboard/pictureStore";
import { PICTURE_VERSION } from "@/shapes/clipboard/picture";

/**
 * Edits are refused while the show plays (#1550, owner decision): the arrow nudges, fine and
 * coarse alike, and the pastes, as holds, cues, paths and splits already are. Each says "Pause
 * to …" where it's greyed out, and a key for it does nothing.
 */

// Mutations invalidate through the app's query client; use the harness's (as in
// snapToggleNudge.test.tsx)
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
    act(() => {
        setIsPlaying(false);
    });
    clearPicture();
    cleanup();
    stopTimelineResolver();
    vi.restoreAllMocks();
});

const PAGE = 3;
const PASTES = [
    "pasteFormation",
    "pasteFormationInPlace",
    "pasteMirrored",
] as const satisfies readonly ActionId[];

describeDbTests("edits while the show plays", (it) => {
    it("every nudge is off while playing, says to pause, and moves nobody; pausing turns them back on", async ({
        db,
        marchersAndPages,
    }) => {
        const ids = marchersAndPages.expectedMarchers
            .slice(0, 2)
            .map((m) => m.id);
        const { page } = await setUpFeature(
            <EditorActionHandlers />,
            PAGE,
            ids,
        );
        await waitFor(() =>
            expect(isActionEnabled("moveSelectedMarchersRight")).toBe(true),
        );
        const before = await positionsOn(db, page, ids);

        act(() => {
            setIsPlaying(true);
        });
        for (const id of NUDGE_ACTION_IDS) {
            expect(isActionEnabled(id), id).toBe(false);
            expect(actionDisabledReason(id), id).toBe(
                "Pause to nudge marchers",
            );
            expect(runAction(id), id).toBe(false);
        }
        expect(await positionsOn(db, page, ids)).toEqual(before);

        act(() => {
            setIsPlaying(false);
        });
        for (const id of NUDGE_ACTION_IDS)
            expect(isActionEnabled(id), id).toBe(true);
    });

    it("every paste is off while playing and says to pause; pausing turns them back on", async ({
        // The show's database is set up through this fixture
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        db,
        marchersAndPages,
    }) => {
        act(() => {
            useCopiedPictureStore.setState({
                picture: {
                    version: PICTURE_VERSION,
                    stepPx: 12,
                    dots: [
                        { x: 100, y: 100 },
                        { x: 112, y: 100 },
                    ],
                },
                pasteAs: "shape",
            });
        });
        const ids = marchersAndPages.expectedMarchers
            .slice(0, 2)
            .map((m) => m.id);
        await setUpFeature(<EditorActionHandlers />, PAGE, ids);
        await waitFor(() =>
            expect(isActionEnabled("pasteFormation")).toBe(true),
        );

        act(() => {
            setIsPlaying(true);
        });
        for (const id of PASTES) {
            expect(isActionEnabled(id), id).toBe(false);
            expect(actionDisabledReason(id), id).toBe("Pause to paste");
            expect(runAction(id), id).toBe(false);
        }

        act(() => {
            setIsPlaying(false);
        });
        for (const id of PASTES) expect(isActionEnabled(id), id).toBe(true);
    });
});
