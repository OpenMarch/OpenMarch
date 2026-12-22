/**
 * Full detail for a video export (fork #1522). The live 3D View lowers detail to stay fast:
 * instruments, flag silks and props switch to simpler models past a distance, most of the crowd
 * are cards, edge smoothing (MSAA) turns off on big drawing buffers and a crossfade's second picture is
 * drawn smaller. A Full-quality export has no frame budget, so while it runs each of those checks
 * this switch and keeps everything at full detail.
 */
let full = false;

/** Whether a Full-quality video export is drawing now. */
export function fullDetail(): boolean {
    return full;
}

/** Set by the export around its off-screen scene's whole life. */
export function setFullDetail(on: boolean): void {
    full = on;
}
