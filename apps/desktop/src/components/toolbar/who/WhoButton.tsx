/**
 * Who: the toolbar's first button names who is selected, and opens one panel for picking them:
 * everyone, a section, a family, a saved group, a drill prefix, or whoever holds something at the
 * playhead. It replaces the Select tab and the field menu's Select submenus with one list and one
 * search. Shift adds to the selection. The selection's saved groups (tags) are made here too.
 */
import { useMemo, useState, type ReactNode } from "react";
import * as Popover from "@radix-ui/react-popover";
import { CaretDownIcon, UsersThreeIcon, XIcon } from "@phosphor-icons/react";
import { T, useTranslate } from "@tolgee/react";
import { equipmentCatalog, EQUIPMENT_NONE } from "@openmarch/core";
import { Input } from "@openmarch/ui";
import clsx from "clsx";
import { POPOVER_CLASS } from "@/components/ui/popupClasses";
import Shortcut from "@/components/ui/Shortcut";
import { TagButtons } from "@/components/inspector/marcher/TagEditor";
import { tagDisplayName } from "@/components/tags/tagDisplayName";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import { useWhoTags } from "@/cues/useWhoNamer";
import { whoName } from "@/cues/whoName";
import { itemKeyOf } from "@/cues/equipmentItems";
import { useCueCommands } from "@/cues/useCueCommands";
import { getTranslatedSectionName } from "@/global/classes/Sections";
import { activeFieldEditor } from "@/field/editor/activeFieldEditor";
import { useSelectBy } from "@/selection/useSelectBy";
import { EQUIPMENT_FAMILY_KEYS } from "@/shortcuts/definitions";
import { runAction } from "@/shortcuts/registry";
import { isShiftHeld } from "@/stores/TouchModifierStore";

interface WhoOption {
    readonly key: string;
    readonly label: string;
    readonly count?: number;
    readonly pick: (add: boolean) => void;
}
interface WhoGroup {
    readonly key: string;
    readonly title: string;
    readonly options: readonly WhoOption[];
}

const NOBODY: never[] = [];

export default function WhoButton() {
    const { t } = useTranslate();
    const [open, setOpen] = useState(false);
    const selected = useSelectedMarchers()?.selectedMarchers ?? NOBODY;
    const by = useSelectBy();
    const tags = useWhoTags();
    // Named as the cue lanes and the cue tabs name them (`whoName`): a saved group by its name
    const name = useMemo(
        () =>
            selected.length === 0
                ? null
                : whoName({
                      ids: selected.map((m) => m.id),
                      marchers: by.unlocked,
                      tags,
                      words: {
                          performers: (count) =>
                              t("toolbar.who.selectedCount", { count }),
                      },
                  }).name,
        [selected, by.unlocked, tags, t],
    );
    return (
        <Popover.Root open={open} onOpenChange={setOpen}>
            <div
                className={clsx(
                    "rounded-6 flex h-32 shrink-0 items-center border",
                    name
                        ? "border-accent bg-accent/10"
                        : "border-stroke bg-fg-1",
                )}
            >
                <Popover.Trigger
                    data-testid="who-button"
                    data-count={selected.length}
                    className="text-body hover:text-accent focus-visible:text-accent flex h-full items-center gap-6 px-10 outline-hidden"
                >
                    <UsersThreeIcon size={18} />
                    <span className="max-w-144 truncate @max-[900px]:max-w-80">
                        {name ?? t("toolbar.who.nobody")}
                    </span>
                    <CaretDownIcon size={12} />
                </Popover.Trigger>
                {name && (
                    <button
                        type="button"
                        data-testid="who-clear"
                        aria-label={t("toolbar.who.clear")}
                        title={t("toolbar.who.clear")}
                        onClick={() => activeFieldEditor()?.select([])}
                        className="hover:text-accent focus-visible:text-accent flex h-full items-center pr-8 outline-hidden"
                    >
                        <XIcon size={14} />
                    </button>
                )}
            </div>
            <Popover.Portal>
                <Popover.Content
                    align="start"
                    sideOffset={8}
                    collisionPadding={8}
                    data-testid="who-panel"
                    className={clsx(
                        POPOVER_CLASS,
                        "z-50 flex max-h-[var(--radix-popover-content-available-height)] w-400 flex-col gap-12 overflow-y-auto",
                    )}
                >
                    <WhoPanel onPicked={() => setOpen(false)} />
                </Popover.Content>
            </Popover.Portal>
        </Popover.Root>
    );
}

/** Who holds what at the playhead: each item someone holds, the show's flags, and nothing */
function useHoldingOptions(): readonly WhoOption[] {
    const { t } = useTranslate();
    const commands = useCueCommands();
    return useMemo(() => {
        const option = (value: string, label: string): WhoOption => ({
            key: value,
            label,
            count: commands.holders([value]).length,
            pick: (add) => commands.selectHolding([value], add),
        });
        const held = (family: (typeof EQUIPMENT_FAMILY_KEYS)[number]) =>
            equipmentCatalog(family)
                .map((item) => item.id)
                .filter((id) => commands.holders([id]).length > 0);
        return [
            // Everyone with any brass, where they hold more than one kind of it
            ...EQUIPMENT_FAMILY_KEYS.flatMap((family): WhoOption[] => {
                const values = held(family);
                if (values.length < 2) return [];
                return [
                    {
                        key: family,
                        label: t(`cues.family.${family}`),
                        count: commands.holders(values).length,
                        pick: (add) => commands.selectHolding(values, add),
                    },
                ];
            }),
            ...equipmentCatalog().map((item) =>
                option(item.id, t(`cues.plural.${itemKeyOf(item.id)}`)),
            ),
            ...(commands.show?.flags ?? []).map((flag) =>
                option(flag.value, flag.name),
            ),
            option(EQUIPMENT_NONE, t("cues.value.none")),
        ].filter((o) => o.count! > 0);
    }, [commands, t]);
}

function useWhoGroups(): readonly WhoGroup[] {
    const { t } = useTranslate();
    const by = useSelectBy();
    const holding = useHoldingOptions();
    const anyone = (useSelectedMarchers()?.selectedMarchers.length ?? 0) > 0;
    return useMemo(() => {
        const tagName = (tag: { id: number; name: string | null }) =>
            tagDisplayName({ tag_id: tag.id, name: tag.name }, t);
        return [
            {
                key: "quick",
                title: "",
                options: [
                    {
                        key: "all",
                        label: t("toolbar.who.everyone"),
                        pick: () => runAction("selectAllMarchers"),
                    },
                    ...(anyone
                        ? [
                              {
                                  key: "sameSection",
                                  label: t("toolbar.who.sameSection"),
                                  pick: (add: boolean) =>
                                      runAction("selectSameSection", { add }),
                              },
                              {
                                  key: "sameEquipment",
                                  label: t("toolbar.who.sameEquipment"),
                                  pick: (add: boolean) =>
                                      runAction("selectSameEquipment", { add }),
                              },
                          ]
                        : []),
                ],
            },
            {
                key: "sections",
                title: t("toolbar.who.sections"),
                options: by.sections.map((section) => ({
                    key: section.name,
                    label: getTranslatedSectionName(section.name, t),
                    pick: (add) =>
                        runAction("selectSection", {
                            section: section.name,
                            add,
                        }),
                })),
            },
            {
                key: "tags",
                title: t("toolbar.who.savedGroups"),
                options: by.tags.map((tag) => ({
                    key: String(tag.id),
                    label: tagName(tag),
                    pick: (add) => runAction("selectTag", { tag: tag.id, add }),
                })),
            },
            {
                key: "holding",
                title: t("toolbar.who.holding"),
                options: holding,
            },
            {
                key: "families",
                title: t("toolbar.who.families"),
                options: by.families.map((family) => ({
                    key: family.name,
                    label: t(family.tName),
                    pick: (add) =>
                        runAction("selectFamily", { family: family.name, add }),
                })),
            },
            {
                key: "prefixes",
                title: t("toolbar.who.prefixes"),
                options: by.drillPrefixes.map((prefix) => ({
                    key: prefix,
                    label: prefix,
                    pick: (add) => by.selectDrillPrefix(prefix, add),
                })),
            },
        ] satisfies WhoGroup[];
    }, [by, holding, anyone, t]);
}

function WhoPanel({ onPicked }: { onPicked: () => void }) {
    const { t } = useTranslate();
    const [query, setQuery] = useState("");
    const groups = useWhoGroups();
    const selected = useSelectedMarchers()?.selectedMarchers;
    const shown = useMemo(() => {
        const q = query.trim().toLowerCase();
        return groups
            .map((g) => ({
                ...g,
                options: g.options.filter((o) =>
                    o.label.toLowerCase().includes(q),
                ),
            }))
            .filter((g) => g.options.length > 0);
    }, [groups, query]);
    const pick = (option: WhoOption, add: boolean) => {
        option.pick(add);
        // Adding goes on picking; choosing one group is done
        if (!add) onPicked();
    };
    return (
        <>
            <div className="flex items-center gap-12">
                <Input
                    compact
                    autoFocus
                    data-testid="who-search"
                    aria-label={t("toolbar.who.search")}
                    placeholder={t("toolbar.who.search")}
                    className="min-w-0 flex-1"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={(e) => {
                        const first = shown[0]?.options[0];
                        if (e.key !== "Enter" || !first || !query.trim())
                            return;
                        e.preventDefault();
                        pick(first, isShiftHeld(e));
                    }}
                />
                <span className="text-sub text-text-subtitle flex items-center gap-4 whitespace-nowrap">
                    <T
                        keyName="toolbar.who.addHint"
                        params={{
                            keys: () => <Shortcut binding="Shift + click" />,
                        }}
                    />
                </span>
            </div>
            {shown.length === 0 && (
                <p className="text-body text-text-subtitle">
                    {t("toolbar.select.noResultsFound")}
                </p>
            )}
            {shown.map((group) => (
                <WhoRow key={group.key} title={group.title}>
                    {group.options.map((option) => (
                        <button
                            key={option.key}
                            type="button"
                            onClick={(e) => pick(option, isShiftHeld(e))}
                            className="border-stroke bg-fg-2 text-body hover:border-accent hover:text-accent focus-visible:border-accent flex h-26 items-center gap-6 rounded-full border px-10 outline-hidden duration-150 ease-out"
                        >
                            {option.label}
                            {option.count !== undefined && (
                                <span className="text-sub text-text-subtitle">
                                    {option.count}
                                </span>
                            )}
                        </button>
                    ))}
                </WhoRow>
            ))}
            {selected && selected.length > 0 && !query && (
                <WhoRow title={t("toolbar.who.saveTitle")}>
                    <div className="w-full">
                        <TagButtons
                            selectedMarcherIds={
                                new Set(selected.map((m) => m.id))
                            }
                        />
                    </div>
                </WhoRow>
            )}
        </>
    );
}

function WhoRow({ title, children }: { title: string; children: ReactNode }) {
    return (
        <section className="flex flex-col gap-6">
            {title && <h5 className="text-sub text-text-subtitle">{title}</h5>}
            <div className="flex flex-wrap gap-4">{children}</div>
        </section>
    );
}
