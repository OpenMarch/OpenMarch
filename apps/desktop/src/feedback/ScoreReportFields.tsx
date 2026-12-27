/**
 * The music import part of the report form: the MusicXML score that didn't come in right (the
 * last one picked for importing, or another) and the "What came in wrong?" boxes.
 */
import { useRef } from "react";
import { T } from "@tolgee/react";
import { Button, Checkbox } from "@openmarch/ui";
import { FileIcon } from "@phosphor-icons/react";
import { useSizeText } from "@/components/assets/AssetsView";
import { touchSafeAccept } from "@/utilities/fileAccept";
import { MUSIC_PROBLEMS, type MusicProblem } from "./reportDraft";
import { SCORE_FILE_ACCEPT, scoreFileProblem } from "./scoreReportFiles";
import type { PickedFile } from "./DrillReportFields";
import Field from "./ReportField";

export default function ScoreReportFields({
    scoreFile,
    loadingScoreFile,
    onScoreFile,
    problems,
    onProblems,
    pickProblem,
    onPickProblem,
}: {
    scoreFile: PickedFile | null;
    loadingScoreFile: boolean;
    onScoreFile: (file: PickedFile) => void;
    problems: readonly MusicProblem[];
    onProblems: (problems: MusicProblem[]) => void;
    /** Why the last picked file was refused */
    pickProblem: "type" | "size" | null;
    onPickProblem: (problem: "type" | "size" | null) => void;
}) {
    const sizeText = useSizeText();
    const input = useRef<HTMLInputElement>(null);
    const toggle = (problem: MusicProblem, on: boolean) =>
        onProblems(
            on ? [...problems, problem] : problems.filter((p) => p !== problem),
        );
    const choose = () => input.current?.click();

    return (
        <>
            <Field label={<T keyName="feedback.score.file.label" />}>
                <div className="flex flex-col gap-8">
                    {scoreFile ? (
                        <div
                            className="rounded-6 border-accent/60 bg-fg-1 flex items-center gap-12 border p-12"
                            data-testid="report-score-file"
                        >
                            <FileIcon
                                size={18}
                                className="text-accent shrink-0"
                            />
                            <span className="text-body min-w-0 flex-1 truncate font-mono font-medium">
                                {scoreFile.name}
                            </span>
                            <span className="text-sub text-text-subtitle shrink-0">
                                {sizeText(scoreFile.bytes.byteLength)}
                            </span>
                            <Button
                                type="button"
                                variant="secondary"
                                size="compact"
                                onClick={choose}
                            >
                                <T keyName="feedback.score.file.change" />
                            </Button>
                        </div>
                    ) : (
                        <div className="flex flex-col gap-8">
                            <p className="text-sub text-text-subtitle">
                                <T
                                    keyName={
                                        loadingScoreFile
                                            ? "feedback.score.file.loading"
                                            : "feedback.score.file.none"
                                    }
                                />
                            </p>
                            <Button
                                type="button"
                                variant="secondary"
                                size="compact"
                                className="self-start"
                                disabled={loadingScoreFile}
                                onClick={choose}
                            >
                                <T keyName="feedback.score.file.choose" />
                            </Button>
                        </div>
                    )}
                    <input
                        ref={input}
                        type="file"
                        accept={touchSafeAccept(SCORE_FILE_ACCEPT)}
                        hidden
                        data-testid="report-score-input"
                        onChange={(e) => {
                            const picked = e.target.files?.[0];
                            e.target.value = "";
                            if (!picked) return;
                            const reason = scoreFileProblem(
                                picked.name,
                                picked.size,
                            );
                            onPickProblem(reason);
                            if (reason) return;
                            void picked
                                .arrayBuffer()
                                .then((bytes) =>
                                    onScoreFile({ name: picked.name, bytes }),
                                );
                        }}
                    />
                    {pickProblem && (
                        <p className="text-sub text-red" role="alert">
                            <T keyName={`feedback.score.pick.${pickProblem}`} />
                        </p>
                    )}
                </div>
            </Field>

            <Field
                label={
                    <>
                        <T keyName="feedback.score.problems.label" />
                        <span className="text-text-subtitle">
                            {" "}
                            <T keyName="feedback.score.problems.hint" />
                        </span>
                    </>
                }
            >
                <div className="grid grid-cols-1 gap-8 sm:grid-cols-2">
                    {MUSIC_PROBLEMS.map((problem) => (
                        <div key={problem} className="flex items-start gap-8">
                            <Checkbox
                                id={`report-score-${problem}`}
                                checked={problems.includes(problem)}
                                onCheckedChange={(v) =>
                                    toggle(problem, v === true)
                                }
                            />
                            <label
                                htmlFor={`report-score-${problem}`}
                                className="text-body pt-2"
                            >
                                <T
                                    keyName={`feedback.score.problem.${problem}`}
                                />
                            </label>
                        </div>
                    ))}
                </div>
            </Field>
        </>
    );
}
