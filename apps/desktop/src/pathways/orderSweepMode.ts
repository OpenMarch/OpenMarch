/**
 * Set order on the field (pathways step 4g, DL-27): while it's on, it takes every edit press. A
 * drag through the selected marchers picks each the pointer passes, in that order, and its release
 * keeps the order. With a mouse, a click on a marcher picks them and then the sweep follows the
 * pointer with no button held (fork #1189): moving over the others picks them, and the next click
 * keeps the order. A finger or pen, which has no hover, picks one marcher per tap instead, and the
 * mode stays on for the next, until every one is picked or Done. A drag that passes no one leaves
 * it on too. Nothing selects, moves or opens a menu.
 *
 * The picks are worked out once a frame from the pointer's moves since the last frame, so a fast
 * drag still passes everyone between, and the line redraws at most once a frame.
 */
import type {
    FieldCursor,
    FieldMode,
    FieldPointer,
} from "@/field/editor/fieldEditor";
import { useFieldViewStore } from "@/field/three/fieldView";
import { currentShapeField } from "@/shapes/field/shapeField";
import { updateOrderSweep, useMarcherOrderStore } from "./marcherOrderStore";
import { sweepThrough, sweepTolerance, type XY } from "./orderSweep";

/** How Set order ends once it has picked: kept (the caller writes it) */
type Finish = () => void;

export class OrderSweepMode implements FieldMode {
    readonly ownsSelectionBox = true;
    readonly locksSelection = true;
    readonly blocksFieldMenu = true;
    readonly gesture = { kind: "order" as const, always: false };

    /** Where the pointer was when picks were last worked out */
    private last: XY | null = null;
    /** How many were picked when the press went down */
    private pickedAtPress = 0;
    /** The pointer's moves since then, worked out on the next frame */
    private pending: XY[] = [];
    private frame: number | null = null;
    /** The press is the click that ends a sweep following the pointer: its release keeps it */
    private ending = false;

    constructor(private readonly finish: Finish) {}

    claims(): boolean {
        return useMarcherOrderStore.getState().sweep !== null;
    }

    press(pointer: FieldPointer): void {
        const sweep = useMarcherOrderStore.getState().sweep;
        // Following the pointer: this click ends it, picking any it passed on the way here
        if (sweep?.following) {
            this.ending = true;
            this.moveTo(pointer.field);
            this.flush();
            return;
        }
        this.pickedAtPress = sweep?.picked.length ?? 0;
        this.last = pointer.field;
        this.pending = [];
        this.pick(pointer.field, pointer.field);
    }

    move(pointer: FieldPointer): void {
        this.moveTo(pointer.field);
    }

    /** The pointer's next place, held or following: worked out on the next frame */
    private moveTo(to: XY): void {
        if (!this.last) return;
        this.pending.push(to);
        if (typeof requestAnimationFrame !== "function") {
            this.flush();
            return;
        }
        this.frame ??= requestAnimationFrame(() => {
            this.frame = null;
            this.flush();
        });
    }

    release(
        pointer: FieldPointer,
        click: { double: boolean; ownFirst: boolean } | null,
    ): void {
        if (this.ending) {
            this.ending = false;
            this.last = null;
            updateOrderSweep({ pointer: null, following: false });
            if (useMarcherOrderStore.getState().sweep) this.finish();
            return;
        }
        if (this.last) this.pending.push(pointer.field);
        this.flush();
        const sweep = useMarcherOrderStore.getState().sweep;
        if (!sweep) return;
        // A mouse's click that picked someone: the sweep follows the pointer from here, no button
        // held, till the next click (fork #1189). A finger or pen has no hover: one per tap
        if (
            click !== null &&
            pointer.kind === "mouse" &&
            sweep.picked.length > this.pickedAtPress &&
            sweep.picked.length < sweep.ids.length
        ) {
            this.last = pointer.field;
            updateOrderSweep({ pointer: pointer.field, following: true });
            return;
        }
        this.last = null;
        updateOrderSweep({ pointer: null });
        // A drag that picked someone keeps the order at its release; clicks, and a drag that
        // picked no one, go on until everyone is picked
        const dragPicked =
            click === null && sweep.picked.length > this.pickedAtPress;
        if (dragPicked || sweep.picked.length === sweep.ids.length)
            this.finish();
    }

    cancel(): void {
        this.dropFrame();
        this.last = null;
        this.pending = [];
        this.ending = false;
        updateOrderSweep({ pointer: null, following: false });
    }

    /** With no button held: following the pointer, it sweeps on from where it was */
    cursorAt(pointer: FieldPointer): FieldCursor {
        const sweep = useMarcherOrderStore.getState().sweep;
        if (sweep?.following) {
            // Back on the field after leaving it: on from here, picking no one across the gap
            if (!this.last) {
                this.last = pointer.field;
                this.pick(pointer.field, pointer.field);
            } else this.moveTo(pointer.field);
        }
        return "crosshair";
    }

    /** The pointer left the field: the line stops at the last one picked till it comes back */
    leave(): void {
        if (!useMarcherOrderStore.getState().sweep?.following) return;
        this.flush();
        this.last = null;
        updateOrderSweep({ pointer: null });
    }

    drawing(): null {
        return null;
    }

    subscribe(): () => void {
        return () => {};
    }

    /** A click on empty field changes nothing while it's on */
    takeClick(): boolean {
        return true;
    }

    /** Works out the picks for the moves since the last frame */
    private flush(): void {
        this.dropFrame();
        const moves = this.pending;
        this.pending = [];
        let from = this.last;
        if (!from || moves.length === 0) return;
        for (const to of moves) {
            this.pick(from, to);
            from = to;
        }
        this.last = from;
    }

    private dropFrame(): void {
        if (this.frame !== null && typeof cancelAnimationFrame === "function")
            cancelAnimationFrame(this.frame);
        this.frame = null;
    }

    /** Picks those the way `from`→`to` passes, and puts the line's end at `to` */
    private pick(from: XY, to: XY): void {
        const sweep = useMarcherOrderStore.getState().sweep;
        if (!sweep) return;
        const tolerance = toleranceNow();
        // The one just taken back waits till the pointer has been out of their reach
        const resting =
            sweep.unpicked !== null &&
            within(sweep.at.get(sweep.unpicked), from, tolerance);
        const picked = sweepThrough({
            picked: resting ? [...sweep.picked, sweep.unpicked!] : sweep.picked,
            from,
            to,
            candidates: sweep.at,
            tolerance,
        }).filter((id) => !resting || id !== sweep.unpicked);
        const left =
            sweep.unpicked !== null &&
            !within(sweep.at.get(sweep.unpicked), to, tolerance);
        updateOrderSweep({
            pointer: to,
            ...(picked.length !== sweep.picked.length ? { picked } : {}),
            ...(left ? { unpicked: null } : {}),
        });
    }
}

/** Whether `p` is within `tolerance` of `at` */
const within = (at: XY | undefined, p: XY, tolerance: number): boolean =>
    at !== undefined && Math.hypot(at.x - p.x, at.y - p.y) <= tolerance;

/** Half a step, or a few pixels on screen when zoomed out */
function toleranceNow(): number {
    const step = currentShapeField()?.fieldProperties.pixelsPerStep ?? 12;
    return sweepTolerance(step, useFieldViewStore.getState().zoom);
}
