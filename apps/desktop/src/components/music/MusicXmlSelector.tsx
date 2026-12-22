import { useRef } from "react";
import { reportMilestone } from "@/analytics/usageEvents";
import { touchSafeAccept } from "@/utilities/fileAccept";
import { toast } from "sonner";
import { Button } from "@openmarch/ui";
import { T, useTranslate } from "@tolgee/react";
import { useTimingObjects } from "@/hooks";
import { useImportMusicXml, type ImportResult } from "./MusicXmlImport";
import { useMusicXmlChecksStore } from "@/stores/MusicXmlChecksStore";
import tolgee from "@/global/singletons/Tolgee";
import { ACTION_TOAST_DURATION_MS } from "@/components/ui/toastDurations";
import { canSendReports, openMusicImportReport } from "@/feedback/openReport";
import {
    rememberScoreForReport,
    type LeaveForReport,
} from "./MusicXmlImportNotices";

/** The toast that offers an import's checks; a new import replaces it. */
const CHECKS_TOAST_ID = "musicxml-import-checks";

/**
 * Say how an import went: a success toast, or one that offers the checks (what the importer
 * guessed or couldn't read), kept until dismissed. One at a time: a new import's replaces it.
 * The success toast, like the checks' list, offers "Something's wrong?" (a music import report).
 */
export function showMusicXmlImportResult(
    fileName: string,
    result: Pick<ImportResult, "message" | "checks">,
) {
    const { checks } = result;
    reportMilestone("music imported", {
        kind: "musicxml",
        checks: checks.length,
        source: "editor",
    });
    if (checks.length === 0) {
        toast.dismiss(CHECKS_TOAST_ID);
        toast.success(
            result.message,
            canSendReports
                ? {
                      duration: ACTION_TOAST_DURATION_MS,
                      action: {
                          label: tolgee.t("music.importSomethingWrong"),
                          onClick: openMusicImportReport,
                      },
                  }
                : undefined,
        );
        return;
    }
    // The same id updates an open checks toast in place (dismissing it first would remove the
    // new one too)
    toast.warning(result.message, {
        id: CHECKS_TOAST_ID,
        description: tolgee.t("music.importChecksCount", {
            count: checks.length,
        }),
        duration: Infinity,
        action: {
            label: tolgee.t("music.importChecksShow"),
            // This import's checks, whatever was imported since
            onClick: () =>
                useMusicXmlChecksStore.getState().showChecks(fileName, checks),
        },
    });
}

/**
 * The New show setup's MusicXML import. `leaveForReport` leaves the setup, for a failed import's
 * "Send us this score".
 */
export default function MusicXmlSelector({
    leaveForReport,
}: {
    leaveForReport?: LeaveForReport;
}) {
    const fileInputRef = useRef<HTMLInputElement>(null);
    const { t } = useTranslate();
    const { measures, pages: allPages, beats: allBeats } = useTimingObjects();

    const importMusicXmlMutation = useImportMusicXml({ leaveForReport });

    // XML import handler
    const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        if (!file) return;
        // As soon as it's picked, so a score that fails to import can be reported too
        rememberScoreForReport(file);

        try {
            if (!allPages || !allBeats) {
                toast.error(t("music.importDataMissing"));
                return;
            }
            const result = await importMusicXmlMutation.mutateAsync({
                file,
                allPages,
                measures,
                allBeats,
            });
            if (result.success) showResult(file.name, result);
        } catch {
            // The mutation's onError already logged the error and showed a toast
        } finally {
            // Clear the file input, so picking the same file again imports it again
            if (fileInputRef.current) fileInputRef.current.value = "";
        }
    };

    const showResult = (fileName: string, result: ImportResult) =>
        showMusicXmlImportResult(fileName, result);

    return (
        <div className="mt-8 flex items-center gap-8 px-12">
            <label className="text-body text-text/80 w-full">
                <T keyName="music.importLabel" />
            </label>
            <input
                ref={fileInputRef}
                type="file"
                accept={touchSafeAccept(".xml,.musicxml,.mxl")}
                className="hidden"
                onChange={handleFileChange}
            />
            <Button
                onClick={() => fileInputRef.current?.click()}
                disabled={importMusicXmlMutation.isPending}
                className="whitespace-nowrap"
            >
                {importMusicXmlMutation.isPending
                    ? t("music.importing")
                    : t("music.importButton")}
            </Button>
        </div>
    );
}
