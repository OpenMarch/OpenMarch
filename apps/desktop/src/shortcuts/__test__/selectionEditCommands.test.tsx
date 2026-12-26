import {
    act,
    cleanup,
    fireEvent,
    screen,
    waitFor,
} from "@testing-library/react";
import { afterEach, beforeAll, expect, vi } from "vitest";
import type { FieldProperties } from "@openmarch/core";
import { describeDbTests, type DbConnection } from "@/test/base";
import { createItems } from "@/db-functions/items";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import {
    harnessQueryClient,
    positionsOn,
    setUpFeature,
} from "@/test/featureHarness";
import tolgee from "@/global/singletons/Tolgee";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import { EditorActionHandlers } from "@/shortcuts/ActionHandlers";
import { ArrangeSection } from "@/components/inspector/ArrangeSection";
import { fieldPropertiesQueryOptions } from "@/hooks/queries/useFieldProperties";
import { setActiveFieldEditor } from "@/field/editor/activeFieldEditor";
import type { FieldEditor } from "@/field/editor/fieldEditor";
import { useRecordPathStore } from "@/pathways/recordPathStore";
import { defaultSettings, useUiSettingsStore } from "@/stores/UiSettingsStore";
import { useCommandBarStore } from "@/shortcuts/palette/commandBar";
import {
    actionDisabledReason,
    isActionEnabled,
    runAction,
} from "@/shortcuts/registry";
import type { ActionArgs, ActionId } from "@/shortcuts/definitions";

/**
 * #1500, part 2: the selection edits that take a number are commands. The Arrange section's
 * Distribute buttons with steps typed beside them and its rotation box, and the Alignment tab's
 * Coordinate Rounding step sizes. Given no number (the palette, a key), each asks in the command
 * bar.
 */

// The collapsible measures itself; jsdom has no ResizeObserver
globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
} as unknown as typeof ResizeObserver;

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
    setActiveFieldEditor(null);
    useTimelineSelectionStore.setState({ cursorBeat: null });
    act(() => {
        useCommandBarStore.setState({ palette: null, docked: null });
        useUiSettingsStore.setState({ uiSettings: { ...defaultSettings } });
    });
    vi.restoreAllMocks();
});

const PAGE = 3;

const setUp = (ids: readonly number[]) =>
    setUpFeature(
        <>
            <EditorActionHandlers />
            <ArrangeSection />
        </>,
        PAGE,
        ids,
    );

const run = (id: ActionId, args?: ActionArgs) => {
    let ran = false;
    act(() => {
        ran = runAction(id, args);
    });
    return ran;
};

const pixelsPerStep = () =>
    harnessQueryClient()!.getQueryData<FieldProperties>(
        fieldPropertiesQueryOptions().queryKey,
    )!.pixelsPerStep;

/** The gaps between neighbors along an axis, in steps */
const gaps = (positions: readonly [number, number][], axis: 0 | 1) => {
    const along = positions.map((p) => p[axis]).sort((a, b) => a - b);
    return along.slice(1).map((v, i) => (v - along[i]!) / pixelsPerStep());
};

/** Holds a preview frame at count 6, off the playhead */
const holdFrame = () =>
    act(() => {
        useTimelineSelectionStore.setState({ playback: null, cursorBeat: 6 });
    });
const heldFrame = () => useTimelineSelectionStore.getState().cursorBeat;

/** A locked riser: it stays where it is, so the formation tools leave it out */
const createLockedRiser = async (db: DbConnection) => {
    const [item] = await createItems({
        db,
        newItems: [
            {
                kind: "prop",
                name: "Riser",
                surfaceType: "platform",
                home: [40, 40],
                beatId: 1,
                locked: true,
                geometry: {
                    outlineType: "rectangle",
                    width: 2.4,
                    depth: 1.2,
                    height: 0.4,
                },
            },
        ],
    });
    return item!.marcher_id;
};

/** The docked command bar's question and its typed default */
const asked = () => {
    const { docked } = useCommandBarStore.getState();
    return docked?.run.preview([]).map((step) => [step.label, step.initial]);
};

describeDbTests("distribute at an interval as a command", (it) => {
    it("spaces the selected marchers that many steps apart, from the first one", async ({
        db,
        marchersAndPages,
    }) => {
        const ids = marchersAndPages.expectedMarchers
            .slice(2, 6)
            .map((m) => m.id);
        const { page } = await setUp(ids);
        await waitFor(() =>
            expect(isActionEnabled("distributeHorizontallyAtInterval")).toBe(
                true,
            ),
        );
        const before = await positionsOn(db, page, ids);
        const left = Math.min(...before.map(([x]) => x));

        expect(run("distributeHorizontallyAtInterval", { steps: 2 })).toBe(
            true,
        );
        await waitFor(async () => {
            const after = await positionsOn(db, page, ids);
            for (const gap of gaps(after, 0)) expect(gap).toBeCloseTo(2, 6);
            expect(Math.min(...after.map(([x]) => x))).toBeCloseTo(left, 6);
            // The other axis is left alone
            expect(after.map(([, y]) => y).sort()).toEqual(
                before.map(([, y]) => y).sort(),
            );
        });

        const top = Math.min(...before.map(([, y]) => y));
        expect(run("distributeVerticallyAtInterval", { steps: 1.5 })).toBe(
            true,
        );
        await waitFor(async () => {
            const after = await positionsOn(db, page, ids);
            for (const gap of gaps(after, 1)) expect(gap).toBeCloseTo(1.5, 6);
            expect(Math.min(...after.map(([, y]) => y))).toBeCloseTo(top, 6);
        });
    });

    it("does what a Distribute button does with steps typed beside it", async ({
        db,
        marchersAndPages,
    }) => {
        const ids = marchersAndPages.expectedMarchers
            .slice(2, 6)
            .map((m) => m.id);
        const { page } = await setUp(ids);
        const button = await screen.findByRole("button", {
            name: "Distribute horizontally",
        });
        await waitFor(() =>
            expect((button as HTMLButtonElement).disabled).toBe(false),
        );
        fireEvent.change(screen.getAllByPlaceholderText("Steps")[0]!, {
            target: { value: "3" },
        });
        fireEvent.click(button);
        await waitFor(async () => {
            const after = await positionsOn(db, page, ids);
            for (const gap of gaps(after, 0)) expect(gap).toBeCloseTo(3, 6);
        });
        expect(run("distributeHorizontallyAtInterval", { steps: 3 })).toBe(
            true,
        );
        await waitFor(async () => {
            const after = await positionsOn(db, page, ids);
            for (const gap of gaps(after, 0)) expect(gap).toBeCloseTo(3, 6);
        });
    });

    it("a Distribute button leaves a held preview frame where it is, with steps typed or not; the command puts it back on the playhead", async ({
        db: _db,
        marchersAndPages,
    }) => {
        const ids = marchersAndPages.expectedMarchers
            .slice(2, 6)
            .map((m) => m.id);
        await setUp(ids);
        const button = await screen.findByRole("button", {
            name: "Distribute horizontally",
        });
        await waitFor(() =>
            expect((button as HTMLButtonElement).disabled).toBe(false),
        );
        // The plain button, as before
        holdFrame();
        fireEvent.click(button);
        expect(heldFrame()).toBe(6);
        // With steps typed: the same
        fireEvent.change(screen.getAllByPlaceholderText("Steps")[0]!, {
            target: { value: "3" },
        });
        fireEvent.click(button);
        expect(heldFrame()).toBe(6);
        fireEvent.click(
            screen.getByRole("button", { name: "Distribute vertically" }),
        );
        expect(heldFrame()).toBe(6);

        // The commands are edits from a key or the palette: back on the playhead
        for (const id of [
            "distributeHorizontallyAtInterval",
            "distributeVerticallyAtInterval",
        ] as const) {
            holdFrame();
            expect(run(id, { steps: 2 }), id).toBe(true);
            expect(heldFrame(), id).toBeNull();
        }
    });

    it("with two selected and one of them locked, says it needs two unlocked", async ({
        db,
        marchersAndPages,
    }) => {
        const locked = await createLockedRiser(db);
        await setUp([marchersAndPages.expectedMarchers[2]!.id, locked]);
        for (const id of [
            "distributeHorizontallyAtInterval",
            "distributeVerticallyAtInterval",
            "rotateSelectionByAngle",
        ] as const) {
            expect(isActionEnabled(id), id).toBe(false);
            expect(actionDisabledReason(id), id).toBe(
                "Select 2 or more unlocked marchers",
            );
        }
    });

    it("with only locked items selected, says so in the formation tools' words", async ({
        db,
        marchersAndPages: _marchersAndPages,
    }) => {
        const locked = await createLockedRiser(db);
        await setUp([locked]);
        for (const id of [
            "distributeHorizontallyAtInterval",
            "rotateSelectionByAngle",
        ] as const) {
            expect(isActionEnabled(id), id).toBe(false);
            expect(actionDisabledReason(id), id).toBe(
                "Everything selected is locked: locked marchers and props aren't lined up or spaced",
            );
        }
    });

    it("asks for the steps in the command bar when it has none", async ({
        db,
        marchersAndPages,
    }) => {
        const ids = marchersAndPages.expectedMarchers
            .slice(2, 6)
            .map((m) => m.id);
        const { page } = await setUp(ids);
        await waitFor(() =>
            expect(isActionEnabled("distributeHorizontallyAtInterval")).toBe(
                true,
            ),
        );
        const before = await positionsOn(db, page, ids);
        expect(run("distributeHorizontallyAtInterval")).toBe(true);
        expect(asked()).toEqual([["Steps between marchers", "2"]]);
        // Nothing moves until it's answered
        expect(await positionsOn(db, page, ids)).toEqual(before);

        act(() => {
            useCommandBarStore.getState().docked!.run.finish(["4"]);
        });
        await waitFor(async () => {
            const after = await positionsOn(db, page, ids);
            for (const gap of gaps(after, 0)) expect(gap).toBeCloseTo(4, 6);
        });
    });

    it("is off with fewer than two marchers selected, and says why", async ({
        db: _db,
        marchersAndPages,
    }) => {
        await setUp([marchersAndPages.expectedMarchers[2]!.id]);
        for (const id of [
            "distributeHorizontallyAtInterval",
            "distributeVerticallyAtInterval",
            "rotateSelectionByAngle",
        ] as const) {
            expect(isActionEnabled(id), id).toBe(false);
            expect(actionDisabledReason(id), id).toBe(
                "Select 2 or more marchers",
            );
            expect(run(id, { steps: 2, degrees: 90 }), id).toBe(false);
        }
        // No section, so no button either
        expect(screen.queryByTestId("arrange-section")).toBeNull();
    });

    it("is off in Record mode, which makes the Inspector inert, and says why", async ({
        db: _db,
        marchersAndPages,
    }) => {
        const ids = marchersAndPages.expectedMarchers
            .slice(2, 6)
            .map((m) => m.id);
        await setUp(ids);
        await waitFor(() =>
            expect(isActionEnabled("distributeHorizontallyAtInterval")).toBe(
                true,
            ),
        );
        act(() => {
            useRecordPathStore.setState({ phase: "armed" });
        });
        try {
            for (const id of [
                "distributeHorizontallyAtInterval",
                "rotateSelectionByAngle",
                "setRoundingStepX",
            ] as const) {
                expect(isActionEnabled(id), id).toBe(false);
                expect(actionDisabledReason(id), id).toBe(
                    "Not in Record mode — select Done to go back",
                );
            }
        } finally {
            act(() => {
                useRecordPathStore.setState({ phase: "idle" });
            });
        }
    });
});

describeDbTests("rotate by angle as a command", (it) => {
    /** A field editor that records what the rotation box's two calls would do */
    const stubEditor = (locked = false) => {
        const calls: (string | number)[] = [];
        const known: Record<string, unknown> = {
            subscribe: () => () => {},
            selectionLocked: () => locked,
            rotationVersion: () => 0,
            rotateSelection: (degrees: number) => calls.push(degrees),
            endRotation: () => calls.push("end"),
        };
        // The section's pivot controls read the editor too: they get nothing
        const editor = new Proxy(known, {
            get: (target, key: string) => target[key] ?? (() => null),
        });
        return { calls, editor: editor as unknown as FieldEditor };
    };

    it("turns the selection that many degrees and saves it, as the rotation box does", async ({
        db: _db,
        marchersAndPages,
    }) => {
        const { calls, editor } = stubEditor();
        setActiveFieldEditor(editor);
        const ids = marchersAndPages.expectedMarchers
            .slice(2, 6)
            .map((m) => m.id);
        await setUp(ids);
        await waitFor(() =>
            expect(isActionEnabled("rotateSelectionByAngle")).toBe(true),
        );
        expect(run("rotateSelectionByAngle", { degrees: -45 })).toBe(true);
        expect(calls).toEqual([-45, "end"]);

        // With no angle, the command bar asks first
        calls.length = 0;
        expect(run("rotateSelectionByAngle")).toBe(true);
        expect(asked()).toEqual([["Degrees clockwise", "90"]]);
        expect(calls).toEqual([]);
        act(() => {
            useCommandBarStore.getState().docked!.run.finish(["30"]);
        });
        expect(calls).toEqual([30, "end"]);
    });

    it("is off while a shape keeps the selection from turning, and says why", async ({
        db: _db,
        marchersAndPages,
    }) => {
        const { calls, editor } = stubEditor(true);
        setActiveFieldEditor(editor);
        const ids = marchersAndPages.expectedMarchers
            .slice(2, 6)
            .map((m) => m.id);
        await setUp(ids);
        await waitFor(() =>
            expect(isActionEnabled("distributeHorizontallyAtInterval")).toBe(
                true,
            ),
        );
        expect(isActionEnabled("rotateSelectionByAngle")).toBe(false);
        expect(actionDisabledReason("rotateSelectionByAngle")).toBe(
            "The selection can't turn while a shape is being edited",
        );
        expect(run("rotateSelectionByAngle", { degrees: 90 })).toBe(false);
        expect(calls).toEqual([]);
    });
});

describeDbTests("the coordinate rounding step as a command", (it) => {
    const rounding = () =>
        useUiSettingsStore.getState().uiSettings.coordinateRounding;

    it("sets an axis's step size, as the popover's step buttons do", async ({
        db: _db,
        marchersAndPages,
    }) => {
        await setUp([marchersAndPages.expectedMarchers[2]!.id]);
        expect(run("setRoundingStepX", { steps: 0.25 })).toBe(true);
        expect(rounding()?.nearestXSteps).toBe(0.25);
        expect(rounding()?.nearestYSteps).toBe(0);

        expect(run("setRoundingStepY", { steps: 2 })).toBe(true);
        expect(rounding()?.nearestYSteps).toBe(2);
        expect(rounding()?.nearestXSteps).toBe(0.25);

        // 0 is None
        expect(run("setRoundingStepX", { steps: 0 })).toBe(true);
        expect(rounding()?.nearestXSteps).toBe(0);
    });

    it("is a setting, so a held preview frame stays where it is", async ({
        db: _db,
        marchersAndPages,
    }) => {
        await setUp([marchersAndPages.expectedMarchers[2]!.id]);
        for (const id of ["setRoundingStepX", "setRoundingStepY"] as const) {
            holdFrame();
            expect(run(id, { steps: 0.5 }), id).toBe(true);
            // Asking for the step size leaves it alone too
            expect(run(id), id).toBe(true);
            expect(heldFrame(), id).toBe(6);
        }
        expect(rounding()?.nearestXSteps).toBe(0.5);
        expect(rounding()?.nearestYSteps).toBe(0.5);
    });

    it("a step size turns rounding onto the field's lines off for that axis", async ({
        db: _db,
        marchersAndPages,
    }) => {
        await setUp([marchersAndPages.expectedMarchers[2]!.id]);
        act(() => {
            useUiSettingsStore.setState({
                uiSettings: {
                    ...defaultSettings,
                    coordinateRounding: {
                        nearestXSteps: 0,
                        nearestYSteps: 0,
                        toLinesX: true,
                        toLinesY: true,
                    },
                },
            });
        });
        expect(run("setRoundingStepX", { steps: 1 })).toBe(true);
        expect(rounding()?.nearestXSteps).toBe(1);
        expect(rounding()?.toLinesX).toBeUndefined();
        expect(rounding()?.toLinesY).toBe(true);
    });

    it("asks for the step size in the command bar when it has none", async ({
        db: _db,
        marchersAndPages,
    }) => {
        await setUp([marchersAndPages.expectedMarchers[2]!.id]);
        expect(run("setRoundingStepY")).toBe(true);
        expect(asked()).toEqual([["Y step size, in steps (0 for none)", "1"]]);
        expect(rounding()?.nearestYSteps).toBe(0);
        act(() => {
            useCommandBarStore.getState().docked!.run.finish(["½"]);
        });
        expect(rounding()?.nearestYSteps).toBe(0.5);
    });
});
