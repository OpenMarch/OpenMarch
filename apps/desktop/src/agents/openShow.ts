import { useExportOptionsStore } from "@/components/exporting/exportOptionsStore";
import { useMobileUploadDraftStore } from "@/components/mobile/mobileUploadDraftStore";
import { usePendingMarcherDeletionsStore } from "@/stores/PendingMarcherDeletionsStore";
import { clearAgentHighlight } from "./agentHighlightStore";
import { clearAgentPlaybackOwner } from "./agentPlaybackStore";
import { clearAgentRequests } from "./agentRequestStore";
import { clearShowAgentRevertEntries } from "./agentRevertStore";
import { resetContextTokens } from "./contextToken";

/**
 * Which show is open, for agents (ADR 0022 §4 "Which show"). Each time a show is opened it gets a
 * random id, kept in memory in the renderer, so a window reload changes it too. Every result
 * carries it, and every write and undo names it: a call that names another is refused with
 * `show_changed`, so an agent can't write into a show the person switched to without reading it
 * first.
 */

export interface OpenShow {
    readonly id: string;
    /** The file's name without its folder or `.dots`; text the person chose, so data only */
    readonly name: string;
}

let open: { id: string; name: string } | null = null;

/** A new random show id: 128 bits, URL-safe */
export function newShowId(): string {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return `sh_${btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}`;
}

/** The show's name from its path: the file name without `.dots` */
export function showNameFromPath(path: string | null | undefined): string {
    if (!path) return "";
    const file = path.split(/[\\/]/).pop() ?? "";
    return file.replace(/\.dots$/i, "");
}

/** A show was opened: it gets a new id. Its name can follow (`nameOpenShow`) */
export function showOpened(name = ""): OpenShow {
    open = { id: newShowId(), name };
    resetContextTokens();
    clearAgentHighlight();
    clearAgentPlaybackOwner();
    clearAgentRequests();
    clearShowAgentRevertEntries();
    useExportOptionsStore.getState().reset();
    useMobileUploadDraftStore.getState().reset();
    usePendingMarcherDeletionsStore.getState().reset();
    return { ...open };
}

/** The open show's name, once main has said it; a show opened since keeps its own */
export function nameOpenShow(id: string, name: string): void {
    if (open?.id === id) open.name = name;
}

/** No show is open now */
export function showClosed(): void {
    open = null;
    resetContextTokens();
    clearAgentHighlight();
    clearAgentPlaybackOwner();
    clearAgentRequests();
    clearShowAgentRevertEntries();
    useExportOptionsStore.getState().reset();
    useMobileUploadDraftStore.getState().reset();
    usePendingMarcherDeletionsStore.getState().reset();
}

/** The open show, or null when none is */
export function openShow(): OpenShow | null {
    return open ? { ...open } : null;
}
