/**
 * The shortcuts file: a person's changed shortcuts, saved to move them to another computer or to
 * the web editor (fork #1497, ADR 0024). Pure: reading and writing the file is the caller's.
 *
 * The file is untrusted input. It is parsed as JSON, never run, and only ids this version knows
 * become overrides.
 */
import * as z from "zod";
import { canonicalBinding, parseBinding } from "./bindings";
import { ACTIONS, type ActionDefinition, type ActionId } from "./definitions";
import {
    RENAMED_ACTIONS,
    findConflicts,
    normalizeOverrides,
    type ShortcutOverrides,
} from "./keymap";
import type { ShortcutOS } from "./platform";
import { reservedUse, type ReservedUse } from "./reserved";
import {
    MAX_SHORTCUTS_FILE_BYTES,
    utf8ByteLength,
} from "./shortcutsFileProtocol";

/** The file format's version. Raise it only for a change older versions can't read. */
export const SHORTCUTS_FILE_VERSION = 1;

/** Why a file can't be imported. Nothing changes for any of them. */
export type ShortcutsFileProblem =
    | "tooLarge"
    | "notJson"
    | "wrongShape"
    | "newerVersion";

/** What importing a file would do, for the confirm dialog to say. */
export interface ShortcutsImport {
    /** The overrides that replace the current ones, normalized like saved ones */
    overrides: ShortcutOverrides;
    /** How many commands the file has keys for, known or not */
    inFile: number;
    /** Commands saved under an old id, moved to the new one */
    renamed: number;
    /** Commands this version doesn't have, skipped */
    unknownIds: string[];
    /** Keys this system keeps for itself, skipped */
    reserved: { id: ActionId; binding: string; use: ReservedUse }[];
    /** Keys that aren't keys, or are keys the shortcut recorder can't make, skipped */
    unreadable: { id: ActionId; binding: string }[];
    /**
     * Keys the imported set gives to more than one command (as the keymap writes them), less those
     * the defaults already share among the same commands
     */
    conflicts: string[];
}

export type ShortcutsFileResult =
    | { ok: true; imported: ShortcutsImport }
    | { ok: false; problem: ShortcutsFileProblem };

const fileSchema = z.object({
    version: z.number().int().min(1),
    overrides: z.custom<Record<string, unknown>>(isPlainObject),
});

const bindingsSchema = z.array(z.string());

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The file's text for `overrides`, commands sorted so two exports of one set read the same. */
export function serializeShortcutsFile(overrides: ShortcutOverrides): string {
    const sorted: Record<string, string[]> = {};
    for (const id of Object.keys(overrides).sort()) {
        sorted[id] = [...(overrides[id as ActionId] ?? [])];
    }
    return `${JSON.stringify(
        { version: SHORTCUTS_FILE_VERSION, overrides: sorted },
        null,
        2,
    )}\n`;
}

/**
 * Key names the shortcut recorder can make (`bindingFromEvent`): a letter, a digit, or a
 * `KeyboardEvent` key or code name such as "Space", "ArrowUp", "F5" or "BracketLeft".
 */
const RECORDABLE_KEY = /^(?:[A-Z0-9]|[A-Z][A-Za-z0-9]+)$/;

/** `binding` as the store keeps it, or undefined when it isn't a key the app could record. */
function readableBinding(binding: string): string | undefined {
    try {
        const canonical = canonicalBinding(binding);
        return RECORDABLE_KEY.test(parseBinding(canonical).key)
            ? canonical
            : undefined;
    } catch {
        return undefined;
    }
}

/** Whether two sets of overrides give every command the same keys (order aside). */
export function sameOverrides(
    a: ShortcutOverrides,
    b: ShortcutOverrides,
): boolean {
    const ids = Object.keys(a);
    if (ids.length !== Object.keys(b).length) return false;
    const keys = (list: readonly string[] | undefined) =>
        [...new Set((list ?? []).map((k) => canonicalBinding(k)))]
            .sort()
            .join(" ");
    return ids.every(
        (id) =>
            Object.hasOwn(b, id) &&
            keys(a[id as ActionId]) === keys(b[id as ActionId]),
    );
}

/** The file's commands and their keys as written, or why it can't be read. */
function readLists(
    text: string,
):
    | { ok: true; lists: Map<string, string[]> }
    | { ok: false; problem: ShortcutsFileProblem } {
    if (utf8ByteLength(text) > MAX_SHORTCUTS_FILE_BYTES)
        return { ok: false, problem: "tooLarge" };
    let json: unknown;
    try {
        // A byte-order mark from an editor that writes one (Notepad) isn't part of the JSON
        json = JSON.parse(text.replace(/^\uFEFF/, ""));
    } catch {
        return { ok: false, problem: "notJson" };
    }
    if (!isPlainObject(json)) return { ok: false, problem: "wrongShape" };
    // A newer file may be shaped differently, so its version is checked first
    if (
        Number.isInteger(json.version) &&
        (json.version as number) > SHORTCUTS_FILE_VERSION
    )
        return { ok: false, problem: "newerVersion" };
    const parsed = fileSchema.safeParse(json);
    if (!parsed.success) return { ok: false, problem: "wrongShape" };
    const entries = Object.entries(parsed.data.overrides);
    const lists = new Map<string, string[]>();
    for (const [id, bindings] of entries) {
        const list = bindingsSchema.safeParse(bindings);
        if (!list.success) return { ok: false, problem: "wrongShape" };
        lists.set(id, list.data);
    }
    return { ok: true, lists };
}

/**
 * Reads a shortcuts file for `os`: renamed commands move to their new ids, unknown commands and
 * keys `os` keeps or that aren't keys are skipped and listed, and the rest goes through
 * `normalizeOverrides`. A file this version can't read is refused whole.
 */
export function parseShortcutsFile(
    text: string,
    os: ShortcutOS,
    actions: Record<string, ActionDefinition> = ACTIONS,
): ShortcutsFileResult {
    const read = readLists(text);
    if (!read.ok) return read;
    const { lists } = read;

    const known = (id: string) => Object.hasOwn(actions, id);
    const result: Omit<ShortcutsImport, "overrides" | "conflicts"> = {
        inFile: lists.size,
        renamed: 0,
        unknownIds: [],
        reserved: [],
        unreadable: [],
    };
    // Only known ids are copied, so a name like "__proto__" never becomes a key here
    const kept: Record<string, string[]> = {};
    const take = (id: ActionId, bindings: readonly string[]) => {
        const usable = new Set<string>();
        for (const binding of bindings) {
            const canonical = readableBinding(binding);
            if (canonical === undefined) {
                result.unreadable.push({ id, binding });
                continue;
            }
            const use = reservedUse(canonical, os);
            if (use) {
                result.reserved.push({ id, binding: canonical, use });
                continue;
            }
            usable.add(canonical);
        }
        // Every key it had was skipped: it keeps its defaults rather than losing all its keys
        if (bindings.length > 0 && usable.size === 0) return;
        kept[id] = [...usable];
    };
    // Current ids first, so an old id only fills in for a new one the file has no usable keys for
    const renamedFrom: [string, ActionId, string[]][] = [];
    for (const [fileId, bindings] of lists) {
        if (known(fileId)) {
            take(fileId as ActionId, bindings);
            continue;
        }
        const newId = Object.hasOwn(RENAMED_ACTIONS, fileId)
            ? RENAMED_ACTIONS[fileId]
            : undefined;
        if (newId === undefined || !known(newId))
            result.unknownIds.push(fileId);
        else renamedFrom.push([fileId, newId, bindings]);
    }
    for (const [, newId, bindings] of renamedFrom) {
        if (Object.hasOwn(kept, newId)) continue;
        result.renamed++;
        take(newId, bindings);
    }

    const overrides = normalizeOverrides(kept, actions);
    const isMac = os === "mac";
    const defaultConflicts = new Map(
        findConflicts({}, actions, isMac).map((c) => [
            c.binding,
            new Set<string>(c.actionIds),
        ]),
    );
    return {
        ok: true,
        imported: {
            ...result,
            overrides,
            // A key the defaults already share counts once the file adds another command to it
            conflicts: findConflicts(overrides, actions, isMac)
                .filter((c) => {
                    const before = defaultConflicts.get(c.binding);
                    return !before || c.actionIds.some((id) => !before.has(id));
                })
                .map((c) => c.binding),
        },
    };
}
