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
    positionsOn,
    setUpFeature,
} from "@/test/featureHarness";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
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
    ClipboardCard,
    useClipboardView,
} from "@/shapes/clipboard/ClipboardCard";
import {
    clearPicture,
    useCopiedPictureStore,
} from "@/shapes/clipboard/pictureStore";
import {
    PICTURE_VERSION,
    pictureOf,
    pictureSummary,
} from "@/shapes/clipboard/picture";
import { lineTool } from "@/shapes/line/lineTool";
import { placementOf } from "@/shapes/tool/shapePlacement";
import {
    openTool,
    pointerMove,
    press,
    release,
} from "@/shapes/tool/toolMachine";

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

/** The clipboard's card, opened */
function OpenCard() {
    const view = useClipboardView();
    return view && <ClipboardCard view={view} onFold={() => {}} />;
}

/** A copied placed line of two marchers: what Paste as can switch */
function copiedLine() {
    // The show's own field: a shape from another step size pastes as positions
    const stepPx =
        FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES
            .pixelsPerStep;
    const ctx = { stepPx, snapPoint: (p: { x: number; y: number }) => p };
    const env = {
        stepPx,
        snap: false,
        constrain: false,
        gridSnap: (p: { x: number; y: number }) => p,
        hitRadius: 3,
    };
    let tool = openTool(
        lineTool,
        [0, 1].map((i) => ({
            id: i + 1,
            at: { x: i * stepPx, y: 0 },
            drillRank: i,
        })),
    );
    tool = press(tool, { x: 100, y: 100 }, env);
    tool = pointerMove(tool, { x: 148, y: 100 }, env);
    const { recipe, members } = placementOf(release(tool, ctx), ctx)!;
    const { spots: _spots, ...params } = recipe.params as { spots: number };
    const picture = pictureOf({
        positions: members,
        shape: {
            recipe: { ...recipe, id: 1, timelineId: 1, members: [] },
            params,
        },
        stepPx,
    })!;
    expect(pictureSummary(picture, stepPx).type).toBe("shape");
    return picture;
}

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

    it("Paste as is off while playing and leaves the stored choice alone; pausing turns it back on", async ({
        // The show's database is set up through this fixture
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        db,
        marchersAndPages,
    }) => {
        const ids = marchersAndPages.expectedMarchers
            .slice(0, 2)
            .map((m) => m.id);
        await setUpFeature(
            <>
                <EditorActionHandlers />
                <OpenCard />
            </>,
            PAGE,
            ids,
        );
        act(() => {
            useCopiedPictureStore.setState({
                picture: copiedLine(),
                pasteAs: "shape",
            });
        });
        await waitFor(() =>
            expect(isActionEnabled("pasteAsPositions")).toBe(true),
        );

        const positions = await screen.findByTestId(
            "clipboard-paste-as-positions",
        );
        const reason = screen.getByTestId("clipboard-switch-reason");
        expect(positions).not.toHaveAttribute("aria-disabled");
        expect(reason).toBeEmptyDOMElement();
        positions.focus();

        act(() => {
            setIsPlaying(true);
        });
        // The card's switch is greyed, and says why
        expect(positions).toHaveAttribute("aria-disabled", "true");
        expect(positions).toHaveFocus();
        expect(reason).toHaveTextContent("Pause to paste");
        fireEvent.click(positions);
        expect(isActionEnabled("pasteAsPositions")).toBe(false);
        expect(actionDisabledReason("pasteAsPositions")).toBe("Pause to paste");
        expect(runAction("pasteAsPositions")).toBe(false);
        expect(useCopiedPictureStore.getState().pasteAs).toBe("shape");

        act(() => {
            setIsPlaying(false);
        });
        expect(isActionEnabled("pasteAsPositions")).toBe(true);
        expect(positions).not.toHaveAttribute("aria-disabled");
        expect(reason).toBeEmptyDOMElement();
    });
});
