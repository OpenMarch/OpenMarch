import * as Tabs from "@radix-ui/react-tabs";
import { useEffect, useState } from "react";
import { FileDottedIcon, CircleNotchIcon, XIcon } from "@phosphor-icons/react";
import WelcomeContent from "./WelcomeContent";
import { toast } from "sonner";
import { Button } from "@openmarch/ui";
import { T, useTolgee } from "@tolgee/react";
import { WarningCircleIcon } from "@phosphor-icons/react";
import { utf8ToBase64 } from "@/utilities/utils";

import type { RecentFile } from "@om-electron/main/services/recent-files-service";
import { OPEN_STOPPED_STATUS } from "@om-electron/database/convertOnOpenGate";
import { formatLocale } from "@/utilities/formatLocale";

/**
 * Builds a `data:image/svg+xml;base64,...` URI from a cached SVG preview.
 *
 * The SVG can contain user-entered text (e.g. a marcher's drill prefix)
 * with characters outside the Latin1 range, which a plain `btoa` call
 * would throw on, so this uses a UTF-8-safe encoder. Returns `undefined`
 * (falling back to the placeholder icon) if encoding fails for any reason,
 * e.g. a preview cached before this fix.
 */
const getSvgPreviewDataUri = (
    svgPreview: string | undefined,
): string | undefined => {
    if (!svgPreview) return undefined;
    try {
        return `data:image/svg+xml;base64,${utf8ToBase64(svgPreview)}`;
    } catch (error) {
        console.error("Failed to encode SVG preview:", error);
        return undefined;
    }
};

// eslint-disable-next-line max-lines-per-function
export default function FilesTabContent() {
    const { t, getLanguage } = useTolgee(["language"]);
    // Dates follow the app's language, or the system's regional format in English
    const language = formatLocale(getLanguage());

    const [recentFiles, setRecentFiles] = useState<RecentFile[]>([]);
    const [isLoading, setIsLoading] = useState(true);

    useEffect(() => {
        void loadRecentFiles();
    }, []);

    const loadRecentFiles = async () => {
        setIsLoading(true);
        try {
            const files = await window.electron.getRecentFiles();
            setRecentFiles(files);
        } catch (error) {
            console.error("Failed to load recent files:", error);
            toast.error(t("launchpage.files.failedToLoadRecent"));
        } finally {
            setIsLoading(false);
        }
    };

    const handleOpenFile = async (file: RecentFile) => {
        try {
            const result = await window.electron.openRecentFile(file.path);
            if (result === 200) {
                // File opened successfully, the app will reload
                console.log("File opened successfully");
            } else if (result === OPEN_STOPPED_STATUS) {
                // A main-process dialog already explained why it didn't open (convert on open).
            } else {
                toast.error(t("launchpage.files.failedToOpen"));

                // Edge case that file moved/deleted after recent file fetch
                if (!file.isMissing) {
                    // refresh the recent files list, which should confirm file is missing
                    await loadRecentFiles();
                }
            }
        } catch (error) {
            console.error("Failed to open file:", error);
            toast.error(t("launchpage.files.failedToOpen"));
        }
    };

    const handleRemoveFile = async (
        filePath: string,
        event: React.MouseEvent,
    ) => {
        event.stopPropagation(); // Prevent opening the file when clicking the remove button
        try {
            await window.electron.removeRecentFile(filePath);
            void loadRecentFiles(); // Reload the list
        } catch (error) {
            console.error("Failed to remove file from recent list:", error);
            toast.error(t("launchpage.files.failedToRemoveRecent"));
        }
    };

    const handleClearAllRecentFiles = async () => {
        try {
            await window.electron.clearRecentFiles();
            setRecentFiles([]);
        } catch (error) {
            console.error("Failed to clear all recent files:", error);
            toast.error(t("launchpage.files.failedToClearAllRecentFiles"));
        }
    };

    const handleClearMissingRecentFiles = async () => {
        try {
            await window.electron.clearMissingRecentFiles();
            void loadRecentFiles();
        } catch (error) {
            console.error(
                "Failed to clear missing / moved recent files:",
                error,
            );
            toast.error(t("launchpage.files.failedToClearMissingRecentFiles"));
        }
    };

    return (
        <Tabs.Content
            value="files"
            className="@container flex w-full min-w-0 flex-col items-center overflow-y-auto p-6"
        >
            <div className="flex h-full w-full flex-col p-6">
                {recentFiles.length !== 0 && (
                    <div className="mb-12 flex flex-wrap items-center gap-x-16 gap-y-8">
                        <h2 className="text-h3 font-medium">
                            <T keyName="launchpage.files.title" />
                        </h2>
                        <Button
                            size="compact"
                            variant="secondary"
                            tooltipText={t(
                                "launchpage.files.clearAllRecentFilesTooltip",
                            )}
                            tooltipDelay={300}
                            tooltipSide="top"
                            onClick={(e) => handleClearAllRecentFiles()}
                        >
                            <T keyName="launchpage.files.clearAllRecentFiles" />
                        </Button>
                        <Button
                            size="compact"
                            variant="secondary"
                            tooltipText={t(
                                "launchpage.files.clearMissingRecentFilesTooltip",
                            )}
                            tooltipDelay={300}
                            tooltipSide="top"
                            onClick={(e) => handleClearMissingRecentFiles()}
                        >
                            <T keyName="launchpage.files.clearMissingRecentFiles" />
                        </Button>
                    </div>
                )}

                {isLoading ? (
                    <div className="flex h-full w-full">
                        <CircleNotchIcon
                            size={32}
                            aria-label={t("launchpage.files.loading")}
                            className="text-text my-8 animate-spin"
                        />
                    </div>
                ) : recentFiles.length === 0 ? (
                    <WelcomeContent />
                ) : (
                    <div className="grid grid-cols-2 gap-12 @min-[700px]:grid-cols-3 @min-[1050px]:grid-cols-4 @min-[1630px]:grid-cols-5">
                        {recentFiles.map((file) => {
                            const svgDataUri = getSvgPreviewDataUri(
                                file.svgPreview,
                            );
                            return (
                                <div
                                    key={file.path}
                                    onClick={() => handleOpenFile(file)}
                                    className="bg-fg-1 border-stroke rounded-16 hover:border-accent flex cursor-pointer flex-col items-center gap-12 border p-8 transition-colors"
                                >
                                    <div className="bg-fg-2 border-stroke rounded-6 flex aspect-video h-auto w-full items-center justify-center border">
                                        {svgDataUri ? (
                                            <div className="flex h-fit w-full items-center justify-center">
                                                <img
                                                    src={svgDataUri}
                                                    alt={t(
                                                        "launchpage.files.fieldPreview",
                                                    )}
                                                    className="max-h-full max-w-full object-contain"
                                                    loading="lazy"
                                                />
                                            </div>
                                        ) : (
                                            <FileDottedIcon
                                                size={32}
                                                className="text-text/40"
                                            />
                                        )}
                                    </div>
                                    <div className="flex w-full min-w-0 flex-1 justify-between p-4">
                                        <div className="flex min-w-0 flex-1 flex-col justify-between gap-6">
                                            <div className="text-h5 min-w-0 break-words">
                                                {file.name}
                                            </div>
                                            {file.isMissing && (
                                                <div className="text-red text-body flex min-w-0 items-center gap-4">
                                                    <WarningCircleIcon
                                                        size={16}
                                                        className="flex-shrink-0"
                                                    />
                                                    <span className="min-w-0 break-words">
                                                        {t(
                                                            "launchpage.files.movedOrMissing",
                                                        )}
                                                    </span>
                                                </div>
                                            )}
                                            <div className="text-text-subtitle text-body min-w-0 break-words">
                                                {new Date(
                                                    file.lastOpened,
                                                ).toLocaleString(language, {
                                                    year: "numeric",
                                                    month: "numeric",
                                                    day: "numeric",
                                                    hour: "2-digit",
                                                    minute: "2-digit",
                                                })}
                                            </div>
                                        </div>
                                        <Button
                                            aria-label={t(
                                                "launchpage.files.removeFile",
                                            )}
                                            size="compact"
                                            variant="secondary"
                                            tooltipText={t(
                                                "launchpage.files.removeFile",
                                            )}
                                            tooltipDelay={300}
                                            tooltipSide="top"
                                            onClick={(e) =>
                                                handleRemoveFile(file.path, e)
                                            }
                                            className="text-text/40 hover:text-red w-fit rounded-full px-4 transition-all"
                                        >
                                            <XIcon size={16} />
                                        </Button>
                                    </div>
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </Tabs.Content>
    );
}
