import React, { useState, useCallback, useMemo, useEffect, useId } from "react";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogTitle,
    Button,
    Input,
} from "@openmarch/ui";
import {
    CircleNotchIcon,
    WarningCircleIcon,
    DeviceMobileIcon,
} from "@phosphor-icons/react";
import { toast } from "sonner";
import { reportMilestone } from "@/analytics/usageEvents";
import {
    Production,
    RevisionPreview,
    uploadRevisionMutationOptions,
} from "./queries/useProductions";
import { getGetApiEditorV1ProductionsIdQueryKey } from "@/api/generated/productions/productions";
import { twMerge } from "tailwind-merge";
import { clsx } from "clsx";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { animated, useTransition } from "@react-spring/web";
import { MobileExportSettingsDialog } from "./settings/MobileExportSettings";
import PageLinesNote from "./PageLinesNote";
import MovesPastEndWarning from "@/components/exporting/MovesPastEndWarning";
import { simplifiedOnPhonesMessage } from "./utilities/simplifiedMessage";
import { useSelectedAudioFile } from "@/context/SelectedAudioFileContext";
import AudioFile, {
    computePlaceholderAudioDurationFromPages,
} from "@/global/classes/AudioFile";
import { useTimingObjects } from "@/hooks";
import { apiPostFormData } from "@/auth/api-client";
import {
    getGetApiEditorV1ProductionsProductionIdAudioFilesQueryKey,
    getGetApiEditorV1ProductionsProductionIdAudioFilesQueryOptions,
} from "@/api/generated/audio-files/audio-files";
import { patchApiEditorV1ProductionsId } from "@/api/generated/productions/productions";
import {
    prepareAudioSyncResult,
    buildAudioUploadFormDataWithDuration,
    type AudioSyncResult,
} from "./utilities/audioSyncOnUpload";
import {
    prepareBackgroundImageSyncResult,
    buildBackgroundImageFormData,
    type BackgroundImageSyncResult,
} from "./utilities/backgroundImageSyncOnUpload";
import {
    getFieldProperties,
    getFieldPropertiesImage,
} from "@/global/classes/FieldProperties";
import { T, useTranslate } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import { formatLocale } from "@/utilities/formatLocale";
import { getGetApiEditorV1EnsemblesQueryKey } from "@/api/generated/ensembles/ensembles";
import { useProductionEnsemble } from "./queries/useProductionEnsemble";
import { editorApiStatus } from "@/api/editor-client";
import { noAnswerReason } from "./utilities/noAnswerReason";
import { ExpiryNotice } from "./EnsembleExpiry";
import { formatExpiryDate } from "./utilities/ensembleExpiry";
import { useMobileUploadDraftStore } from "./mobileUploadDraftStore";

type UploadStatus = "idle" | "loading" | "error";

/**
 * Mobile Export View - The main export functionality
 */
export default function MobileExportView({
    currentProduction,
}: {
    currentProduction: Production;
}) {
    const ensemble = useProductionEnsemble(currentProduction);
    return (
        <section className="animate-scale-in flex h-full w-full flex-col">
            <div className="flex grow flex-col gap-16 overflow-y-auto">
                {ensemble && !ensemble.expired && (
                    <ExpiryNotice ensemble={ensemble} />
                )}
                {/* The phone's copy ends at the show's end too (endless counts rule 9) */}
                <MovesPastEndWarning className="mb-0" />
                <SubmitRevisionForm
                    isFirstRevision={currentProduction.revisions.length === 0}
                    productionId={currentProduction.id}
                    currentProduction={currentProduction}
                    expiredOn={
                        ensemble?.expired
                            ? (ensemble.expires_on ?? undefined)
                            : undefined
                    }
                />
                <PageLinesNote />
                <RevisionsList
                    revisions={currentProduction.revisions}
                    activeRevisionId={currentProduction.active_revision_id}
                    key={currentProduction.id}
                />
            </div>
        </section>
    );
}

const MAX_ERROR_DISPLAY_LENGTH = 120;

/**
 * Logs the full error and returns a truncated message for the UI.
 */
function toDisplayError(fullError: string): string {
    if (fullError.length <= MAX_ERROR_DISPLAY_LENGTH) return fullError;
    const looksLikeHtml =
        fullError.trimStart().startsWith("<") ||
        fullError.toLowerCase().includes("<!doctype") ||
        fullError.toLowerCase().includes("<html");
    if (looksLikeHtml) {
        return tolgee.t("mobileExport.revision.uploadFailedGeneric");
    }
    return `${fullError.slice(0, MAX_ERROR_DISPLAY_LENGTH)}…`;
}

const formatRevisionDate = (dateString: string): string => {
    const date = new Date(dateString);
    const now = new Date();
    const diffMs = now.getTime() - date.getTime();
    const diffMinutes = Math.floor(diffMs / (1000 * 60));
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

    if (diffDays < 7) {
        if (diffMinutes < 1) {
            return tolgee.t("mobileExport.date.justNow");
        }
        if (diffMinutes < 60) {
            return tolgee.t("mobileExport.date.minutesAgo", {
                count: diffMinutes,
            });
        }
        if (diffHours < 24) {
            return tolgee.t("mobileExport.date.hoursAgo", {
                count: diffHours,
            });
        }
        return tolgee.t("mobileExport.date.daysAgo", { count: diffDays });
    }

    const language = formatLocale();
    const day = new Intl.DateTimeFormat(language, { dateStyle: "long" }).format(
        date,
    );
    const time = new Intl.DateTimeFormat(language, {
        timeStyle: "short",
    }).format(date);

    return tolgee.t("mobileExport.date.dateTime", { date: day, time });
};

/** The notice that something was left out of the phone's copy: one at a time, replaced by the next */
const LEFT_OUT_TOAST_ID = "mobile-export-left-out";

export const SubmitRevisionForm = ({
    isFirstRevision,
    productionId,
    currentProduction,
    expiredOn,
}: {
    isFirstRevision: boolean;
    productionId: number;
    currentProduction?: Production;
    /**
     * Set when the production's ensemble has expired: the ensemble's last
     * valid day (ISO date). The server refuses new revisions, so pushing is off.
     */
    expiredOn?: string;
}) => {
    const { t } = useTranslate();
    const expiredBannerId = useId();
    const [flashExpiredBanner, setFlashExpiredBanner] = useState(false);
    useEffect(() => {
        if (!flashExpiredBanner) return;
        const timer = setTimeout(() => setFlashExpiredBanner(false), 2000);
        return () => clearTimeout(timer);
    }, [flashExpiredBanner]);
    const [uploadStatus, setUploadStatus] = useState<UploadStatus>("idle");
    const [uploadError, setUploadError] = useState<string>("");
    /** What the last upload left out of the phone's copy, kept in the panel until the next one */
    const [leftOutNote, setLeftOutNote] = useState<string | null>(null);
    const [revisionTitle, setRevisionTitle] = useState<string>(
        isFirstRevision ? t("mobileExport.revision.initialTitle") : "",
    );
    const [titleError, setTitleError] = useState<string>("");
    const draftNonce = useMobileUploadDraftStore((s) => s.nonce);
    const draftTitle = useMobileUploadDraftStore((s) => s.pendingTitle);
    const consumeDraftTitle = useMobileUploadDraftStore(
        (s) => s.consumePendingTitle,
    );
    useEffect(() => {
        if (draftTitle === null) return;
        const consumed = consumeDraftTitle();
        if (consumed !== null) {
            setRevisionTitle(consumed);
            setTitleError("");
        }
    }, [draftNonce, draftTitle, consumeDraftTitle]);
    const [confirmPublishOpen, setConfirmPublishOpen] = useState(false);
    const [audioSyncResult, setAudioSyncResult] =
        useState<AudioSyncResult | null>(null);
    const [audioSyncLoading, setAudioSyncLoading] = useState(false);
    const [audioUploadLoading, setAudioUploadLoading] = useState(false);
    const [backgroundSyncResult, setBackgroundSyncResult] =
        useState<BackgroundImageSyncResult | null>(null);
    const [backgroundSyncLoading, setBackgroundSyncLoading] = useState(false);
    const [backgroundImageUploadLoading, setBackgroundImageUploadLoading] =
        useState(false);
    const queryClient = useQueryClient();
    const selectedAudioFile = useSelectedAudioFile()?.selectedAudioFile;
    const { pages } = useTimingObjects();
    const placeholderAudioDuration = useMemo(
        () => computePlaceholderAudioDurationFromPages(pages),
        [pages],
    );
    const { data: serverAudioFiles, isSuccess: serverAudioFilesLoaded } =
        useQuery(
            getGetApiEditorV1ProductionsProductionIdAudioFilesQueryOptions(
                productionId,
            ),
        );
    const needsAudioSync = selectedAudioFile != null;

    useEffect(() => {
        if (productionId == null || selectedAudioFile == null) {
            setAudioSyncResult(null);
            setAudioSyncLoading(false);
            return;
        }
        let cancelled = false;
        setAudioSyncLoading(true);
        void (async () => {
            try {
                const fullFile = await AudioFile.getSelectedAudioFile(
                    placeholderAudioDuration,
                );
                if (cancelled || fullFile == null || !serverAudioFilesLoaded)
                    return;
                const result = await prepareAudioSyncResult(
                    fullFile,
                    (serverAudioFiles.audio_files ?? []) as Parameters<
                        typeof prepareAudioSyncResult
                    >[1],
                    AudioFile.computeChecksum,
                );
                if (cancelled) return;
                setAudioSyncResult(result);
            } catch (err) {
                if (!cancelled) {
                    console.error("Audio sync prep failed:", err);
                    setAudioSyncResult(null);
                }
            } finally {
                if (!cancelled) setAudioSyncLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [
        productionId,
        selectedAudioFile,
        placeholderAudioDuration,
        serverAudioFiles?.audio_files,
        serverAudioFilesLoaded,
    ]);

    useEffect(() => {
        if (productionId == null || currentProduction == null) {
            setBackgroundSyncResult(null);
            setBackgroundSyncLoading(false);
            return;
        }
        let cancelled = false;
        setBackgroundSyncLoading(true);
        void (async () => {
            try {
                const [localImage, fieldProperties] = await Promise.all([
                    getFieldPropertiesImage(),
                    getFieldProperties(),
                ]);
                if (cancelled) return;
                const result = await prepareBackgroundImageSyncResult(
                    localImage,
                    currentProduction.background_image_source_checksum ?? null,
                    fieldProperties.imageFillOrFit,
                    currentProduction.background_image_draw_type ?? null,
                    AudioFile.computeChecksum,
                );
                if (cancelled) return;
                setBackgroundSyncResult(result);
            } catch (err) {
                if (!cancelled) {
                    console.error("Background image sync prep failed:", err);
                    setBackgroundSyncResult(null);
                }
            } finally {
                if (!cancelled) setBackgroundSyncLoading(false);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [productionId, currentProduction]);

    const syncActiveAudioAfterUpload = useCallback(async () => {
        if (productionId == null || audioSyncResult == null) return;
        const { serverAudioFileId, selectedAudioFileWithData } =
            audioSyncResult;
        try {
            if (serverAudioFileId != null) {
                await patchApiEditorV1ProductionsId(productionId, {
                    default_audio_file_id: serverAudioFileId,
                } as { name?: string; position?: number });
            } else {
                setAudioUploadLoading(true);
                const formData = await buildAudioUploadFormDataWithDuration(
                    selectedAudioFileWithData,
                );
                await apiPostFormData(
                    `v1/productions/${productionId}/audio_files`,
                    formData,
                );
            }
            await Promise.all([
                queryClient.invalidateQueries({
                    queryKey:
                        getGetApiEditorV1ProductionsIdQueryKey(productionId),
                }),
                queryClient.invalidateQueries({
                    queryKey:
                        getGetApiEditorV1ProductionsProductionIdAudioFilesQueryKey(
                            productionId,
                        ),
                }),
            ]);
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.error("Failed to set active audio on server:", err);
            // No "try again": the form's only action would push a second
            // revision, and the next one syncs this anyway
            toast.error(
                noAnswerReason(err)
                    ? t("mobileExport.revision.audioNotSynced")
                    : t("mobileExport.revision.audioSyncFailed", { msg }),
            );
        } finally {
            setAudioUploadLoading(false);
        }
    }, [productionId, audioSyncResult, queryClient, t]);

    const syncBackgroundImageAfterUpload = useCallback(async () => {
        if (productionId == null || backgroundSyncResult == null) {
            return;
        }
        const { needsUpload, needsDrawTypePatch, imageData, localDrawType } =
            backgroundSyncResult;
        if (!needsUpload && !needsDrawTypePatch) {
            return;
        }
        try {
            setBackgroundImageUploadLoading(true);
            if (needsUpload && imageData != null) {
                const formData = buildBackgroundImageFormData(
                    imageData,
                    localDrawType,
                );
                await apiPostFormData(
                    `v1/productions/${productionId}/background_image`,
                    formData,
                );
            } else if (needsDrawTypePatch) {
                await patchApiEditorV1ProductionsId(productionId, {
                    background_image_draw_type: localDrawType,
                });
            }
            void queryClient.invalidateQueries({
                queryKey: getGetApiEditorV1ProductionsIdQueryKey(productionId),
            });
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            console.error("Failed to sync background image on server:", err);
            toast.error(
                noAnswerReason(err)
                    ? t("mobileExport.revision.backgroundNotSynced")
                    : t("mobileExport.revision.backgroundSyncFailed", { msg }),
            );
        } finally {
            setBackgroundImageUploadLoading(false);
        }
    }, [productionId, backgroundSyncResult, queryClient, t]);

    const { mutate: uploadRevision } = useMutation(
        uploadRevisionMutationOptions({
            queryClient,
            onSuccess: async (result) => {
                setUploadStatus("idle");
                setRevisionTitle("");
                reportMilestone("export finished", { kind: "mobile" });
                // Parts left out of the phone's copy (they broke a rule): say whose, in a
                // notice that stays until it's dismissed, and in the panel until the next upload
                const simplified = simplifiedOnPhonesMessage(
                    result.success ? result : undefined,
                );
                setLeftOutNote(simplified);
                if (simplified)
                    toast.warning(simplified, {
                        id: LEFT_OUT_TOAST_ID,
                        duration: Infinity,
                        action: {
                            label: t("mobileExport.revision.leftOutDismiss"),
                            onClick: () => {},
                        },
                    });
                else {
                    toast.dismiss(LEFT_OUT_TOAST_ID);
                    toast.success(t("mobileExport.revision.uploadSuccess"));
                }
                await Promise.all([
                    syncActiveAudioAfterUpload(),
                    syncBackgroundImageAfterUpload(),
                ]);
            },
            onError: (error) => {
                const errorMessage =
                    error instanceof Error ? error.message : String(error);
                console.error("Upload error:", error);
                reportMilestone("export failed", { kind: "mobile" });
                // 403: the ensemble expired since it was loaded. Refetch so
                // the expired banner replaces the push button's normal state.
                if (editorApiStatus(error) === 403) {
                    void queryClient.invalidateQueries({
                        queryKey: getGetApiEditorV1EnsemblesQueryKey(),
                    });
                }
                const display =
                    noAnswerReason(error) ?? toDisplayError(errorMessage);
                setUploadStatus("error");
                setUploadError(display);
                toast.error(display);
            },
        }),
    );

    const handleUpload = useCallback(async () => {
        // Validate revision title if not first revision
        if (!isFirstRevision && !revisionTitle.trim()) {
            setTitleError(t("mobileExport.revision.titleRequired"));
            return;
        }

        setTitleError("");
        setUploadStatus("loading");
        setUploadError("");
        setLeftOutNote(null);

        const title = isFirstRevision
            ? t("mobileExport.revision.initialTitle")
            : revisionTitle.trim();
        uploadRevision({ title });
    }, [isFirstRevision, revisionTitle, uploadRevision, t]);

    const isUploading = uploadStatus === "loading";
    const hasError = uploadStatus === "error";
    const disableUpload =
        isUploading ||
        (needsAudioSync && audioSyncLoading) ||
        audioUploadLoading ||
        backgroundImageUploadLoading ||
        backgroundSyncLoading;

    const isExpired = expiredOn !== undefined;
    const expiredReason = isExpired
        ? t("mobileExport.expired.pushDisabled", {
              date: formatExpiryDate(expiredOn),
          })
        : undefined;

    const handleSubmit = (e: React.FormEvent) => {
        e.preventDefault();
        // The button stays clickable so a click can point at the reason
        if (isExpired) {
            setFlashExpiredBanner(true);
            return;
        }
        if (isFirstRevision) {
            setConfirmPublishOpen(true);
            return;
        }
        void handleUpload();
    };

    const handleConfirmPublish = () => {
        setConfirmPublishOpen(false);
        void handleUpload();
    };

    const handleTitleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
        setRevisionTitle(e.target.value);
        if (titleError) {
            setTitleError("");
        }
    };

    return (
        <>
            {isExpired && (
                <div
                    id={expiredBannerId}
                    role="status"
                    data-testid="expired-push-banner"
                    className={clsx(
                        "rounded-6 bg-red/10 text-body text-red flex items-start gap-8 p-12 transition-shadow duration-300",
                        flashExpiredBanner && "ring-red ring-2",
                    )}
                >
                    <WarningCircleIcon
                        size={16}
                        className="mt-2 shrink-0"
                        aria-hidden
                    />
                    <span>
                        {t("mobileExport.expired.banner", {
                            date: formatExpiryDate(expiredOn),
                        })}
                    </span>
                </div>
            )}
            {/* New Revision Section */}
            <form onSubmit={handleSubmit} className="flex flex-col gap-12">
                <div className="flex flex-col gap-6" hidden={isFirstRevision}>
                    <label className="text-body text-text-subtitle">
                        <T keyName="mobileExport.revision.newTitleLabel" />
                    </label>
                    <Input
                        placeholder={t(
                            "mobileExport.revision.titlePlaceholder",
                        )}
                        value={revisionTitle}
                        disabled={isUploading || isExpired}
                        onChange={handleTitleChange}
                        className={twMerge(
                            "w-full",
                            titleError && "border-red focus:border-red",
                        )}
                    />
                    {titleError && (
                        <p className="text-body text-red">{titleError}</p>
                    )}
                </div>
                <div className="flex items-center gap-8">
                    <Button
                        type="submit"
                        disabled={disableUpload}
                        // Not `disabled` when expired: a click flashes the
                        // banner that says why, and the tooltip repeats it
                        aria-disabled={isExpired || undefined}
                        aria-describedby={
                            isExpired ? expiredBannerId : undefined
                        }
                        tooltipText={expiredReason}
                        data-testid="push-revision-button"
                        className={twMerge(
                            "flex-1",
                            isExpired && "cursor-not-allowed opacity-50",
                        )}
                    >
                        {isUploading ? (
                            <span className="flex items-center gap-8">
                                <CircleNotchIcon
                                    size={16}
                                    className="animate-spin"
                                />
                                {isFirstRevision
                                    ? t("mobileExport.revision.publishing")
                                    : t("mobileExport.revision.pushing")}
                            </span>
                        ) : (needsAudioSync && audioSyncLoading) ||
                          audioUploadLoading ||
                          backgroundImageUploadLoading ||
                          backgroundSyncLoading ? (
                            <span className="flex items-center gap-8">
                                <CircleNotchIcon
                                    size={16}
                                    className="animate-spin"
                                />
                                {needsAudioSync && audioSyncLoading
                                    ? t("mobileExport.revision.validatingAudio")
                                    : audioUploadLoading
                                      ? t(
                                            "mobileExport.revision.uploadingAudio",
                                        )
                                      : backgroundImageUploadLoading
                                        ? t(
                                              "mobileExport.revision.uploadingImage",
                                          )
                                        : t("mobileExport.revision.preparing")}
                            </span>
                        ) : isFirstRevision ? (
                            t("mobileExport.revision.publishButton")
                        ) : (
                            t("mobileExport.revision.pushButton")
                        )}
                    </Button>
                    <MobileExportSettingsDialog />
                </div>
            </form>

            {/* What the last upload left out of the phone's copy */}
            {leftOutNote && !hasError && (
                <p
                    role="status"
                    className="text-sub text-text-subtitle flex items-start gap-8"
                    data-testid="left-out-note"
                >
                    <WarningCircleIcon
                        size={16}
                        className="text-yellow mt-2 shrink-0"
                        aria-hidden
                    />
                    <span>{leftOutNote}</span>
                </p>
            )}

            {/* Error Display; the expired banner already says why a push failed */}
            {hasError && uploadError && !isExpired && (
                <div className="rounded-6 bg-red/10 text-body text-red flex items-center gap-8 p-12">
                    <WarningCircleIcon size={16} />
                    <span>{uploadError}</span>
                </div>
            )}

            <AlertDialog
                open={confirmPublishOpen}
                onOpenChange={setConfirmPublishOpen}
            >
                <AlertDialogContent>
                    <AlertDialogTitle>
                        <T keyName="mobileExport.confirmPublish.title" />
                    </AlertDialogTitle>
                    <AlertDialogDescription>
                        <T keyName="mobileExport.confirmPublish.description" />
                    </AlertDialogDescription>
                    <div className="flex items-center justify-end gap-8 align-middle">
                        <AlertDialogCancel asChild>
                            <Button variant="secondary" className="w-full">
                                <T keyName="mobileExport.confirmPublish.cancel" />
                            </Button>
                        </AlertDialogCancel>
                        <AlertDialogAction>
                            <Button
                                variant="primary"
                                onClick={handleConfirmPublish}
                                className="w-full"
                            >
                                <T keyName="mobileExport.confirmPublish.publish" />
                            </Button>
                        </AlertDialogAction>
                    </div>
                </AlertDialogContent>
            </AlertDialog>
        </>
    );
};

// Smooth spring config for fluid, professional animations
const REVISION_SPRING_CONFIG = { tension: 280, friction: 36 };

// Estimated height per revision item (card height + gap)
const REVISION_ITEM_HEIGHT = 80;

export const RevisionsList = ({
    revisions,
    activeRevisionId,
}: {
    revisions: RevisionPreview[];
    activeRevisionId: number | null;
}) => {
    const headingId = useId();
    const sortedRevisions = useMemo(
        () =>
            [...revisions].sort(
                (a, b) =>
                    new Date(b.pushed_at).getTime() -
                    new Date(a.pushed_at).getTime(),
            ),
        [revisions],
    );

    // Map each revision with its calculated Y position for smooth layout transitions
    const revisionsWithPositions = useMemo(
        () =>
            sortedRevisions.map((revision, index) => ({
                ...revision,
                y: index * REVISION_ITEM_HEIGHT,
            })),
        [sortedRevisions],
    );

    const transitions = useTransition(revisionsWithPositions, {
        keys: (item) => item.id,
        from: { opacity: 0, scale: 0.85, y: -40, height: 0 },
        enter: (item) => async (next) => {
            await next({ opacity: 1, scale: 1, y: item.y, height: 80 });
        },
        update: (item) => ({ y: item.y }),
        leave: { opacity: 0, scale: 0.92, y: -20, height: 0 },
        config: REVISION_SPRING_CONFIG,
    });

    if (revisions.length === 0) {
        return (
            <h4
                className="text-text-subtitle text-body text-center"
                data-testid="no-revisions-message"
            >
                <T keyName="mobileExport.revisions.emptyMessage" />
            </h4>
        );
    }

    return (
        <section className="flex flex-col gap-6" aria-labelledby={headingId}>
            <h2 id={headingId} className="text-body text-text-subtitle">
                <T keyName="mobileExport.revisions.listHeading" />
            </h2>
            <div
                className="relative"
                style={{
                    height: sortedRevisions.length * REVISION_ITEM_HEIGHT,
                }}
            >
                {transitions((style, revision) => (
                    <animated.div
                        style={{
                            position: "absolute",
                            width: "100%",
                            transform: style.y.to(
                                (y) => `translate3d(0, ${y}px, 0)`,
                            ),
                            opacity: style.opacity,
                            scale: style.scale.to((s) => `${s}`),
                        }}
                    >
                        <div
                            className={twMerge(
                                "rounded-6 bg-fg-2 flex flex-col gap-4 border p-12",
                                activeRevisionId === revision.id
                                    ? "border-accent"
                                    : "border-stroke",
                            )}
                        >
                            <h4 className="text-body truncate font-semibold">
                                {revision.title}
                            </h4>
                            <div className="space-between flex">
                                <div className="text-body text-text-subtitle flex-grow">
                                    {formatRevisionDate(revision.pushed_at)}
                                </div>

                                {activeRevisionId === revision.id && (
                                    <span className="text-body text-accent inline-flex items-center gap-4">
                                        <T keyName="mobileExport.revisions.active" />{" "}
                                        <DeviceMobileIcon />
                                    </span>
                                )}
                            </div>
                        </div>
                    </animated.div>
                ))}
            </div>
        </section>
    );
};
