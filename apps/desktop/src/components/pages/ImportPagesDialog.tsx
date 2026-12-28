import { useMemo, useRef, useState, type RefObject } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslate } from "@tolgee/react";
import { toast } from "sonner";
import {
    CheckCircleIcon,
    DownloadSimpleIcon,
    FileCsvIcon,
    UploadSimpleIcon,
    XCircleIcon,
} from "@phosphor-icons/react";
import {
    Button,
    Dialog,
    DialogContent,
    DialogDescription,
    DialogTitle,
} from "@openmarch/ui";
import { generatePageNames } from "@openmarch/core";
import { appendPageListMutationOptions } from "@/hooks/queries/useAppendPages";
import { MAX_COUNTS_PER_PAGE } from "@/db-functions/appendPages";
import { MAX_COUNTS_PER_EDIT } from "@/db-functions/endlessCounts";
import { workspaceSettingsQueryOptions } from "@/hooks/queries/useWorkspaceSettings";
import { useTimingObjects } from "@/hooks";
import { useImportPagesDialogStore } from "@/stores/ImportPagesDialogStore";
import { downloadCsv, readTextFile } from "@/utilities/csvFile";
import { touchSafeAccept } from "@/utilities/fileAccept";
import { formatList } from "@/utilities/formatList";
import {
    EXAMPLE_PAGES_CSV,
    PAGES_CSV_COLUMNS,
    pagesToAppend,
    planPagesCsv,
    type PagesCsvPlan,
} from "./pagesCsv";

/**
 * **Import pages from CSV** (#251): choose a file, see the pages it makes or what is wrong with
 * each row, then add them after the last page as one undo step. A row that can't be read stops
 * the whole import: leaving it out would put every page after it on the wrong counts.
 */
export default function ImportPagesDialog() {
    const open = useImportPagesDialogStore((s) => s.open);
    const setOpen = useImportPagesDialogStore((s) => s.setOpen);
    // Set as soon as an import starts, before React draws it: a second click adds nothing, and the
    // dialog stays until the pages are in
    const importing = useRef(false);
    if (!open) return null;
    return (
        <Dialog
            open
            onOpenChange={(next) => {
                if (!importing.current) setOpen(next);
            }}
        >
            <DialogContent className="max-h-[90vh] w-[min(32rem,90vw)] overflow-y-auto">
                <ImportPagesBody
                    importing={importing}
                    close={() => setOpen(false)}
                />
            </DialogContent>
        </Dialog>
    );
}

function ImportPagesBody({
    importing,
    close,
}: {
    importing: RefObject<boolean>;
    close: () => void;
}) {
    const { t } = useTranslate();
    const fileInput = useRef<HTMLInputElement>(null);
    const latestFile = useRef<File>(undefined);
    const [file, setFile] = useState<{ name: string; text: string }>();
    const [readError, setReadError] = useState(false);
    const plan = useMemo(() => file && planPagesCsv(file.text), [file]);
    const counts = plan ? totalCounts(plan) : 0;
    const ready =
        !!plan &&
        plan.rows.length > 0 &&
        plan.rows.every((r) => r.page) &&
        counts <= MAX_COUNTS_PER_EDIT;
    const success =
        ready &&
        t("pages.csv.result.success", { pages: plan.rows.length, counts });

    const { mutate, isPending } = useMutation({
        ...appendPageListMutationOptions(useQueryClient(), (added) => {
            toast.success(
                t("timeline.appendCounts.pagesAdded", { pages: added }),
            );
            close();
        }),
        // Here, not on `mutate`: a successful import closes this window before it settles, and
        // callbacks given to `mutate` don't run once the window is gone
        onSettled: () => {
            importing.current = false;
        },
    });

    const importPages = () => {
        if (!ready || importing.current) return;
        importing.current = true;
        mutate(pagesToAppend(plan));
    };

    const onFile = async (chosen: File | undefined) => {
        if (!chosen) return;
        latestFile.current = chosen;
        setReadError(false);
        setFile(undefined);
        const text = await readTextFile(chosen).catch(() => null);
        // A newer file was chosen while this one was read
        if (latestFile.current !== chosen) return;
        if (text === null) setReadError(true);
        else setFile({ name: chosen.name, text });
    };

    return (
        <div className="flex flex-col gap-16" data-testid="import-pages-dialog">
            <DialogTitle>{t("pages.csv.title")}</DialogTitle>
            <DialogDescription>{t("pages.csv.description")}</DialogDescription>
            <div className="flex flex-wrap gap-4">
                {PAGES_CSV_COLUMNS.map((column) => (
                    <code
                        key={column}
                        className="bg-fg-2 border-stroke rounded-6 text-sub border px-6 py-2"
                    >
                        {column}
                    </code>
                ))}
            </div>
            <div className="flex flex-wrap gap-8">
                <Button
                    variant="secondary"
                    size="compact"
                    className="flex-1 whitespace-nowrap"
                    onClick={() => downloadCsv("pages.csv", EXAMPLE_PAGES_CSV)}
                >
                    <DownloadSimpleIcon size={18} />
                    {t("pages.csv.downloadExample")}
                </Button>
                <Button
                    size="compact"
                    className="flex-1 whitespace-nowrap"
                    disabled={isPending}
                    onClick={() => fileInput.current?.click()}
                >
                    <UploadSimpleIcon size={18} />
                    {t("pages.csv.chooseFile")}
                </Button>
                <input
                    ref={fileInput}
                    type="file"
                    accept={touchSafeAccept(".csv,text/csv")}
                    hidden
                    aria-label={t("pages.csv.fileInput")}
                    onChange={(e) => {
                        void onFile(e.target.files?.[0]);
                        e.target.value = "";
                    }}
                />
            </div>
            {/* Always here, so a screen reader hears the file is ready */}
            <p role="status" className="sr-only">
                {success}
            </p>
            {readError && (
                <p role="alert" className="text-red text-sub">
                    {t("pages.csv.readError")}
                </p>
            )}
            {file && plan && (
                <div className="flex flex-col gap-8">
                    <p className="text-sub text-text/70 flex items-center gap-4">
                        <FileCsvIcon size={16} />
                        {file.name}
                    </p>
                    {success ? (
                        <p className="text-body flex items-center gap-6">
                            <CheckCircleIcon
                                size={20}
                                className="text-green shrink-0"
                            />
                            {success}
                        </p>
                    ) : (
                        <PlanProblems plan={plan} />
                    )}
                    {plan.ignoredColumns.length > 0 && (
                        <p className="text-text/70 text-sub">
                            {t("pages.csv.ignoredColumns", {
                                columns: formatList(plan.ignoredColumns),
                            })}
                        </p>
                    )}
                    {ready && <PagesPreview plan={plan} />}
                </div>
            )}
            <Button
                className="w-full"
                disabled={!ready || isPending}
                onClick={importPages}
            >
                {t("pages.csv.importButton", {
                    count: ready ? plan.rows.length : 0,
                })}
            </Button>
        </div>
    );
}

const totalCounts = (plan: PagesCsvPlan) =>
    plan.rows.reduce((sum, r) => sum + (r.page?.counts ?? 0), 0);

/** Why the file can't be imported, with each row that is in the way */
function PlanProblems({ plan }: { plan: PagesCsvPlan }) {
    const { t } = useTranslate();
    const errors = plan.rows.filter((r) => r.error);
    return (
        <div role="alert" className="flex flex-col gap-8">
            <p className="text-body text-red flex items-center gap-6">
                <XCircleIcon size={20} className="shrink-0" />
                {plan.missingColumns.length > 0
                    ? t("pages.csv.missingColumns", {
                          columns: formatList(plan.missingColumns),
                      })
                    : plan.duplicateColumns.length > 0
                      ? t("pages.csv.duplicateColumns", {
                            columns: formatList(plan.duplicateColumns),
                        })
                      : errors.length > 0
                        ? t("pages.csv.result.failed", { count: errors.length })
                        : plan.rows.length > 0
                          ? t("pages.csv.result.tooLong", {
                                counts: totalCounts(plan),
                                max: MAX_COUNTS_PER_EDIT,
                            })
                          : t("pages.csv.result.empty")}
            </p>
            {errors.length > 0 && (
                <ul className="text-red text-sub bg-fg-2 border-stroke rounded-6 flex max-h-[8rem] flex-col gap-2 overflow-y-auto border px-8 py-6">
                    {errors.map(({ line, error }) => (
                        <li key={line}>
                            {t(`pages.csv.error.${error!.code}`, {
                                line,
                                value: error!.value,
                                max: MAX_COUNTS_PER_PAGE,
                            })}
                        </li>
                    ))}
                </ul>
            )}
        </div>
    );
}

/** The pages to add, with the names they will have after the show's own */
function PagesPreview({ plan }: { plan: PagesCsvPlan }) {
    const { t } = useTranslate();
    const { pages: existing } = useTimingObjects();
    const offset =
        useQuery(workspaceSettingsQueryOptions()).data?.pageNumberOffset ?? 0;
    const names = generatePageNames(
        [
            ...existing.map((p) => p.isSubset),
            ...plan.rows.map((r) => r.page?.subset ?? false),
        ],
        offset,
    ).slice(existing.length);
    return (
        <div className="border-stroke rounded-6 max-h-[16rem] overflow-y-auto border">
            <table className="text-sub w-full text-left [&_td]:px-8 [&_td]:py-2 [&_th]:px-8 [&_th]:py-4">
                <thead className="bg-fg-2 sticky top-0 z-10">
                    <tr>
                        <th scope="col">{t("pages.csv.pageColumn")}</th>
                        <th scope="col">{t("inspector.page.counts")}</th>
                        <th scope="col">{t("inspector.page.subset")}</th>
                        <th scope="col">{t("inspector.page.notes")}</th>
                    </tr>
                </thead>
                <tbody>
                    {plan.rows.map(({ line, page }, i) => (
                        <tr key={line}>
                            <td>{names[i]}</td>
                            <td>{page?.counts}</td>
                            <td>{page?.subset ? t("pages.csv.yes") : "-"}</td>
                            <td className="break-words whitespace-pre-line">
                                {page?.notes ?? "-"}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}
