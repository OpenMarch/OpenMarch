/**
 * The fonts a PDF export loads, and the ones the web editor keeps on the device beforehand so an
 * export works offline. Both pick them from the show's texts the same way, so what was kept is what
 * an export asks for.
 */
import tolgee from "@/global/singletons/Tolgee";
import { isWebBuild } from "@/utilities/webBuild";
import { WEB_CHANNELS } from "../../../../web/protocol";
import { needsPdfFonts, type PdfFontFace } from "./pdfFonts";

const language = () => tolgee.getLanguage() ?? navigator.language;

const withShowName = async (texts: string[]) => [
    (await window.electron.getCurrentFilename()) ?? "",
    ...texts,
];

/** Translations the exports print: coordinates, sections, and the sheets' and charts' own words */
const PRINTED_KEYS =
    /^(coordinates|coordinateSheet|section)\.|^field\.audienceMark$|^exportCoordinates\.(\w*(Header|Section)|errorTitle|errorRendering|noMarcherPages|unknownError)$/;

/** Every word of the app's an export can print, in its language */
export function printedAppTexts(): string[] {
    const current = language();
    return tolgee
        .getAllRecords()
        .flatMap((record) =>
            record?.language === current
                ? Object.entries(record.data).flatMap(([key, text]) =>
                      PRINTED_KEYS.test(key) && typeof text === "string"
                          ? [text]
                          : [],
                  )
                : [],
        );
}

/**
 * The fonts for what an export prints, or undefined when Helvetica draws all of it. Throws if one
 * can't be loaded: its text would print as junk.
 *
 * @param printed everything the export prints
 * @param showTexts all the show's texts (`useShowTexts`), which decide between the Chinese,
 *   Japanese and Korean fonts
 */
export async function loadExportFonts(
    printed: string[],
    showTexts: string[],
): Promise<PdfFontFace[] | undefined> {
    if (!needsPdfFonts(printed)) return undefined;
    const show = await withShowName(showTexts);
    if (isWebBuild)
        return (await window.electron.invoke(
            WEB_CHANNELS.loadPdfFonts,
            printed,
            language(),
            show,
        )) as PdfFontFace[];
    const { loadPdfFonts } = await import("./pdfFontFiles");
    return loadPdfFonts(printed, language(), show);
}

/**
 * Web editor: downloads the fonts an export of this show would need that the app's offline copy
 * doesn't have. Does nothing for a show, and an app language, Helvetica can draw.
 */
export async function keepExportFonts(showTexts: string[]): Promise<void> {
    const show = await withShowName(showTexts);
    const texts = [...show, ...printedAppTexts()];
    if (!needsPdfFonts(texts)) return;
    await window.electron.invoke(
        WEB_CHANNELS.keepPdfFonts,
        texts,
        language(),
        show,
    );
}
