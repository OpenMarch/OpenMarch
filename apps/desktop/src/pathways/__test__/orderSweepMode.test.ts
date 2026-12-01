// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FieldPointer } from "@/field/editor/fieldEditor";
import { OrderSweepMode } from "../orderSweepMode";
import {
    cancelOrderSweep,
    endOrderSweep,
    openOrderSweep,
    unpickLastInOrderSweep,
    useMarcherOrderStore,
} from "../marcherOrderStore";
import type { XY } from "../orderSweep";

/**
 * Set order's field mode (pathways step 4g, DL-27): a drag that picks someone keeps the order at
 * its release; clicks, and a drag that picks no one, leave it on; a cancelled press keeps nothing.
 * The node environment has no animation frames, so each move is worked out at once.
 */

/** Four marchers in a row, 12 apart: ids 1–4 left to right */
const ROW = new Map<number, XY>(
    [1, 2, 3, 4].map((id) => [id, { x: id * 12, y: 0 }]),
);

const at = (
    x: number,
    y = 0,
    kind: FieldPointer["kind"] = "mouse",
): FieldPointer => ({
    field: { x, y },
    screen: { x, y },
    button: 0,
    shift: false,
    alt: false,
    ctrl: false,
    meta: false,
    kind,
});
/** A finger's tap or drag, which has no hover */
const tap = (x: number, y = 0) => at(x, y, "touch");
const CLICK = { double: false, ownFirst: false };
const sweep = () => useMarcherOrderStore.getState().sweep;

const open = () => {
    openOrderSweep({
        ids: [1, 2, 3, 4],
        at: ROW,
        beat: 17,
        before: null,
        beforeGuessed: false,
    });
    const finish = vi.fn();
    return { mode: new OrderSweepMode(finish), finish };
};

afterEach(() => void cancelOrderSweep());

describe("OrderSweepMode", () => {
    it("claims presses only while Set order is on", () => {
        const { mode } = open();
        expect(mode.claims()).toBe(true);
        cancelOrderSweep();
        expect(mode.claims()).toBe(false);
    });

    it("a drag through the marchers picks them in the order passed, and its release keeps the order", () => {
        const { mode, finish } = open();
        mode.press(at(48));
        mode.move(at(30));
        mode.move(at(12));
        expect(sweep()!.picked).toEqual([4, 3, 2, 1]);
        expect(sweep()!.pointer).toEqual({ x: 12, y: 0 });
        mode.release(at(12), null);
        expect(finish).toHaveBeenCalledTimes(1);
        expect(sweep()!.pointer).toBeNull();
    });

    it("a drag that passes no one leaves Set order on, with nothing kept", () => {
        const { mode, finish } = open();
        mode.press(at(30, 100));
        mode.move(at(60, 100));
        mode.release(at(60, 100), null);
        expect(finish).not.toHaveBeenCalled();
        expect(sweep()).not.toBeNull();
        expect(sweep()!.picked).toEqual([]);
        // ...and so does one after taps that adds no one
        mode.press(tap(24));
        mode.release(tap(24), CLICK);
        mode.press(tap(30, 100));
        mode.move(tap(60, 100));
        mode.release(tap(60, 100), null);
        expect(finish).not.toHaveBeenCalled();
        expect(sweep()!.picked).toEqual([2]);
        // A drag that adds someone keeps the order
        mode.press(at(36));
        mode.move(at(48));
        mode.release(at(48), null);
        expect(sweep()!.picked).toEqual([2, 3, 4]);
        expect(finish).toHaveBeenCalledTimes(1);
    });

    it("taps pick one at a time and keep the order once everyone is picked", () => {
        const { mode, finish } = open();
        for (const id of [3, 1, 4]) {
            mode.press(tap(id * 12));
            mode.release(tap(id * 12), CLICK);
        }
        expect(sweep()!.picked).toEqual([3, 1, 4]);
        expect(sweep()!.following).toBe(false);
        expect(finish).not.toHaveBeenCalled();
        mode.press(tap(24));
        mode.release(tap(24), CLICK);
        expect(finish).toHaveBeenCalledTimes(1);
    });

    it("fork #1189: a click on the leader, let go, then moving over the rest picks them; the next click keeps the order", () => {
        const { mode, finish } = open();
        mode.press(at(48));
        mode.release(at(48), CLICK);
        expect(sweep()!.following).toBe(true);
        expect(sweep()!.picked).toEqual([4]);
        // No button held: the pointer's moves sweep, and the line follows it
        mode.cursorAt(at(36));
        expect(sweep()!.picked).toEqual([4, 3]);
        expect(sweep()!.pointer).toEqual({ x: 36, y: 0 });
        expect(finish).not.toHaveBeenCalled();
        // The click that ends it picks any it passed on the way there
        mode.press(at(12));
        mode.release(at(12), CLICK);
        expect(sweep()!.picked).toEqual([4, 3, 2, 1]);
        expect(sweep()!.following).toBe(false);
        expect(finish).toHaveBeenCalledTimes(1);
    });

    it("fork #1189: following, the pointer leaving the field picks no one across the gap", () => {
        const { mode, finish } = open();
        mode.press(at(12));
        mode.release(at(12), CLICK);
        mode.leave();
        expect(sweep()!.pointer).toBeNull();
        // Back at the far end, past 2 and 3: on from there
        mode.cursorAt(at(48));
        expect(sweep()!.picked).toEqual([1, 4]);
        mode.press(at(48, 100));
        mode.release(at(48, 100), CLICK);
        expect(finish).toHaveBeenCalledTimes(1);
    });

    it("fork #1189: a click on empty field doesn't start following", () => {
        const { mode } = open();
        mode.press(at(30, 100));
        mode.release(at(30, 100), CLICK);
        expect(sweep()!.following).toBe(false);
        mode.cursorAt(at(12));
        expect(sweep()!.picked).toEqual([]);
    });

    it("a cancelled press keeps nothing more and leaves Set order on; moves after it pick no one", () => {
        const { mode, finish } = open();
        mode.press(at(12));
        mode.move(at(24));
        expect(sweep()!.picked).toEqual([1, 2]);
        mode.cancel();
        expect(sweep()!.pointer).toBeNull();
        mode.move(at(48));
        expect(sweep()!.picked).toEqual([1, 2]);
        expect(finish).not.toHaveBeenCalled();
        expect(sweep()).not.toBeNull();
    });

    it("fork #1189: Done with nothing picked keeps a guessed order as it was shown, and writes nothing for a remembered one", () => {
        const opened = (beforeGuessed: boolean) =>
            openOrderSweep({
                ids: [1, 2, 3, 4],
                at: ROW,
                beat: 17,
                before: [4, 3, 2, 1],
                beforeGuessed,
            });
        opened(true);
        expect(endOrderSweep()).toEqual({
            order: [4, 3, 2, 1],
            beat: 17,
            at: ROW,
        });
        opened(false);
        expect(endOrderSweep()).toBeNull();
    });

    it("fork #1189: Backspace takes back the last pick; taking back the only one stops following", () => {
        const { mode, finish } = open();
        mode.press(at(48));
        mode.release(at(48), CLICK);
        mode.cursorAt(at(36));
        expect(sweep()!.picked).toEqual([4, 3]);
        expect(unpickLastInOrderSweep()).toBe(true);
        expect(sweep()!.picked).toEqual([4]);
        expect(sweep()!.following).toBe(true);
        // Still following: on over 2 instead
        mode.cursorAt(at(24));
        expect(sweep()!.picked).toEqual([4, 2]);
        expect(unpickLastInOrderSweep()).toBe(true);
        expect(unpickLastInOrderSweep()).toBe(true);
        expect(sweep()!.picked).toEqual([]);
        expect(sweep()!.following).toBe(false);
        expect(sweep()!.pointer).toBeNull();
        expect(unpickLastInOrderSweep()).toBe(false);
        // Hover no longer picks; nothing was kept
        mode.cursorAt(at(12));
        expect(sweep()!.picked).toEqual([]);
        expect(finish).not.toHaveBeenCalled();
    });
});
