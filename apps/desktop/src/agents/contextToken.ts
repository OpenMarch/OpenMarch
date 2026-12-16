import { encodeIds } from "./agentIds";
import { getSelectedMarchers } from "@/stores/SelectedMarchersStore";
import {
    useTimelineSelectionStore,
    type TimelineEditSelection,
} from "@/stores/TimelineSelectionStore";

/**
 * Context tokens (fork #1600): what the person had selected when an agent read it with
 * `get_context`, frozen under a token. A tool that acts on "the selection I read" names the token
 * instead of ids, and it always means that frozen copy, never the live selection. If the person has
 * changed the selection or the time selection since, the call is refused with `context_changed`
 * and shown the new one, so an agent never acts on a selection it didn't see (ADR 0022 §3, "No
 * implicit selection").
 *
 * Kept in memory in the renderer only, and forgotten when a show opens or closes.
 */

/** The parts of the person's context a token freezes */
export interface ContextSnapshot {
    /** Selected marchers and props, by id, in selection order */
    readonly marcherIds: readonly number[];
    /** The timeline's time selection: Home, a range or nothing */
    readonly time: TimelineEditSelection;
    /** The isolated move's id, when a move is isolated */
    readonly isolatedMoveId: number | null;
    /**
     * The move the time selection stands for when several share its range (UI-25: a clip the
     * person clicked); null for the page's own
     */
    readonly windowMoveId: number | null;
}

/** How many tokens are kept; older ones are forgotten (`unknown_context`) */
const MAX_TOKENS = 64;

const tokens = new Map<string, ContextSnapshot>();

const newToken = (): string => {
    const bytes = new Uint8Array(9);
    crypto.getRandomValues(bytes);
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return `cx_${btoa(binary).replace(/\+/g, "-").replace(/\//g, "_")}`;
};

/** The person's context now */
export function currentContextSnapshot(): ContextSnapshot {
    const timeline = useTimelineSelectionStore.getState();
    return {
        marcherIds: getSelectedMarchers().map((marcher) => marcher.id),
        time: timeline.selection,
        isolatedMoveId: timeline.isolation?.timelineId ?? null,
        windowMoveId: timeline.windowTimelineId,
    };
}

/** Freezes `snapshot` under a new token and returns the token */
export function issueContextToken(snapshot: ContextSnapshot): string {
    const token = newToken();
    tokens.set(token, snapshot);
    while (tokens.size > MAX_TOKENS) {
        const oldest = tokens.keys().next().value;
        if (oldest === undefined) break;
        tokens.delete(oldest);
    }
    return token;
}

const sameTime = (a: TimelineEditSelection, b: TimelineEditSelection) =>
    a.kind === b.kind &&
    (a.kind !== "range" ||
        (b.kind === "range" && a.start === b.start && a.end === b.end));

const sameIds = (a: readonly number[], b: readonly number[]) => {
    if (a.length !== b.length) return false;
    const set = new Set(a);
    return b.every((id) => set.has(id));
};

/** Whether two snapshots name the same selection, time selection, isolated move and selected move */
export function sameContext(a: ContextSnapshot, b: ContextSnapshot): boolean {
    return (
        sameIds(a.marcherIds, b.marcherIds) &&
        sameTime(a.time, b.time) &&
        a.isolatedMoveId === b.isolatedMoveId &&
        a.windowMoveId === b.windowMoveId
    );
}

export type ContextResolution =
    | { readonly ok: true; readonly snapshot: ContextSnapshot }
    | { readonly ok: false; readonly code: "unknown_context" }
    | {
          readonly ok: false;
          readonly code: "context_changed";
          /** The person's context now, to show the agent */
          readonly current: ContextSnapshot;
      };

/**
 * What `token` froze, while the person's context is still the same; otherwise why not. A token
 * this run of the app never issued, or one forgotten, is `unknown_context`.
 */
export function resolveContextToken(
    token: string,
    current: ContextSnapshot = currentContextSnapshot(),
): ContextResolution {
    const snapshot = tokens.get(token);
    if (!snapshot) return { ok: false, code: "unknown_context" };
    if (!sameContext(snapshot, current))
        return { ok: false, code: "context_changed", current };
    return { ok: true, snapshot };
}

/** Forgets every token. Called when a show opens or closes. */
export function resetContextTokens(): void {
    tokens.clear();
}

/**
 * A context as an agent reads it in a `context_changed` refusal's `current`: ids already prefixed
 * (`current` is free-form JSON, so the result encoder can't)
 */
export function contextForAgents(
    context: ContextSnapshot,
): Record<string, unknown> {
    const { time } = context;
    return {
        selection: encodeIds("m", context.marcherIds),
        time: {
            kind: time.kind,
            ...(time.kind === "range"
                ? { start_beat: time.start, end_beat: time.end }
                : {}),
        },
        isolated_move: context.isolatedMoveId !== null,
    };
}
