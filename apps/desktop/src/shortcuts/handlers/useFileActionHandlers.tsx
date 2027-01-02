import { toast } from "sonner";
import { reportMilestone } from "@/analytics/usageEvents";
import { T, useTranslate } from "@tolgee/react";
import { AlertDialogAction, AlertDialogCancel, Button } from "@openmarch/ui";
import { CircleNotchIcon } from "@phosphor-icons/react";
import AudioFile from "@/global/classes/AudioFile";
import { useSelectedAudioFile } from "@/context/SelectedAudioFileContext";
import { useAlertModalStore } from "@/stores/AlertModalStore";
import { useImportPagesDialogStore } from "@/stores/ImportPagesDialogStore";
import { useHelpDialogStore } from "@/stores/HelpDialogStore";
import { isWebBuild } from "@/utilities/webBuild";
import { requestOpenNewShowDialog } from "@/utilities/openNewShowDialog";
import { canSendReports, openReport } from "@/feedback/openReport";
import { useActionHandler } from "../useActionHandler";
import { MY_REPORTS_URL } from "@/feedback/reportsApi";
import { saveShowNow } from "@/components/workingCopy/saveShowNow";
import { chooseDrillToAdd } from "@/drillImport/AddDrillDialog";

/** One "Saved" toast however often Cmd/Ctrl+S is pressed */
const SAVED_TOAST = "save-now-saved";

/**
 * Open and New (fork #1494): mounted once for the whole editor window, the launch page, the welcome
 * flow and an open show alike, since their keys are the registry's there and the File menu's
 * Open and New only show them (docs/adr/0003-menu-actions-ipc.md)
 */
export function useShowFileActionHandlers() {
    useActionHandler("launchLoadFileDialogue", () => {
        void window.electron.databaseLoad();
    });
    useActionHandler("launchNewFileDialogue", () => {
        void requestOpenNewShowDialog();
    });
}

// eslint-disable-next-line max-lines-per-function
export function useFileActionHandlers() {
    const { t } = useTranslate();
    const {
        setTitle: setAlertModalTitle,
        setContent: setAlertModalContent,
        setActions: setAlertModalActions,
        setOpen: setAlertModalOpen,
    } = useAlertModalStore();
    const selectedAudioFileContext = useSelectedAudioFile();
    const setSelectedAudioFile =
        selectedAudioFileContext?.setSelectedAudioFile ?? (() => {});

    useActionHandler("openSettings", () => {
        void window.electron.openSettingsWindow();
    });

    useActionHandler("openHelp", () =>
        useHelpDialogStore.getState().setOpen(true),
    );

    // Web builds that can't sign in have no report form (fork #801)
    useActionHandler("reportFeedback", () => openReport(), {
        enabled: canSendReports,
    });
    useActionHandler("viewMyReports", () => {
        window.open(MY_REPORTS_URL, "_blank", "noopener,noreferrer");
    });

    // Cmd/Ctrl+S (fork #1491): writes a working copy's changes, or says there are none waiting.
    // A failed write shows in the title bar's save state, not here (`saveShowNow`); the error
    // toast is for a request that couldn't be sent at all. The web has no working copies, and
    // saves by downloading (`launchSaveFileDialogue`).
    useActionHandler(
        "saveNow",
        () => {
            saveShowNow()
                .then((result) => {
                    if (result === "alreadySaved")
                        toast.success(t("workingCopy.status.saved"), {
                            id: SAVED_TOAST,
                        });
                })
                .catch((err: Error) =>
                    toast.error(
                        t("fileTab.toasts.errorWithDetails", {
                            error: err.message,
                        }),
                    ),
                );
        },
        { enabled: !isWebBuild },
    );

    useActionHandler("launchSaveFileDialogue", () => {
        if (isWebBuild) {
            // On the web, saving is downloading: there is no copy to explain.
            window.electron.databaseSave().catch((err: Error) =>
                toast.error(
                    t("fileTab.toasts.errorWithDetails", {
                        error: err.message,
                    }),
                ),
            );
            return;
        }
        // Set alert modal with help text to confirm the user wants to save a copy
        setAlertModalTitle("fileTab.saveFile");
        setAlertModalContent(<T keyName="fileTab.saveCopyDialogDescription" />);
        setAlertModalActions(
            <div className="flex justify-end gap-16">
                <AlertDialogAction>
                    <Button
                        variant="primary"
                        onClick={(e) => {
                            e.preventDefault();

                            setAlertModalContent(
                                <div className="my-16 flex h-full w-full flex-col items-center justify-center gap-8 self-center">
                                    <CircleNotchIcon
                                        size={32}
                                        aria-label={t(
                                            "fileTab.saveSpinnerText",
                                        )}
                                        className="text-text my-8 animate-spin"
                                    />
                                    <T keyName="fileTab.saveSpinnerText" />
                                </div>,
                            );

                            setAlertModalActions(undefined);

                            window.electron
                                .databaseSave()
                                .then((response) => {
                                    setAlertModalOpen(false);

                                    // User canceled dialog
                                    if (response === 0) {
                                        return;
                                    } else if (response === 200) {
                                        toast.success(
                                            t("fileTab.toasts.success"),
                                        );
                                    } else {
                                        toast.error(t("fileTab.toasts.error"));
                                    }
                                })
                                .catch((err: Error) => {
                                    setAlertModalOpen(false);
                                    toast.error(
                                        t("fileTab.toasts.errorWithDetails", {
                                            error: err.message,
                                        }),
                                    );
                                });
                        }}
                    >
                        <T keyName="fileTab.saveFile" />
                    </Button>
                </AlertDialogAction>
                <AlertDialogCancel>
                    <Button
                        variant="secondary"
                        onClick={() => setAlertModalOpen(false)}
                    >
                        <T keyName="fileTab.saveFileCancel" />
                    </Button>
                </AlertDialogCancel>
            </div>,
        );
        setAlertModalOpen(true);
    });

    useActionHandler("importDrillIntoShow", () => {
        void window.electron.databaseIsReady().then((dbReady) => {
            if (!dbReady) {
                toast.error(t("fileTab.toasts.noFileOpen"));
                return;
            }
            return chooseDrillToAdd();
        });
    });

    useActionHandler("importPagesFromCsv", () => {
        void window.electron.databaseIsReady().then((dbReady) => {
            if (dbReady) useImportPagesDialogStore.getState().setOpen(true);
            else toast.error(t("fileTab.toasts.noFileOpen"));
        });
    });

    useActionHandler("launchInsertAudioFileDialogue", () => {
        window.electron
            .databaseIsReady()
            .then(async (dbReady) => {
                if (!dbReady) {
                    toast.error(t("fileTab.toasts.noFileOpen"));
                    return;
                }

                // Never under the write lock: no edit could save while the file dialog is up.
                // The music is stored between two edits once it is picked
                const response =
                    await window.electron.launchInsertAudioFileDialogue();
                if (response?.cancelled) return;
                if (response?.success) {
                    reportMilestone("music imported", {
                        kind: "audio",
                        source: "editor",
                    });
                    AudioFile.getSelectedAudioFile().then((audioFile) => {
                        const selectedAudioFileWithoutAudio = {
                            ...audioFile,
                            data: undefined,
                        };
                        setSelectedAudioFile(selectedAudioFileWithoutAudio);
                    });
                    window.dispatchEvent(new CustomEvent("audioFilesUpdated"));
                } else {
                    const errorMessage =
                        response?.error?.message ||
                        t("fileTab.toasts.audioUploadFailed");
                    toast.error(errorMessage);
                    console.error(
                        "Error uploading audio file:",
                        response?.error,
                    );
                }
            })
            .catch((error) => {
                console.error(
                    "Error checking database or uploading audio file:",
                    error,
                );
                toast.error(
                    error instanceof Error
                        ? error.message
                        : t("fileTab.toasts.audioUploadFailed"),
                );
            });
    });
}
