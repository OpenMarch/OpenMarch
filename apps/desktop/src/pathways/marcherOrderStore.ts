/**
 * Showing and setting a line's order (pathways step 4g, DL-26..DL-33), outside React:
 *
 * - `forms`: the order forms Show order needs (`readOrderForms`): those of the selected marchers,
 *   or every one in the show for Always. Read once and again after each undoable edit, undo and
 *   redo, only while something shows the order. What each beat shows is worked out from them in
 *   memory, so the line costs no read per frame.
 * - `sweep`: Set order while it's on: the selected marchers, where they stand at its beat, who has
 *   been picked so far and where the pointer is. Its line redraws on the pointer's frame.
 */
import {
    useEffect,
    type FocusEvent as ReactFocusEvent,
    type PointerEvent as ReactPointerEvent,
} from "react";
import { create } from "zustand";
import { db } from "@/global/database/db";
import {
    subscribeHistoryChanges,
    withTimelineWriteLock,
} from "@/db-functions/history";
import {
    ordersInForce,
    readOrderForms,
    followRememberedOrder,
    rememberedOrder,
    type OrderForm,
    type OrderInForce,
} from "@/db-functions/rememberedOrder";
import { followSource } from "@/db-functions/timelineTrailDrag";
import { readAllMarcherIds } from "@/db-functions/marcherOrder";
import { orderAfterSweep, type XY } from "./orderSweep";

/** Set order while it's on */
export interface OrderSweep {
    /** The selected marchers it orders, by id */
    readonly ids: readonly number[];
    /** Where each stands at `beat`, which the sweep passes */
    readonly at: ReadonlyMap<number, XY>;
    /** The beat it was opened at: the order is made there */
    readonly beat: number;
    /** The order shown when it opened (remembered or guessed): the skipped keep it, after */
    readonly before: readonly number[] | null;
    /**
     * `before` is only guessed from where they stand (fork #1189): Done with nothing picked keeps
     * it as the order. A remembered one is already kept, so Done then writes nothing
     */
    readonly beforeGuessed: boolean;
    /** Picked so far, leader first */
    readonly picked: readonly number[];
    /** The pointer while a drag is held, or while the sweep follows it: the line grows behind it */
    readonly pointer: XY | null;
    /**
     * A click on a marcher let go (fork #1189): the sweep follows the pointer with no button held,
     * till the next click keeps the order
     */
    readonly following: boolean;
    /**
     * The marcher Backspace just took back (fork #1189): not picked again till the pointer has
     * been out of its reach, so the pointer still resting on them doesn't pick them straight back
     */
    readonly unpicked: number | null;
}

/** Whose forms are read: every marcher's (`all`, for Always), or these marchers' */
export type OrderFormsScope = "all" | readonly number[];

/** A scope as a key: `all`, or the ids ascending, joined */
export const orderScopeKey = (scope: OrderFormsScope): string =>
    scope === "all" ? "all" : [...scope].sort((a, b) => a - b).join(",");

interface MarcherOrderState {
    /** The forms of `formsScope`'s marchers, or null before the first read */
    readonly forms: readonly OrderForm[] | null;
    /** Whose `forms` are (`orderScopeKey`): they hold every form of those marchers */
    readonly formsScope: string | null;
    readonly sweep: OrderSweep | null;
    /**
     * A button that uses the order is pointed at or focused from the keyboard: the selection's
     * order shows (a guessed one too) whatever the display bar says. `order`: Set, Reverse or
     * Clear order, so you see what it changes. `follow`: Follow, which shows the order without
     * its tip, since the end you drag from leads
     */
    readonly orderHover: OrderHover | null;
    /**
     * The marchers Set order was just kept for (`orderScopeKey`, fork #1189): their order stays
     * shown while they're still the selection, so Done doesn't make it vanish
     */
    readonly justSet: string | null;
}

/** Which kind of button is pointed at (`orderHover`) */
export type OrderHover = "follow" | "order";

export const useMarcherOrderStore = create<MarcherOrderState>(() => ({
    forms: null,
    formsScope: null,
    sweep: null,
    orderHover: null,
    justSet: null,
}));

const hoverOrder = (orderHover: OrderHover | null) =>
    useMarcherOrderStore.setState({ orderHover });

/**
 * Props for what holds a button that uses the order (`orderHover`): a mouse or pen pointing at
 * it, or keyboard focus on it, shows the selection's order. A finger's tap counts as neither (it
 * would leave the order showing after the finger lifts), and nor does focus a click leaves
 * behind. Going away while pointed at lets go, so the order never sticks
 */
export function useOrderHoverProps(kind: OrderHover) {
    useEffect(() => () => hoverOrder(null), []);
    return kind === "follow" ? FOLLOW_HOVER_PROPS : ORDER_HOVER_PROPS;
}
const hoverPropsOf = (kind: OrderHover) =>
    ({
        onPointerEnter: (event: ReactPointerEvent) => {
            if (event.pointerType !== "touch") hoverOrder(kind);
        },
        onPointerLeave: () => hoverOrder(null),
        onFocus: (event: ReactFocusEvent) => {
            if (event.target.matches(":focus-visible")) hoverOrder(kind);
        },
        onBlur: () => hoverOrder(null),
    }) as const;
const FOLLOW_HOVER_PROPS = hoverPropsOf("follow");
const ORDER_HOVER_PROPS = hoverPropsOf("order");

/** Whose forms the next read reads */
let scope: OrderFormsScope = "all";
let reading: Promise<void> | null = null;
let again = false;

/**
 * Reads the forms again; calls while a read runs fold into one more read after it. Under the write
 * lock, so it never sees rows an edit rolls back
 */
export function invalidateOrderForms(): void {
    if (reading) {
        again = true;
        return;
    }
    const reads = scope;
    const key = orderScopeKey(reads);
    reading = withTimelineWriteLock(async () =>
        readOrderForms(
            db,
            reads === "all" ? await readAllMarcherIds(db) : reads,
        ),
    )
        .then((forms) =>
            useMarcherOrderStore.setState({ forms, formsScope: key }),
        )
        .catch((e: unknown) => console.error("Couldn't read line orders", e))
        .finally(() => {
            reading = null;
            if (again) {
                again = false;
                invalidateOrderForms();
            }
        });
}

/** Settles once the forms asked for so far are read. Don't await it inside the write lock */
export async function orderFormsRead(): Promise<void> {
    while (reading) await reading;
}

/**
 * Keeps the forms of `whose` read while something shows the order: reads them now, then after
 * every undoable edit, undo and redo. Returns the stop.
 */
export function followOrderForms(whose: OrderFormsScope = "all"): () => void {
    scope = whose;
    invalidateOrderForms();
    return subscribeHistoryChanges(invalidateOrderForms);
}

/** Whether forms read for `formsScope` hold every form of the marchers of `want` */
export const formsCover = (
    formsScope: string | null,
    want: OrderFormsScope,
): boolean =>
    formsScope !== null &&
    (formsScope === "all" || formsScope === orderScopeKey(want));

/** A line to draw: its marchers, leader first, and whether the order is only guessed */
export interface ShownOrder {
    readonly order: readonly number[];
    /** Nothing remembers it: guessed from where they stand (`followSource`), drawn faded and dashed */
    readonly guessed: boolean;
}

/**
 * The order shown for `ids` at `beat` (DL-31): the one remembered (`rememberedOrder`), or else the
 * one guessed from where they stand (`at`, by id), or null when neither has one. With `follow`
 * (pointing at Follow), the order Follow runs them in over that move (`followRememberedOrder`),
 * so the peek shows the line Follow will use.
 */
export function shownOrderOf(
    forms: readonly OrderForm[] | null,
    ids: readonly number[],
    beat: number,
    at: ReadonlyMap<number, XY>,
    follow?: { readonly start: number; readonly end: number } | null,
): ShownOrder | null {
    if (ids.length < 2) return null;
    const remembered = !forms
        ? null
        : follow
          ? followRememberedOrder(forms, ids, follow.start, follow.end)
          : rememberedOrder(forms, ids, beat);
    if (remembered && remembered.length === ids.length)
        return { order: remembered, guessed: false };
    const sorted = [...ids].sort((a, b) => a - b);
    const starts = sorted.flatMap((id) => {
        const p = at.get(id);
        return p ? [[p.x, p.y] as [number, number]] : [];
    });
    if (starts.length !== sorted.length) return null;
    const guess = followSource(starts);
    return guess
        ? { order: guess.order.map((i) => sorted[i]!), guessed: true }
        : null;
}

/**
 * The lines Show order draws (DL-31): with `always`, every line whose order holds at `beat`;
 * the selection's own order (remembered or guessed) when it isn't one of them
 */
export function shownOrders({
    forms,
    selected,
    beat,
    at,
    always,
}: {
    forms: readonly OrderForm[] | null;
    selected: readonly number[];
    beat: number;
    at: ReadonlyMap<number, XY>;
    always: boolean;
}): ShownOrder[] {
    const own = shownOrderOf(forms, selected, beat, at);
    if (!always) return own ? [own] : [];
    return withOwnOrder(forms ? ordersInForce(forms, beat) : [], own);
}

/**
 * The lines in force (`ordersInForce`) and the selection's own order, when it isn't one of them
 * or part of one drawn already
 */
export function withOwnOrder(
    inForce: readonly OrderInForce[],
    own: ShownOrder | null,
): ShownOrder[] {
    const lines: ShownOrder[] = inForce.map((line) => ({
        order: line.order,
        guessed: false,
    }));
    if (own) {
        const key = own.order.join(",");
        if (
            !lines.some(
                (l) =>
                    l.order.join(",") === key ||
                    // The selection is part of a line drawn already
                    (!own.guessed &&
                        own.order.every((id) => l.order.includes(id))),
            )
        )
            lines.push(own);
    }
    return lines;
}

/** Opens Set order on `ids` (two or more), standing at `at` at `beat` */
export function openOrderSweep(
    sweep: Omit<OrderSweep, "picked" | "pointer" | "following" | "unpicked">,
) {
    useMarcherOrderStore.setState({
        sweep: {
            ...sweep,
            picked: [],
            pointer: null,
            following: false,
            unpicked: null,
        },
    });
}

/** Picks, the pointer and whether it follows the pointer, as the sweep goes */
export function updateOrderSweep(
    change: Partial<
        Pick<OrderSweep, "picked" | "pointer" | "following" | "unpicked">
    >,
) {
    const { sweep } = useMarcherOrderStore.getState();
    if (!sweep) return;
    useMarcherOrderStore.setState({ sweep: { ...sweep, ...change } });
}

/**
 * Backspace or Delete in Set order (fork #1189): takes back the last pick. Taking back the only one
 * stops following the pointer, as if nothing had been clicked. False when nothing was picked
 */
export function unpickLastInOrderSweep(): boolean {
    const { sweep } = useMarcherOrderStore.getState();
    if (!sweep || sweep.picked.length === 0) return false;
    const picked = sweep.picked.slice(0, -1);
    useMarcherOrderStore.setState({
        sweep: {
            ...sweep,
            picked,
            unpicked: sweep.picked.at(-1)!,
            ...(picked.length === 0 ? { following: false, pointer: null } : {}),
        },
    });
    return true;
}

/** Leaves Set order with nothing kept (Escape, Cancel). True when it was on */
export function cancelOrderSweep(): boolean {
    if (!useMarcherOrderStore.getState().sweep) return false;
    useMarcherOrderStore.setState({ sweep: null });
    return true;
}

/**
 * Leaves Set order: the order it ends with (those picked, then the skipped in the order they had),
 * or null when nobody was picked and nothing is kept. Writing it is the caller's
 */
export function endOrderSweep(): {
    order: number[];
    beat: number;
    at: ReadonlyMap<number, XY>;
} | null {
    const { sweep } = useMarcherOrderStore.getState();
    useMarcherOrderStore.setState({ sweep: null });
    if (!sweep) return null;
    // Nothing picked: a guessed order shown since it opened is accepted as it is (fork #1189)
    if (sweep.picked.length === 0) {
        if (!sweep.beforeGuessed || sweep.before?.length !== sweep.ids.length)
            return null;
        return { order: [...sweep.before], beat: sweep.beat, at: sweep.at };
    }
    return {
        order: orderAfterSweep({
            picked: sweep.picked,
            before: sweep.before,
            selected: sweep.ids,
        }),
        beat: sweep.beat,
        at: sweep.at,
    };
}

/** The marchers Set order is on, which stay in focus while everyone else fades; null when it's off */
export const useOrderSweepFocus = (): readonly number[] | null =>
    useMarcherOrderStore((s) => s.sweep?.ids ?? null);

/** Shows the order of `ids` after Set order kept it, till the selection changes (`justSet`) */
export function showJustSet(ids: readonly number[] | null) {
    useMarcherOrderStore.setState({
        justSet: ids && ids.length >= 2 ? orderScopeKey(ids) : null,
    });
}
