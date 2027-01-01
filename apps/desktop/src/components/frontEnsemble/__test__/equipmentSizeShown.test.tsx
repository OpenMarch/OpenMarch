import { cleanup, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeAll, expect, vi } from "vitest";
import { describeDbTests, schema, type DbConnection } from "@/test/base";
import { harnessQueryClient, setUpFeature } from "@/test/featureHarness";
import tolgee from "@/global/singletons/Tolgee";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import { createItems, getItemGeometry } from "@/db-functions/items";
import { pitVariant } from "@/view3d/core/pit/catalog";
import { FrontEnsembleEditContents } from "../FrontEnsembleModal";

/**
 * Choosing another size of an instrument in its edit view gives it that model's footprint. The
 * view, like the field, draws the size from the Outline query, so it shows the new size at once,
 * and a turn typed next keeps it.
 */

const app = vi.hoisted(() => ({ client: (): unknown => null }));
vi.mock("@/global/queryClient", () => ({
    get queryClient() {
        return app.client();
    },
}));
app.client = harnessQueryClient;

beforeAll(async () => {
    await tolgee.run();
    // jsdom has no layout: Radix Select scrolls its chosen option into view
    Element.prototype.scrollIntoView ??= () => {};
});

afterEach(() => {
    cleanup();
    stopTimelineResolver();
    vi.restoreAllMocks();
});

const BIG = pitVariant("pit/marimba-5.0")!;
const SMALL = pitVariant("pit/marimba-4.3")!;

/** The edit view of a 5-octave marimba on field from the start */
const editMarimba = async (db: DbConnection) => {
    const first = await db
        .select({ id: schema.beats.id })
        .from(schema.beats)
        .orderBy(schema.beats.position)
        .get();
    const [item] = await createItems({
        db,
        newItems: [
            {
                kind: "equipment",
                name: "Marimba 1",
                model: BIG.modelId,
                home: [40, 40],
                beatId: first!.id,
                geometry: { outlineType: "rectangle", ...BIG.footprint },
            },
        ],
    });
    await setUpFeature(<FrontEnsembleEditContents itemId={item!.id} />, 1, []);
};

/** What the box named `label` shows */
const shown = (label: string) =>
    screen.getByLabelText<HTMLInputElement>(label, { selector: "input" }).value;

/** Types `value` in the box named `label` */
const type = (label: string, value: string) => {
    const box = screen.getByLabelText(label, { selector: "input" });
    fireEvent.change(box, { target: { value } });
    fireEvent.blur(box);
};

/** The marimba's stored Outline at the playhead: an edit there adds a change after the first */
const stored = async (db: DbConnection) =>
    (await getItemGeometry({ db })).at(-1)!;

const chooseSmall = async (db: DbConnection) => {
    fireEvent.click(
        screen.getByRole("combobox", { name: "5.0 octaves · Rosewood" }),
    );
    fireEvent.click(
        await screen.findByRole("option", { name: "4.3 octaves · Rosewood" }),
    );
    await waitFor(async () =>
        expect(await stored(db)).toMatchObject(SMALL.footprint),
    );
    // The view has the new model
    await screen.findByRole("combobox", { name: "4.3 octaves · Rosewood" });
};

/** The test show is imperial */
const BIG_WIDTH = `8' 4"`;
const SMALL_WIDTH = `6' 11 7/8"`;

describeDbTests("an instrument given another size", (it) => {
    it("control: a width typed in the view shows at once, and a turn keeps it", async ({
        db,
        marchersAndPages: _,
    }) => {
        await editMarimba(db);
        expect(shown("Width")).toBe(BIG_WIDTH);
        type("Width", SMALL_WIDTH);
        await waitFor(() => expect(shown("Width")).toBe(SMALL_WIDTH));
        const { width } = await stored(db);
        expect(width).toBeCloseTo(SMALL.footprint.width, 2);
        type("Rotation", "15");
        await waitFor(async () => expect((await stored(db)).rotation).toBe(15));
        expect((await stored(db)).width).toBe(width);
    });

    it("shows the new size at once", async ({ db, marchersAndPages: _ }) => {
        await editMarimba(db);
        await chooseSmall(db);
        await waitFor(() => expect(shown("Width")).toBe(SMALL_WIDTH));
    });

    it("keeps the new size when it is turned next", async ({
        db,
        marchersAndPages: _,
    }) => {
        await editMarimba(db);
        await chooseSmall(db);
        await waitFor(() => expect(shown("Width")).toBe(SMALL_WIDTH));
        type("Rotation", "15");
        await waitFor(async () => expect((await stored(db)).rotation).toBe(15));
        expect(await stored(db)).toMatchObject(SMALL.footprint);
    });
});
