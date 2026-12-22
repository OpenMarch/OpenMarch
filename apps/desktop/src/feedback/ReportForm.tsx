/**
 * The report form inside the #report window (fork #801): what kind of report,
 * a title, that kind's questions, what to attach, and what may be made public.
 */
import { useEffect, useRef, useState, type ReactNode } from "react";
import { T, useTranslate } from "@tolgee/react";
import {
    Button,
    Checkbox,
    Input,
    RadioGroup,
    RadioGroupItem,
    Switch,
    TextArea,
} from "@openmarch/ui";
import clsx from "clsx";
import {
    CubeIcon,
    FileIcon,
    MusicNotesIcon,
    ShieldCheckIcon,
} from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import {
    showAssetSizesQueryOptions,
    showAssetsQueryOptions,
} from "@/hooks/queries/useShowAssets";
import { useSizeText } from "@/components/assets/AssetsView";
import {
    buildPayload,
    draftProblems,
    EMPTY_DRAFT,
    QUESTIONS,
    REPORT_TYPES,
    TITLE_MAX_LENGTH,
    type AnswerKey,
    type ReportContext,
    type ReportDraft,
} from "./reportDraft";
import { isWebBuild } from "@/utilities/webBuild";
import { useReportRecording } from "./useReportRecording";
import { ReportSendError, submitReport } from "./reportsApi";
import { sendFailure, type SendFailure } from "./sendFailure";
import { useReportDrawerStore } from "./openReport";
import Field from "./ReportField";
import DrillReportFields, {
    chooseDrillForReport,
    toArrayBuffer,
    type ChartSlot,
    type PickedFile,
    type PickProblem,
} from "./DrillReportFields";
import { drillFileProblem, type ReportDrillFile } from "./drillReportFiles";
import ScoreReportFields from "./ScoreReportFields";
import { scoreFileProblem } from "./scoreReportFiles";

export interface RecordingInProgress {
    readonly startedAt: number;
    readonly stop: () => void;
}

interface ReportFormProps {
    context: ReportContext;
    onSent: (sent: { url: string; showFileTooLarge: boolean }) => void;
    /** Told when a recording starts (with how to stop it) and ends (null) */
    onRecordingChange?: (recording: RecordingInProgress | null) => void;
}

// eslint-disable-next-line max-lines-per-function
export default function ReportForm({
    context,
    onSent,
    onRecordingChange,
}: ReportFormProps) {
    const { t } = useTranslate();
    const [draft, setDraft] = useState<ReportDraft>(EMPTY_DRAFT);
    const [sending, setSending] = useState(false);
    const [showFileName, setShowFileName] = useState<string | null>(null);
    const [error, setError] = useState<SendFailure | null>(null);
    const microphone = useReportDrawerStore((s) => s.microphone);
    const setMicrophone = useReportDrawerStore((s) => s.setMicrophone);
    const setDirty = useReportDrawerStore((s) => s.setDirty);
    const setSendingInStore = useReportDrawerStore((s) => s.setSending);
    const recording = useReportRecording();
    const problems = draftProblems(draft);

    // A drill import report: the drill file, and charts to compare it with
    const [drillFile, setDrillFile] = useState<PickedFile | null>(null);
    const [loadingDrillFile, setLoadingDrillFile] = useState(false);
    const [charts, setCharts] = useState<
        Partial<Record<ChartSlot, PickedFile>>
    >({});
    const [pickProblem, setPickProblem] = useState<PickProblem | null>(null);
    const drillImport = draft.type === "drill_import";
    const needsDrillFile = drillImport && drillFile === null;

    // A music import report: the score
    const [scoreFile, setScoreFile] = useState<PickedFile | null>(null);
    const [loadingScoreFile, setLoadingScoreFile] = useState(false);
    const [scorePickProblem, setScorePickProblem] = useState<
        "type" | "size" | null
    >(null);
    const musicImport = draft.type === "music_import";
    const needsScoreFile = musicImport && scoreFile === null;
    const needsImportFile = needsDrillFile || needsScoreFile;

    // Whatever opened the drawer may ask for a kind of report ("Report this drill")
    const requested = useReportDrawerStore((s) => s.requested);
    useEffect(() => {
        if (requested) setDraft((d) => ({ ...d, type: requested.type }));
    }, [requested]);

    // A drill import report starts with the drill last picked for importing, named in the title
    const takeDrill = (file: PickedFile) => {
        setDrillFile(file);
        setDraft((d) =>
            d.title.trim()
                ? d
                : {
                      ...d,
                      title: t("feedback.drill.titleDefault", {
                          fileName: file.name,
                      }),
                  },
        );
    };
    // Once when the form turns to a drill import, and again on each "Report this drill"
    const lastDrillAsk = useRef<number | null>(null);
    const drillAsk = requested?.type === "drill_import" ? requested.nonce : 0;
    useEffect(() => {
        if (!drillImport || lastDrillAsk.current === drillAsk) return;
        lastDrillAsk.current = drillAsk;
        setLoadingDrillFile(true);
        void window.electron.report
            .lastDrillFile()
            .then((file) => {
                if (
                    file &&
                    !drillFileProblem(
                        "drill_file",
                        file.name,
                        file.bytes.byteLength,
                    )
                )
                    takeDrill({
                        name: file.name,
                        bytes: toArrayBuffer(file.bytes),
                    });
            })
            .catch(() => {
                // Nothing remembered: the form asks for it
            })
            .finally(() => setLoadingDrillFile(false));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [drillImport, drillAsk]);
    const chooseDrill = async () => {
        const file = await chooseDrillForReport();
        if (!file) return;
        const reason = drillFileProblem(
            "drill_file",
            file.name,
            file.bytes.byteLength,
        );
        setPickProblem(reason ? { slot: "drill_file", reason } : null);
        if (!reason) takeDrill(file);
    };

    // A music import report starts with the score last picked for importing, named in the title
    const takeScore = (file: PickedFile) => {
        setScoreFile(file);
        setScorePickProblem(null);
        setDraft((d) =>
            d.title.trim()
                ? d
                : {
                      ...d,
                      title: t("feedback.score.titleDefault", {
                          fileName: file.name,
                      }),
                  },
        );
    };
    // Once when the form turns to a music import, and again on each "Send us this score"
    const lastScoreAsk = useRef<number | null>(null);
    const scoreAsk = requested?.type === "music_import" ? requested.nonce : 0;
    useEffect(() => {
        if (!musicImport || lastScoreAsk.current === scoreAsk) return;
        lastScoreAsk.current = scoreAsk;
        setLoadingScoreFile(true);
        void window.electron.report
            .lastScoreFile()
            .then((file) => {
                if (file && !scoreFileProblem(file.name, file.bytes.byteLength))
                    takeScore({
                        name: file.name,
                        bytes: toArrayBuffer(file.bytes),
                    });
            })
            .catch(() => {
                // Nothing remembered: the form asks for it
            })
            .finally(() => setLoadingScoreFile(false));
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [musicImport, scoreAsk]);

    const drillFilesToSend = (): ReportDrillFile[] =>
        drillImport && drillFile
            ? [
                  { slot: "drill_file", ...drillFile },
                  ...Object.entries(charts).map(([slot, file]) => ({
                      slot: slot as ChartSlot,
                      ...file,
                  })),
              ]
            : [];

    // Closing the drawer asks first once there's something to lose
    const dirty =
        recording.state.status === "done" ||
        draft.title.trim() !== "" ||
        draft.drillProblems.length > 0 ||
        draft.musicProblems.length > 0 ||
        Object.keys(charts).length > 0 ||
        Object.values(draft.answers).some((a) => a?.trim());
    useEffect(() => setDirty(dirty), [dirty, setDirty]);
    // The drawer can't be closed mid-send: the send would carry on unseen
    useEffect(() => {
        setSendingInStore(sending);
        return () => setSendingInStore(false);
    }, [sending, setSendingInStore]);

    const recordingStartedAt =
        recording.state.status === "recording"
            ? recording.state.startedAt
            : null;
    const stopRecording = recording.stop;
    useEffect(() => {
        if (!onRecordingChange) return;
        onRecordingChange(
            recordingStartedAt === null
                ? null
                : { startedAt: recordingStartedAt, stop: stopRecording },
        );
    }, [onRecordingChange, recordingStartedAt, stopRecording]);

    // Whether a show is open decides whether "Send my show file" is offered
    useEffect(() => {
        // Again whenever the window comes back to the front: the open show may have changed
        const refresh = () =>
            void window.electron.report
                .showInfo()
                .then((info) => setShowFileName(info?.fileName ?? null))
                .catch(() => setShowFileName(null));
        refresh();
        window.addEventListener("focus", refresh);
        return () => window.removeEventListener("focus", refresh);
    }, []);

    const update = (change: Partial<ReportDraft>) =>
        setDraft((d) => ({ ...d, ...change }));
    const setAnswer = (key: AnswerKey, value: string) =>
        setDraft((d) => ({ ...d, answers: { ...d.answers, [key]: value } }));
    const setConsent = (key: keyof ReportDraft["consent"], value: boolean) =>
        setDraft((d) => ({ ...d, consent: { ...d.consent, [key]: value } }));

    const hasVideo = recording.state.status === "done";
    const sendsShowFile = draft.sendShowFile && showFileName !== null;

    const [step, setStep] = useState<string | null>(null);
    useEffect(
        () =>
            window.electron.report.onProgress((p) =>
                setStep(
                    p.kind === "creating"
                        ? "feedback.sending.creating"
                        : `feedback.sending.${p.slot}`,
                ),
            ),
        [],
    );

    async function send() {
        setSending(true);
        setStep(null);
        setError(null);
        try {
            const drillFiles = drillFilesToSend();
            const scoreFileToSend =
                musicImport && scoreFile ? scoreFile : undefined;
            const payload = buildPayload(draft, context, {
                hasVideo,
                hasShowFile: sendsShowFile,
                hasDrillFile: drillFiles.length > 0,
                hasScoreFile: scoreFileToSend !== undefined,
            });
            const { url, showFileTooLarge } = await submitReport(payload, {
                sendShowFile: sendsShowFile,
                expectedShowFileName: showFileName ?? undefined,
                includeAudio: draft.includeMusic,
                includeAssets: draft.includeModels,
                recording:
                    recording.state.status === "done"
                        ? {
                              blob: recording.state.blob,
                              seconds: recording.state.seconds,
                          }
                        : undefined,
                drillFiles,
                scoreFile: scoreFileToSend,
            });
            onSent({ url, showFileTooLarge });
        } catch (error) {
            const status =
                error instanceof ReportSendError ? error.status : undefined;
            if (status === 409)
                void window.electron.report
                    .showInfo()
                    .then((info) => setShowFileName(info?.fileName ?? null));
            setError(sendFailure(status, error));
        } finally {
            setSending(false);
            setStep(null);
        }
    }

    return (
        <form
            className="mx-auto flex max-w-[36rem] flex-col gap-24 px-24 py-24"
            onSubmit={(e) => {
                e.preventDefault();
                if (problems.length === 0 && !needsImportFile && !sending)
                    void send();
            }}
        >
            <h1 className="text-h4">
                <T keyName="feedback.window.title" />
            </h1>

            <Field label={<T keyName="feedback.type.label" />}>
                <RadioGroup
                    value={draft.type ?? ""}
                    onValueChange={(value) =>
                        update({ type: value as ReportDraft["type"] })
                    }
                    className="flex flex-col gap-8"
                >
                    {REPORT_TYPES.map((type) => (
                        <label
                            key={type}
                            className="rounded-6 border-stroke bg-fg-1 has-[button[data-state=checked]]:border-accent flex cursor-pointer items-center gap-12 border p-12"
                        >
                            <RadioGroupItem value={type} />
                            <span className="flex flex-col">
                                <span className="text-body">
                                    <T keyName={`feedback.type.${type}`} />
                                </span>
                                <span className="text-sub text-text-subtitle">
                                    <T keyName={`feedback.type.${type}.hint`} />
                                </span>
                            </span>
                        </label>
                    ))}
                </RadioGroup>
            </Field>

            {drillImport && (
                <DrillReportFields
                    drillFile={drillFile}
                    loadingDrillFile={loadingDrillFile}
                    onChooseDrill={() => void chooseDrill()}
                    problems={draft.drillProblems}
                    onProblems={(drillProblems) => update({ drillProblems })}
                    charts={charts}
                    onChart={(slot, file) =>
                        setCharts((c) => {
                            const next = { ...c };
                            if (file) next[slot] = file;
                            else delete next[slot];
                            return next;
                        })
                    }
                    pickProblem={pickProblem}
                    onPickProblem={setPickProblem}
                />
            )}

            {musicImport && (
                <ScoreReportFields
                    scoreFile={scoreFile}
                    loadingScoreFile={loadingScoreFile}
                    onScoreFile={takeScore}
                    problems={draft.musicProblems}
                    onProblems={(musicProblems) => update({ musicProblems })}
                    pickProblem={scorePickProblem}
                    onPickProblem={setScorePickProblem}
                />
            )}

            {draft.type && (
                <>
                    <Field
                        label={<T keyName="feedback.title.label" />}
                        htmlFor="report-title"
                    >
                        <Input
                            id="report-title"
                            maxLength={TITLE_MAX_LENGTH}
                            value={draft.title}
                            placeholder={t("feedback.title.placeholder")}
                            onChange={(e) => update({ title: e.target.value })}
                        />
                    </Field>

                    {QUESTIONS[draft.type].map((q) => (
                        <Field
                            key={q.key}
                            htmlFor={`report-${q.key}`}
                            label={
                                <>
                                    <T keyName={`feedback.question.${q.key}`} />
                                    {!q.required && (
                                        <span className="text-text-subtitle">
                                            {" "}
                                            <T keyName="feedback.optional" />
                                        </span>
                                    )}
                                </>
                            }
                        >
                            <TextArea
                                id={`report-${q.key}`}
                                rows={q.key === "steps" ? 4 : 3}
                                value={draft.answers[q.key] ?? ""}
                                placeholder={t(
                                    `feedback.question.${q.key}.placeholder`,
                                )}
                                onChange={(e) =>
                                    setAnswer(q.key, e.target.value)
                                }
                            />
                        </Field>
                    ))}

                    <Field label={<T keyName="feedback.attach.label" />}>
                        <div className="flex flex-col gap-12">
                            {showFileName !== null ? (
                                <ShowFileCard
                                    fileName={showFileName}
                                    send={draft.sendShowFile}
                                    onSend={(v) => update({ sendShowFile: v })}
                                    includeMusic={draft.includeMusic}
                                    onIncludeMusic={(v) =>
                                        update({ includeMusic: v })
                                    }
                                    includeModels={draft.includeModels}
                                    onIncludeModels={(v) =>
                                        update({ includeModels: v })
                                    }
                                />
                            ) : (
                                <p className="text-sub text-text-subtitle">
                                    <T keyName="feedback.attach.noShow" />
                                </p>
                            )}
                            <RecordingControls
                                recording={recording}
                                microphone={microphone}
                                onMicrophone={setMicrophone}
                            />
                            <p className="text-sub text-text-subtitle">
                                <T keyName="feedback.attach.diagnostics" />
                            </p>
                        </div>
                    </Field>

                    <Field label={<T keyName="feedback.public.label" />}>
                        <div className="flex flex-col gap-12">
                            <p className="text-sub text-text-subtitle">
                                <T keyName="feedback.public.notice" />
                            </p>
                            {hasVideo && (
                                <CheckRow
                                    id="report-video-public"
                                    checked={draft.consent.videoPublic}
                                    onChange={(v) =>
                                        setConsent("videoPublic", v)
                                    }
                                    label={
                                        <T keyName="feedback.public.video" />
                                    }
                                />
                            )}
                            {sendsShowFile && (
                                <CheckRow
                                    id="report-show-public"
                                    checked={draft.consent.showFilePublic}
                                    onChange={(v) =>
                                        setConsent("showFilePublic", v)
                                    }
                                    label={
                                        <T keyName="feedback.public.showFile" />
                                    }
                                />
                            )}
                            {drillImport && drillFile && (
                                <CheckRow
                                    id="report-drill-test-public"
                                    checked={draft.consent.drillTestPublic}
                                    onChange={(v) =>
                                        setConsent("drillTestPublic", v)
                                    }
                                    label={
                                        <T keyName="feedback.public.drillTest" />
                                    }
                                    hint={
                                        <T keyName="feedback.public.drillTest.hint" />
                                    }
                                />
                            )}
                            {musicImport && scoreFile && (
                                <CheckRow
                                    id="report-score-test-public"
                                    checked={draft.consent.scoreTestPublic}
                                    onChange={(v) =>
                                        setConsent("scoreTestPublic", v)
                                    }
                                    label={
                                        <T keyName="feedback.public.scoreTest" />
                                    }
                                    hint={
                                        <T keyName="feedback.public.scoreTest.hint" />
                                    }
                                />
                            )}
                            <CheckRow
                                id="report-credit"
                                checked={draft.consent.creditByName}
                                onChange={(v) => setConsent("creditByName", v)}
                                label={<T keyName="feedback.public.credit" />}
                            />
                        </div>
                    </Field>

                    <div className="flex flex-col gap-12">
                        <Button
                            type="submit"
                            className="self-start"
                            disabled={
                                problems.length > 0 ||
                                needsImportFile ||
                                sending ||
                                recording.state.status === "recording"
                            }
                        >
                            <T
                                keyName={
                                    sending
                                        ? (step ?? "feedback.sending")
                                        : "feedback.send"
                                }
                            />
                        </Button>
                        {needsDrillFile && !loadingDrillFile && (
                            <p className="text-sub text-text-subtitle">
                                <T keyName="feedback.drill.file.needed" />
                            </p>
                        )}
                        {needsScoreFile && !loadingScoreFile && (
                            <p className="text-sub text-text-subtitle">
                                <T keyName="feedback.score.file.needed" />
                            </p>
                        )}
                        {error && (
                            <div
                                role="alert"
                                className="text-sub flex flex-col gap-4"
                            >
                                <p className="text-red">
                                    <T keyName={error.key} />
                                </p>
                                {error.detail && (
                                    <p className="text-text-subtitle font-mono break-words">
                                        <T
                                            keyName="feedback.error.details"
                                            params={{ message: error.detail }}
                                        />
                                    </p>
                                )}
                            </div>
                        )}
                        <p className="text-sub text-text-subtitle">
                            <T keyName="feedback.retention" />
                        </p>
                    </div>
                </>
            )}
        </form>
    );
}

function CheckRow({
    id,
    checked,
    onChange,
    label,
    hint,
}: {
    id: string;
    checked: boolean;
    onChange: (checked: boolean) => void;
    label: ReactNode;
    hint?: ReactNode;
}) {
    return (
        <div className="flex items-start gap-12">
            <Checkbox
                id={id}
                checked={checked}
                onCheckedChange={(v) => onChange(v === true)}
            />
            <label htmlFor={id} className="flex flex-col pt-4">
                <span className="text-body">{label}</span>
                {hint && (
                    <span className="text-sub text-text-subtitle">{hint}</span>
                )}
            </label>
        </div>
    );
}

/**
 * The show copy: whether to send it, which file, and whether its music and imported models'
 * files go too. Models (fork #1027) are offered only when the show has some; without them the
 * copy still says how big each was and how detailed.
 */
function ShowFileCard({
    fileName,
    send,
    onSend,
    includeMusic,
    onIncludeMusic,
    includeModels,
    onIncludeModels,
}: {
    fileName: string;
    send: boolean;
    onSend: (send: boolean) => void;
    includeMusic: boolean;
    onIncludeMusic: (include: boolean) => void;
    includeModels: boolean;
    onIncludeModels: (include: boolean) => void;
}) {
    const { data: assets } = useQuery({
        ...showAssetsQueryOptions(),
        enabled: send,
    });
    const { data: sizes } = useQuery({
        ...showAssetSizesQueryOptions(),
        enabled: send && (assets?.length ?? 0) > 0,
    });
    const sizeText = useSizeText();
    // A show without models never sends any: the switch, hidden, can't stay on from another show
    const hasModels = (assets?.length ?? 0) > 0;
    useEffect(() => {
        if (assets && !hasModels && includeModels) onIncludeModels(false);
    }, [assets, hasModels, includeModels, onIncludeModels]);
    const modelBytes = sizes
        ? [...sizes.values()].reduce((n, bytes) => n + bytes, 0)
        : null;
    return (
        <div
            className={clsx(
                "rounded-6 border-stroke bg-fg-1 flex flex-col border",
                send && "border-accent/60",
            )}
        >
            <div className="flex items-center gap-12 p-12">
                <Checkbox
                    id="report-show-file"
                    checked={send}
                    onCheckedChange={(v) => onSend(v === true)}
                />
                <label
                    htmlFor="report-show-file"
                    className="flex min-w-0 flex-1 cursor-pointer flex-col gap-2"
                >
                    <span className="text-body">
                        <T keyName="feedback.attach.showFile" />
                    </span>
                    <span
                        className={clsx(
                            "flex min-w-0 items-center gap-6",
                            !send && "opacity-50",
                        )}
                    >
                        <FileIcon size={18} className="text-accent shrink-0" />
                        <span className="text-body truncate font-mono font-medium">
                            {fileName}
                        </span>
                    </span>
                </label>
            </div>
            {send && (
                <div className="border-stroke text-sub flex flex-col gap-8 border-t px-12 py-10 pl-52">
                    <span className="text-text-subtitle flex items-center gap-6">
                        <ShieldCheckIcon size={16} className="shrink-0" />
                        <T keyName="feedback.attach.showFile.scrubbed" />
                    </span>
                    <div className="flex items-center gap-6">
                        <MusicNotesIcon
                            size={16}
                            className="text-text-subtitle shrink-0"
                        />
                        <span className="flex-1">
                            <T
                                keyName={
                                    includeMusic
                                        ? "feedback.attach.music.on"
                                        : "feedback.attach.music.off"
                                }
                            />
                        </span>
                        <label
                            htmlFor="report-music"
                            className="text-text-subtitle cursor-pointer"
                        >
                            <T keyName="feedback.attach.music" />
                        </label>
                        <Switch
                            id="report-music"
                            checked={includeMusic}
                            onCheckedChange={onIncludeMusic}
                        />
                    </div>
                    {(assets?.length ?? 0) > 0 && (
                        <div
                            className="flex items-center gap-6"
                            data-testid="report-models"
                        >
                            <CubeIcon
                                size={16}
                                className="text-text-subtitle shrink-0"
                            />
                            <span className="flex-1">
                                {includeModels ? (
                                    <T
                                        keyName="feedback.attach.models.on"
                                        params={{
                                            size:
                                                modelBytes === null
                                                    ? "…"
                                                    : sizeText(modelBytes),
                                        }}
                                    />
                                ) : (
                                    <T keyName="feedback.attach.models.off" />
                                )}
                            </span>
                            <label
                                htmlFor="report-models"
                                className="text-text-subtitle cursor-pointer"
                            >
                                <T keyName="feedback.attach.models" />
                            </label>
                            <Switch
                                id="report-models"
                                checked={includeModels}
                                onCheckedChange={onIncludeModels}
                            />
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}

function RecordingControls({
    recording,
    microphone,
    onMicrophone,
}: {
    recording: ReturnType<typeof useReportRecording>;
    microphone: boolean;
    onMicrophone: (on: boolean) => void;
}) {
    const { state } = recording;
    const [now, setNow] = useState(Date.now());
    useEffect(() => {
        if (state.status !== "recording") return;
        const timer = setInterval(() => setNow(Date.now()), 500);
        return () => clearInterval(timer);
    }, [state.status]);

    if (state.status === "recording") {
        const seconds = Math.max(0, Math.round((now - state.startedAt) / 1000));
        return (
            <div className="rounded-6 border-red flex items-center gap-12 border p-12">
                {/* Still, like the recording bar's (no endless animation while recording) */}
                <span className="bg-red size-8 rounded-full" />
                <span className="text-body flex-1">
                    <T
                        keyName="feedback.record.recording"
                        params={{ time: formatSeconds(seconds) }}
                    />
                </span>
                <Button
                    type="button"
                    variant="red"
                    size="compact"
                    onClick={recording.stop}
                >
                    <T keyName="feedback.record.stop" />
                </Button>
            </div>
        );
    }
    if (state.status === "done") {
        return (
            <div className="rounded-6 border-stroke flex flex-col gap-12 border p-12">
                <RecordingPreview blob={state.blob} />
                <div className="flex items-center gap-12">
                    <span className="text-body flex-1">
                        <T
                            keyName="feedback.record.done"
                            params={{ time: formatSeconds(state.seconds) }}
                        />
                    </span>
                    <Button
                        type="button"
                        variant="secondary"
                        size="compact"
                        onClick={recording.discard}
                    >
                        <T keyName="feedback.record.discard" />
                    </Button>
                </div>
            </div>
        );
    }
    return (
        <div className="flex flex-col gap-8">
            <div className="flex items-center gap-12">
                <Button
                    type="button"
                    variant="secondary"
                    size="compact"
                    onClick={() => void recording.start({ microphone })}
                >
                    <T keyName="feedback.record.start" />
                </Button>
                <div className="flex items-center gap-8">
                    <Checkbox
                        id="report-microphone"
                        checked={microphone}
                        onCheckedChange={(v) => onMicrophone(v === true)}
                    />
                    <label htmlFor="report-microphone" className="text-body">
                        <T keyName="feedback.record.microphone" />
                    </label>
                </div>
            </div>
            <p className="text-sub text-text-subtitle">
                <T
                    keyName={
                        isWebBuild
                            ? "feedback.record.webHint"
                            : "feedback.record.hint"
                    }
                />
            </p>
            {state.status === "failed" && (
                <p className="text-sub text-red">
                    <T
                        keyName={
                            isWebBuild
                                ? WEB_RECORDING_FAILED[state.reason]
                                : `feedback.record.failed.${state.reason}`
                        }
                    />
                </p>
            )}
        </div>
    );
}

/** The finished clip, to watch and listen to before sending */
function RecordingPreview({ blob }: { blob: Blob }) {
    const { t } = useTranslate();
    const [url, setUrl] = useState<string | null>(null);
    useEffect(() => {
        const objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
        return () => URL.revokeObjectURL(objectUrl);
    }, [blob]);
    if (!url) return null;
    return (
        <video
            src={url}
            controls
            preload="metadata"
            aria-label={t("feedback.record.preview")}
            className="rounded-6 max-h-[16rem] w-full bg-black"
        />
    );
}

/** In a browser the picker and the permissions are the browser's own */
const WEB_RECORDING_FAILED = {
    denied: "feedback.record.failed.webDenied",
    microphone: "feedback.record.failed.webMicrophone",
    unsupported: "feedback.record.failed.webUnsupported",
} as const;

export const formatSeconds = (s: number) =>
    `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
