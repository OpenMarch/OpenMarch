import { useTolgee } from "@tolgee/react";
import tolgee from "@/global/singletons/Tolgee";
import { Dialog, DialogContent, DialogTitle } from "@openmarch/ui";
import { Fragment } from "react";
import { GearSixIcon } from "@phosphor-icons/react";
import Shortcut from "@/components/ui/Shortcut";
import { useShortcutsDialogStore } from "@/stores/ShortcutsDialogStore";
import { useShortcutOverridesStore } from "@/stores/ShortcutOverridesStore";
import { platformBinding } from "@/shortcuts/bindings";
import {
    ACTION_IDS,
    NUDGE_ACTION_IDS,
    SCOPE_NOTE_KEYS,
    getActionDefinition,
    type ActionId,
} from "@/shortcuts/definitions";
import { getListedBindings, type ShortcutOverrides } from "@/shortcuts/keymap";
import { getActionLabel, type Translate } from "@/shortcuts/labels";
import { isMacPlatform } from "@/shortcuts/platform";
import { isBasicMode, useIsBasicMode } from "@/stores/EditorModeStore";
import { useShowShortcutHints } from "@/stores/KeyboardSeenStore";
import {
    ChangeShortcutButton,
    ChangeShortcutMenu,
} from "@/shortcuts/ChangeShortcut";
import {
    openSettingsAt,
    openShortcutSettingsAt,
} from "@/settings/openSettingsAt";

/**
 * The order and names of the groups, by each action's category (`shortcuts/definitions.ts`). The
 * title is an i18n key with its English default, resolved when the list is built.
 */
const GROUPS: readonly (readonly [
    category: string,
    titleKey: string,
    title: string,
])[] = [
    ["playback", "shortcutsDialog.group.playback", "Playback"],
    ["navigation", "shortcutsDialog.group.navigation", "Pages"],
    ["timeline", "shortcutsDialog.group.timeline", "Timeline"],
    ["edit", "shortcutsDialog.group.edit", "Edit"],
    ["select", "shortcutsDialog.group.select", "Selection"],
    ["movement", "shortcutsDialog.group.movement", "Move marchers"],
    ["alignment", "shortcutsDialog.group.alignment", "Alignment"],
    ["shape", "shortcutsDialog.group.shape", "Shapes"],
    ["path", "shortcutsDialog.group.path", "Paths"],
    ["batchEdit", "shortcutsDialog.group.batchEdit", "Batch editing"],
    ["field", "shortcutsDialog.group.field", "Field"],
    ["cursor", "shortcutsDialog.group.cursor", "Tools"],
    ["ui", "shortcutsDialog.group.ui", "View"],
    ["file", "shortcutsDialog.group.file", "File"],
    ["view3d", "shortcutsDialog.group.view3d", "3D View"],
];

interface Row {
    readonly label: string;
    /**
     * Its shortcut as a binding ("Shift+Space", "Mod + Drag", "?"), or alternatives joined by
     * " / " ("ArrowUp / ArrowDown"); shown as `Shortcut`s for this platform
     */
    readonly keys: string;
    /** Where the keys work, for keys that work in one place ("in a cue lane") */
    readonly note?: string;
    /** The action whose shortcut it is: "Change shortcut…" opens it in Settings (#1496) */
    readonly action?: ActionId;
}

interface ExtraRow extends Row {
    /** i18n key for `label`, which is its English default */
    readonly labelKey: string;
    /** Left out in Basic mode, which has no such gesture */
    readonly expertOnly?: true;
    /**
     * Actions whose keys the row shows instead of `keys`: each one's keys as the user bound them,
     * joined by " / " (#1422, #1493). `keys` is then their default, for reading the list.
     */
    readonly keysFrom?: readonly ActionId[];
}

/**
 * Keys outside the shortcut actions: the timeline's own keys and gestures (UI-12, UI-14), and
 * the nudge, whose many actions (one per direction and step) show as one row
 */
const EXTRA_ROWS: Readonly<Record<string, readonly ExtraRow[]>> = {
    timeline: [
        {
            label: "Leave an isolated move",
            labelKey: "shortcutsDialog.timeline.leaveIsolatedMove",
            keys: "Escape",
            // Basic leaves any isolation at once (useBasicModeGuards)
            expertOnly: true,
        },
        {
            label: "Draw a range (drag)",
            labelKey: "shortcutsDialog.timeline.drawRange",
            keys: "Mod + Drag",
            // Basic draws no ranges: every drag scrubs (TimelineVariants)
            expertOnly: true,
        },
        {
            label: "Zoom the timeline",
            labelKey: "shortcutsDialog.timeline.zoom",
            keys: "Mod + Scroll",
        },
        {
            label: "Drag without snapping",
            labelKey: "shortcutsDialog.timeline.dragWithoutSnapping",
            keys: "Alt + Drag",
        },
    ],
    movement: [
        {
            label: "Nudge the selected marchers",
            labelKey: "shortcutsDialog.movement.nudge",
            keys: "ArrowUp / ArrowDown / ArrowLeft / ArrowRight",
            keysFrom: [
                "moveSelectedMarchersUp",
                "moveSelectedMarchersDown",
                "moveSelectedMarchersLeft",
                "moveSelectedMarchersRight",
            ],
        },
        {
            label: "Fine control while dragging marchers",
            labelKey: "shortcutsDialog.movement.fineControl",
            keys: "Shift + Drag",
        },
        {
            label: "Move on one axis while dragging",
            labelKey: "shortcutsDialog.movement.constrain",
            keys: "Mod + Drag",
        },
    ],
    // While drawing, stretching, moving or dragging a spacing of a shape (modifier roles, version
    // A); "Mod" is Cmd on a Mac, Ctrl elsewhere. Snapping off is the Snap toggle (Shift+M).
    shape: [
        {
            label: "Fine control, still catching yard lines and hashes",
            labelKey: "shortcutsDialog.shape.fineControl",
            keys: "Shift + Drag",
        },
        {
            label: "Constrain (equal spacings, one axis, flips proportional scaling)",
            labelKey: "shortcutsDialog.shape.constrain",
            keys: "Mod + Drag",
        },
        {
            label: "Draw or resize a box from center",
            labelKey: "shortcutsDialog.shape.fromCenter",
            keys: "Alt + Drag",
        },
    ],
};

/** Shown elsewhere: the nudge (one `EXTRA_ROWS` row for every direction and step) */
const LISTED_ELSEWHERE: ReadonlySet<ActionId> = new Set(NUDGE_ACTION_IDS);

/**
 * An action's binding for its row. "?" is Shift plus a key that varies by layout, so it is
 * written alone.
 */
const shortcutKeys = (binding: string, isMac: boolean) =>
    platformBinding(binding, isMac) === platformBinding("Shift+Slash", isMac)
        ? "?"
        : binding;

/**
 * Every key of `ids` as rebound, with "/" between (#1493: not just each one's first), or null
 * when none has a key
 */
function actionKeys(
    ids: readonly ActionId[],
    overrides: ShortcutOverrides,
    isMac: boolean,
): string | null {
    const keys = ids.flatMap((id) =>
        getListedBindings(id, overrides, isMac).map((binding) =>
            shortcutKeys(binding, isMac),
        ),
    );
    return keys.length > 0 ? keys.join(" / ") : null;
}

/**
 * An extra row's keys: its fixed `keys`, or its actions' keys as rebound. Null when none of its
 * actions has a key left, so the row is left out as an unbound action is.
 */
function extraRowKeys(
    row: ExtraRow,
    overrides: ShortcutOverrides,
    isMac: boolean,
): string | null {
    return row.keysFrom ? actionKeys(row.keysFrom, overrides, isMac) : row.keys;
}

/**
 * Every shortcut, grouped (the actions in `shortcuts/definitions.ts`, as rebound, plus
 * `EXTRA_ROWS`), without the Expert-only ones in Basic mode
 */
export function shortcutGroups(
    translate: Translate,
    overrides: ShortcutOverrides = {},
    isMac: boolean = isMacPlatform(),
    basic: boolean = isBasicMode(),
): readonly { readonly title: string; readonly rows: readonly Row[] }[] {
    const byCategory = new Map<string, Row[]>();
    for (const id of ACTION_IDS) {
        const action = getActionDefinition(id);
        if (LISTED_ELSEWHERE.has(id)) continue;
        if (basic && action.expertOnly) continue;
        const keys = actionKeys([id], overrides, isMac);
        if (keys === null) continue;
        const rows = byCategory.get(action.category) ?? [];
        const noteKey = SCOPE_NOTE_KEYS[action.scope];
        rows.push({
            label: getActionLabel(id, translate),
            keys,
            ...(noteKey ? { note: translate(noteKey) } : {}),
            action: id,
        });
        byCategory.set(action.category, rows);
    }
    const groups: { title: string; rows: Row[] }[] = [];
    for (const [category, titleKey, englishTitle] of GROUPS) {
        const rows = [
            ...(byCategory.get(category) ?? []),
            ...(EXTRA_ROWS[category] ?? [])
                .filter((row) => !(basic && row.expertOnly))
                .flatMap((row) => {
                    const keys = extraRowKeys(row, overrides, isMac);
                    return keys === null
                        ? []
                        : [
                              {
                                  label: tolgee.t(row.labelKey, row.label),
                                  keys,
                              },
                          ];
                }),
        ];
        byCategory.delete(category);
        if (rows.length === 0) continue;
        const title = tolgee.t(titleKey, englishTitle);
        const same = groups.find((g) => g.title === title);
        if (same) same.rows.push(...rows);
        else groups.push({ title, rows });
    }
    // A category added later still shows, at the end
    const otherTitle = tolgee.t("shortcutsDialog.group.other", "Other");
    for (const rows of byCategory.values()) {
        const other = groups.find((g) => g.title === otherTitle);
        if (other) other.rows.push(...rows);
        else groups.push({ title: otherTitle, rows });
    }
    return groups;
}

/** A row's shortcut, or its alternatives with "/" between */
function RowKeys({ keys }: { keys: string }) {
    return (
        <span className="flex flex-wrap items-center justify-end gap-4">
            {keys.split(" / ").map((binding, i) => (
                <Fragment key={binding}>
                    {i > 0 && (
                        <span aria-hidden="true" className="text-text-subtitle">
                            /
                        </span>
                    )}
                    <Shortcut binding={binding} size="md" />
                </Fragment>
            ))}
        </span>
    );
}

/**
 * The keyboard shortcuts list (UI-17 follow-up), as GitHub's and Figma's `?`: every shortcut by
 * group, read from the action definitions and the user's changed shortcuts so it stays right,
 * plus the timeline's own keys. Settings has the full list, where shortcuts can be changed: its
 * link at the top, or "Change shortcut…" on an action's row (a gear on hover, or right-click).
 */
export default function ShortcutsDialog() {
    const open = useShortcutsDialogStore((s) => s.open);
    const setOpen = useShortcutsDialogStore((s) => s.setOpen);
    const overrides = useShortcutOverridesStore((s) => s.overrides);
    const { t } = useTolgee(["language"]);
    const basic = useIsBasicMode();
    // Shortcuts mean nothing until a keyboard is used: no gear or menu on a tablet without one
    const showHints = useShowShortcutHints();
    if (!open) return null;
    // The list closes and Settings opens in the same step: Settings is its own window, or the
    // web editor's sheet, which takes the focus from the closing list
    const changeShortcut = (action: ActionId) => {
        setOpen(false);
        openShortcutSettingsAt(action);
    };
    const groups = shortcutGroups(
        (key, params) => t(key, params as never),
        overrides,
        isMacPlatform(),
        basic,
    );
    return (
        <Dialog open onOpenChange={setOpen}>
            <DialogContent
                className="max-h-[80vh] w-[min(56rem,90vw)] overflow-y-auto outline-hidden"
                aria-describedby={undefined}
                // The list itself takes the focus, not the Settings link above it: a ring there
                // reads as a selection, and Tab still reaches the link and the gears
                onOpenAutoFocus={(event) => {
                    event.preventDefault();
                    (event.currentTarget as HTMLElement | null)?.focus();
                }}
            >
                <DialogTitle>{t("shortcutsDialog.title")}</DialogTitle>
                <p className="text-sub text-text-subtitle -mt-8 mb-8 flex flex-wrap items-center gap-x-4">
                    <GearSixIcon size={16} aria-hidden />
                    {t("shortcutsDialog.settingsHint")}
                    <button
                        type="button"
                        data-testid="shortcuts-dialog-settings-link"
                        onClick={() => {
                            setOpen(false);
                            openSettingsAt("shortcuts");
                        }}
                        className="text-accent focus-visible:ring-accent rounded-4 outline-hidden hover:underline focus-visible:ring-2"
                    >
                        {t("shortcutsDialog.settingsLink")}
                    </button>
                </p>
                <div
                    data-testid="shortcuts-dialog"
                    className="columns-1 gap-24 md:columns-2"
                >
                    {groups.map((group) => (
                        <section
                            key={group.title}
                            className="mb-16 break-inside-avoid"
                        >
                            <h3 className="text-text-subtitle text-body mb-6 font-medium tracking-wide uppercase">
                                {group.title}
                            </h3>
                            <dl className="flex flex-col gap-4">
                                {group.rows.map((row) => {
                                    const action = showHints
                                        ? row.action
                                        : undefined;
                                    const line = (
                                        <div
                                            key={`${row.label}|${row.keys}`}
                                            data-testid="shortcuts-dialog-row"
                                            className="text-body group/row rounded-4 hover:bg-text/5 -mx-6 flex items-center justify-between gap-12 px-6"
                                        >
                                            <dt className="text-text">
                                                {row.label}
                                                {row.note && (
                                                    <span className="text-text-subtitle text-sub ml-6">
                                                        {row.note}
                                                    </span>
                                                )}
                                            </dt>
                                            <dd className="flex shrink-0 items-center gap-4">
                                                <RowKeys keys={row.keys} />
                                                {/* Gestures have no action: the room
                                                    stays, so the keys line up */}
                                                {action ? (
                                                    <ChangeShortcutButton
                                                        className="opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100"
                                                        actionLabel={row.label}
                                                        onChange={() =>
                                                            changeShortcut(
                                                                action,
                                                            )
                                                        }
                                                    />
                                                ) : (
                                                    <span
                                                        aria-hidden
                                                        className="size-24 shrink-0"
                                                    />
                                                )}
                                            </dd>
                                        </div>
                                    );
                                    return action ? (
                                        <ChangeShortcutMenu
                                            key={`${row.label}|${row.keys}`}
                                            onChange={() =>
                                                changeShortcut(action)
                                            }
                                        >
                                            {line}
                                        </ChangeShortcutMenu>
                                    ) : (
                                        line
                                    );
                                })}
                            </dl>
                        </section>
                    ))}
                </div>
            </DialogContent>
        </Dialog>
    );
}
