/**
 * Bug and feedback reports from the editor's report drawer (fork #801): the
 * main process makes a scrubbed copy of the open show, uploads it with the
 * recording and the diagnostics, and lets the editor record OpenMarch's
 * windows (`reportRecording.ts`).
 */
import { app, ipcMain, type BrowserWindow } from "electron";
import { registerReportRecording } from "./reportRecording";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { getConnectionPath, getDbPath } from "../database/database.services";
import { MAX_SHOW_FILE_BYTES } from "../../src/feedback/reportDraft";
import { Worker } from "node:worker_threads";
import { getAuthState, getValidAccessToken } from "./auth/token-manager";
import {
    ReportSubmitError,
    submitReportFromMain,
    type ReportFileToSend,
} from "./reportSubmit";
import {
    drillUpload,
    type ReportDrillFile,
} from "../../src/feedback/drillReportFiles";
import {
    scoreFileProblem,
    scoreUpload,
    type ReportScoreFile,
} from "../../src/feedback/scoreReportFiles";

export const REPORT_CHANNELS = {
    showInfo: "report:show-info",
    /** The drill file last picked for importing, to send with a drill import report */
    lastDrillFile: "report:last-drill-file",
    /** Editor → main: a MusicXML score was just picked for importing */
    rememberScoreFile: "report:remember-score-file",
    /** The score last picked for importing, to send with a music import report */
    lastScoreFile: "report:last-score-file",
    submit: "report:submit",
    /** Main → editor: which step of sending is under way */
    progress: "report:progress",
} as const;

/** What the report drawer sends; main adds the show copy. */
export interface ReportSubmitRequest {
    /** The API's `report` object, without `files` */
    readonly report: Record<string, unknown>;
    readonly sendShowFile: boolean;
    /** The show file name the drawer showed; sending is refused if another show is open now */
    readonly expectedShowFileName?: string;
    readonly includeAudio: boolean;
    /** Keep imported models' files in the show copy (fork #1027) */
    readonly includeAssets?: boolean;
    readonly recording?: {
        readonly bytes: ArrayBuffer;
        readonly mimeType: string;
        readonly seconds: number;
    };
    /** The editor's recent actions and errors (src/feedback/diagnostics.ts) */
    readonly diagnostics: readonly unknown[];
    /** Drill import reports: the drill, and charts to compare it with */
    readonly drillFiles?: readonly ReportDrillFile[];
    /** Music import reports: the score */
    readonly scoreFile?: ReportScoreFile;
}

/** Refused before anything is uploaded (like the API's 422) */
export const IMPORT_FILE_REFUSED_STATUS = 422;

/**
 * The drill file last picked in a drill file dialog. Main keeps the path, not the bytes, so a
 * drill import report can still send it after the new show's window reloads; only a file the
 * person picked in the dialog is ever read back.
 */
let lastDrillFilePath: string | null = null;

export function rememberDrillFile(filePath: string) {
    lastDrillFilePath = filePath;
}

/**
 * The MusicXML score last picked for importing. The editor picks it in the page (a file input),
 * so main never learns its path: the editor hands over the bytes, which main keeps in memory so a
 * music import report can still send them after the new show's window reloads.
 */
let lastScoreFile: { name: string; bytes: Uint8Array } | null = null;

const ensureSlash = (url: string) => (url.endsWith("/") ? url : `${url}/`);
const EDITOR_API_BASE = ensureSlash(
    import.meta.env.VITE_EDITOR_API_URL ??
        "https://app.openmarch.com/api/editor/",
);

/** Each send's private temp folder (0700), deleted when the send ends. */
const TEMP_PREFIX = "openmarch-report-";
const sendDirs = new Set<string>();

function deleteSendDirs() {
    for (const dir of sendDirs)
        fs.rmSync(dir, { recursive: true, force: true });
    sendDirs.clear();
}

/** Removes leftovers from a send the app didn't finish (a crash, a kill). */
function sweepOldTempFiles() {
    try {
        for (const entry of fs.readdirSync(os.tmpdir()))
            if (entry.startsWith(TEMP_PREFIX))
                fs.rmSync(path.join(os.tmpdir(), entry), {
                    recursive: true,
                    force: true,
                });
    } catch {
        // Nothing to sweep, or the folder isn't readable; try again next start
    }
}

/** Writes the scrubbed copy on a worker thread so the app stays responsive. */
function writeReportCopyInWorker(
    source: string,
    destination: string,
    includeAudio: boolean,
    includeAssets: boolean,
): Promise<void> {
    return new Promise((resolve, reject) => {
        const worker = new Worker(
            path.join(__dirname, "../worker", "reportCopyWorker.js"),
            {
                workerData: {
                    source,
                    destination,
                    includeAudio,
                    includeAssets,
                },
            },
        );
        worker.once("message", (result: { ok: boolean; message?: string }) =>
            result.ok ? resolve() : reject(new Error(result.message)),
        );
        worker.once("error", reject);
        worker.once("exit", (code) => {
            if (code !== 0)
                reject(new Error(`The show copy stopped (exit ${code})`));
        });
    });
}

interface ReportOptions {
    getMainWindow: () => BrowserWindow | null;
}

/** The open show isn't the one the drawer showed (409, like the API's conflicts). */
export const SHOW_CHANGED_STATUS = 409;

/** A drill or music import report's files (the drill and charts, or the score), written for upload */
function writeImportFiles(
    request: ReportSubmitRequest,
    dir: string,
): ReportFileToSend[] {
    const files: ReportFileToSend[] = [];
    for (const [index, drillFile] of (request.drillFiles ?? []).entries()) {
        const upload = drillUpload(drillFile);
        if (!upload)
            throw new ReportSubmitError(
                `The ${drillFile.slot} can't be sent`,
                IMPORT_FILE_REFUSED_STATUS,
            );
        const file = path.join(dir, `drill-${index}-${upload.filename}`);
        fs.writeFileSync(file, Buffer.from(drillFile.bytes));
        files.push({ slot: drillFile.slot, path: file, ...upload });
    }
    if (request.scoreFile) {
        const upload = scoreUpload(request.scoreFile);
        if (!upload)
            throw new ReportSubmitError(
                "The score_file can't be sent",
                IMPORT_FILE_REFUSED_STATUS,
            );
        const file = path.join(dir, upload.filename);
        fs.writeFileSync(file, Buffer.from(request.scoreFile.bytes));
        files.push({ slot: "score_file", path: file, ...upload });
    }
    return files;
}

/**
 * The show copy, the recording and the diagnostics, written into `dir` for
 * upload. A copy over the server's 1 GB cap is left out (`showFileTooLarge`)
 * rather than failing the whole report.
 */
async function gatherReportFiles(
    request: ReportSubmitRequest,
    dir: string,
): Promise<{ files: ReportFileToSend[]; showFileTooLarge: boolean }> {
    const files: ReportFileToSend[] = [];
    let showFileTooLarge = false;
    if (request.sendShowFile) {
        const source = getDbPath();
        if (
            !source ||
            !fs.existsSync(source) ||
            path.basename(source) !== request.expectedShowFileName
        )
            throw new ReportSubmitError(
                "The open show changed",
                SHOW_CHANGED_STATUS,
            );
        const copy = path.join(dir, "show.dots");
        // A working copy (ADR 0018) holds edits the show file may not have yet.
        await writeReportCopyInWorker(
            getConnectionPath() || source,
            copy,
            !!request.includeAudio,
            !!request.includeAssets,
        );
        if (fs.statSync(copy).size > MAX_SHOW_FILE_BYTES)
            showFileTooLarge = true;
        else
            files.push({
                slot: "show_file",
                path: copy,
                // Not the real file name: it often holds the school's name
                filename: "show.dots",
                contentType: "application/octet-stream",
            });
    }
    if (request.recording) {
        const ext = request.recording.mimeType.includes("mp4") ? "mp4" : "webm";
        const file = path.join(dir, `recording.${ext}`);
        fs.writeFileSync(file, Buffer.from(request.recording.bytes));
        files.push({
            slot: "recording",
            path: file,
            filename: `screen-recording.${ext}`,
            contentType: request.recording.mimeType.split(";")[0],
            durationSeconds: request.recording.seconds,
        });
    }
    files.push(...writeImportFiles(request, dir));
    const diagnostics = path.join(dir, "diagnostics.json");
    fs.writeFileSync(
        diagnostics,
        JSON.stringify(
            Array.isArray(request.diagnostics) ? request.diagnostics : [],
        ),
    );
    files.push({
        slot: "diagnostics",
        path: diagnostics,
        filename: "diagnostics.json",
        contentType: "application/json",
    });
    return { files, showFileTooLarge };
}

async function handleSubmit(
    event: Electron.IpcMainInvokeEvent,
    request: ReportSubmitRequest,
) {
    // Private (0700) and unique, so other users of a shared /tmp can't read it
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), TEMP_PREFIX));
    sendDirs.add(dir);
    const sender = event.sender;
    try {
        const { files, showFileTooLarge } = await gatherReportFiles(
            request,
            dir,
        );
        const { id } = await submitReportFromMain(
            {
                apiBase: EDITOR_API_BASE,
                getToken: getValidAccessToken,
                isSignedIn: async () => getAuthState().isAuthenticated,
                fetch,
                onProgress: (step) => {
                    // The window may be closed mid-send; the send carries on
                    if (!sender.isDestroyed())
                        sender.send(REPORT_CHANNELS.progress, step);
                },
            },
            request.report,
            files,
        );
        return { ok: true as const, id, showFileTooLarge };
    } catch (error) {
        return {
            ok: false as const,
            status:
                error instanceof ReportSubmitError ? error.status : undefined,
            message: error instanceof Error ? error.message : String(error),
        };
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
        sendDirs.delete(dir);
    }
}

export function registerReports(options: ReportOptions) {
    sweepOldTempFiles();
    app.on("will-quit", deleteSendDirs);

    const isEditor = (contents: Electron.WebContents) => {
        const main = options.getMainWindow();
        return !!main && !main.isDestroyed() && contents === main.webContents;
    };

    ipcMain.handle(REPORT_CHANNELS.showInfo, (event) => {
        const source = getDbPath();
        if (!isEditor(event.sender) || !source || !fs.existsSync(source))
            return null;
        return { fileName: path.basename(source) };
    });

    ipcMain.handle(REPORT_CHANNELS.lastDrillFile, async (event) => {
        const filePath = lastDrillFilePath;
        if (!isEditor(event.sender) || !filePath) return null;
        try {
            return {
                name: path.basename(filePath),
                bytes: new Uint8Array(await fs.promises.readFile(filePath)),
            };
        } catch {
            // Moved or deleted since: the form asks for it again
            return null;
        }
    });

    ipcMain.handle(
        REPORT_CHANNELS.rememberScoreFile,
        (event, file: { name: unknown; bytes: unknown }) => {
            if (!isEditor(event.sender)) return;
            const { name, bytes } = file ?? {};
            // Only a score that could be sent is kept
            if (
                typeof name !== "string" ||
                !(bytes instanceof Uint8Array) ||
                scoreFileProblem(name, bytes.byteLength)
            )
                return;
            lastScoreFile = { name: path.basename(name), bytes };
        },
    );

    ipcMain.handle(REPORT_CHANNELS.lastScoreFile, (event) =>
        isEditor(event.sender) ? lastScoreFile : null,
    );

    ipcMain.handle(
        REPORT_CHANNELS.submit,
        (event, request: ReportSubmitRequest) => {
            if (!isEditor(event.sender))
                throw new Error("Only the editor can send reports");
            return handleSubmit(event, request);
        },
    );

    registerReportRecording(options);
}
