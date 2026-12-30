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
import { actionDisabledReason, isActionEnabled } from "@/shortcuts/registry";
import { useFieldViewStore } from "@/field/three/fieldView";
import { defaultSettings, useUiSettingsStore } from "@/stores/UiSettingsStore";
import { runActionWhenReady } from "@/test/runActionWhenReady";

/**
 * Lock X and Lock Y stop the arrow keys as they stop a drag (fork #1663): an arrow along a locked
 * axis is greyed out, saying which lock is on, and the other axis's arrows still move.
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

const initialView = useFieldViewStore.getState();

afterEach(() => {
    cleanup();
    stopTimelineResolver();
    act(() => {
        useUiSettingsStore.setState({ uiSettings: { ...defaultSettings } });
        useFieldViewStore.setState(initialView, true);
    });
    vi.restoreAllMocks();
});

const PAGE = 3;

const lock = (axis: "lockX" | "lockY") =>
    act(() => {
        useUiSettingsStore.setState({
            uiSettings: { ...defaultSettings, [axis]: true },
        });
    });

describeDbTests("the arrow nudge with Lock X / Lock Y", (it) => {
    it("Lock X greys out Left and Right, saying why; Up still moves", async ({
        db,
        marchersAndPages,
    }) => {
        const id = marchersAndPages.expectedMarchers[0]!.id;
        const { page } = await setUpFeature(<EditorActionHandlers />, PAGE, [
            id,
        ]);
        await waitFor(() =>
            expect(isActionEnabled("moveSelectedMarchersRight")).toBe(true),
        );
        lock("lockX");
        for (const action of [
            "moveSelectedMarchersRight",
            "moveSelectedMarchersLeftCoarse",
            "moveSelectedMarchersRightFine",
        ] as const) {
            await waitFor(() => expect(isActionEnabled(action)).toBe(false));
            expect(actionDisabledReason(action)).toBe(
                tolgee.t("actions.movement.lockedX"),
            );
        }
        const [before] = await positionsOn(db, page, [id]);
        await runActionWhenReady("moveSelectedMarchersUp");
        await waitFor(async () => {
            const [after] = await positionsOn(db, page, [id]);
            expect(after![1]).not.toBe(before![1]);
            expect(after![0]).toBe(before![0]);
        });
    });

    it("Lock Y greys out Up and Down", async ({
        db: _db,
        marchersAndPages,
    }) => {
        const id = marchersAndPages.expectedMarchers[0]!.id;
        await setUpFeature(<EditorActionHandlers />, PAGE, [id]);
        await waitFor(() =>
            expect(isActionEnabled("moveSelectedMarchersUp")).toBe(true),
        );
        lock("lockY");
        await waitFor(() =>
            expect(isActionEnabled("moveSelectedMarchersDown")).toBe(false),
        );
        expect(actionDisabledReason("moveSelectedMarchersUp")).toBe(
            tolgee.t("actions.movement.lockedY"),
        );
        expect(isActionEnabled("moveSelectedMarchersLeft")).toBe(true);
    });

    it("on a field turned a quarter, Lock X greys out Up and Down instead", async ({
        db: _db,
        marchersAndPages,
    }) => {
        const id = marchersAndPages.expectedMarchers[0]!.id;
        await setUpFeature(<EditorActionHandlers />, PAGE, [id]);
        act(() => {
            useFieldViewStore.setState({
                turn: 1,
                angle: undefined,
                field: { width: 1000, height: 500 },
            });
        });
        await waitFor(() =>
            expect(isActionEnabled("moveSelectedMarchersUp")).toBe(true),
        );
        lock("lockX");
        await waitFor(() =>
            expect(isActionEnabled("moveSelectedMarchersUp")).toBe(false),
        );
        expect(actionDisabledReason("moveSelectedMarchersDown")).toBe(
            tolgee.t("actions.movement.lockedX"),
        );
        expect(isActionEnabled("moveSelectedMarchersRight")).toBe(true);
    });
});
