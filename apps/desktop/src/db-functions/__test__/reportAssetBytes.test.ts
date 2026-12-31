import { expect } from "vitest";
import { describeDbTests, schema } from "@/test/base";
import { addShowAssetInTransaction } from "../showAssets";
import {
    getReportAssetBytes,
    hasReportAssets,
    reportAssetTotal,
} from "../reportAssetBytes";

/** What "Include models and images" adds to a report copy (fork #1112). */

describeDbTests("getReportAssetBytes", (it) => {
    it("is all zero for a show with no models, artwork, field image or figures", async ({
        db,
    }) => {
        const bytes = await getReportAssetBytes({ db });
        expect(bytes).toEqual({
            models: 0,
            artwork: 0,
            fieldImage: 0,
            figures: 0,
        });
        expect(reportAssetTotal(bytes)).toBe(0);
        expect(hasReportAssets(bytes)).toBe(false);
    });

    it("has nothing to offer when the show only has figures the app baked", async ({
        db,
    }) => {
        await db.insert(schema.performer_figures).values({
            fingerprint: "a".repeat(64),
            image: new Uint8Array(50),
            layout: "{}",
        });
        const bytes = await getReportAssetBytes({ db });
        expect(bytes.figures).toBe(50);
        expect(hasReportAssets(bytes)).toBe(false);
    });

    it("counts a field image alone, so a floor or tarp picture can opt in", async ({
        db,
    }) => {
        await db
            .insert(schema.field_properties)
            .values({ id: 1, json_data: "{}", image: new Uint8Array(700) })
            .onConflictDoUpdate({
                target: schema.field_properties.id,
                set: { image: new Uint8Array(700) },
            });
        const bytes = await getReportAssetBytes({ db });
        expect(bytes.fieldImage).toBe(700);
        expect(reportAssetTotal(bytes)).toBe(700);
        expect(hasReportAssets(bytes)).toBe(true);
    });

    it("sums model files, artwork, the field image and figures", async ({
        db,
    }) => {
        await db.transaction(async (tx) =>
            addShowAssetInTransaction({
                tx,
                asset: {
                    kind: "model",
                    name: "Marimba",
                    parts: { model: new Uint8Array(1000) },
                    sidecar: {},
                    credits: { license: "CC0-1.0" },
                },
            }),
        );
        await db.insert(schema.view3d_silk_artwork).values({
            name: "flag.png",
            data: new Uint8Array(300),
            width: 8,
            height: 8,
        });
        await db
            .insert(schema.field_properties)
            .values({ id: 1, json_data: "{}", image: new Uint8Array(700) })
            .onConflictDoUpdate({
                target: schema.field_properties.id,
                set: { image: new Uint8Array(700) },
            });
        await db.insert(schema.performer_figures).values({
            fingerprint: "a".repeat(64),
            image: new Uint8Array(50),
            layout: "{}",
        });
        const bytes = await getReportAssetBytes({ db });
        expect(bytes).toEqual({
            models: 1000,
            artwork: 300,
            fieldImage: 700,
            figures: 50,
        });
        expect(reportAssetTotal(bytes)).toBe(2050);
        expect(hasReportAssets(bytes)).toBe(true);
    });
});
