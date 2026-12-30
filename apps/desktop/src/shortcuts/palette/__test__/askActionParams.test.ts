import { afterEach, beforeAll, describe, expect, it } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import { ACTIONS, ACTION_IDS, type ActionId } from "../../definitions";
import { askActionParams } from "../actionSource";
import { useCommandBarStore } from "../commandBar";

beforeAll(async () => {
    await tolgee.run();
});
afterEach(() => useCommandBarStore.setState({ docked: null }));

/** The heading of the bar an action's menu entry or key opens to ask its params */
const askedUnder = (id: ActionId) => {
    expect(askActionParams(id)).toBe(true);
    return useCommandBarStore.getState().docked?.run.path;
};

describe("asking an action's params from a menu or a key", () => {
    // Found in the app: a numbered toss chosen in the field menu opened the bar headed "invalid",
    // with an error in the console, as the label's {item} was never filled in
    it("heads the bar with the action's name, its item filled in", () => {
        expect(askedUnder("positionRifleToss")).toEqual([
            "Position: Rifle toss",
        ]);
        expect(askedUnder("positionFlagToss45")).toEqual([
            "Position: Flag 45 toss",
        ]);
        expect(askedUnder("facingAngle")).toEqual(["Facing: Angle…"]);
    });

    it("names every action that asks params without leaving a placeholder", () => {
        const asking = ACTION_IDS.filter(
            (id) => (ACTIONS[id] as { params?: unknown }).params !== undefined,
        );
        expect(asking.length).toBeGreaterThan(4);
        for (const id of asking) {
            const [label] = askedUnder(id) ?? [];
            expect(label, id).toBeTruthy();
            expect(label, id).not.toMatch(/[{}]|^invalid$/);
        }
    });
});
