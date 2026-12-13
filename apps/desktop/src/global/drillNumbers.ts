/**
 * Drill numbers for new marchers, shared by the Add marchers form and the `add_marchers` agent
 * command so both number new marchers the same way.
 */

/** The lowest drill number, counting from 1, that isn't in `taken` */
export function lowestUnusedDrillNumber(taken: ReadonlySet<number>): number {
    let order = 1;
    while (taken.has(order)) order++;
    return order;
}

/**
 * `count` drill numbers counting up from `start`, skipping any in `taken`. Each number given out
 * is added to `taken`, so later calls for the same prefix skip it too.
 */
export function nextDrillNumbers(
    taken: Set<number>,
    start: number,
    count: number,
): number[] {
    const numbers: number[] = [];
    let order = start;
    for (let i = 0; i < count; i++) {
        while (taken.has(order)) order++;
        taken.add(order);
        numbers.push(order);
        order++;
    }
    return numbers;
}
