import {
    act,
    cleanup,
    fireEvent,
    screen,
    waitFor,
} from "@testing-library/react";
import { asc } from "drizzle-orm";
import { afterEach, beforeAll, expect, vi } from "vitest";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import {
    harnessQueryClient,
    probed,
    setUpFeature,
} from "@/test/featureHarness";
import tolgee from "@/global/singletons/Tolgee";
import { getCues } from "@/db-functions/cues";
import { createItems } from "@/db-functions/items";
import { addPageFlag } from "@/db-functions/pageFlags";
import { useTimelineSelectionStore } from "@/stores/TimelineSelectionStore";
import { pageEndBeat } from "@/timeline/timelineCanvas";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import { ItemEditor } from "../ItemEditor";

/** A page added at the end of the show has its flag after the last stored count (#1382) */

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
});

const orderedBeats = (db: DbConnection) =>
    db
        .select({ id: schema.beats.id })
        .from(schema.beats)
        .orderBy(asc(schema.beats.position))
        .all();

describeDbTests("a prop turned at the last page's flag", (it) => {
    it("keeps its turn, on that count", async ({ db, marchersAndPages: _ }) => {
        const beats = await orderedBeats(db);
        const [prop] = await createItems({
            db,
            newItems: [
                {
                    kind: "prop",
                    name: "Wall",
                    home: [100, 100],
                    beatId: beats[1]!.id,
                    geometry: { outlineType: "rectangle", width: 3, depth: 1 },
                },
            ],
        });
        await addPageFlag({ db, beat: beats.length + 8 });
        await setUpFeature(<ItemEditor itemId={prop!.id} />, 1, [
            prop!.marcher_id,
        ]);
        const flag = pageEndBeat(probed().pages.at(-1)!);
        expect(flag).toBe((await orderedBeats(db)).length);
        act(() => {
            useTimelineSelectionStore.getState().selectRange(flag - 8, flag);
        });
        const rotation = screen.getByLabelText("Rotation");
        fireEvent.change(rotation, { target: { value: "90" } });
        fireEvent.blur(rotation);
        await waitFor(async () =>
            expect(await getCues({ db })).toMatchObject([
                {
                    beatId: (await orderedBeats(db))[flag]?.id,
                    settings: { degrees: -90 },
                    transition: 9,
                },
            ]),
        );
    });
});
