import { useEffect, useState } from "react";
import { T } from "@tolgee/react";
import { AlertDialogAction, AlertDialogCancel, Button } from "@openmarch/ui";
import { useAlertModalStore } from "@/stores/AlertModalStore";
import { FILE_TOO_NEW_STATUS } from "@om-electron/database/fileVersion";
import {
    NEEDS_CONVERSION_STATUS,
    OPEN_STOPPED_STATUS,
} from "@om-electron/database/convertOnOpenGate";
import { LEFTOVER_JOURNAL_STATUS } from "@om-electron/database/leftoverJournalStatus";
import { siteUrl } from "@/global/siteUrl";

const FILE_ERROR_GUIDE_URLS = {
    forbidden: siteUrl(
        "/troubleshooting/file-errors/#invalid-file-permissions-error",
    ),
    notFound: siteUrl("/troubleshooting/file-errors/#file-not-found-error"),
    server: siteUrl("/troubleshooting/file-errors/#server-error"),
    default: siteUrl(
        "/troubleshooting/file-errors/#unable-to-open-file-error-or-render-failure",
    ),
    syncFolder: siteUrl(
        "/troubleshooting/file-errors/#shows-in-a-synced-folder",
    ),
} as const;

function ReferToGuide({ guideUrl }: { guideUrl: string }) {
    return (
        <span>
            <T
                keyName="fileAccessDialogError.referToGuide"
                params={{
                    link: () => (
                        <a
                            href={guideUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="text-accent underline"
                        >
                            <T keyName="fileAccessDialogError.guideLinkText" />
                        </a>
                    ),
                }}
            />
        </span>
    );
}

/**
 * Names the leftover journal that stopped the open, once the main process says which, and says
 * so when the show is in a cloud-synced folder, the likely reason the journal was left.
 */
function LeftoverJournalDescription() {
    const [name, setName] = useState<string | null>(null);
    const [syncService, setSyncService] = useState<string | null>(null);
    useEffect(() => {
        let unmounted = false;
        void window.electron.getLeftoverJournal?.().then((journal) => {
            if (!unmounted) setName(journal);
        });
        void window.electron
            .getCloudSyncFolder?.()
            .then((folder) => {
                if (!unmounted) setSyncService(folder?.service ?? null);
            })
            .catch(() => {});
        return () => {
            unmounted = true;
        };
    }, []);
    return (
        <>
            <T
                keyName="fileAccessDialogError.leftoverJournal.description"
                params={{ name: name ?? "-journal" }}
            />
            {syncService && (
                <span className="mt-8 block">
                    <T
                        keyName="fileAccessDialogError.leftoverJournal.syncFolder"
                        params={{ service: syncService }}
                    />{" "}
                    <ReferToGuide guideUrl={FILE_ERROR_GUIDE_URLS.syncFolder} />
                </span>
            )}
        </>
    );
}

/** Cancel, or recover the show from the leftover journal (it goes to the backups). */
function LeftoverJournalActions({ close }: { close: () => void }) {
    return (
        <div className="flex justify-end gap-8">
            <AlertDialogCancel>
                <Button variant="secondary" onClick={close}>
                    <T keyName="fileAccessDialogError.leftoverJournal.cancel" />
                </Button>
            </AlertDialogCancel>
            <AlertDialogAction>
                <Button
                    variant="primary"
                    onClick={() => {
                        close();
                        void window.electron.recoverLeftoverJournal?.();
                    }}
                >
                    <T keyName="fileAccessDialogError.leftoverJournal.recover" />
                </Button>
            </AlertDialogAction>
        </div>
    );
}

/**
 * Registers a listener for load file responses and shows an alert dialog
 * when file loading fails (403, 404, 500, or other errors). A leftover journal
 * (`LEFTOVER_JOURNAL_STATUS`) also offers to recover the show from it.
 */
export function useLoadFileErrorHandler() {
    const { setTitle, setContent, setActions, setOpen } = useAlertModalStore();

    useEffect(() => {
        const explain = (resCode: number) => {
            // OPEN_STOPPED_STATUS: the main process already showed a dialog (convert on open);
            // NEEDS_CONVERSION_STATUS: ConvertShowDialog asks the person.
            if (
                resCode !== 200 &&
                resCode !== OPEN_STOPPED_STATUS &&
                resCode !== NEEDS_CONVERSION_STATUS
            ) {
                // Only the leftover-journal refusal has its own buttons; the rest just close.
                setActions(undefined);
                switch (resCode) {
                    case 403:
                        setTitle("fileAccessDialogError.forbidden.title");
                        setContent(
                            <>
                                <T keyName="fileAccessDialogError.forbidden.description" />
                                <ReferToGuide
                                    guideUrl={FILE_ERROR_GUIDE_URLS.forbidden}
                                />
                            </>,
                        );
                        break;
                    case 404:
                        setTitle("fileAccessDialogError.notFound.title");
                        setContent(
                            <>
                                <T keyName="fileAccessDialogError.notFound.description" />
                                <ReferToGuide
                                    guideUrl={FILE_ERROR_GUIDE_URLS.notFound}
                                />
                            </>,
                        );
                        break;
                    case FILE_TOO_NEW_STATUS:
                        setTitle("fileAccessDialogError.tooNew.title");
                        setContent(
                            <T keyName="fileAccessDialogError.tooNew.description" />,
                        );
                        break;
                    case LEFTOVER_JOURNAL_STATUS:
                        setTitle("fileAccessDialogError.leftoverJournal.title");
                        setContent(<LeftoverJournalDescription />);
                        setActions(
                            <LeftoverJournalActions
                                close={() => setOpen(false)}
                            />,
                        );
                        break;
                    case 500:
                        setTitle("fileAccessDialogError.server.title");
                        setContent(
                            <>
                                <T keyName="fileAccessDialogError.server.description" />
                                <ReferToGuide
                                    guideUrl={FILE_ERROR_GUIDE_URLS.server}
                                />
                            </>,
                        );
                        break;
                    default:
                        setTitle("fileAccessDialogError.default.title");
                        setContent(
                            <>
                                <T keyName="fileAccessDialogError.default.description" />
                                <ReferToGuide
                                    guideUrl={FILE_ERROR_GUIDE_URLS.default}
                                />
                            </>,
                        );
                }

                setOpen(true);
            }
        };
        const unsubscribe = window.electron.onLoadFileResponse(explain);
        // A show refused before this page loaded. Taking it clears it, so it's explained even if
        // this effect was cleaned up meanwhile, as StrictMode does; the alert outlives the effect.
        void window.electron.takeLoadFileRefusal?.().then((resCode) => {
            if (resCode !== null) explain(resCode);
        });

        return () => {
            unsubscribe();
        };
    }, [setActions, setContent, setOpen, setTitle]);
}
