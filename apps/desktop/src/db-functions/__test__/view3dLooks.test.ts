import { expect } from "vitest";
import { describeDbTests, schema } from "@/test/base";
import { defaultVenueForKit } from "@/view3d/core/venueSettings";
import { performRedo, performUndo } from "../history";
import { getGroupLooks, updateGroupLooks } from "../view3dLooks";
import { getStoredVenueSettings, updateVenueSettings } from "../view3dVenue";

describeDbTests("view3dLooks", (it) => {
    it("changes one group and keeps the others, one undo step each", async ({
        db,
    }) => {
        expect(await getGroupLooks({ db })).toEqual({});
        await updateGroupLooks({ db, change: { hair: { guard: "up" } } });
        await updateGroupLooks({
            db,
            change: { hair: { frontEnsemble: "braid" } },
        });
        const both = { hair: { guard: "up", frontEnsemble: "braid" } };
        expect(await getGroupLooks({ db })).toEqual(both);
        await performUndo(db);
        expect(await getGroupLooks({ db })).toEqual({ hair: { guard: "up" } });
        await performRedo(db);
        expect(await getGroupLooks({ db })).toEqual(both);
    });

    it("and the venue leave each other alone", async ({ db }) => {
        await updateGroupLooks({ db, change: { hair: { guard: "up" } } });
        expect(await getStoredVenueSettings({ db })).toBeUndefined();
        const gym = defaultVenueForKit("gym");
        await updateVenueSettings({ db, settings: gym });
        expect(await getGroupLooks({ db })).toEqual({ hair: { guard: "up" } });
        expect(await getStoredVenueSettings({ db })).toEqual(gym);
    });

    it("keeps what only a later build reads", async ({ db }) => {
        await db.insert(schema.view3d_looks).values({
            id: 1,
            json_data: '{"gloves":"white","hair":{"guard":"mohawk"}}',
        });
        await updateGroupLooks({ db, change: { hair: { band: "down" } } });
        const row = await db.select().from(schema.view3d_looks).get();
        expect(JSON.parse(row!.json_data)).toEqual({
            gloves: "white",
            hair: { guard: "mohawk", band: "down" },
        });
    });

    it("refuses a bad change and reads a broken row as nothing picked", async ({
        db,
    }) => {
        await expect(
            updateGroupLooks({ db, change: { hair: { winds: "up" } } }),
        ).rejects.toThrow();
        await db
            .insert(schema.view3d_looks)
            .values({ id: 1, json_data: '{"hair":"up"}' });
        expect(await getGroupLooks({ db })).toEqual({});
    });
});
