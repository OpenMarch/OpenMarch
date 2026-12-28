import { findExportCodeError } from "./exportCodeError";

/** What the main process answers for one drill chart PDF */
export type DrillChartPdfResult = { success: boolean; error?: string };

/** Electron's prefix on errors thrown by an IPC handler */
const IPC_ERROR_PREFIX = /^Error invoking remote method '[^']+': (Error: )?/;

/** The reason in a thrown error, without Electron's IPC prefix */
const pdfFailureReason = (error: unknown): string | undefined => {
    if (error instanceof Error)
        return error.message.replace(IPC_ERROR_PREFIX, "") || undefined;
    if (typeof error === "string") return error || undefined;
    return undefined;
};

/** What stops the export when asking for a PDF throws `error` */
const stoppingError = (error: unknown, unknownErrorMessage: string): Error =>
    findExportCodeError(error) ??
    new Error(pdfFailureReason(error) || unknownErrorMessage);

/**
 * Makes the drill chart PDFs: one combined chart, or one per marcher when `individualCharts`
 * is on. Returns how many PDFs were made.
 *
 * Throws, with the reason as the message, so the caller shows the export as failed, when:
 * - the combined chart fails;
 * - a save throws. Saving errors (no space, no permission, file open elsewhere) reach the
 *   renderer as a rejected IPC call and would fail every marcher after it the same way, so
 *   the export stops at the first one rather than reporting each marcher;
 * - individual charts are on and none was made.
 *
 * An `ExportCodeError` (the web build couldn't load its code) is thrown as it is.
 *
 * Otherwise, with individual charts, each skipped marcher or `{ success: false }` answer is
 * reported through `onFailed` and the rest still get their PDFs.
 *
 * With `concurrency` above 1 (the web build, which draws PDFs on several workers), that many
 * PDFs are asked for at once; the first error still stops the export, once those already
 * asked for are answered.
 */
export async function makeDrillChartFiles({
    count,
    individualCharts,
    skipReason,
    makePdf,
    onFailed,
    onAttempted,
    isCancelled,
    cancelledMessage,
    noneMadeMessage,
    unknownErrorMessage,
    concurrency = 1,
}: {
    /** How many PDFs to make; only the first is made when `individualCharts` is off */
    count: number;
    individualCharts: boolean;
    /** Why marcher `index` gets no PDF without trying, or undefined to make it */
    skipReason: (index: number) => string | undefined;
    makePdf: (index: number) => Promise<DrillChartPdfResult>;
    /** An individual chart that was skipped or failed */
    onFailed: (index: number, reason: string) => void;
    /** Called after each individual chart is tried, made or not, for progress */
    onAttempted: (index: number) => void;
    isCancelled: () => boolean;
    cancelledMessage: string;
    /** The reason given when individual charts are on and no PDF was made */
    noneMadeMessage: string;
    unknownErrorMessage: string;
    /** How many PDFs to ask for at once */
    concurrency?: number;
}): Promise<number> {
    if (!individualCharts) {
        let result: DrillChartPdfResult;
        try {
            result = await makePdf(0);
        } catch (error) {
            throw stoppingError(error, unknownErrorMessage);
        }
        if (result.success) return 1;
        throw new Error(result.error || unknownErrorMessage);
    }

    let made = 0;
    const makeOne = async (index: number) => {
        const skipped = skipReason(index);
        if (skipped !== undefined) {
            onFailed(index, skipped);
            return;
        }
        let result: DrillChartPdfResult;
        try {
            result = await makePdf(index);
        } catch (error) {
            throw stoppingError(error, unknownErrorMessage);
        }
        if (result.success) made += 1;
        onAttempted(index);
        if (!result.success)
            onFailed(index, result.error || unknownErrorMessage);
        if (isCancelled()) throw new Error(cancelledMessage);
    };
    // Each lane takes the next marcher until none is left or one lane fails
    let next = 0;
    let failure: { error: unknown } | null = null;
    const lane = async () => {
        while (!failure && next < count) {
            const index = next++;
            try {
                await makeOne(index);
            } catch (error) {
                failure ??= { error };
            }
        }
    };
    const lanes = Math.max(1, Math.min(Math.floor(concurrency), count));
    await Promise.all(Array.from({ length: lanes }, lane));
    if (failure) throw (failure as { error: unknown }).error;
    if (made === 0) throw new Error(noneMadeMessage);
    return made;
}

/**
 * How many drill chart PDFs the web build draws at once, each on a worker
 * (`web/renderer/drillChartPool.ts`): fewer on tablets and phones, which have less memory.
 */
export function drillChartWorkerCount(
    cores = typeof navigator === "undefined"
        ? 2
        : navigator.hardwareConcurrency || 2,
    touch = typeof matchMedia === "function" &&
        matchMedia("(pointer: coarse)").matches,
): number {
    return Math.max(1, Math.min(touch ? 2 : 4, cores - 1));
}
