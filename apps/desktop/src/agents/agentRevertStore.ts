import { create } from "zustand";
import tolgee from "@/global/singletons/Tolgee";

/**
 * In-memory log of non-undo changes an agent made in this session (settings, playback, view
 * and selection). Shown in the Revert drawer on `AgentIndicator` so the person can reverse any
 * change that doesn't have an undo step in one click.
 */

/** `show`: a show setting outside undo (`configure_show_settings`); show-scoped like view */
export type AgentRevertCategory =
    | "setting"
    | "show"
    | "playback"
    | "view"
    | "selection";

/** Plain primitive value displayed as before → after in the Revert drawer (never user prose). */
export type RevertDisplayValue = string | number | boolean | null;

/**
 * Expected precondition error thrown from a revert callback (for example while playback is
 * running or the person is dragging). Kept out of `console.error` while keeping the row live and
 * displaying the reason in the Revert drawer.
 */
export class RevertBlockedError extends Error {
    constructor(message: string) {
        super(message);
        this.name = "RevertBlockedError";
    }
}

export interface AgentRevertEntry {
    readonly id: string;
    readonly category: AgentRevertCategory;
    /** Sanitized agent display name (e.g. "Claude Desktop" or "An agent") */
    readonly agent: string;
    readonly madeAt: number;
    /** Tolgee key naming what changed (e.g. a setting name) */
    readonly labelKey: string;
    readonly labelParams?: Readonly<Record<string, string | number>>;
    /** Optional before/after display values for settings or numeric tweaks */
    readonly fromValue?: RevertDisplayValue;
    readonly toValue?: RevertDisplayValue;
    readonly reverted: boolean;
    /** Reason the last Revert attempt did not run, shown under the row while still live */
    readonly lastError?: string | null;
    /** Restores the previous state; throws or rejects only if reverting failed */
    readonly revert: () => Promise<void> | void;
}

export type NewAgentRevertEntry = Omit<
    AgentRevertEntry,
    "id" | "reverted" | "lastError"
>;

const MAX_REVERT_ENTRIES = 50;

let nextEntryId = 0;

interface AgentRevertStoreState {
    /** Newest first */
    readonly entries: readonly AgentRevertEntry[];
    /** Entry ids currently running their async revert callback */
    readonly revertingIds: readonly string[];
    record: (entry: NewAgentRevertEntry) => string;
    removeEntry: (id: string) => void;
    revertEntry: (id: string) => Promise<boolean>;
    revertAll: () => Promise<void>;
    /** Drops show-scoped entries (playback, view, selection) on show open/close; keeps settings */
    clearShowEntries: () => void;
    reset: () => void;
}

const patchEntry = (
    entries: readonly AgentRevertEntry[],
    id: string,
    patch: Partial<Pick<AgentRevertEntry, "reverted" | "lastError">>,
): AgentRevertEntry[] =>
    entries.map((item) => (item.id === id ? { ...item, ...patch } : item));

const keepEntries = (
    state: AgentRevertStoreState,
    predicate: (entry: AgentRevertEntry) => boolean,
): Partial<AgentRevertStoreState> | AgentRevertStoreState => {
    const entries = state.entries.filter(predicate);
    if (entries.length === state.entries.length) return state;
    const kept = new Set(entries.map((item) => item.id));
    return {
        entries,
        revertingIds: state.revertingIds.filter((id) => kept.has(id)),
    };
};

export const useAgentRevertStore = create<AgentRevertStoreState>(
    (set, get) => ({
        entries: [],
        revertingIds: [],

        record: (entry) => {
            const id = `rv_${++nextEntryId}`;
            const full: AgentRevertEntry = {
                ...entry,
                id,
                reverted: false,
                lastError: null,
            };
            set((state) => ({
                entries: [full, ...state.entries].slice(0, MAX_REVERT_ENTRIES),
            }));
            return id;
        },

        removeEntry: (id) =>
            set((state) => keepEntries(state, (item) => item.id !== id)),

        revertEntry: async (id) => {
            const state = get();
            const entry = state.entries.find((item) => item.id === id);
            if (!entry || entry.reverted || state.revertingIds.includes(id))
                return false;
            set((s) => ({
                entries: patchEntry(s.entries, id, { lastError: null }),
                revertingIds: [...s.revertingIds, id],
            }));
            try {
                await entry.revert();
                set((s) => ({
                    entries: patchEntry(s.entries, id, {
                        reverted: true,
                        lastError: null,
                    }),
                    revertingIds: s.revertingIds.filter((r) => r !== id),
                }));
                return true;
            } catch (error) {
                if (!(error instanceof RevertBlockedError)) {
                    console.error("Reverting agent change failed", error);
                }
                const message =
                    error instanceof Error && error.message
                        ? error.message
                        : tolgee.t("agents.revert.failed");
                set((s) => ({
                    entries: patchEntry(s.entries, id, { lastError: message }),
                    revertingIds: s.revertingIds.filter((r) => r !== id),
                }));
                return false;
            }
        },

        revertAll: async () => {
            const targets = get()
                .entries.filter((item) => !item.reverted)
                .map((item) => item.id);
            for (const id of targets) await get().revertEntry(id);
        },

        clearShowEntries: () =>
            set((state) =>
                keepEntries(state, (item) => item.category === "setting"),
            ),

        reset: () => {
            set({ entries: [], revertingIds: [] });
        },
    }),
);

export const recordAgentRevertEntry = (entry: NewAgentRevertEntry): string =>
    useAgentRevertStore.getState().record(entry);

export const removeAgentRevertEntry = (id: string): void =>
    useAgentRevertStore.getState().removeEntry(id);

export const clearShowAgentRevertEntries = (): void =>
    useAgentRevertStore.getState().clearShowEntries();

export const resetAgentRevertEntries = (): void =>
    useAgentRevertStore.getState().reset();
