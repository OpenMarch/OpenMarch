/**
 * Draws drill chart PDFs off the page, with the same code the desktop app's
 * main process uses (src/components/exporting/utils/drillChartPdf.ts).
 * Several of these run at once during an export (./drillChartPool.ts).
 */
import { renderDrillChartPdf } from "../../src/components/exporting/utils/drillChartPdf";
import type {
    DrillChartPdfRequest,
    DrillChartPdfResponse,
} from "./drillChartPool";

/** The parts of a dedicated worker's global scope used here. */
const scope = globalThis as unknown as {
    postMessage(
        message: DrillChartPdfResponse,
        transfer?: Transferable[],
    ): void;
    addEventListener(
        type: "message",
        listener: (event: MessageEvent<DrillChartPdfRequest>) => void,
    ): void;
};

scope.addEventListener("message", (event) => {
    const { id, args } = event.data;
    renderDrillChartPdf(args).then(
        (pdf) => {
            // Hand the bytes over rather than copy them
            const bytes =
                pdf.byteOffset === 0 && pdf.byteLength === pdf.buffer.byteLength
                    ? pdf
                    : pdf.slice();
            scope.postMessage({ id, ok: true, pdf: bytes }, [
                bytes.buffer as ArrayBuffer,
            ]);
        },
        (error: unknown) =>
            scope.postMessage({
                id,
                ok: false,
                error: error instanceof Error ? error.message : String(error),
            }),
    );
});

scope.postMessage({ ready: true });
