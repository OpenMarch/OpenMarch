import { act, cleanup, fireEvent, screen } from "@testing-library/react";
import { afterEach, beforeAll, expect, vi } from "vitest";
import { eq } from "drizzle-orm";
import tolgee from "@/global/singletons/Tolgee";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { harnessQueryClient, setUpFeature } from "@/test/featureHarness";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import { TEMPO_BAND } from "../TempoBand";
import { rampTempos } from "../tempoShape";
import * as tempoWrites from "../tempoWrites";

/** The box shows one decimal and nothing of a bent ramp's curve (#1391) */

const app = vi.hoisted(() => ({ client: (): unknown => null }));
vi.mock("@/global/queryClient", () => ({
    get queryClient() {
        return app.client();
    },
}));
app.client = harnessQueryClient;
vi.mock("../tempoWrites", { spy: true });

beforeAll(async () => {
    await tolgee.run();
});
afterEach(() => {
    cleanup();
    stopTimelineResolver();
    vi.clearAllMocks();
});

const lengths = async (db: DbConnection) =>
    (await db.select().from(schema.beats).all()).map((b) => b.duration);

/** How the show's counts go: seconds each, from count 1 (the last one goes on) */
const ramp = (from: number, to: number, curve = 0) =>
    [...rampTempos(8, from, to, curve), to].map((bpm) => 60 / bpm);

/**
 * With the show's counts lasting `seconds`: opens a box from the tempo's label or from `item` in
 * count 5's menu, and presses Enter
 */
const enterUnchanged = async (
    db: DbConnection,
    seconds: number[],
    shown: string,
    item?: RegExp,
    held = false,
) => {
    const { beats } = schema;
    const ids = (await db.select().from(beats).all()).slice(1).map((b) => b.id);
    for (const [i, id] of ids.entries())
        await db
            .update(beats)
            .set({
                duration: seconds[Math.min(i, seconds.length - 1)]!,
                // The lane's points, as its edits store them
                tempo_change:
                    i === 0 || (i === 8 && seconds[0] !== seconds[8]) ? 1 : 0,
                tempo_hold: held && i === 4 ? 1 : 0,
            })
            .where(eq(beats.id, id));
    const before = await lengths(db);
    const band = TEMPO_BAND.render({
        top: 0,
        width: 1200,
        pixelsPerBeat: 20,
        beatCount: before.length - 1,
        snapBeats: [],
        leadingInset: 0,
    });
    await setUpFeature(band, 1, []);
    if (item) {
        fireEvent.contextMenu(await screen.findByTestId("tempo-band"), {
            clientX: 4 * 20 + 10,
            clientY: 60,
        });
        fireEvent.click(await screen.findByText(item));
    } else fireEvent.click((await screen.findAllByTestId("tempo-label"))[0]!);
    const box = await screen.findByTestId("tempo-editor-input");
    expect(box).toHaveValue(shown);
    await act(async () => {
        fireEvent.keyDown(box, { key: "Enter" });
    });
    // Whatever Enter writes, if anything, is stored
    await act(async () => {
        const { results } = vi.mocked(tempoWrites.writeDurations).mock;
        await Promise.all(results.map((r) => r.value));
    });
    expect(await lengths(db)).toEqual(before);
};

describeDbTests("Enter with nothing typed changes no counts", (it) => {
    it("in a tempo of 117.647", async ({ db, marchersAndPages: _ }) =>
        enterUnchanged(db, [60 / 117.647], "117.6"));

    it("in a bent ramp", async ({ db, marchersAndPages: _ }) =>
        enterUnchanged(db, ramp(120, 90, 1), "120-90"));

    it("partway through a ramp, from the menu", async ({
        db,
        marchersAndPages: _,
    }) => enterUnchanged(db, ramp(120, 90), "102.9", /Set tempo/));

    it("in a fermata's length", async ({ db, marchersAndPages: _ }) =>
        enterUnchanged(
            db,
            [0.5, 0.5, 0.5, 0.5, 2.3456, 0.5],
            "2.35",
            /Hold length/,
            true,
        ));
});
