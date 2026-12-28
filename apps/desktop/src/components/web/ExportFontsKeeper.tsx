import { useEffect } from "react";
import { useTolgee } from "@tolgee/react";
import { keepExportFonts } from "@/components/exporting/utils/exportFonts";
import { useShowTexts } from "@/components/exporting/useShowTexts";

/** After the show opens or its text changes, once things have settled */
const DELAY_MS = 5000;

/**
 * Web editor kept on the device (ADR 0028): its offline copy leaves out the Japanese, Chinese and
 * Korean fonts, which are large, so this downloads the parts the open show uses, for exporting it
 * offline later. Quiet: an export says so if a font it needs isn't there.
 */
export default function ExportFontsKeeper() {
    const texts = useShowTexts();
    const language = useTolgee(["language"]).getLanguage();
    useEffect(() => {
        if (!texts) return;
        const keep = () => {
            if (!navigator.onLine) return;
            keepExportFonts(texts).catch((error: unknown) =>
                console.warn("Couldn't keep the fonts for exports", error),
            );
        };
        const timer = setTimeout(keep, DELAY_MS);
        window.addEventListener("online", keep);
        return () => {
            clearTimeout(timer);
            window.removeEventListener("online", keep);
        };
    }, [texts, language]);
    return null;
}
