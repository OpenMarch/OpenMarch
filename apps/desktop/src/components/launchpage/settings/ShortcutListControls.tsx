import { useEffect, useId, useRef, type ReactNode } from "react";
import { T } from "@tolgee/react";
import { Input, SegmentedTextSwitch } from "@openmarch/ui";
import {
    CaretRightIcon,
    KeyboardIcon,
    MagnifyingGlassIcon,
    XIcon,
} from "@phosphor-icons/react";
import clsx from "clsx";
import Shortcut from "@/components/ui/Shortcut";
import { Tip } from "@/components/ui/Tip";
import type { RowFamily } from "@/shortcuts/editorList";
import type { Translate } from "@/shortcuts/labels";

/** Which rows Settings › Shortcuts lists: every action, or the ones the user changed */
export type ShortcutFilter = "all" | "changed";

/** The All / Changed chips (#1495) */
export function ShortcutFilterChips({
    filter,
    onChange,
    t,
}: {
    filter: ShortcutFilter;
    onChange: (filter: ShortcutFilter) => void;
    t: Translate;
}) {
    return (
        <SegmentedTextSwitch
            size="body"
            ariaLabel={t("settings.shortcuts.filter.label")}
            selected={filter}
            setSelected={(value) => onChange(value as ShortcutFilter)}
            options={[
                { value: "all", label: t("settings.shortcuts.filter.all") },
                {
                    value: "changed",
                    label: t("settings.shortcuts.filter.changed"),
                },
            ]}
        />
    );
}

/**
 * Key search (#1495): off, waiting for the key to look up, or listing the actions on `key`. The
 * page records the key with its own recorder, the one that records a row's new shortcut.
 */
export interface KeySearch {
    listening: boolean;
    key: string | null;
}

const ICON_BUTTON =
    "text-text-subtitle hover:text-text hover:bg-text/10 touch:size-44 flex size-24 items-center justify-center rounded-full duration-150 ease-out";

/**
 * The search field: text to search names and keys, and a record button to look a key up by
 * pressing it. While key search is on, the field shows what it's waiting for or the key it found.
 */
export function ShortcutSearchField({
    query,
    onQueryChange,
    keySearch,
    onStartKeySearch,
    onEndKeySearch,
    isMac,
    t,
}: {
    query: string;
    onQueryChange: (query: string) => void;
    keySearch: KeySearch;
    /** Wait for a key (again, when one is already listed) */
    onStartKeySearch: () => void;
    /** Back to the text search */
    onEndKeySearch: () => void;
    isMac: boolean;
    t: Translate;
}) {
    const input = useRef<HTMLInputElement>(null);
    const inKeySearch = keySearch.listening || keySearch.key !== null;
    // Leaving key search unmounts the button that had focus: hand it to the text field
    const wasInKeySearch = useRef(false);
    useEffect(() => {
        if (wasInKeySearch.current && !inKeySearch) input.current?.focus();
        wasInKeySearch.current = inKeySearch;
    }, [inKeySearch]);

    // One name, whatever its state: `aria-pressed` says whether it's waiting for a key
    const recordLabel = t("settings.shortcuts.keySearch.start");

    return (
        // Last in a narrow bar, on a row of its own under the chips and Reset all; between them
        // once the bar (the page's `@container`) has room for all three
        <div className="relative order-3 min-w-[17rem] grow basis-0 @[32rem]:order-2">
            <MagnifyingGlassIcon
                size={16}
                aria-hidden
                className="text-text-subtitle pointer-events-none absolute top-1/2 left-12 -translate-y-1/2"
            />
            {/* What key search is doing, in the text field's look. A live region that stays in the
                page, empty and out of sight during a text search: a screen reader announces text
                that changes inside a region it already knows, not a region that arrives full. */}
            <div
                aria-live="polite"
                aria-atomic
                data-key-search-status
                className={
                    inKeySearch
                        ? clsx(
                              "rounded-6 text-body touch:h-44 flex h-[2.5rem] items-center border pl-36",
                              // Room for the buttons: the record button, and Clear beside a listed key
                              keySearch.listening
                                  ? "border-accent text-accent pr-40"
                                  : "border-stroke text-text pr-72",
                          )
                        : "sr-only"
                }
            >
                {inKeySearch && (
                    <span className="truncate">
                        {keySearch.listening ? (
                            <T
                                keyName="settings.shortcuts.keySearch.listening"
                                params={{
                                    keys: () => (
                                        <Shortcut
                                            binding="Escape"
                                            isMac={isMac}
                                        />
                                    ),
                                }}
                            />
                        ) : (
                            <T
                                keyName="settings.shortcuts.keySearch.showing"
                                params={{
                                    keys: () =>
                                        keySearch.key !== null && (
                                            <Shortcut
                                                binding={keySearch.key}
                                                size="md"
                                                isMac={isMac}
                                            />
                                        ),
                                }}
                            />
                        )}
                    </span>
                )}
            </div>
            {!inKeySearch && (
                <Input
                    ref={input}
                    type="search"
                    value={query}
                    onChange={(e) => onQueryChange(e.target.value)}
                    placeholder={t("settings.shortcuts.search")}
                    aria-label={t("settings.shortcuts.search")}
                    // Hide WebKit's built-in blue clear button; ours below matches the theme.
                    className="w-full pr-72 pl-36 [&::-webkit-search-cancel-button]:appearance-none"
                />
            )}
            <div className="absolute top-1/2 right-8 flex -translate-y-1/2 items-center gap-4">
                {keySearch.listening ? null : inKeySearch ? (
                    <button
                        type="button"
                        className={ICON_BUTTON}
                        aria-label={t("settings.shortcuts.keySearch.clear")}
                        onClick={onEndKeySearch}
                    >
                        <XIcon size={18} />
                    </button>
                ) : (
                    query !== "" && (
                        <button
                            type="button"
                            className={ICON_BUTTON}
                            aria-label={t("settings.shortcuts.clearSearch")}
                            onClick={() => onQueryChange("")}
                        >
                            <XIcon size={18} />
                        </button>
                    )
                )}
                <Tip label={recordLabel}>
                    <button
                        type="button"
                        className={clsx(
                            ICON_BUTTON,
                            keySearch.listening && "bg-accent/20 text-accent",
                        )}
                        aria-label={recordLabel}
                        aria-pressed={keySearch.listening}
                        data-key-search-record
                        onClick={
                            keySearch.listening
                                ? onEndKeySearch
                                : onStartKeySearch
                        }
                    >
                        <KeyboardIcon size={18} />
                    </button>
                </Tip>
            </div>
        </div>
    );
}

/**
 * A family of near-copy rows folded into one row, "More nudge sizes (20)", that opens to show
 * them (#1495). `children` are the family's rows, drawn only while it's open.
 */
export function ShortcutFamilyRow({
    family,
    count,
    open,
    onToggle,
    children,
}: {
    family: RowFamily;
    /** How many rows are folded inside */
    count: number;
    open: boolean;
    onToggle: () => void;
    children: ReactNode;
}) {
    const listId = useId();
    return (
        <li className="flex flex-col" data-shortcut-family={family.id}>
            <button
                type="button"
                className="hover:bg-text/10 rounded-4 text-body text-text-subtitle hover:text-text focus-visible:ring-accent touch:min-h-44 -mx-8 flex min-h-32 items-center gap-6 px-8 py-4 text-left duration-150 ease-out outline-none focus-visible:ring-2"
                aria-expanded={open}
                aria-controls={open ? listId : undefined}
                onClick={onToggle}
            >
                <CaretRightIcon
                    size={14}
                    aria-hidden
                    className={clsx(
                        "shrink-0 duration-150 ease-out",
                        open && "rotate-90",
                    )}
                />
                <T keyName={family.labelKey} params={{ count }} />
            </button>
            {open && (
                <ul
                    id={listId}
                    className="border-stroke ml-6 flex flex-col border-l pl-14"
                >
                    {children}
                </ul>
            )}
        </li>
    );
}
