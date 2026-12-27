/**
 * Getting a MusicXML score that didn't import right to us: the score picked for importing is
 * remembered for a music import report, and a failed import offers "Send us this score". In the
 * editor that's the failure toast's button; in the New show setup, whose dialog keeps toasts from
 * being pressed and the report drawer from being used, it's a dialog over the setup that leaves it
 * (asking first) before the drawer opens. Builds that can't send reports keep the plain toast.
 */
import { create } from "zustand";
import { toast } from "sonner";
import { T } from "@tolgee/react";
import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogTitle,
    Button,
} from "@openmarch/ui";
import { canSendReports, openMusicImportReport } from "@/feedback/openReport";
import { scoreFileProblem } from "@/feedback/scoreReportFiles";
import { reportMilestone } from "@/analytics/usageEvents";
import tolgee from "@/global/singletons/Tolgee";
import { ACTION_TOAST_DURATION_MS } from "@/components/ui/toastDurations";

/** Where the score was being imported */
export type MusicImportSource = "new show" | "edit music";

/**
 * Gets out of the way of the report drawer (leaves the New show setup), then calls `report`;
 * may not call it, if the person changes their mind
 */
export type LeaveForReport = (report: () => void) => void;

interface FailedImport {
    readonly detail: string;
    readonly fileName: string;
    readonly leaveForReport: LeaveForReport;
}

export const useMusicXmlImportNotices = create<{
    readonly failed: FailedImport | null;
}>(() => ({ failed: null }));

/**
 * Keeps the score just picked for importing, so a music import report can send it even if the
 * import fails or the window reloads. Picks that couldn't be sent aren't kept.
 */
export function rememberScoreForReport(file: File): void {
    if (!canSendReports || scoreFileProblem(file.name, file.size)) return;
    void file
        .arrayBuffer()
        .then((bytes) =>
            window.electron.report.rememberScoreFile({
                name: file.name,
                bytes: new Uint8Array(bytes),
            }),
        )
        .catch((error: unknown) =>
            console.warn("Couldn't keep the score for a report", error),
        );
}

/**
 * A MusicXML import failed: "Couldn't import the MusicXML file", with "Send us this score" in
 * builds that can send reports. Pass `leaveForReport` when a modal dialog (the New show setup) is
 * open: the toast can't be pressed there, so a dialog asks instead.
 */
export function musicXmlImportFailed({
    error,
    fileName,
    source,
    leaveForReport,
}: {
    error: unknown;
    fileName: string;
    source: MusicImportSource;
    leaveForReport?: LeaveForReport;
}): void {
    const message = tolgee.t("music.importError");
    console.error(message, error);
    reportMilestone("music import failed", { source });
    if (canSendReports && leaveForReport) {
        useMusicXmlImportNotices.setState({
            failed: {
                detail: error instanceof Error ? error.message : String(error),
                fileName,
                leaveForReport,
            },
        });
        return;
    }
    toast.error(message, {
        id: `error:${message}`,
        ...(canSendReports
            ? {
                  duration: ACTION_TOAST_DURATION_MS,
                  action: {
                      label: tolgee.t("music.importFailed.send"),
                      onClick: openMusicImportReport,
                  },
              }
            : {}),
    });
}

/** The dialog after a failed MusicXML import in the New show setup */
export function MusicXmlImportFailedDialog() {
    const failed = useMusicXmlImportNotices((s) => s.failed);
    if (!failed) return null;
    const close = () => useMusicXmlImportNotices.setState({ failed: null });
    const send = () => {
        close();
        failed.leaveForReport(openMusicImportReport);
    };
    return (
        <AlertDialog
            open
            onOpenChange={(open) => {
                if (!open) close();
            }}
        >
            <AlertDialogContent
                className="max-w-[30rem]"
                data-testid="musicxml-import-failed"
            >
                <AlertDialogTitle>
                    <T
                        keyName="music.importFailed.title"
                        params={{ fileName: failed.fileName }}
                    />
                </AlertDialogTitle>
                <AlertDialogDescription>
                    <span className="flex flex-col gap-8">
                        <span>
                            <T keyName="music.importFailed.body" />
                        </span>
                        <span className="text-sub text-text-subtitle font-mono break-words select-text">
                            {failed.detail}
                        </span>
                    </span>
                </AlertDialogDescription>
                <div className="flex justify-end gap-8">
                    <Button variant="secondary" onClick={close}>
                        <T keyName="music.importFailed.notNow" />
                    </Button>
                    <Button onClick={send}>
                        <T keyName="music.importFailed.send" />
                    </Button>
                </div>
            </AlertDialogContent>
        </AlertDialog>
    );
}
