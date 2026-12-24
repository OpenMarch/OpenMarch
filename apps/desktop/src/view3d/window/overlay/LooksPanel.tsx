/**
 * Looks for single performers, over the settings panel's Performers tab: hair,
 * skin tone, body and height, each automatic until picked by hand
 * (`core/marchers/person.ts`). Pick performers here, by clicking them in the
 * scene, or by selecting them in the editor (`looksStore.ts`). Every change is
 * one undo step in the editor.
 */
import { useMemo } from "react";
import { useTranslate } from "@tolgee/react";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeftIcon } from "@phosphor-icons/react";
import {
    Button,
    Select,
    SelectContent,
    SelectItem,
    SelectTriggerCompact,
} from "@openmarch/ui";
import clsx from "clsx";
import { allMarchersQueryOptions } from "@/hooks/queries/useMarchers";
import { peopleQueryOptions } from "@/hooks/queries/usePeople";
import { groupLooksQueryOptions } from "@/hooks/queries/useGroupLooks";
import { sectionDisplayName } from "@/components/marcher/sectionDisplayName";
import {
    HAIR_COLORS,
    HAIR_STYLES,
    hairChoiceOf,
    hairColorFor,
    hairGroupOf,
    type HairColorName,
    type HairStyle,
} from "@/view3d/core/marchers/hair";
import {
    SKIN_TONES,
    defaultPerformerBody,
    type PerformerBody,
} from "@/view3d/core/marchers/looks";
import {
    PERSON_BUILDS,
    PERSON_FRAMES,
    PERSON_HEIGHTS,
    PERSON_TONES,
    RESET_PERSON,
    isPicked,
    type PersonPatch,
    type PersonPicks,
    type PickKey,
} from "@/view3d/core/marchers/person";
import { useView3dSceneStore } from "../sceneStore";
import { useLooksStore } from "../looksStore";
import { useHairGroups } from "./HairControls";
import { usePortrait } from "./portraits";
import { Segmented } from "./Panel";

/** One performer as the panel shows them. */
interface Row {
    id: number;
    label: string;
    section: string;
    picks: PersonPicks;
    body: PerformerBody;
    /** Every part's value now, picked or automatic. */
    now: Required<Omit<PersonPicks, "seed">>;
    /** False when a hat covers it. */
    showsHair: boolean;
}

function useRows(): Row[] {
    const { data: marchers } = useQuery(allMarchersQueryOptions());
    const { data: people } = useQuery(peopleQueryOptions());
    const { data: groupLooks } = useQuery(groupLooksQueryOptions());
    const groups = useHairGroups().join();
    const choices = groupLooks?.hair;
    return useMemo(
        () =>
            (marchers ?? []).map((m) => {
                const picks = people?.[m.id] ?? {};
                const group = hairGroupOf(m.section);
                const body = defaultPerformerBody(m.id, {
                    varyHeight: true,
                    hair: hairChoiceOf(choices?.[group]),
                    picks,
                });
                const [frame, build] = body.bodyType.split("-") as [
                    Row["now"]["frame"],
                    Row["now"]["build"],
                ];
                const skinTone = SKIN_TONES.indexOf(
                    body.skinTone as (typeof SKIN_TONES)[number],
                ) as Row["now"]["skinTone"];
                return {
                    id: m.id,
                    label: m.drill_number,
                    section: m.section,
                    picks,
                    body,
                    now: {
                        hairStyle: body.hair!.style,
                        hairColor:
                            picks.hairColor ??
                            hairColorFor(picks.seed ?? m.id, skinTone),
                        skinTone,
                        frame,
                        build,
                        height: Math.round(
                            body.heightClass * 100,
                        ) as Row["now"]["height"],
                    },
                    showsHair: groups.split(",").includes(group),
                };
            }),
        [marchers, people, choices, groups],
    );
}

/** A new roll for the automatic parts. */
const newSeed = () => crypto.getRandomValues(new Uint32Array(1))[0];

const css = (color: number) => `#${color.toString(16).padStart(6, "0")}`;

export function LooksPanel({ onBack }: { onBack: () => void }) {
    const { t } = useTranslate();
    const rows = useRows();
    const pickedIds = useLooksStore((s) => s.picked);
    const picked = rows.filter((row) => pickedIds.includes(row.id));
    return (
        <div className="flex flex-col gap-16" data-testid="view3d-looks">
            <div className="flex items-center gap-6">
                <button
                    type="button"
                    onClick={onBack}
                    aria-label={t("view3d.people.back")}
                    className="rounded-4 hover:bg-text/10 focus-visible:ring-accent flex size-28 items-center justify-center outline-hidden focus-visible:ring-2"
                    data-testid="view3d-looks-back"
                >
                    <ArrowLeftIcon size={16} />
                </button>
                <h3 className="text-body font-medium">
                    {t("view3d.people.title")}
                </h3>
            </div>
            <People rows={rows} pickedIds={pickedIds} />
            {picked.length === 0 ? (
                <p className="text-sub text-text/60">
                    {t("view3d.people.none")}
                </p>
            ) : (
                <Looks picked={picked} />
            )}
        </div>
    );
}

/** Everyone in the show by section, to pick from. */
function People({
    rows,
    pickedIds,
}: {
    rows: Row[];
    pickedIds: readonly number[];
}) {
    const { t } = useTranslate();
    const pick = useLooksStore((s) => s.pick);
    const sections = useMemo(() => {
        const bySection = new Map<string, Row[]>();
        for (const row of rows)
            bySection.set(row.section, [
                ...(bySection.get(row.section) ?? []),
                row,
            ]);
        return [...bySection];
    }, [rows]);
    return (
        <div
            className="border-stroke rounded-6 flex max-h-[15rem] shrink-0 flex-col gap-8 overflow-y-auto border p-8"
            data-testid="view3d-looks-people"
        >
            {sections.map(([section, people]) => (
                <div key={section} className="flex flex-col gap-4">
                    <button
                        type="button"
                        onClick={(e) =>
                            pick(
                                people.map((row) => row.id),
                                e.shiftKey || e.metaKey || e.ctrlKey,
                            )
                        }
                        title={t("view3d.people.pickSection")}
                        className="text-sub text-text/60 hover:text-text focus-visible:ring-accent rounded-4 self-start outline-hidden focus-visible:ring-2"
                    >
                        {sectionDisplayName(section, t)}
                    </button>
                    <div className="grid grid-cols-5 gap-4">
                        {people.map((row) => (
                            <Tile
                                key={row.id}
                                style={
                                    row.showsHair ? row.now.hairStyle : "crop"
                                }
                                hair={row.body.hair!.color}
                                skin={row.body.skinTone}
                                label={row.label}
                                on={pickedIds.includes(row.id)}
                                marked={isPicked(row.picks)}
                                onClick={(e) =>
                                    pick(
                                        [row.id],
                                        e.shiftKey || e.metaKey || e.ctrlKey,
                                    )
                                }
                            />
                        ))}
                    </div>
                </div>
            ))}
        </div>
    );
}

function Tile({
    style,
    hair,
    skin,
    label,
    on,
    marked = false,
    onClick,
}: {
    style: HairStyle;
    hair: number;
    skin: number;
    label: string;
    on: boolean;
    /** Something was picked for them by hand: a dot. */
    marked?: boolean;
    onClick: (event: React.MouseEvent) => void;
}) {
    const { t } = useTranslate();
    const src = usePortrait(style, hair, skin);
    return (
        <button
            type="button"
            aria-pressed={on}
            aria-label={
                marked ? t("view3d.people.edited", { name: label }) : label
            }
            title={label}
            onClick={onClick}
            className={clsx(
                "rounded-4 bg-text/5 hover:bg-text/10 focus-visible:ring-accent relative flex min-w-0 flex-col items-center overflow-hidden border pb-2 outline-hidden focus-visible:ring-2",
                on ? "border-accent bg-accent/15" : "border-transparent",
            )}
        >
            {src ? (
                <img src={src} alt="" className="aspect-square w-full" />
            ) : (
                <span className="aspect-square w-full" />
            )}
            <span className="text-sub w-full truncate px-2">{label}</span>
            {marked && (
                <span
                    aria-hidden
                    className="bg-accent absolute top-4 right-4 size-6 rounded-full"
                />
            )}
        </button>
    );
}

/** The value everyone picked shares, or null when they differ. */
function shared<K extends PickKey>(rows: Row[], key: K): Row["now"][K] | null {
    const first = rows[0].now[key];
    return rows.every((row) => row.now[key] === first) ? first : null;
}

/** The controls for the performers picked. */
function Looks({ picked }: { picked: Row[] }) {
    const { t } = useTranslate();
    const low = useView3dSceneStore((s) => s.quality) === "low";
    const send = (patchOf: (row: Row) => PersonPatch) =>
        window.view3d.requestPeopleChange(
            picked.map((row) => ({ marcherId: row.id, patch: patchOf(row) })),
        );
    const set = (patch: PersonPatch) => send(() => patch);
    const isAutomatic = (key: PickKey) =>
        picked.some((row) => row.picks[key] === undefined);
    /** Picks the value a part has now, so Shuffle leaves it alone. */
    const keep = <K extends PickKey>(key: K) => {
        const value = shared(picked, key);
        if (value !== null && isAutomatic(key)) set({ [key]: value });
    };
    const hairy = picked.some((row) => row.showsHair);
    const part = (key: PickKey, label: string, control: React.ReactNode) => (
        <div
            className="flex flex-col gap-6"
            data-testid={`view3d-looks-${key}`}
        >
            <div className="flex min-h-20 items-center justify-between gap-12">
                <span className="text-body">{label}</span>
                {picked.some((row) => row.picks[key] !== undefined) ? (
                    <button
                        type="button"
                        onClick={() => set({ [key]: null })}
                        aria-label={t("view3d.people.useAutomaticFor", {
                            part: label,
                        })}
                        className="text-sub text-accent focus-visible:ring-accent rounded-4 outline-hidden hover:underline focus-visible:ring-2"
                    >
                        {t("view3d.people.useAutomatic")}
                    </button>
                ) : (
                    <span className="text-sub text-text/60">
                        {t("view3d.people.automatic")}
                    </span>
                )}
            </div>
            {control}
        </div>
    );
    const style = shared(picked, "hairStyle");
    const styleLabel = t("view3d.people.hairStyle");
    const colorLabel = t("view3d.people.hairColor");
    const toneLabel = t("view3d.people.skinTone");
    const bodyLabel = t("view3d.people.body");
    const buildLabel = t("view3d.people.build");
    const heightLabel = t("view3d.people.height");
    return (
        <>
            <div>
                <p className="text-body font-medium" role="status">
                    {picked.length === 1
                        ? picked[0].label
                        : t("view3d.people.count", { count: picked.length })}
                </p>
                <p className="text-sub text-text/60">
                    {t("view3d.people.wholeShow")}
                </p>
            </div>
            {hairy ? (
                <>
                    {part(
                        "hairStyle",
                        styleLabel,
                        <div role="group" aria-label={styleLabel}>
                            <Select
                                // Radix ignores the value it already has: while
                                // it is automatic, give none, so it can be picked
                                value={
                                    isAutomatic("hairStyle")
                                        ? ""
                                        : (style ?? "")
                                }
                                onValueChange={(next) =>
                                    set({ hairStyle: next as HairStyle })
                                }
                            >
                                <SelectTriggerCompact
                                    label={
                                        style === null
                                            ? t("view3d.people.mixed")
                                            : t(`view3d.hair.style.${style}`)
                                    }
                                    className="w-full justify-start"
                                />
                                <SelectContent>
                                    {HAIR_STYLES.map((option) => (
                                        <SelectItem key={option} value={option}>
                                            {t(`view3d.hair.style.${option}`)}
                                        </SelectItem>
                                    ))}
                                </SelectContent>
                            </Select>
                        </div>,
                    )}
                    {part(
                        "hairColor",
                        colorLabel,
                        <Swatches
                            label={colorLabel}
                            value={shared(picked, "hairColor")}
                            options={(
                                Object.keys(HAIR_COLORS) as HairColorName[]
                            ).map((name) => ({
                                value: name,
                                color: HAIR_COLORS[name],
                                label: t(`view3d.people.color.${name}`),
                            }))}
                            onPick={(hairColor) => set({ hairColor })}
                        />,
                    )}
                </>
            ) : (
                <p className="text-sub text-text/60">
                    {t("view3d.people.hatOn")}
                </p>
            )}
            {part(
                "skinTone",
                toneLabel,
                <Swatches
                    label={toneLabel}
                    value={shared(picked, "skinTone")}
                    options={PERSON_TONES.map((tone) => ({
                        value: tone,
                        color: SKIN_TONES[tone],
                        label: t("view3d.people.tone", {
                            n: tone + 1,
                            total: PERSON_TONES.length,
                        }),
                    }))}
                    onPick={(skinTone) => set({ skinTone })}
                />,
            )}
            {part(
                "frame",
                bodyLabel,
                <Segmented
                    label={bodyLabel}
                    value={shared(picked, "frame")}
                    options={PERSON_FRAMES.map((value) => ({
                        value,
                        label: t(`view3d.people.frame.${value}`),
                    }))}
                    onChange={(frame) => set({ frame })}
                    onSame={() => keep("frame")}
                />,
            )}
            {part(
                "build",
                buildLabel,
                <Segmented
                    label={buildLabel}
                    value={shared(picked, "build")}
                    options={PERSON_BUILDS.map((value) => ({
                        value,
                        label: t(`view3d.people.builds.${value}`),
                    }))}
                    onChange={(build) => set({ build })}
                    onSame={() => keep("build")}
                />,
            )}
            {part(
                "height",
                heightLabel,
                <Segmented
                    label={heightLabel}
                    value={
                        shared(picked, "height")?.toString() as
                            | `${Row["now"]["height"]}`
                            | null
                    }
                    options={PERSON_HEIGHTS.map((value) => ({
                        value: `${value}` as const,
                        label: t(`view3d.people.heights.${value}`),
                    }))}
                    onChange={(value) =>
                        set({ height: Number(value) as Row["now"]["height"] })
                    }
                    onSame={() => keep("height")}
                    className="flex-wrap"
                />,
            )}
            {low && (
                <p className="text-sub text-text/60">
                    {t("view3d.people.lowQuality")}
                </p>
            )}
            <div className="flex flex-col gap-6">
                <div className="flex gap-6">
                    <Button
                        variant="secondary"
                        size="compact"
                        onClick={() => send(() => ({ seed: newSeed() }))}
                        data-testid="view3d-looks-shuffle"
                    >
                        {t("view3d.people.shuffle")}
                    </Button>
                    <Button
                        variant="secondary"
                        size="compact"
                        disabled={picked.every(
                            (row) => Object.keys(row.picks).length === 0,
                        )}
                        onClick={() => set(RESET_PERSON)}
                        data-testid="view3d-looks-reset"
                    >
                        {t("view3d.people.reset")}
                    </Button>
                </div>
                <p className="text-sub text-text/60">
                    {t("view3d.people.shuffleNote")}
                </p>
            </div>
        </>
    );
}

function Swatches<T extends string | number>({
    label,
    value,
    options,
    onPick,
}: {
    label: string;
    value: T | null;
    options: { value: T; color: number; label: string }[];
    onPick: (value: T) => void;
}) {
    return (
        <div role="group" aria-label={label} className="flex flex-wrap gap-8">
            {options.map((option) => (
                <button
                    key={option.value}
                    type="button"
                    aria-label={option.label}
                    title={option.label}
                    aria-pressed={option.value === value}
                    onClick={() => onPick(option.value)}
                    style={{ background: css(option.color) }}
                    className={clsx(
                        "border-text/25 ring-offset-bg-1 focus-visible:ring-text size-24 rounded-full border outline-hidden focus-visible:ring-2 focus-visible:ring-offset-2",
                        option.value === value &&
                            "ring-accent ring-2 ring-offset-2",
                    )}
                />
            ))}
        </div>
    );
}
