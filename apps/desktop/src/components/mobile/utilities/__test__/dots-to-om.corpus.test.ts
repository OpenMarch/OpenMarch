import fs from "fs";
import os from "os";
import path from "path";
import { afterEach, expect, it as plainIt } from "vitest";
import { FieldProperties } from "@openmarch/core";
import {
    readOpenMarchShow,
    toOpenMarchFile,
    toOpenMarchJson,
    type OpenMarchShowData,
} from "@openmarch/schema";
import { betterSqliteTestWithProxy, getTempDotsPath } from "@/test/base";
import type { DB } from "@/global/database/db";
import * as DatabaseServices from "@/../electron/database/database.services";
import type { ConvertOnOpenDialogs } from "@/../electron/main/convertOnOpenFlow";
import { openShowFile } from "@/../electron/main/openShow";
import { FieldPropertiesSchema } from "@/components/field/fieldPropertiesSchema";
import { stopTimelineResolver } from "@/timeline/timelineStore";
import { exportOpenMarchShow } from "../dots-to-om";
import { stepAxesOf } from "../exact-paths-export";
import { compareWithApp, type ParityReport } from "./showParity";

/**
 * The props and cues export over a set of real shows, opt-in: each show is converted as the app
 * opens it, exported, and checked. No export may throw; the file must read back; anything the
 * upload fallback left out is counted, with why; the file's size is compared with the same
 * file without the new fields; and the show is played with `showStateAt` against the app
 * (`showParity.ts`). A report per show goes to `OM_PROPS_REPORT`, and the exports
 * (`<show>.new.om`, plain JSON) to `OM_PROPS_FILES`.
 *
 *     OM_PROPS_CORPUS=/a.dots:/b.dots OM_PROPS_REPORT=/tmp/report.json OM_PROPS_FILES=/tmp/om \
 *         pnpm --dir apps/desktop exec vitest run src/components/mobile/utilities/__test__/dots-to-om.corpus.test.ts
 */

const INPUTS = (process.env.OM_PROPS_CORPUS ?? "").split(":").filter(Boolean);
const REPORT = process.env.OM_PROPS_REPORT ?? "";
const FILES = process.env.OM_PROPS_FILES ?? "";
const MIGRATIONS = path.resolve(
    __dirname,
    "../../../../../electron/database/migrations",
);

const noDialogs: ConvertOnOpenDialogs = {
    whilePreparing: (work) => work(undefined),
    backupFailed: async () => {},
    conversionFailed: async () => {},
};

async function openOnce(file: string, confirmed: boolean) {
    const result = await openShowFile(
        file,
        false,
        { migrationsFolder: MIGRATIONS, dialogs: () => noDialogs },
        { conversionConfirmed: confirmed },
    );
    result.db?.close();
    if (result.sqlSuspension !== undefined)
        DatabaseServices.resumeSqlProxy(result.sqlSuspension);
    DatabaseServices.forceResumeSqlProxy();
    DatabaseServices.closePersistentConnection();
    DatabaseServices.setDbPath("", false);
    return result.status;
}

/** Copies `input` and opens it through the main process's open path, converting if it asks. */
async function convertedShow(input: string): Promise<string> {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "openmarch-om-props-"));
    const file = path.join(dir, path.basename(input));
    fs.copyFileSync(input, file);
    let status = await openOnce(file, false);
    if (status !== 200) status = await openOnce(file, true);
    expect(status).toBe(200);
    return file;
}

interface ShowReport {
    show: string;
    performers: number;
    props: number;
    facingEntries: number;
    visibleEntries: number;
    propExactPaths: number;
    simplified: number;
    partLeftOut: boolean;
    reasons: string[];
    skippedOnRead: number;
    exportMs: number;
    bytes: {
        json: number;
        jsonWithout: number;
        gzip: number;
        gzipWithout: number;
    };
    parity: ParityReport;
}
const reports: ShowReport[] = [];

const withoutNew = (show: OpenMarchShowData): OpenMarchShowData => {
    const { props: _p, facing: _f, visible: _v, ...rest } = show;
    return rest as OpenMarchShowData;
};

afterEach(() => stopTimelineResolver());

if (INPUTS.length === 0)
    plainIt.skip("set OM_PROPS_CORPUS to run the corpus", () => {});

for (const input of INPUTS) {
    const name = path.basename(input, ".dots");
    const it = betterSqliteTestWithProxy.extend<{ show: string }>({
        show: async ({ task }, use) => {
            const file = await convertedShow(input);
            fs.copyFileSync(file, getTempDotsPath(task));
            fs.rmSync(path.dirname(file), { recursive: true, force: true });
            await use(name);
        },
    });

    it(`${name}: exports props and cues, and plays as the app shows it`, async ({
        show,
        db,
    }) => {
        const started = performance.now();
        const exported = await exportOpenMarchShow(db as unknown as DB);
        const exportMs = performance.now() - started;
        const json = toOpenMarchJson(exported.show);
        if (FILES) fs.writeFileSync(path.join(FILES, `${show}.new.om`), json);
        const read = readOpenMarchShow(JSON.parse(json));
        expect(read.success).toBe(true);
        const data = read.success ? read.data : exported.show;

        const row = await db.query.field_properties.findFirst();
        const axes = stepAxesOf(
            new FieldProperties(
                FieldPropertiesSchema.parse(JSON.parse(row!.json_data)),
            ),
        );
        const parity = await compareWithApp({
            db,
            show: data,
            axes,
            step: 240,
        });
        const gzip = async (s: OpenMarchShowData) =>
            (await toOpenMarchFile(s, { compressed: true })).byteLength;
        reports.push({
            show,
            performers: data.performers.length,
            props: data.props?.items.length ?? 0,
            facingEntries: data.facing?.length ?? 0,
            visibleEntries: data.visible?.length ?? 0,
            propExactPaths: data.props?.exactPaths?.length ?? 0,
            simplified: exported.simplified.length,
            partLeftOut: exported.partLeftOut,
            reasons: exported.reasons,
            skippedOnRead: read.skipped.length,
            exportMs,
            bytes: {
                json: json.length,
                jsonWithout: toOpenMarchJson(withoutNew(exported.show)).length,
                gzip: await gzip(exported.show),
                gzipWithout: await gzip(withoutNew(exported.show)),
            },
            parity,
        });
        if (REPORT) fs.writeFileSync(REPORT, JSON.stringify(reports, null, 2));
    }, 1_800_000);
}
