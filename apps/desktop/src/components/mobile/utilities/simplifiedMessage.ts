import tolgee from "@/global/singletons/Tolgee";
import { formatAndList } from "@/utilities/formatList";
import type { SimplifiedPart } from "./upload-fallback";

/** How many names a list in the message shows before "and N more" */
const NAMES_SHOWN = 3;

/** Names joined with the language's "and", the ones past the first three as "N more" */
function namesOf(parts: readonly SimplifiedPart[]): string {
    const names = parts.slice(0, NAMES_SHOWN).map((part) => part.name);
    const more = parts.length - names.length;
    if (more > 0)
        names.push(
            tolgee.t("mobileExport.revision.simplifiedMore", { count: more }),
        );
    return formatAndList(names);
}

/**
 * The one sentence an upload shows when parts the phone app learned last were left out
 * (`fitShowForUpload`): which props won't show on phones, and whose drill will look simpler
 * there. Null when nothing was left out.
 */
export function simplifiedOnPhonesMessage(
    result:
        | {
              simplified?: readonly SimplifiedPart[];
              partLeftOut?: boolean;
          }
        | undefined,
): string | null {
    const parts = result?.simplified ?? [];
    const missing = parts.filter((part) => part.removed);
    const simpler = parts.filter((part) => !part.removed);
    if (missing.length > 0 && simpler.length > 0)
        return tolgee.t("mobileExport.revision.missingAndSimplifiedOnPhones", {
            missing: namesOf(missing),
            missingCount: missing.length,
            simplified: namesOf(simpler),
            simplifiedCount: simpler.length,
        });
    if (missing.length > 0)
        return tolgee.t("mobileExport.revision.missingOnPhones", {
            names: namesOf(missing),
            count: missing.length,
        });
    if (simpler.length > 0)
        return tolgee.t("mobileExport.revision.simplifiedOnPhones", {
            names: namesOf(simpler),
            count: simpler.length,
        });
    if (result?.partLeftOut)
        return tolgee.t("mobileExport.revision.partSimplifiedOnPhones");
    return null;
}
