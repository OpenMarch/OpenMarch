import { afterAll, describe, expect, it } from "vitest";
import tolgee from "@/global/singletons/Tolgee";
import { ReadableCoords } from "@/global/classes/ReadableCoords";
import FieldPropertiesTemplates from "@/global/classes/FieldProperties.templates";
import { printedAppTexts } from "../exportFonts";
import { pdfFontFilesFor } from "../pdfFontFiles";

describe("printedAppTexts", () => {
    afterAll(() => tolgee.changeLanguage("en"));

    it.each(["ja", "zh-Hans", "zh-Hant", "th"])(
        "covers the fonts of every coordinate printed in %s",
        async (language) => {
            await tolgee.changeLanguage(language);
            const field =
                FieldPropertiesTemplates.HIGH_SCHOOL_FOOTBALL_FIELD_NO_END_ZONES;
            ReadableCoords.setFieldProperties(field);
            const coordinates: string[] = [];
            for (let x = -40; x < field.width + 40; x += 37)
                for (let y = -40; y < field.height + 40; y += 41) {
                    const at = new ReadableCoords({
                        x,
                        y,
                        roundingDenominator: 4,
                    });
                    coordinates.push(
                        at.toString(),
                        at.toTerseStringX(),
                        at.toTerseStringY(),
                        at.toVerboseStringX(),
                        at.toVerboseStringY(),
                    );
                }
            const show = JSON.stringify(field);
            const ids = (texts: string[]) =>
                pdfFontFilesFor(texts, language, []).map(({ id }) => id);
            const kept = new Set(ids([...printedAppTexts(), show]));
            const needed = ids([
                ...coordinates,
                tolgee.t("field.audienceMark"),
            ]);
            expect(needed.length).toBeGreaterThan(0);
            expect(needed.filter((id) => !kept.has(id))).toEqual([]);
        },
    );
});
