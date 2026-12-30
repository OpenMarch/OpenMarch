import {
    matchKeybindingPress,
    parseKeybinding,
    type KeybindingPress,
} from "tinykeys";
import {
    canonicalBinding,
    eventMatchesKey,
    parseBinding,
    isSymbolKey,
    typesBindingSymbol,
    platformBinding,
} from "./bindings";
import { currentKeyboardLayout } from "./keyboardLayout";
import {
    ACTIONS,
    type ActionDefinition,
    type ActionId,
    type ActionScope,
} from "./definitions";
import { isMacPlatform } from "./platform";
import { keyTypesText } from "@/global/menuActions";
import { isWebBuild } from "@/utilities/webBuild";
import { VIEW3D_PLAYBACK_ACTIONS } from "@/view3d/sync/protocol";

export type ShortcutOverrides = Partial<Record<ActionId, string[]>>;

export interface KeymapEntry {
    id: ActionId;
    binding: string;
    scope: ActionScope;
    allowInInputs: boolean;
    allowInModals: boolean;
    ignoreRepeat: boolean;
}

/** A binding ready to test key presses against (`matchesPress`) */
export interface CompiledPress {
    /** The binding's modifiers, for tinykeys, with any key */
    modifiers: KeybindingPress;
    /** The binding's key, as `keyFromEvent` names it */
    key: string;
    /** Whether the binding has Shift */
    shift: boolean;
}

export interface CompiledEntry extends KeymapEntry {
    press: CompiledPress;
}

export interface BindingConflict {
    binding: string;
    actionIds: ActionId[];
}

export interface ShortcutContext {
    inTextInput: boolean;
    modalOpen: boolean;
}

interface ChosenKey {
    id: ActionId;
    /** `$mod` resolved for the platform */
    binding: string;
    scope: ActionScope;
}

/** The last `chosenKeys` result: one overrides object is asked about once per action */
let chosenCache:
    | {
          overrides: ShortcutOverrides;
          actions: Record<string, ActionDefinition>;
          isMac: boolean;
          keys: ChosenKey[];
      }
    | undefined;

/** Every key the user's overrides put on an action, with that action's scope */
function chosenKeys(
    overrides: ShortcutOverrides,
    actions: Record<string, ActionDefinition>,
    isMac: boolean,
): ChosenKey[] {
    if (
        chosenCache?.overrides === overrides &&
        chosenCache.actions === actions &&
        chosenCache.isMac === isMac
    )
        return chosenCache.keys;
    const keys: ChosenKey[] = [];
    for (const [id, bindings] of Object.entries(overrides)) {
        const def = actions[id];
        if (!def || !bindings) continue;
        for (const binding of bindings)
            keys.push({
                id: id as ActionId,
                binding: platformBinding(binding, isMac),
                scope: def.scope,
            });
    }
    chosenCache = { overrides, actions, isMac, keys };
    return keys;
}

/**
 * An action's keys: its override, or else its defaults less any default the user gave another
 * action in an overlapping scope. A default that moves onto a key the user already uses (Cmd/Ctrl+S
 * became Save now while a saved Swap held it, fork #1491) yields to the user's choice instead of
 * colliding with it. Derived each time and never saved: resetting the other action gives the
 * default back, and an action the user never changed stays unchanged in storage. A 3D View
 * default also yields to the user's key on an action that works in that window.
 */
export function getEffectiveBindings(
    id: ActionId,
    overrides: ShortcutOverrides = {},
    actions: Record<string, ActionDefinition> = ACTIONS,
    isMac: boolean = isMacPlatform(),
): string[] {
    const own = overrides[id];
    if (own) return own;
    const { defaultBindings, scope } = actions[id];
    const taken = chosenKeys(overrides, actions, isMac);
    if (taken.length === 0) return [...defaultBindings];
    return defaultBindings.filter((binding) => {
        const target = platformBinding(binding, isMac);
        return !taken.some(
            (key) =>
                key.binding === target &&
                (scopesOverlap(key.scope, scope) ||
                    (scope === "view3d" && firesInView3d(key, target))),
        );
    });
}

/** Entry bindings have `$mod` resolved for the platform; duplicate bindings of one action collapse. */
export function buildKeymap(
    overrides: ShortcutOverrides = {},
    actions: Record<string, ActionDefinition> = ACTIONS,
    isMac: boolean = isMacPlatform(),
): KeymapEntry[] {
    const entries: KeymapEntry[] = [];
    for (const id of Object.keys(actions) as ActionId[]) {
        const def = actions[id];
        const bindings = new Set(
            getEffectiveBindings(id, overrides, actions, isMac).map((binding) =>
                platformBinding(binding, isMac),
            ),
        );
        for (const binding of bindings) {
            entries.push({
                id,
                binding,
                scope: def.scope,
                allowInInputs: def.allowInInputs ?? false,
                allowInModals: def.allowInModals ?? false,
                ignoreRepeat: def.ignoreRepeat ?? false,
            });
        }
    }
    return entries;
}

/**
 * Whether two scopes' keys can collide: a `cueLane` key only with another (it works only on a
 * focused cue, and wins there), `global` with everything else, the others only with themselves
 * (a `fieldEdit` or `tempo` key only works while its mode is on, and wins there)
 */
function scopesOverlap(a: ActionScope, b: ActionScope): boolean {
    if (a === "cueLane" || b === "cueLane") return a === b;
    if (a === "view3d" || b === "view3d") return a === b;
    return a === b || a === "global" || b === "global";
}

/** The editor's actions the 3D View window runs on their keys (#1499) */
const RUN_IN_VIEW3D: ReadonlySet<string> = new Set(VIEW3D_PLAYBACK_ACTIONS);

/** Whether the action's key works in the 3D View window: its own keys, and the editor's it sends on */
export function runsInView3d(id: ActionId, scope: ActionScope): boolean {
    return scope === "view3d" || RUN_IN_VIEW3D.has(id);
}

/**
 * Open and New: the main process registers their keys while the 3D View window is in front, if
 * the key can't type text (ADR 0003)
 */
const MAIN_RUNS_IN_VIEW3D: ReadonlySet<string> = new Set([
    "launchLoadFileDialogue",
    "launchNewFileDialogue",
]);

/** Whether pressing `binding` with the 3D View in front can run the action */
function firesInView3d(
    { id, scope }: { id: ActionId; scope: ActionScope },
    binding: string,
): boolean {
    return (
        runsInView3d(id, scope) ||
        (!isWebBuild &&
            MAIN_RUNS_IN_VIEW3D.has(id) &&
            !bindingTypesText(binding))
    );
}

/** Whether two actions' `binding` can collide: in the editor (`scopesOverlap`), or in the 3D View */
function actionsOverlap(
    a: { id: ActionId; scope: ActionScope },
    b: { id: ActionId; scope: ActionScope },
    binding: string,
): boolean {
    return (
        scopesOverlap(a.scope, b.scope) ||
        (firesInView3d(a, binding) && firesInView3d(b, binding))
    );
}

/**
 * Which of several actions on one key runs: a focused cue's, then the Edit field mode's or Edit
 * music's, then the canvas's, then global
 */
const SCOPE_RANK: Record<ActionScope, number> = {
    cueLane: 0,
    fieldEdit: 1,
    tempo: 1,
    canvas: 2,
    global: 3,
    // Only the 3D View window has their handlers, and there only the editor's actions it sends on
    // could share a key (a conflict Settings shows): those win
    view3d: 4,
};

export function findConflicts(
    overrides: ShortcutOverrides = {},
    actions: Record<string, ActionDefinition> = ACTIONS,
    isMac: boolean = isMacPlatform(),
): BindingConflict[] {
    const byBinding = new Map<string, KeymapEntry[]>();
    for (const entry of buildKeymap(overrides, actions, isMac)) {
        byBinding.set(entry.binding, [
            ...(byBinding.get(entry.binding) ?? []),
            entry,
        ]);
    }
    const conflicts: BindingConflict[] = [];
    for (const [binding, entries] of byBinding) {
        const involved = new Set<ActionId>();
        for (let i = 0; i < entries.length; i++) {
            for (let j = i + 1; j < entries.length; j++) {
                if (entries[i].id === entries[j].id) continue;
                if (actionsOverlap(entries[i], entries[j], binding)) {
                    involved.add(entries[i].id);
                    involved.add(entries[j].id);
                }
            }
        }
        if (involved.size > 0) {
            conflicts.push({
                binding,
                actionIds: entries
                    .map((e) => e.id)
                    .filter(
                        (id, index, all) =>
                            involved.has(id) && all.indexOf(id) === index,
                    ),
            });
        }
    }
    return conflicts;
}

function isValidBinding(binding: string): boolean {
    try {
        canonicalBinding(binding);
        return true;
    } catch {
        return false;
    }
}

function sameBindings(a: readonly string[], b: readonly string[]): boolean {
    return (
        a.length === b.length &&
        a.every(
            (binding, i) =>
                canonicalBinding(binding) === canonicalBinding(b[i]),
        )
    );
}

/** Renamed actions, old id → new id: a saved override moves to the new id unless it has one. */
export const RENAMED_ACTIONS: Readonly<Record<string, ActionId>> = {
    // Previous paths became start flag positions (fork #331)
    togglePreviousPagePaths: "toggleStartFlagPositions",
};

function withRenamedActions(
    overrides: Record<string, unknown>,
): Record<string, unknown> {
    let renamed = overrides;
    for (const [oldId, newId] of Object.entries(RENAMED_ACTIONS)) {
        if (!(oldId in overrides) || newId in overrides) continue;
        const { [oldId]: bindings, ...rest } = renamed;
        renamed = { ...rest, [newId]: bindings };
    }
    return renamed;
}

/**
 * Moves overrides of renamed actions to their new ids, and drops unknown actions, invalid bindings
 * and entries equal to the defaults, so saved overrides only hold real changes.
 */
export function normalizeOverrides(
    overrides: Record<string, unknown>,
    actions: Record<string, ActionDefinition> = ACTIONS,
): ShortcutOverrides {
    const result: ShortcutOverrides = {};
    for (const [id, bindings] of Object.entries(
        withRenamedActions(overrides),
    )) {
        if (!(id in actions) || !Array.isArray(bindings)) continue;
        const valid = bindings.filter(
            (b): b is string => typeof b === "string" && isValidBinding(b),
        );
        if (sameBindings(valid, actions[id].defaultBindings)) continue;
        result[id as ActionId] = valid;
    }
    return result;
}

/** An action's bindings with platform duplicates (e.g. $mod+Z and Control+Z off macOS) shown once. */
export function getDisplayBindings(
    id: ActionId,
    overrides: ShortcutOverrides,
    isMac: boolean,
    actions: Record<string, ActionDefinition> = ACTIONS,
): string[] {
    const seen = new Set<string>();
    return getEffectiveBindings(id, overrides, actions, isMac).filter(
        (binding) => {
            const key = platformBinding(binding, isMac);
            if (seen.has(key)) return false;
            seen.add(key);
            return true;
        },
    );
}

/**
 * An action's keys as a list of shortcuts shows them: `getDisplayBindings`, less the legacy
 * "Control+…" twin of a "$mod+…" key, which on a Mac is a second key only so Ctrl keeps working
 */
export function getListedBindings(
    id: ActionId,
    overrides: ShortcutOverrides,
    isMac: boolean,
    actions: Record<string, ActionDefinition> = ACTIONS,
): string[] {
    const bindings = getDisplayBindings(id, overrides, isMac, actions);
    const listed = new Set(bindings.map((b) => canonicalBinding(b)));
    return bindings.filter((binding) => {
        const { modifiers, key } = parseBinding(binding);
        if (!modifiers.includes("Control") || modifiers.includes("$mod"))
            return true;
        const twin = [
            ...modifiers.map((m) => (m === "Control" ? "$mod" : m)),
            key,
        ].join("+");
        return !listed.has(canonicalBinding(twin));
    });
}

/** Other actions in an overlapping scope that already use `binding`. */
export function findBindingOwners(
    id: ActionId,
    binding: string,
    overrides: ShortcutOverrides,
    isMac: boolean,
    actions: Record<string, ActionDefinition> = ACTIONS,
): ActionId[] {
    const target = platformBinding(binding, isMac);
    const owners = buildKeymap(overrides, actions, isMac)
        .filter(
            (entry) =>
                entry.id !== id &&
                entry.binding === target &&
                actionsOverlap(entry, { id, scope: actions[id].scope }, target),
        )
        .map((entry) => entry.id);
    return [...new Set(owners)];
}

export function withoutBinding(
    overrides: ShortcutOverrides,
    id: ActionId,
    binding: string,
    isMac: boolean,
    actions: Record<string, ActionDefinition> = ACTIONS,
): ShortcutOverrides {
    const target = platformBinding(binding, isMac);
    return normalizeOverrides(
        {
            ...overrides,
            [id]: getEffectiveBindings(id, overrides, actions, isMac).filter(
                (b) => platformBinding(b, isMac) !== target,
            ),
        },
        actions,
    );
}

/** Adds `binding` to `id`, first removing it from `takeFrom` (the owners the user chose to reassign from). */
export function withBinding(
    overrides: ShortcutOverrides,
    id: ActionId,
    binding: string,
    isMac: boolean,
    takeFrom: readonly ActionId[] = [],
    actions: Record<string, ActionDefinition> = ACTIONS,
): ShortcutOverrides {
    let next = overrides;
    for (const owner of takeFrom) {
        next = withoutBinding(next, owner, binding, isMac, actions);
    }
    const current = getEffectiveBindings(id, next, actions, isMac);
    const target = platformBinding(binding, isMac);
    if (current.some((b) => platformBinding(b, isMac) === target)) return next;
    return normalizeOverrides(
        { ...next, [id]: [...current, canonicalBinding(binding)] },
        actions,
    );
}

/**
 * Whether a key press is one of `ids`' keys as the user bound them: for a control with keys of its
 * own (a cue lane's diamond) to leave an action's key to the app's shortcuts
 */
export function isActionKey(
    event: KeyboardEvent,
    ids: readonly ActionId[],
    overrides: ShortcutOverrides = {},
    isMac: boolean = isMacPlatform(),
): boolean {
    return ids.some((id) =>
        getEffectiveBindings(id, overrides, ACTIONS, isMac).some((binding) => {
            try {
                return matchesPress(
                    event,
                    compilePress(platformBinding(binding, isMac)),
                );
            } catch {
                return false;
            }
        }),
    );
}

/** `binding` has `$mod` resolved (`platformBinding`). Throws on an invalid binding. */
function compilePress(binding: string): CompiledPress {
    const { modifiers, key } = parseBinding(binding);
    // tinykeys checks the modifiers (exactly these, AltGr included); "(.*)" is any key
    const [press] = parseKeybinding([...modifiers, "(.*)"].join("+"));
    if (press === undefined) throw new Error(`Invalid binding "${binding}"`);
    return { modifiers: press, key, shift: modifiers.includes("Shift") };
}

/**
 * How a key press is the binding's, with exactly its modifiers: "symbol" when it types the symbol
 * the binding names ("/" for Slash, wherever the layout puts it, Shift as the symbol needs it),
 * "key" when it is the binding's key (`eventMatchesKey`), or undefined
 */
function pressMatch(
    event: KeyboardEvent,
    press: CompiledPress,
): "symbol" | "key" | undefined {
    const layout = currentKeyboardLayout();
    if (typesBindingSymbol(event, press.key, press.shift, layout)) {
        // The symbol says whether Shift is needed, so Shift is the binding's: "/" is Shift+7 on a German keyboard
        const view = {
            key: event.key,
            code: event.code,
            getModifierState: (modifier: string) =>
                modifier === "Shift"
                    ? press.shift
                    : event.getModifierState(modifier),
        } as KeyboardEvent;
        return matchKeybindingPress(view, press.modifiers)
            ? "symbol"
            : undefined;
    }
    return eventMatchesKey(event, press.key, layout) &&
        matchKeybindingPress(event, press.modifiers)
        ? "key"
        : undefined;
}

/** Whether a key press is the binding's */
function matchesPress(event: KeyboardEvent, press: CompiledPress): boolean {
    return pressMatch(event, press) !== undefined;
}

export function compileKeymap(entries: KeymapEntry[]): CompiledEntry[] {
    const compiled: CompiledEntry[] = [];
    for (const entry of entries) {
        try {
            compiled.push({ ...entry, press: compilePress(entry.binding) });
        } catch (error) {
            console.error(
                `Invalid binding "${entry.binding}" for ${entry.id}`,
                error,
            );
        }
    }
    return compiled;
}

/**
 * Whether a keymap entry's key (its `$mod` already resolved) can type text, so it must leave a
 * text field and a dialog alone whatever its action allows (`keyTypesText`, fork #1494): Open
 * moved onto plain O must not open a file each time someone types an "o".
 */
export function bindingTypesText(binding: string): boolean {
    try {
        const { modifiers, key } = parseBinding(binding);
        return keyTypesText(
            {
                control: modifiers.includes("Control"),
                meta: modifiers.includes("Meta"),
                alt: modifiers.includes("Alt"),
            },
            key,
        );
    } catch {
        return true;
    }
}

export function pickAction(
    candidates: KeymapEntry[],
    context: ShortcutContext,
    isRunnable: (id: ActionId) => boolean,
): KeymapEntry | undefined {
    const allowed = candidates.filter(
        (c) =>
            (!context.inTextInput ||
                (c.allowInInputs && !bindingTypesText(c.binding))) &&
            (!context.modalOpen ||
                (c.allowInModals && !bindingTypesText(c.binding))) &&
            isRunnable(c.id),
    );
    return [...allowed].sort(
        (a, b) => SCOPE_RANK[a.scope] - SCOPE_RANK[b.scope],
    )[0];
}

export function resolveKeyEvent(
    event: KeyboardEvent,
    compiled: CompiledEntry[],
    context: ShortcutContext,
    isRunnable: (id: ActionId) => boolean,
): KeymapEntry | undefined {
    const matches = compiled.flatMap((entry) => {
        const how = pressMatch(event, entry.press);
        return how ? [{ entry, how }] : [];
    });
    // A binding the press matches by a key that isn't a symbol key (a user's Shift+7 on a German keyboard,
    // where Shift+7 types "/") keeps it over a symbol the press types. Otherwise a typed symbol
    // beats another symbol key's position: Dvorak's "/" key is where a US keyboard has "[", and it
    // opens the command bar, not Slower playback.
    const exact = matches.some(
        ({ entry, how }) => how === "key" && !isSymbolKey(entry.press.key),
    );
    const typesSymbol = !exact && matches.some(({ how }) => how === "symbol");
    return pickAction(
        matches
            .filter(({ entry, how }) =>
                exact
                    ? how === "key"
                    : !typesSymbol ||
                      how === "symbol" ||
                      !isSymbolKey(entry.press.key),
            )
            .map(({ entry }) => entry),
        context,
        isRunnable,
    );
}
