/**
 * What a drill import says when it's done, while drill import is in preview:
 * - It failed: a dialog that asks for the drill ("Send us this drill"), since there's nothing
 *   else to do anyway.
 * - It worked: a card that stays until answered ("Looks right" / "Something's wrong") but
 *   doesn't block the field, so the drill can be checked against the other app's charts.
 * Both open the report drawer on a drill import report. Builds that can't send reports keep
 * the old toasts, which point at Discord and the support address.
 */
import { create } from "zustand";
import { toast } from "sonner";
import { T, useTranslate } from "@tolgee/react";
import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogTitle,
    Button,
} from "@openmarch/ui";
import { XIcon } from "@phosphor-icons/react";
import { canSendReports, openDrillImportReport } from "@/feedback/openReport";
import { reportMilestone } from "@/analytics/usageEvents";
import { noteDrillImport } from "@/feedback/editorDiagnostics";
import {
    DrillImportPreviewBadge,
    withDrillImportHelp,
} from "./DrillImportPreview";

/** Where the drill was being brought in */
export type DrillImportSource = "new show" | "add drill";

interface FailedImport {
    readonly message: string;
    readonly fileName: string | null;
    readonly source: DrillImportSource;
    /**
     * The drill is from an older version of its app, which the person can save again: nothing
     * for us to fix, so the dialog says what to do and doesn't ask for the drill
     */
    readonly olderFormat?: boolean;
    /** Run before the report drawer opens, e.g. closing a dialog that would sit over it */
    readonly beforeReport?: () => void;
}

interface ImportToCheck {
    /** That it worked, then what else to say about it, as sentences */
    readonly lines: readonly string[];
    /** Something came in approximately or was left out (`somethingNotExact`) */
    readonly approximations: boolean;
    readonly source: DrillImportSource;
}

export const useDrillImportNotices = create<{
    readonly failed: FailedImport | null;
    readonly check: ImportToCheck | null;
}>(() => ({ failed: null, check: null }));

const extensionOf = (fileName: string | null) =>
    /\.(drl|3dz|3dj)$/i.exec(fileName ?? "")?.[1]?.toLowerCase() ?? "unknown";

/** Whether a drill file failed to read only because an older version of its app saved it */
export const isOlderDrillFormat = (error: unknown): boolean =>
    error instanceof Error && error.name === "OlderDrillFormatError";

/** Two messages as one, with the first ended as a sentence */
export const joinSentences = (first: string, second: string): string => {
    const a = first.trim();
    return `${a}${/[.!?:。！？：]$/.test(a) ? "" : "."} ${second.trim()}`;
};

/** A drill import failed: ask for the drill, or (no reports in this build) say where to send it. */
export function drillImportFailed(failed: FailedImport): void {
    // Sent with the report's diagnostics, so we see the error the person saw
    noteDrillImport(
        `failed (${failed.source}, ${extensionOf(failed.fileName)}): ${failed.message}`,
    );
    reportMilestone("drill import failed", {
        source: failed.source,
        format: extensionOf(failed.fileName),
    });
    if (failed.olderFormat) {
        // The person can fix this themselves: say how, and ask for nothing
        useDrillImportNotices.setState({ failed });
        return;
    }
    if (!canSendReports) {
        const message = withDrillImportHelp(failed.message);
        toast.error(message, { id: `error:${message}` });
        return;
    }
    useDrillImportNotices.setState({ failed });
}

/** A drill import worked: ask whether it looks right, or (no reports in this build) say so in a toast. */
export function checkDrillImport(check: ImportToCheck): void {
    // Sent with the report's diagnostics: which pages were approximate, what was skipped
    noteDrillImport(`imported (${check.source}): ${check.lines.join(" ")}`);
    if (!canSendReports) {
        if (check.lines.length > 0)
            toast.info(check.lines.join(" "), { duration: 20_000 });
        return;
    }
    useDrillImportNotices.setState({ check });
}

/** The dialog after a failed drill import */
export function DrillImportFailedDialog() {
    const failed = useDrillImportNotices((s) => s.failed);
    if (!failed) return null;
    const close = () => useDrillImportNotices.setState({ failed: null });
    const send = () => {
        close();
        failed.beforeReport?.();
        openDrillImportReport();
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
                data-testid="drill-import-failed"
            >
                <AlertDialogTitle>
                    <span className="flex items-center gap-8">
                        {failed.fileName ? (
                            <T
                                keyName="drillImport.failed.title"
                                params={{ fileName: failed.fileName }}
                            />
                        ) : (
                            <T keyName="drillImport.failed.titleNoFile" />
                        )}
                        {!failed.olderFormat && <DrillImportPreviewBadge />}
                    </span>
                </AlertDialogTitle>
                <AlertDialogDescription>
                    {failed.olderFormat ? (
                        <span className="select-text">{failed.message}</span>
                    ) : (
                        <span className="flex flex-col gap-8">
                            <span>
                                <T keyName="drillImport.failed.body" />
                            </span>
                            <span className="text-sub text-text-subtitle font-mono break-words select-text">
                                {failed.message}
                            </span>
                        </span>
                    )}
                </AlertDialogDescription>
                <div className="flex justify-end gap-8">
                    {failed.olderFormat ? (
                        <Button onClick={close}>
                            <T keyName="drillImport.failed.ok" />
                        </Button>
                    ) : (
                        <>
                            <Button variant="secondary" onClick={close}>
                                <T keyName="drillImport.failed.notNow" />
                            </Button>
                            <Button onClick={send}>
                                <T keyName="drillImport.failed.send" />
                            </Button>
                        </>
                    )}
                </div>
            </AlertDialogContent>
        </AlertDialog>
    );
}

/** The card after a drill import that worked, until it's answered or closed */
export function DrillImportCheckCard() {
    const { t } = useTranslate();
    const check = useDrillImportNotices((s) => s.check);
    if (!check) return null;
    const answer = (answer: "looks right" | "something wrong" | "closed") => {
        reportMilestone("drill import checked", {
            answer,
            source: check.source,
            approximations: check.approximations,
        });
        useDrillImportNotices.setState({ check: null });
        if (answer === "something wrong") openDrillImportReport();
    };
    return (
        <section
            role="status"
            aria-label={t("drillImport.check.title")}
            data-testid="drill-import-check"
            className="border-accent bg-bg-1 text-text rounded-6 fixed right-16 bottom-16 z-40 flex w-[22rem] max-w-[calc(100vw-2rem)] flex-col gap-8 border p-16 shadow-xl"
        >
            <div className="flex items-start gap-8">
                <span className="text-body flex flex-1 items-center gap-8 font-medium">
                    <T keyName="drillImport.check.title" />
                    <DrillImportPreviewBadge />
                </span>
                <button
                    type="button"
                    onClick={() => answer("closed")}
                    aria-label={t("drillImport.check.close")}
                    title={t("drillImport.check.close")}
                    className="text-text-subtitle hover:text-text hover:bg-fg-1 rounded-6 touch:size-44 flex size-24 shrink-0 items-center justify-center"
                >
                    <XIcon size={16} />
                </button>
            </div>
            {check.lines.map((line) => (
                <p key={line} className="text-sub">
                    {line}
                </p>
            ))}
            <p className="text-sub text-text-subtitle">
                <T keyName="drillImport.check.body" />
            </p>
            <div className="flex justify-end gap-8 pt-4">
                <Button
                    variant="secondary"
                    size="compact"
                    onClick={() => answer("looks right")}
                >
                    <T keyName="drillImport.check.looksRight" />
                </Button>
                <Button
                    size="compact"
                    onClick={() => answer("something wrong")}
                >
                    <T keyName="drillImport.check.somethingWrong" />
                </Button>
            </div>
        </section>
    );
}
