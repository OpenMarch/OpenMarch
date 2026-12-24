/**
 * The end of the Performers tab: starts new shows with this show's looks
 * (`lookDefaults.ts`), says when they do, and stops it.
 */
import { useQuery } from "@tanstack/react-query";
import { useTranslate } from "@tolgee/react";
import { Button } from "@openmarch/ui";
import { groupLooksQueryOptions } from "@/hooks/queries/useGroupLooks";
import {
    looksOf,
    saveLookDefaults,
    useLookDefaults,
    sameLooks,
} from "../lookDefaults";
import { useVenueRequest } from "./VenueControls";

export function LookDefaults() {
    const { t } = useTranslate();
    const { settings } = useVenueRequest();
    const saved = useLookDefaults();
    const { data: groupLooks } = useQuery(groupLooksQueryOptions());
    if (!settings || !groupLooks) return null;
    const looks = looksOf(settings, groupLooks);
    const same = !!saved && sameLooks(looks, saved);
    return (
        <div
            className="border-stroke flex flex-col items-start gap-6 border-t pt-12"
            data-testid="view3d-look-defaults"
        >
            {saved && (
                <div className="flex w-full items-center justify-between gap-12">
                    <p className="text-sub text-text/60" role="status">
                        {same
                            ? t("view3d.lookDefaults.saved")
                            : t("view3d.lookDefaults.other")}
                    </p>
                    <Button
                        variant="secondary"
                        size="compact"
                        onClick={() => saveLookDefaults(null)}
                        data-testid="view3d-look-defaults-stop"
                    >
                        {t("view3d.lookDefaults.stop")}
                    </Button>
                </div>
            )}
            {!same && (
                <Button
                    variant="secondary"
                    size="compact"
                    onClick={() => saveLookDefaults(looks)}
                    data-testid="view3d-look-defaults-use"
                >
                    {t("view3d.lookDefaults.use")}
                </Button>
            )}
            {settings.uniformArtwork !== undefined && (
                <p className="text-sub text-text/60">
                    {t("view3d.lookDefaults.customUniform")}
                </p>
            )}
        </div>
    );
}
