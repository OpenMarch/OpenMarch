/**
 * Preload for the 3D View window (ADR 0010 D-3). It runs sandboxed, so it may
 * import only `electron`, and it exposes only `window.view3d`. Channel names
 * are hard-coded, like the editor's preload.
 */
import { contextBridge, ipcRenderer } from "electron";
// Types only: a value import would be split into a chunk shared with the
// editor's preload, which a sandboxed preload can't `require`.
import type {
    View3dCameraPose,
    View3dPayloads,
    View3dPlaybackAction,
    View3dPlaybackRequest,
    View3dPublishChannel,
    View3dVenueChangeRequest,
} from "../../src/view3d/sync/protocol";
import type { ShowLooks } from "../../src/view3d/core/marchers/copyLooks";
import type { SqlBatchQuery, SqlReadBatchResult } from "../database/sqlProxy";

const PUBLISH_CHANNELS: readonly View3dPublishChannel[] = [
    "view3d:clock",
    "view3d:selection",
    "view3d:invalidate",
    "view3d:hidden-props",
    "view3d:camera-wanted",
    "view3d:camera-move",
    "view3d:director",
    "view3d:uniform-pack-result",
];

const isPublishChannel = (channel: unknown): channel is View3dPublishChannel =>
    (PUBLISH_CHANNELS as readonly unknown[]).includes(channel);

const VIEW3D_API = {
    isMacOS: process.platform === "darwin",

    /**
     * Read-only proxy for the window's Drizzle instance. Main rejects any
     * statement that doesn't start with `SELECT` or `WITH`, and the `run`
     * method.
     */
    sqlRead: (
        sql: string,
        params: unknown[],
        method: "all" | "run" | "get" | "values",
    ) =>
        ipcRenderer.invoke("view3d:sql-read", sql, params, method) as Promise<{
            rows: any[] | any;
        }>,

    /**
     * Read-only statements as one consistent snapshot, checked like `sqlRead`. `busy` means the
     * editor had a transaction open and nothing ran: try again.
     */
    sqlReadBatch: (queries: SqlBatchQuery[]) =>
        ipcRenderer.invoke(
            "view3d:sql-read-batch",
            queries,
        ) as Promise<SqlReadBatchResult>,

    /**
     * Tells the editor, through main, that the window is ready. The editor
     * answers with a fresh clock and selection, so subscribe with `on` first.
     */
    hello: () => ipcRenderer.send("view3d:hello"),

    /**
     * Listens to what the editor publishes: `view3d:clock`,
     * `view3d:selection`, `view3d:invalidate`, `view3d:hidden-props`, `view3d:camera-wanted` and
     * `view3d:camera-move`. Payloads arrive unchecked.
     *
     * @returns a function that removes the listener.
     */
    on: <C extends View3dPublishChannel>(
        channel: C,
        callback: (payload: View3dPayloads[C]) => void,
    ): (() => void) => {
        if (!isPublishChannel(channel)) {
            throw new Error(`3D View: unknown channel ${String(channel)}`);
        }
        const listener = (
            _event: Electron.IpcRendererEvent,
            payload: View3dPayloads[C],
        ) => callback(payload);
        ipcRenderer.on(channel, listener);
        return () => {
            ipcRenderer.removeListener(channel, listener);
        };
    },

    /**
     * Asks the editor to store new venue settings. The editor validates them,
     * writes them with history, and then invalidates the venue query. `base` is
     * the band's uniform the settings were built against (`VenuePickBase`).
     */
    requestVenueChange: (settings: unknown, base?: unknown) =>
        ipcRenderer.send("view3d:venue-change-request", {
            settings,
            base,
        } satisfies View3dVenueChangeRequest),

    /**
     * Asks the editor to store the show's camera lists. The editor validates
     * them and writes them without history (camera lists aren't undoable),
     * then invalidates `view3d_cameras`.
     */
    requestCamerasChange: (cameras: unknown) =>
        ipcRenderer.send("view3d:venue-change-request", {
            cameras,
        } satisfies View3dVenueChangeRequest),

    /**
     * Asks the editor to turn Director Mode on (switching to Preview) or off (fork #1519).
     */
    requestDirectorMode: (on: boolean) =>
        ipcRenderer.send("view3d:venue-change-request", {
            director: on,
        } satisfies View3dVenueChangeRequest),

    /** Asks the editor to cut to a camera at the playhead (Director Mode, fork #1519). */
    requestDirectorCut: (cameraId: string) =>
        ipcRenderer.send("view3d:venue-change-request", {
            cut: cameraId,
        } satisfies View3dVenueChangeRequest),

    /**
     * Asks the editor to make an imported PNG the show's silk Artwork, or
     * to remove it with null (fork #973). The editor validates it, stores it
     * with history, then invalidates the Artwork and venue queries.
     */
    requestSilkArtwork: (artwork: unknown) =>
        ipcRenderer.send("view3d:venue-change-request", {
            silkArtwork: artwork,
        } satisfies View3dVenueChangeRequest),

    /**
     * Asks the editor to store how the show's groups look (a
     * `GroupLooksChange`). The editor validates it, stores it with history,
     * then invalidates `view3d_looks`.
     */
    requestLooksChange: (looks: unknown) =>
        ipcRenderer.send("view3d:venue-change-request", {
            looks,
        } satisfies View3dVenueChangeRequest),

    /**
     * Asks the editor to store looks picked for single performers (a
     * `PeopleChange`). The editor validates them, stores them with history,
     * then invalidates `view3d_people`.
     */
    requestPeopleChange: (people: unknown) =>
        ipcRenderer.send("view3d:venue-change-request", {
            people,
        } satisfies View3dVenueChangeRequest),

    /**
     * Asks for another show file and reads its performers' looks, to copy
     * (`core/marchers/copyLooks.ts`). Null when canceled; rejects when the
     * file can't be read. That show isn't changed.
     */
    chooseShowLooks: () =>
        ipcRenderer.invoke(
            "view3d:choose-show-looks",
        ) as Promise<ShowLooks | null>,

    /**
     * Asks the editor to store a uniform pack file in the show and dress the band in it
     * (fork #1257), as `{ id, bytes }`. The editor reads it in its uniform pack worker, stores it
     * as a show asset and points the venue at it with history, then answers on
     * `view3d:uniform-pack-result` with the same `id`.
     */
    requestUniformPack: (request: unknown) =>
        ipcRenderer.send("view3d:venue-change-request", {
            uniformPack: request,
        } satisfies View3dVenueChangeRequest),

    /**
     * The "open the 3D View with the show" setting, for the window's question only: `get` is
     * undefined while never answered, null where the window shouldn't ask.
     */
    autoOpen: {
        get: () =>
            ipcRenderer.invoke("view3d:auto-open-get") as Promise<unknown>,
        set: (autoOpen: boolean) =>
            ipcRenderer.invoke(
                "view3d:auto-open-set",
                autoOpen,
            ) as Promise<void>,
    },

    /**
     * Asks the editor to run a playback action (play/pause, a page or beat
     * step, a playback speed), as its own button or key would. With
     * `release`, the key that ran a held action (a speed key) was let go. The
     * new clock and selection arrive on `view3d:clock` and `view3d:selection`.
     */
    requestPlayback: (action: View3dPlaybackAction, release = false) =>
        ipcRenderer.send("view3d:playback-request", {
            action,
            release,
        } satisfies View3dPlaybackRequest),

    /**
     * Tells the editor where the camera is, for the 2D field (fork #1207).
     * Display only; the editor checks the payload.
     */
    sendCamera: (pose: View3dCameraPose) =>
        ipcRenderer.send("view3d:camera", pose),

    /** Asks the editor to choose this playback speed (`VIEW3D_SET_SPEED`). */
    requestPlaybackSpeed: (speed: number) =>
        ipcRenderer.send("view3d:playback-request", {
            action: "setPlaybackSpeed",
            speed,
        } satisfies View3dPlaybackRequest),
};

contextBridge.exposeInMainWorld("view3d", VIEW3D_API);

export type View3dApi = typeof VIEW3D_API;
