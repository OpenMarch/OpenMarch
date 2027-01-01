import { test, expect } from "../fixtures.mjs";
import { waitForField, waitForIdle } from "../app.mjs";
import { seedShowSql } from "../seed.mjs";

/**
 * Beat 0 lasts no time, so a click for it would double count 1's, and normalizing the track would
 * then quiet every other click.
 */

test.use({
    seedSql: seedShowSql({
        beats: 16,
        measureStarts: [1, 5, 9, 13],
        pageStarts: [1, 9],
    }),
});

test("every metronome beat click in a show is as loud as the others", async ({
    show,
}) => {
    const { page } = show;
    // Reads the click track the app hands its audio engine
    await page.addInitScript(() => {
        const send = MessagePort.prototype.postMessage;
        MessagePort.prototype.postMessage = function (
            this: MessagePort,
            message: unknown,
            ...rest: unknown[]
        ) {
            const m = message as {
                type?: string;
                track: Float32Array;
                onsets: Float64Array;
            };
            if (m?.type === "metronome")
                (window as never as { clicks: number[][] }).clicks = [
                    ...new Set(m.onsets),
                ].map((at) => {
                    const from = Math.floor(at * 44100);
                    let peak = 0;
                    for (const v of m.track.subarray(from, from + 4410))
                        peak = Math.max(peak, Math.abs(v));
                    return [at, peak];
                });
            return (send as (...args: unknown[]) => void).call(
                this,
                message,
                ...rest,
            );
        } as never;
    });
    await page.reload();
    await waitForField(page);
    await waitForIdle(page);
    const clicks = () =>
        page.evaluate(
            () => (window as never as { clicks?: number[][] }).clicks ?? [],
        );
    await expect.poll(async () => (await clicks()).length).toBeGreaterThan(8);
    const all = await clicks();
    // Measure 2's downbeat, half a second a count: the same accented click as count 1's
    const downbeat = all.find(([at]) => Math.abs(at! - 2) < 0.01)!;
    expect(
        all[0]![1]! / downbeat[1]!,
        `count 1 against measure 2's downbeat: ${JSON.stringify(all.slice(0, 6))}`,
    ).toBeCloseTo(1, 1);
});
