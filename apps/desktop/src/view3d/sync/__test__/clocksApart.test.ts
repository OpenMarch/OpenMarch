import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { wallNowMs, type View3dClock } from "../protocol";
import { useView3dSyncStore } from "../view3dSyncStore";

/**
 * A computer with two pages open, as browsers time them: the system clock runs through sleep,
 * and each page reads it once, as it loads, then counts on a timer that sleep stops.
 */
class Computer {
    systemMs = 1_800_000_000_000;
    timerMs = 50_000;

    pass(ms: number) {
        this.systemMs += ms;
        this.timerMs += ms;
    }
    sleep(ms: number) {
        this.systemMs += ms;
    }
    /** Time sync sets the system clock right by this much */
    correctClock(ms: number) {
        this.systemMs += ms;
    }
    /** Opens or reloads a page. */
    openPage(): Page {
        return {
            timeOrigin: this.systemMs,
            loadedAtTimerMs: this.timerMs,
            systemSkewMs: 0,
        };
    }
    /** Runs `fn` as code in `page`. */
    in<T>(page: Page, fn: () => T): T {
        vi.spyOn(Date, "now").mockReturnValue(
            Math.floor(this.systemMs + page.systemSkewMs),
        );
        vi.spyOn(performance, "now").mockReturnValue(
            this.timerMs - page.loadedAtTimerMs,
        );
        vi.spyOn(performance, "timeOrigin", "get").mockReturnValue(
            page.timeOrigin,
        );
        return fn();
    }
}

interface Page {
    timeOrigin: number;
    loadedAtTimerMs: number;
    /** How far this page's reading of the system clock is off */
    systemSkewMs: number;
}

const HOUR = 3_600_000;
/** Clock messages take this long to arrive. */
const TRANSIT_MS = 4;

describe("the 3D View's show time when the two windows' clocks disagree", () => {
    let computer: Computer;
    let editor: Page;
    let view3d: Page;
    let seq: number;

    beforeEach(() => {
        // jsdom has no getter to spy on
        const { timeOrigin } = performance;
        Object.defineProperty(performance, "timeOrigin", {
            configurable: true,
            get: () => timeOrigin,
        });
        useView3dSyncStore.setState({ clock: null });
        computer = new Computer();
        editor = computer.openPage();
        seq = 0;
    });

    afterEach(() => {
        vi.restoreAllMocks();
        Reflect.deleteProperty(performance, "timeOrigin");
        useView3dSyncStore.setState({ clock: null });
    });

    /** The editor sends where playback is, and the 3D View receives it. */
    const send = (anchorShowMs: number, arrivesAfterMs = TRANSIT_MS) => {
        const clock: View3dClock = computer.in(editor, () => ({
            seq: ++seq,
            playing: true,
            anchorShowMs,
            anchorWallMs: wallNowMs(),
            rate: 1,
            speed: 1,
            chosenSpeed: 1,
            playLoops: false,
        }));
        computer.pass(arrivesAfterMs);
        computer.in(view3d, () =>
            useView3dSyncStore.getState().receiveClock(clock),
        );
    };
    const showMs = () =>
        computer.in(view3d, () => useView3dSyncStore.getState().showMs());

    /** Plays two seconds, with a clock every second, and checks the show time all along. */
    const expectInSync = (toleranceMs = 2) => {
        for (let sentAt = 0; sentAt < 2000; sentAt += 1000) {
            send(sentAt);
            for (let ms = TRANSIT_MS; ms < 1000; ms += 332) {
                expect(Math.abs(showMs() - (sentAt + ms))).toBeLessThanOrEqual(
                    toleranceMs,
                );
                computer.pass(332);
            }
            computer.pass(1000 - TRANSIT_MS - 3 * 332);
        }
    };

    it("follows the editor when both opened together", () => {
        view3d = computer.openPage();
        computer.pass(5 * 60_000);
        expectInSync();
    });

    it("follows an editor that was open through a sleep", () => {
        computer.pass(60_000);
        computer.sleep(2.28 * HOUR);
        view3d = computer.openPage();
        expectInSync();
    });

    it("follows an editor reloaded after both slept", () => {
        view3d = computer.openPage();
        computer.sleep(2 * HOUR);
        editor = computer.openPage();
        expectInSync();
    });

    it.each([1500, -1500, HOUR, -HOUR])(
        "follows when the system clock was corrected by %i ms in between",
        (ms) => {
            computer.pass(5 * HOUR);
            computer.correctClock(ms);
            view3d = computer.openPage();
            expectInSync();
        },
    );

    it("keeps running evenly when the system clock is corrected during playback", () => {
        view3d = computer.openPage();
        send(0);
        computer.pass(300);
        computer.correctClock(HOUR);
        expect(showMs()).toBeCloseTo(300 + TRANSIT_MS, 0);
    });

    it.each([HOUR, -HOUR, 5000, -5000])(
        "follows when the windows read system times %i ms apart",
        (ms) => {
            view3d = computer.openPage();
            view3d.systemSkewMs = ms;
            // Taken as just sent: late by the time it took to arrive
            expectInSync(TRANSIT_MS + 1);
        },
    );

    it("makes up for a clock that waited while the window was busy", () => {
        view3d = computer.openPage();
        send(0, 800);
        expect(showMs()).toBeCloseTo(800, 0);
    });
});
