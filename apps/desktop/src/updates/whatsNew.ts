import type { UpdateReleaseNotes } from "@/global/updates";
import { releaseNoteSections } from "./releaseNotes";

/**
 * What changed in the update that just installed (#782). While an update waits, its notes are
 * saved here, in the window's local storage; the first launch on it moves them to `current`,
 * where they stay for the title bar's version. ADR 0014.
 */
export interface SavedWhatsNew {
    /** The notes of the update found last, not yet run */
    readonly pending?: readonly UpdateReleaseNotes[];
    /** The running version's own notes, with those of any versions its update skipped */
    readonly current?: VersionNotes;
}

export interface VersionNotes {
    readonly version: string;
    readonly notes: readonly UpdateReleaseNotes[];
    /** The person closed them, so they don't open by themselves again */
    readonly seen: boolean;
}

export const WHATS_NEW_STORAGE_KEY = "openmarch:whatsNew";
/** The version that ran last, as plain text */
export const LAST_VERSION_STORAGE_KEY = "openmarch:lastVersion";

/**
 * The saved notes once `running` starts, after `lastRun` ran before it. A new version takes the
 * waiting notes if they cover it, unseen, with those of the versions it skipped; the same version
 * keeps what it had; anything else (a first install, one installed by hand) has none.
 */
export function afterLaunch(
    saved: SavedWhatsNew,
    lastRun: string | null,
    running: string,
): SavedWhatsNew {
    const { pending, current } = saved;
    if (lastRun === running)
        return current?.version === running ? saved : { pending };
    if (lastRun === null || !pending) return {};
    // Newest first, and only versions newer than the one that found them (`releaseNotesFor`)
    const at = pending.findIndex(({ version }) => version === running);
    const notes = at === -1 ? [] : pending.slice(at);
    // Notes without a list of changes have nothing to show
    if (releaseNoteSections(notes).length === 0) return {};
    return { current: { version: running, notes, seen: false } };
}

const isObject = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null;

const areNotes = (value: unknown): value is UpdateReleaseNotes[] =>
    Array.isArray(value) &&
    value.every(
        (note) =>
            isObject(note) &&
            typeof note.version === "string" &&
            typeof note.html === "string",
    );

/** The saved notes; whatever can't be read counts as none */
export function readWhatsNew(): SavedWhatsNew {
    try {
        const saved: unknown = JSON.parse(
            localStorage.getItem(WHATS_NEW_STORAGE_KEY) ?? "{}",
        );
        if (!isObject(saved)) return {};
        const { pending, current } = saved;
        return {
            ...(areNotes(pending) && { pending }),
            ...(isObject(current) &&
                typeof current.version === "string" &&
                areNotes(current.notes) && {
                    current: {
                        version: current.version,
                        notes: current.notes,
                        seen: current.seen === true,
                    },
                }),
        };
    } catch {
        return {};
    }
}

function write(saved: SavedWhatsNew) {
    try {
        localStorage.setItem(WHATS_NEW_STORAGE_KEY, JSON.stringify(saved));
    } catch (error) {
        console.warn("Couldn't save the release notes:", error);
    }
}

/** Keeps a found update's notes until it runs */
export function savePendingNotes(notes: readonly UpdateReleaseNotes[]) {
    write({ ...readWhatsNew(), pending: notes });
}

/** Moves the notes on as `running` starts, after `lastRun`, and returns its own if it has any */
export function recordLaunch(
    lastRun: string | null,
    running: string,
): VersionNotes | undefined {
    const saved = afterLaunch(readWhatsNew(), lastRun, running);
    write(saved);
    return saved.current;
}

/** The person closed the running version's notes */
export function markNotesSeen() {
    const saved = readWhatsNew();
    if (saved.current)
        write({ ...saved, current: { ...saved.current, seen: true } });
}
