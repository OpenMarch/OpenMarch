import { useState } from "react";
import { create } from "zustand";
import { T, useTranslate } from "@tolgee/react";
import { WarningIcon } from "@phosphor-icons/react";
import {
    AlertDialog,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogTitle,
    Button,
} from "@openmarch/ui";
import type { DrillShow } from "@openmarch/drill-interop";
import { db } from "@/global/database/db";
import { useQueryClient } from "@tanstack/react-query";
import tolgee from "@/global/singletons/Tolgee";
import { readDrillFile } from "./importDrill";
import {
    castGroups,
    castIsSettled,
    type CastGroup,
    type CastPicks,
} from "./castMapping";
import CastMappingTable from "./CastMappingTable";
import {
    addDrillToShow,
    planDrillAppendInTransaction,
} from "./appendDrillImport";
import { reportExtras, reportOf, somethingNotExact } from "./importReport";
import {
    DrillImportPreviewBadge,
    DrillImportPreviewNote,
} from "./DrillImportPreview";
import {
    checkDrillImport,
    drillImportFailed,
    isOlderDrillFormat,
} from "./DrillImportNotices";

const DEFAULT_LEAD_IN_COUNTS = 8;

interface PendingDrill {
    fileName: string;
    show: DrillShow;
    /** The new page the drill's first set lands on */
    page: string;
    added: string[];
    absent: string[];
    matched: number;
    refusals: string[];
    /** Drill numbers of the performers the drill puts off the show's field */
    offField: string[];
    /** The labels with performers new to the show, who need a section */
    newGroups: CastGroup[];
}

/** The drill picked for adding to the open show, until it's added or canceled */
export const useAddDrillStore = create<{
    readonly pending: PendingDrill | null;
    readonly setPending: (pending: PendingDrill | null) => void;
}>((set) => ({
    pending: null,
    setPending: (pending) => set({ pending }),
}));

const fileNameOf = (path: string) => path.split(/[\\/]/).pop() ?? path;

/**
 * Asks for a drill file from another app, reads it and plans adding it after the open show's
 * last page, then opens {@link AddDrillDialog} on what it found. Nothing is written yet.
 */
export async function chooseDrillToAdd(): Promise<void> {
    const file = await window.electron.chooseDrillFile();
    if (!file) return;
    const fileName = fileNameOf(file.path);
    try {
        const show = await readDrillFile(file.path, file.bytes);
        const { notices, matched, refusals, firstPage, offField } =
            await planDrillAppendInTransaction(db, show, {
                leadInCounts: DEFAULT_LEAD_IN_COUNTS,
            });
        const labels = (kind: "added" | "absent") =>
            notices.filter((n) => n.kind === kind).map((n) => n.label);
        useAddDrillStore.getState().setPending({
            fileName,
            show,
            page: firstPage,
            added: labels("added"),
            absent: labels("absent"),
            matched: show.performers.filter((p) => matched.has(p.id)).length,
            refusals,
            offField,
            // A matched marcher keeps its section and its name
            newGroups: castGroups(
                show,
                new Set(
                    show.performers
                        .map((p) => p.id)
                        .filter((id) => !matched.has(id)),
                ),
            ),
        });
    } catch (error) {
        const olderFormat = isOlderDrillFormat(error);
        drillImportFailed({
            message: olderFormat
                ? tolgee.t("drillImport.failed.olderFormat")
                : tolgee.t("addDrill.readFailed", {
                      fileName,
                      error:
                          error instanceof Error
                              ? error.message
                              : String(error),
                  }),
            fileName,
            olderFormat,
            source: "add drill",
        });
    }
}

const listed = (labels: string[]) =>
    labels.slice(0, 12).join(", ") + (labels.length > 12 ? ", …" : "");

/**
 * Says what adding a drill to the open show will do (who matches by drill number, who's new, who
 * holds, and why it can't be added, if so) and adds it as one undo step.
 */
export default function AddDrillDialog() {
    const { t } = useTranslate();
    const queryClient = useQueryClient();
    const pending = useAddDrillStore((s) => s.pending);
    const setPending = useAddDrillStore((s) => s.setPending);
    const [leadIn, setLeadIn] = useState(DEFAULT_LEAD_IN_COUNTS);
    const [adding, setAdding] = useState(false);
    const [castPicks, setCastPicks] = useState<CastPicks>({});
    if (!pending) return null;
    // The dialog stays mounted, so what was chosen for this drill mustn't reach the next one
    const reset = () => {
        setPending(null);
        setLeadIn(DEFAULT_LEAD_IN_COUNTS);
        setCastPicks({});
    };
    const close = () => {
        if (!adding) reset();
    };
    const validLeadIn = Number.isInteger(leadIn) && leadIn >= 1;
    const add = async () => {
        setAdding(true);
        try {
            // The props it adds wear their pictures; one matched to the show's keeps its model
            const result = await addDrillToShow(db, pending.show, {
                leadInCounts: leadIn,
                castPicks,
            });
            await queryClient.invalidateQueries();
            const report = reportOf(
                result.notices.filter(
                    (n) => n.kind !== "added" && n.kind !== "absent",
                ),
            );
            const extras = reportExtras(report, (key, params) =>
                t(key, params as Record<string, string | number>),
            );
            const lead =
                report.notices === 0
                    ? t("addDrill.done", { page: pending.page })
                    : // Every notice is about the whole drill: no page to name
                      report.pages.length === 0
                      ? t("addDrill.doneCheckShow", {
                            page: pending.page,
                            count: report.notices,
                        })
                      : t("addDrill.doneCheck", {
                            page: pending.page,
                            count: report.notices,
                            pages: listed(report.pages),
                        });
            // Asks whether it looks right; without reports, a plain toast says what happened
            checkDrillImport({
                lines: [lead, ...extras],
                approximations: somethingNotExact(report),
                source: "add drill",
            });
            setAdding(false);
            reset();
        } catch (error) {
            setAdding(false);
            drillImportFailed({
                message: t("addDrill.failed", {
                    error:
                        error instanceof Error ? error.message : String(error),
                }),
                fileName: pending.fileName,
                source: "add drill",
                // The drawer can't be used under this dialog
                beforeReport: reset,
            });
        }
    };
    const refused = pending.refusals.length > 0;

    return (
        <AlertDialog
            open
            onOpenChange={(open) => {
                if (!open) close();
            }}
        >
            <AlertDialogContent
                className="max-w-[40rem]"
                data-testid="add-drill-dialog"
            >
                <AlertDialogTitle>
                    <span className="flex items-center gap-8">
                        <T keyName="addDrill.title" />
                        <DrillImportPreviewBadge />
                    </span>
                </AlertDialogTitle>
                <AlertDialogDescription>
                    <div className="flex flex-col gap-12">
                        <p>
                            <T
                                keyName="addDrill.summary"
                                params={{
                                    fileName: pending.fileName,
                                    performers: pending.show.performers.length,
                                    props: pending.show.props.length,
                                    sets: pending.show.sets.length,
                                }}
                            />
                        </p>
                        {refused ? (
                            <div
                                className="border-red text-text rounded-6 flex flex-col gap-4 border p-8"
                                role="alert"
                            >
                                <T keyName="addDrill.refused" />
                                <ul className="list-disc pl-16">
                                    {pending.refusals.map((r) => (
                                        <li key={r}>{r}</li>
                                    ))}
                                </ul>
                            </div>
                        ) : (
                            <>
                                <p>
                                    <T
                                        keyName="addDrill.where"
                                        params={{ page: pending.page }}
                                    />
                                </p>
                                <label className="flex items-center justify-between gap-12">
                                    <T keyName="addDrill.leadIn" />
                                    <input
                                        type="number"
                                        min={1}
                                        step={1}
                                        value={
                                            Number.isNaN(leadIn) ? "" : leadIn
                                        }
                                        onChange={(e) =>
                                            setLeadIn(e.target.valueAsNumber)
                                        }
                                        className="border-stroke bg-fg-2 text-text rounded-6 w-64 border px-8 py-4"
                                        data-testid="add-drill-lead-in"
                                    />
                                </label>
                                {pending.offField.length > 0 && (
                                    <div
                                        className="rounded-6 border-yellow bg-yellow/10 text-text flex items-start gap-8 border p-8"
                                        role="alert"
                                        data-testid="add-drill-off-field"
                                    >
                                        <WarningIcon
                                            size={16}
                                            className="text-yellow mt-2 shrink-0"
                                        />
                                        <span>
                                            <T
                                                keyName="addDrill.offField"
                                                params={{
                                                    count: pending.offField
                                                        .length,
                                                    labels: listed(
                                                        pending.offField,
                                                    ),
                                                }}
                                            />
                                        </span>
                                    </div>
                                )}
                                <ul className="flex list-disc flex-col gap-4 pl-16">
                                    <li>
                                        <T
                                            keyName="addDrill.matched"
                                            params={{ count: pending.matched }}
                                        />
                                    </li>
                                    {pending.added.length > 0 && (
                                        <li>
                                            <T
                                                keyName="addDrill.added"
                                                params={{
                                                    count: pending.added.length,
                                                    labels: listed(
                                                        pending.added,
                                                    ),
                                                }}
                                            />
                                        </li>
                                    )}
                                    {pending.absent.length > 0 && (
                                        <li>
                                            <T
                                                keyName="addDrill.absent"
                                                params={{
                                                    count: pending.absent
                                                        .length,
                                                    labels: listed(
                                                        pending.absent,
                                                    ),
                                                }}
                                            />
                                        </li>
                                    )}
                                </ul>
                                {pending.newGroups.length > 0 && (
                                    <div className="flex max-h-[40vh] flex-col gap-8 overflow-y-auto">
                                        <p>
                                            <T keyName="addDrill.sections" />
                                        </p>
                                        <CastMappingTable
                                            groups={pending.newGroups}
                                            picks={castPicks}
                                            onChange={setCastPicks}
                                        />
                                    </div>
                                )}
                            </>
                        )}
                    </div>
                </AlertDialogDescription>
                <DrillImportPreviewNote />
                <div className="flex justify-end gap-8">
                    <Button
                        variant="secondary"
                        onClick={close}
                        disabled={adding}
                    >
                        <T keyName="addDrill.cancel" />
                    </Button>
                    {!refused && (
                        <Button
                            onClick={() => void add()}
                            disabled={
                                adding ||
                                !validLeadIn ||
                                !castIsSettled(pending.newGroups, castPicks)
                            }
                            data-testid="add-drill-confirm"
                        >
                            <T keyName="addDrill.add" />
                        </Button>
                    )}
                </div>
            </AlertDialogContent>
        </AlertDialog>
    );
}
