/**
 * Drill numbers for new marchers, shared by the Add marchers form and the `add_marchers` agent
 * command so both number new marchers the same way.
 */

/** The highest drill number that can be given by hand, in the marcher form and agent commands */
export const MAX_DRILL_NUMBER = 9999;

/** Whether `order` can be given by hand: a whole number from 1 to {@link MAX_DRILL_NUMBER} */
export function isDrillNumberInRange(order: number): boolean {
    return Number.isInteger(order) && order >= 1 && order <= MAX_DRILL_NUMBER;
}

/** The lowest drill number, counting from 1, that isn't in `taken` */
export function lowestUnusedDrillNumber(taken: ReadonlySet<number>): number {
    let order = 1;
    while (taken.has(order)) order++;
    return order;
}

/**
 * `count` drill numbers counting up from `start`, skipping any in `taken`. Each number given out
 * is added to `taken`, so later calls for the same prefix skip it too. Throws a `RangeError`
 * past the safe integers, where adding 1 stops changing a number.
 */
export function nextDrillNumbers(
    taken: Set<number>,
    start: number,
    count: number,
): number[] {
    const numbers: number[] = [];
    let order = start;
    for (let i = 0; i < count; i++) {
        while (taken.has(order) && Number.isSafeInteger(order)) order++;
        if (!Number.isSafeInteger(order))
            throw new RangeError(`Can't count drill numbers from ${start}`);
        taken.add(order);
        numbers.push(order);
        order++;
    }
    return numbers;
}

/** A marchers row's drill number, as the clash check reads it */
export interface DrillNumbered {
    readonly id: number;
    readonly drill_prefix: string;
    readonly drill_order: number;
}

/**
 * The ids in `edits` whose drill number someone else would have once every edit is made: the
 * Edit marcher form's check (`MarcherForm`) and `edit_marchers`'. `rows` are the show's marchers
 * rows, props and equipment included, so a performer can't take a prop's number. An edit's id
 * that isn't in `rows` (a marcher not made yet) is checked against everyone.
 */
export function drillNumberClashes(
    rows: readonly DrillNumbered[],
    edits: readonly DrillNumbered[],
): number[] {
    const after = new Map<number, DrillNumbered>(rows.map((r) => [r.id, r]));
    for (const edit of edits) after.set(edit.id, edit);
    const holders = new Map<string, number[]>();
    for (const row of after.values()) {
        const key = `${row.drill_prefix}\u0000${row.drill_order}`;
        holders.set(key, [...(holders.get(key) ?? []), row.id]);
    }
    return edits
        .filter(
            (e) =>
                holders.get(`${e.drill_prefix}\u0000${e.drill_order}`)!.length >
                1,
        )
        .map((e) => e.id);
}
