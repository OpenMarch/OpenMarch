/**
 * What a bug report's "Include models and images" switch adds to the copy (fork
 * #1112): the model files, silk artwork, the field's backdrop image and baked performer figures.
 * Read in bytes so the form can say how much they add.
 */
import { sql } from "drizzle-orm";
import { schema } from "@/global/database/db";
import type { DbConnection, DbTransaction } from "./types";

export interface ReportAssetBytes {
    readonly models: number;
    readonly artwork: number;
    readonly fieldImage: number;
    readonly figures: number;
}

export const reportAssetTotal = (bytes: ReportAssetBytes): number =>
    bytes.models + bytes.artwork + bytes.fieldImage + bytes.figures;

/**
 * Whether the show holds anything the switch is for. Baked figures alone don't count: the app makes
 * them itself, so a show nothing was brought into can have them.
 */
export const hasReportAssets = (bytes: ReportAssetBytes): boolean =>
    bytes.models + bytes.artwork + bytes.fieldImage > 0;

/** Bytes of each kind of picture or model file the show holds; zero where it has none. */
export async function getReportAssetBytes({
    db,
}: {
    db: DbConnection | DbTransaction;
}): Promise<ReportAssetBytes> {
    const total = async (column: unknown, table: unknown) =>
        Number(
            (
                await db
                    .select({
                        n: sql<number>`coalesce(sum(length(${column})), 0)`,
                    })
                    // The table is any of the schema's; the select shape is the same
                    .from(table as typeof schema.show_asset_blobs)
                    .get()
            )?.n ?? 0,
        );
    const [models, artwork, fieldImage, figures] = await Promise.all([
        total(schema.show_asset_blobs.data, schema.show_asset_blobs),
        total(schema.view3d_silk_artwork.data, schema.view3d_silk_artwork),
        total(schema.field_properties.image, schema.field_properties),
        total(schema.performer_figures.image, schema.performer_figures),
    ]);
    return { models, artwork, fieldImage, figures };
}
