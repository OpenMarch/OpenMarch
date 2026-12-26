import {
    useCallback,
    useEffect,
    useLayoutEffect,
    useMemo,
    useRef,
    useState,
} from "react";
import { T, useTolgee } from "@tolgee/react";
import { Button } from "@openmarch/ui";
import {
    ArrowCounterClockwiseIcon,
    PlusIcon,
    XIcon,
} from "@phosphor-icons/react";
import { bindingFromEvent, formatBinding } from "@/shortcuts/bindings";
import {
    ACTION_IDS,
    isActionId,
    SCOPE_NOTE_KEYS,
    getActionDefinition,
    type ActionCategory,
    type ActionId,
} from "@/shortcuts/definitions";
import {
    familyOf,
    foldFamilies,
    foldedFamilyOf,
    rowsChanged,
    rowsOnKey,
    type RowFamilyId,
} from "@/shortcuts/editorList";
import { findBindingOwners, getDisplayBindings } from "@/shortcuts/keymap";
import { getActionLabel, type Translate } from "@/shortcuts/labels";
import {
    currentShortcutOS,
    isMacPlatform,
    type ShortcutOS,
} from "@/shortcuts/platform";
import {
    OS_NAMES,
    reservedBindingCaps,
    reservedUse,
    systemKeyCap,
    type ReservedUse,
} from "@/shortcuts/reserved";
import { searchItems } from "@/shortcuts/search";
import Shortcut from "@/components/ui/Shortcut";
import {
    ShortcutFamilyRow,
    ShortcutFilterChips,
    ShortcutSearchField,
    type KeySearch,
    type ShortcutFilter,
} from "./ShortcutListControls";
import { useShortcutOverridesStore } from "@/stores/ShortcutOverridesStore";
import ShortcutsFileActions from "./ShortcutsFileActions";
import {
    SHORTCUT_TO_RECORD_EVENT,
    SHORTCUT_TO_RECORD_STORAGE_KEY,
    takeShortcutToRecord,
} from "@/settings/openSettingsAt";

/** What the settings view shows as one group; the command palette still groups by raw category. */
const DISPLAY_GROUPS: readonly {
    id: ActionCategory;
    categories: readonly ActionCategory[];
}[] = [
    { id: "file", categories: ["file"] },
    { id: "edit", categories: ["edit"] },
    { id: "timeline", categories: ["navigation", "playback", "timeline"] },
    { id: "movement", categories: ["movement"] },
    { id: "alignment", categories: ["alignment"] },
    { id: "batchEdit", categories: ["batchEdit"] },
    { id: "select", categories: ["select"] },
    { id: "cursor", categories: ["cursor"] },
    { id: "shape", categories: ["shape"] },
    { id: "path", categories: ["path"] },
    { id: "field", categories: ["field"] },
    { id: "ui", categories: ["ui"] },
    { id: "view3d", categories: ["view3d"] },
];

interface PendingConflict {
    id: ActionId;
    binding: string;
    owners: ActionId[];
}

/** A key the system keeps for itself, pressed while recording: refused, and the recorder stays open. */
interface Refusal {
    id: ActionId;
    binding: string;
    use: ReservedUse;
}

const REFUSAL_KEYS: Readonly<Record<ReservedUse, string>> = {
    quit: "settings.shortcuts.reserved.quit",
    hideApp: "settings.shortcuts.reserved.hideApp",
    hideOthers: "settings.shortcuts.reserved.hideOthers",
    minimize: "settings.shortcuts.reserved.minimize",
    closeWindow: "settings.shortcuts.reserved.closeWindow",
    switchApps: "settings.shortcuts.reserved.switchApps",
    spotlight: "settings.shortcuts.reserved.spotlight",
    systemKey: "settings.shortcuts.reserved.systemKey",
};

/** Captures the next key press, ahead of the shortcut dispatcher and any dialog's Escape handling. */
function useKeyRecorder(
    active: boolean,
    isMac: boolean,
    onRecord: (binding: string) => void,
    onCancel: () => void,
) {
    const callbacks = useRef({ onRecord, onCancel });
    useLayoutEffect(() => {
        callbacks.current = { onRecord, onCancel };
    });

    useEffect(() => {
        if (!active) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (event.isComposing) return;
            event.preventDefault();
            event.stopPropagation();
            const bare =
                !event.ctrlKey &&
                !event.metaKey &&
                !event.altKey &&
                !event.shiftKey;
            if (bare && event.key === "Escape") {
                callbacks.current.onCancel();
                return;
            }
            const binding = bindingFromEvent(event, isMac);
            if (binding) callbacks.current.onRecord(binding);
        };
        window.addEventListener("keydown", onKeyDown, { capture: true });
        return () =>
            window.removeEventListener("keydown", onKeyDown, {
                capture: true,
            });
    }, [active, isMac]);
}

const NO_KEY_SEARCH: KeySearch = { listening: false, key: null };

interface Row {
    id: ActionId;
    category: ActionCategory;
    label: string;
    /** Where its keys work, for keys that work in one place ("in a cue lane", #1493) */
    note?: string;
    bindings: string[];
    formatted: string[];
}

function ShortcutRow({
    row,
    isOverridden,
    isRecording,
    conflict,
    refusal,
    os,
    t,
    language,
    isMac,
    onStartRecording,
    onRemove,
    onReset,
    onReassign,
    onDismissConflict,
}: {
    row: Row & { id: ActionId };
    isOverridden: boolean;
    isRecording: boolean;
    conflict: PendingConflict | null;
    refusal: Refusal | null;
    /** The running system, which a refusal names */
    os: ShortcutOS;
    t: Translate;
    /** The app's language, for the list of conflicting actions */
    language: string;
    isMac: boolean;
    onStartRecording: () => void;
    onRemove: (binding: string) => void;
    onReset: () => void;
    onReassign: () => void;
    onDismissConflict: () => void;
}) {
    return (
        <li
            className="group/row hover:bg-text/10 rounded-4 -mx-8 flex flex-col gap-4 px-8 py-4 duration-150 ease-out"
            data-shortcut-row={row.id}
        >
            <div className="flex min-h-24 items-center justify-between gap-16">
                <span className="text-body text-text min-w-0">
                    {row.label}
                    {row.note && (
                        <span className="text-text-subtitle text-sub ml-6">
                            {row.note}
                        </span>
                    )}
                </span>
                <div className="flex flex-wrap items-center justify-end gap-4">
                    {row.bindings.map((binding, i) => (
                        <span key={binding} className="flex items-center gap-2">
                            <Shortcut
                                binding={binding}
                                size="md"
                                isMac={isMac}
                            />
                            <button
                                type="button"
                                className="text-text-subtitle hover:text-text hover:bg-text/10 touch:size-44 touch:opacity-100 flex size-24 items-center justify-center rounded-full opacity-0 duration-150 ease-out group-hover/row:opacity-100 focus-visible:opacity-100"
                                aria-label={t("settings.shortcuts.remove", {
                                    binding: row.formatted[i],
                                })}
                                onClick={() => onRemove(binding)}
                            >
                                <XIcon size={16} />
                            </button>
                        </span>
                    ))}
                    {isRecording ? (
                        <span
                            role="status"
                            className="border-accent text-accent text-sub rounded-full border px-8 py-2"
                        >
                            <T
                                keyName="settings.shortcuts.recordingHint"
                                params={{
                                    keys: () => (
                                        <Shortcut
                                            binding="Escape"
                                            isMac={isMac}
                                        />
                                    ),
                                }}
                            />
                        </span>
                    ) : (
                        <button
                            type="button"
                            // Shown on the row's hover or focus, like Remove; always on touch
                            className="text-text-subtitle hover:text-text hover:bg-text/10 touch:size-44 touch:opacity-100 flex size-24 items-center justify-center rounded-full opacity-0 duration-150 ease-out group-hover/row:opacity-100 focus-visible:opacity-100"
                            aria-label={t("settings.shortcuts.add", {
                                action: row.label,
                            })}
                            data-shortcut-add
                            onClick={onStartRecording}
                        >
                            <PlusIcon size={16} />
                        </button>
                    )}
                    {isOverridden && (
                        <button
                            type="button"
                            className="text-text-subtitle hover:text-text hover:bg-text/10 touch:size-44 flex size-24 items-center justify-center rounded-full duration-150 ease-out"
                            aria-label={t("settings.shortcuts.reset", {
                                action: row.label,
                            })}
                            onClick={onReset}
                        >
                            <ArrowCounterClockwiseIcon size={16} />
                        </button>
                    )}
                </div>
            </div>
            {refusal && (
                <p
                    role="alert"
                    className="bg-fg-2 rounded-6 text-sub text-text px-8 py-6"
                >
                    <T
                        keyName={REFUSAL_KEYS[refusal.use]}
                        params={{
                            os: OS_NAMES[os],
                            keys: () => (
                                <Shortcut
                                    keys={reservedBindingCaps(
                                        refusal.binding,
                                        os,
                                    )}
                                />
                            ),
                            key: () => <Shortcut keys={[systemKeyCap(os)]} />,
                        }}
                    />
                </p>
            )}
            {conflict && (
                <div
                    role="alert"
                    className="bg-fg-2 rounded-6 flex flex-wrap items-center justify-between gap-8 px-8 py-6"
                >
                    <span className="text-sub text-text">
                        <T
                            keyName="settings.shortcuts.conflictWith"
                            params={{
                                keys: () => (
                                    <Shortcut
                                        binding={conflict.binding}
                                        isMac={isMac}
                                    />
                                ),
                                actions: new Intl.ListFormat(language, {
                                    type: "conjunction",
                                }).format(
                                    conflict.owners.map((owner) =>
                                        getActionLabel(owner, t),
                                    ),
                                ),
                            }}
                        />
                    </span>
                    <div className="flex gap-6">
                        <Button size="compact" onClick={onReassign}>
                            <T keyName="settings.shortcuts.reassign" />
                        </Button>
                        <Button
                            size="compact"
                            variant="secondary"
                            onClick={onDismissConflict}
                        >
                            <T keyName="settings.shortcuts.cancel" />
                        </Button>
                    </div>
                </div>
            )}
        </li>
    );
}

export default function ShortcutSettings() {
    const { t: tolgeeT, getLanguage } = useTolgee(["language"]);
    const language = getLanguage() ?? "en";
    const t: Translate = useCallback(
        (key, params) => tolgeeT(key, params as never),
        [tolgeeT],
    );
    const isMac = isMacPlatform();
    const os = currentShortcutOS();
    const { overrides, addBinding, removeBinding, resetAction, resetAll } =
        useShortcutOverridesStore();
    const [query, setQuery] = useState("");
    const [recording, setRecording] = useState<ActionId | null>(null);
    const [pending, setPending] = useState<PendingConflict | null>(null);
    const [refusal, setRefusal] = useState<Refusal | null>(null);
    // The row "Change shortcut…" opened on, scrolled to once it shows
    const [scrollTo, setScrollTo] = useState<ActionId | null>(null);
    const [filter, setFilter] = useState<ShortcutFilter>("all");
    const [keySearch, setKeySearch] = useState<KeySearch>(NO_KEY_SEARCH);
    // The folded families the user opened (#1495)
    const [openFamilies, setOpenFamilies] = useState<readonly RowFamilyId[]>(
        [],
    );
    const root = useRef<HTMLDivElement>(null);
    // The row just reset, to put the keyboard back on once the list has redrawn
    const [focusAfterReset, setFocusAfterReset] = useState<ActionId | null>(
        null,
    );
    useEffect(() => {
        if (focusAfterReset === null) return;
        const row = root.current?.querySelector<HTMLElement>(
            `[data-shortcut-row="${focusAfterReset}"]`,
        );
        // The row's Add button; a row the reset took out of the list (Changed) leaves the
        // keyboard on the search field
        const target =
            row?.querySelector<HTMLElement>("[data-shortcut-add]") ??
            root.current?.querySelector<HTMLElement>(
                'input[type="search"], [data-key-search-record]',
            );
        target?.focus();
        setFocusAfterReset(null);
    }, [focusAfterReset]);

    // "Change shortcut…" in the command palette or the `?` list (#1496): this row, recording.
    // Taken when the section opens, and when it's asked for while already showing.
    useEffect(() => {
        const take = () => {
            const action = takeShortcutToRecord();
            if (action === null || !isActionId(action)) return;
            setQuery("");
            setFilter("all");
            setKeySearch(NO_KEY_SEARCH);
            // A row folded into its family shows once the family is open. One that sits outside
            // its group (it has the user's keys) leaves the group as it is.
            const current = useShortcutOverridesStore.getState().overrides;
            const family = foldedFamilyOf(
                {
                    id: action,
                    bindings: getDisplayBindings(
                        action,
                        current,
                        isMacPlatform(),
                    ),
                },
                current,
            );
            if (family)
                setOpenFamilies((open) =>
                    open.includes(family.id) ? open : [...open, family.id],
                );
            setPending(null);
            setRefusal(null);
            setRecording(action);
            setScrollTo(action);
        };
        take();
        const onStorage = (event: StorageEvent) => {
            if (
                event.key === SHORTCUT_TO_RECORD_STORAGE_KEY &&
                event.newValue !== null
            )
                take();
        };
        window.addEventListener("storage", onStorage);
        window.addEventListener(SHORTCUT_TO_RECORD_EVENT, take);
        return () => {
            window.removeEventListener("storage", onStorage);
            window.removeEventListener(SHORTCUT_TO_RECORD_EVENT, take);
        };
    }, []);
    useEffect(() => {
        if (scrollTo === null) return;
        document
            .querySelector(`[data-shortcut-row="${scrollTo}"]`)
            ?.scrollIntoView?.({ block: "center" });
        setScrollTo(null);
    }, [scrollTo]);

    useKeyRecorder(
        recording !== null,
        isMac,
        (binding) => {
            if (!recording) return;
            const use = reservedUse(binding, os);
            if (use) {
                setRefusal({ id: recording, binding, use });
                return;
            }
            setRefusal(null);
            const owners = findBindingOwners(
                recording,
                binding,
                overrides,
                isMac,
            );
            if (owners.length > 0)
                setPending({ id: recording, binding, owners });
            else addBinding(recording, binding);
            setRecording(null);
        },
        () => {
            setRefusal(null);
            setRecording(null);
        },
    );

    // Key search: the same recorder, looking the pressed key up instead of saving it
    useKeyRecorder(
        keySearch.listening,
        isMac,
        (binding) => setKeySearch({ listening: false, key: binding }),
        () => setKeySearch(NO_KEY_SEARCH),
    );
    // Escape leaves a listed key too, ahead of anything that would close Settings. A row being
    // recorded takes Escape itself.
    const showsKey = keySearch.key !== null && !keySearch.listening;
    useEffect(() => {
        if (!showsKey || recording !== null) return;
        const onKeyDown = (event: KeyboardEvent) => {
            if (
                event.key !== "Escape" ||
                event.ctrlKey ||
                event.metaKey ||
                event.altKey ||
                event.shiftKey
            )
                return;
            // A field elsewhere in Settings keeps its own Escape (the sidebar's search clears)
            const target = event.target;
            if (
                target instanceof HTMLElement &&
                target.matches("input, textarea, select, [contenteditable]") &&
                !root.current?.contains(target)
            )
                return;
            event.preventDefault();
            event.stopPropagation();
            setKeySearch(NO_KEY_SEARCH);
        };
        window.addEventListener("keydown", onKeyDown, { capture: true });
        return () =>
            window.removeEventListener("keydown", onKeyDown, {
                capture: true,
            });
    }, [showsKey, recording]);

    const rows = useMemo<Row[]>(
        () =>
            ACTION_IDS.map((id) => {
                const bindings = getDisplayBindings(id, overrides, isMac);
                const { category, scope } = getActionDefinition(id);
                const noteKey = SCOPE_NOTE_KEYS[scope];
                return {
                    id,
                    category,
                    label: getActionLabel(id, t),
                    note: noteKey ? t(noteKey) : undefined,
                    bindings,
                    formatted: bindings.map((b) => formatBinding(b, isMac)),
                };
            }),
        [overrides, isMac, t],
    );

    const searchKey = keySearch.key;
    /** The list as drawn: each display group's rows, its families folded unless searching */
    const groups = useMemo(() => {
        const listed =
            filter === "changed" ? rowsChanged(rows, overrides) : rows;
        const visible =
            searchKey !== null
                ? rowsOnKey(listed, searchKey, isMac)
                : searchItems(listed, query, (row) => [
                      row.label,
                      ...(row.note ? [row.note] : []),
                      ...row.formatted,
                  ]);
        // A search lists its matches as plain rows, so it reaches the rows inside a folded family
        const searching = searchKey !== null || query.trim() !== "";
        return DISPLAY_GROUPS.map(({ id, categories }) => {
            const groupRows = categories.flatMap((category) =>
                visible.filter((row) => row.category === category),
            );
            return {
                id,
                items: searching
                    ? groupRows.map((row) => ({ kind: "row" as const, row }))
                    : foldFamilies(groupRows, overrides),
            };
        }).filter((group) => group.items.length > 0);
    }, [rows, overrides, filter, query, searchKey, isMac]);
    const emptyKey =
        keySearch.key !== null
            ? filter === "changed"
                ? "settings.shortcuts.keySearch.noneChanged"
                : "settings.shortcuts.keySearch.none"
            : filter !== "changed"
              ? "settings.shortcuts.noResults"
              : Object.keys(overrides).length === 0
                ? "settings.shortcuts.noChanges"
                : "settings.shortcuts.noChangedResults";

    /** A row waiting for its key stops: what hides it must not leave it recording unseen */
    const stopRecording = () => {
        setRecording(null);
        setPending(null);
        setRefusal(null);
    };

    const toggleFamily = (id: RowFamilyId) => {
        stopRecording();
        setOpenFamilies((open) =>
            open.includes(id)
                ? open.filter((other) => other !== id)
                : [...open, id],
        );
    };

    const resetRow = (id: ActionId) => {
        resetAction(id);
        // Back on its defaults, a family's member folds into its group: open the group so the
        // row doesn't vanish, and keep the keyboard on it (its Reset button is gone)
        const family = familyOf(id);
        if (family)
            setOpenFamilies((open) =>
                open.includes(family.id) ? open : [...open, family.id],
            );
        setFocusAfterReset(id);
    };

    const renderRow = (row: Row) => (
        <ShortcutRow
            key={row.id}
            row={row}
            isOverridden={overrides[row.id] !== undefined}
            isRecording={recording === row.id}
            conflict={pending?.id === row.id ? pending : null}
            refusal={refusal?.id === row.id ? refusal : null}
            os={os}
            t={t}
            language={language}
            isMac={isMac}
            onStartRecording={() => {
                setPending(null);
                setRefusal(null);
                setKeySearch((search) =>
                    search.listening ? { ...search, listening: false } : search,
                );
                setRecording(row.id);
            }}
            onRemove={(binding) => removeBinding(row.id, binding)}
            onReset={() => resetRow(row.id)}
            onReassign={() => {
                if (!pending) return;
                addBinding(pending.id, pending.binding, pending.owners);
                setPending(null);
            }}
            onDismissConflict={() => setPending(null)}
        />
    );

    return (
        <div ref={root} className="@container flex flex-col gap-24">
            {/* The panel's own look (bg-1 under fg-1), so the bar sits on it unseen. fg-1 is a
                gradient over the panel's height: stretched like that, the bar's slice matches
                the panel around it instead of running its whole gradient in 48 px. */}
            <div className="bg-bg-1 bg-fg-1 sticky top-0 z-10 flex flex-wrap items-center gap-8 bg-[length:100%_640px] pb-8">
                <ShortcutFilterChips
                    filter={filter}
                    onChange={(next) => {
                        stopRecording();
                        setFilter(next);
                    }}
                    t={t}
                />
                <ShortcutSearchField
                    query={query}
                    onQueryChange={setQuery}
                    keySearch={keySearch}
                    onStartKeySearch={() => {
                        // One recorder at a time: a row waiting for its key gives way
                        stopRecording();
                        setQuery("");
                        setKeySearch((search) => ({
                            ...search,
                            listening: true,
                        }));
                    }}
                    onEndKeySearch={() => setKeySearch(NO_KEY_SEARCH)}
                    isMac={isMac}
                    t={t}
                />
                {Object.keys(overrides).length > 0 && (
                    <Button
                        variant="secondary"
                        size="compact"
                        // Beside the chips while the bar is too narrow for the search field too
                        className="order-2 ml-auto shrink-0 whitespace-nowrap @[32rem]:order-3 @[32rem]:ml-0"
                        onClick={() => {
                            setPending(null);
                            resetAll();
                        }}
                    >
                        <T keyName="settings.shortcuts.resetAll" />
                    </Button>
                )}
                <ShortcutsFileActions
                    onImported={() => {
                        setPending(null);
                        setRefusal(null);
                        setRecording(null);
                    }}
                />
            </div>

            {groups.length === 0 && (
                <p className="text-body text-text-subtitle px-8 py-8">
                    <T
                        keyName={emptyKey}
                        params={{
                            keys: () =>
                                keySearch.key !== null && (
                                    <Shortcut
                                        binding={keySearch.key}
                                        isMac={isMac}
                                    />
                                ),
                        }}
                    />
                </p>
            )}

            {groups.map(({ id: groupId, items }) => (
                // Same look as SettingsPanel, but a list, so the rows stay <li>s.
                <section key={groupId} className="flex flex-col gap-4">
                    <h2 className="text-h5 text-text mb-4">
                        <T keyName={`settings.shortcuts.category.${groupId}`} />
                    </h2>
                    <ul className="flex flex-col">
                        {items.map((item) =>
                            item.kind === "row" ? (
                                renderRow(item.row)
                            ) : (
                                <ShortcutFamilyRow
                                    key={item.family.id}
                                    family={item.family}
                                    count={item.rows.length}
                                    open={openFamilies.includes(item.family.id)}
                                    onToggle={() =>
                                        toggleFamily(item.family.id)
                                    }
                                >
                                    {item.rows.map(renderRow)}
                                </ShortcutFamilyRow>
                            ),
                        )}
                    </ul>
                </section>
            ))}
        </div>
    );
}
