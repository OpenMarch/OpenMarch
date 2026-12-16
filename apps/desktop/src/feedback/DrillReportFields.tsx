/**
 * The drill import part of the report form (om-online#117): the drill file that didn't come in
 * right (the last one picked for importing, or another), the "What came in wrong?" boxes, and
 * coordinate sheets or drill charts to compare it with.
 */
import { useRef } from "react";
import { T } from "@tolgee/react";
import { Button, Checkbox } from "@openmarch/ui";
import { FileIcon, XIcon } from "@phosphor-icons/react";
import { useSizeText } from "@/components/assets/AssetsView";
import { DRILL_PROBLEMS, type DrillProblem } from "./reportDraft";
import { DRILL_CHART_ACCEPT, drillFileProblem } from "./drillReportFiles";
import type { DrillReportFileSlot } from "./reportUpload";
import Field from "./ReportField";

/** A file picked for the report, held until it's sent */
export interface PickedFile {
    readonly name: string;
    readonly bytes: ArrayBuffer;
}

export type ChartSlot = Exclude<DrillReportFileSlot, "drill_file">;
export const CHART_SLOTS: readonly ChartSlot[] = [
    "coordinate_sheets",
    "drill_charts",
];

/** Why a picked file was refused, to say under its row */
export type PickProblem = {
    slot: DrillReportFileSlot;
    reason: "type" | "size";
};

export const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer =>
    bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
    ) as ArrayBuffer;

/** Asks for a drill file in the same dialog drill import uses; null when canceled */
export async function chooseDrillForReport(): Promise<PickedFile | null> {
    const file = await window.electron.chooseDrillFile();
    if (!file) return null;
    return {
        name: file.path.split(/[\\/]/).pop() ?? file.path,
        bytes: toArrayBuffer(file.bytes),
    };
}

export default function DrillReportFields({
    drillFile,
    loadingDrillFile,
    onChooseDrill,
    problems,
    onProblems,
    charts,
    onChart,
    pickProblem,
    onPickProblem,
}: {
    drillFile: PickedFile | null;
    loadingDrillFile: boolean;
    onChooseDrill: () => void;
    problems: readonly DrillProblem[];
    onProblems: (problems: DrillProblem[]) => void;
    charts: Partial<Record<ChartSlot, PickedFile>>;
    onChart: (slot: ChartSlot, file: PickedFile | null) => void;
    pickProblem: PickProblem | null;
    onPickProblem: (problem: PickProblem | null) => void;
}) {
    const sizeText = useSizeText();
    const toggle = (problem: DrillProblem, on: boolean) =>
        onProblems(
            on ? [...problems, problem] : problems.filter((p) => p !== problem),
        );

    return (
        <>
            <Field label={<T keyName="feedback.drill.file.label" />}>
                <div className="flex flex-col gap-8">
                    {drillFile ? (
                        <div
                            className="rounded-6 border-accent/60 bg-fg-1 flex items-center gap-12 border p-12"
                            data-testid="report-drill-file"
                        >
                            <FileIcon
                                size={18}
                                className="text-accent shrink-0"
                            />
                            <span className="text-body min-w-0 flex-1 truncate font-mono font-medium">
                                {drillFile.name}
                            </span>
                            <span className="text-sub text-text-subtitle shrink-0">
                                {sizeText(drillFile.bytes.byteLength)}
                            </span>
                            <Button
                                type="button"
                                variant="secondary"
                                size="compact"
                                onClick={onChooseDrill}
                            >
                                <T keyName="feedback.drill.file.change" />
                            </Button>
                        </div>
                    ) : (
                        <div className="flex flex-col gap-8">
                            <p className="text-sub text-text-subtitle">
                                <T
                                    keyName={
                                        loadingDrillFile
                                            ? "feedback.drill.file.loading"
                                            : "feedback.drill.file.none"
                                    }
                                />
                            </p>
                            <Button
                                type="button"
                                variant="secondary"
                                size="compact"
                                className="self-start"
                                disabled={loadingDrillFile}
                                onClick={onChooseDrill}
                            >
                                <T keyName="feedback.drill.file.choose" />
                            </Button>
                        </div>
                    )}
                    {pickProblem?.slot === "drill_file" && (
                        <PickProblemText reason={pickProblem.reason} />
                    )}
                </div>
            </Field>

            <Field
                label={
                    <>
                        <T keyName="feedback.drill.problems.label" />
                        <span className="text-text-subtitle">
                            {" "}
                            <T keyName="feedback.drill.problems.hint" />
                        </span>
                    </>
                }
            >
                <div className="grid grid-cols-1 gap-8 sm:grid-cols-2">
                    {DRILL_PROBLEMS.map((problem) => (
                        <div key={problem} className="flex items-start gap-8">
                            <Checkbox
                                id={`report-drill-${problem}`}
                                checked={problems.includes(problem)}
                                onCheckedChange={(v) =>
                                    toggle(problem, v === true)
                                }
                            />
                            <label
                                htmlFor={`report-drill-${problem}`}
                                className="text-body pt-2"
                            >
                                <T
                                    keyName={`feedback.drill.problem.${problem}`}
                                />
                            </label>
                        </div>
                    ))}
                </div>
            </Field>

            <Field
                label={
                    <>
                        <T keyName="feedback.drill.charts.label" />
                        <span className="text-text-subtitle">
                            {" "}
                            <T keyName="feedback.optional" />
                        </span>
                    </>
                }
            >
                <div className="flex flex-col gap-8">
                    <p className="text-sub text-text-subtitle">
                        <T keyName="feedback.drill.charts.hint" />
                    </p>
                    {CHART_SLOTS.map((slot) => (
                        <ChartRow
                            key={slot}
                            slot={slot}
                            file={charts[slot] ?? null}
                            onFile={(file) => onChart(slot, file)}
                            problem={
                                pickProblem?.slot === slot
                                    ? pickProblem.reason
                                    : null
                            }
                            onProblem={(reason) =>
                                onPickProblem(reason ? { slot, reason } : null)
                            }
                            sizeText={sizeText}
                        />
                    ))}
                </div>
            </Field>
        </>
    );
}

function ChartRow({
    slot,
    file,
    onFile,
    problem,
    onProblem,
    sizeText,
}: {
    slot: ChartSlot;
    file: PickedFile | null;
    onFile: (file: PickedFile | null) => void;
    problem: "type" | "size" | null;
    onProblem: (reason: "type" | "size" | null) => void;
    sizeText: (bytes: number) => string;
}) {
    const input = useRef<HTMLInputElement>(null);
    return (
        <div className="flex flex-col gap-4">
            <div
                className="rounded-6 border-stroke bg-fg-1 flex items-center gap-12 border p-12"
                data-testid={`report-${slot}`}
            >
                <span className="text-body shrink-0">
                    <T keyName={`feedback.drill.charts.${slot}`} />
                </span>
                {file ? (
                    <>
                        <span className="text-sub text-text-subtitle min-w-0 flex-1 truncate">
                            {file.name} · {sizeText(file.bytes.byteLength)}
                        </span>
                        <RemoveButton onClick={() => onFile(null)} />
                    </>
                ) : (
                    <>
                        <span className="flex-1" />
                        <Button
                            type="button"
                            variant="secondary"
                            size="compact"
                            onClick={() => input.current?.click()}
                        >
                            <T keyName="feedback.drill.charts.choose" />
                        </Button>
                    </>
                )}
                <input
                    ref={input}
                    type="file"
                    accept={DRILL_CHART_ACCEPT}
                    hidden
                    onChange={(e) => {
                        const picked = e.target.files?.[0];
                        e.target.value = "";
                        if (!picked) return;
                        const reason = drillFileProblem(
                            slot,
                            picked.name,
                            picked.size,
                        );
                        onProblem(reason);
                        if (reason) return;
                        void picked
                            .arrayBuffer()
                            .then((bytes) =>
                                onFile({ name: picked.name, bytes }),
                            );
                    }}
                />
            </div>
            {problem && <PickProblemText reason={problem} />}
        </div>
    );
}

function RemoveButton({ onClick }: { onClick: () => void }) {
    return (
        <Button
            type="button"
            variant="secondary"
            size="compact"
            onClick={onClick}
        >
            <XIcon size={14} />
            <T keyName="feedback.drill.charts.remove" />
        </Button>
    );
}

function PickProblemText({ reason }: { reason: "type" | "size" }) {
    return (
        <p className="text-sub text-red" role="alert">
            <T keyName={`feedback.drill.pick.${reason}`} />
        </p>
    );
}
