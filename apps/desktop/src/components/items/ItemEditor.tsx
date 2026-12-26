import { useId, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { LockSimpleIcon } from "@phosphor-icons/react";
import { T, useTranslate } from "@tolgee/react";
import { rgbaToHex } from "@uiw/react-color";
import {
    Input,
    Select,
    SelectContent,
    SelectItem,
    SelectTriggerCompact,
    Switch,
    UnitInput,
} from "@openmarch/ui";
import ColorPickerMini from "@/components/ui/ColorPickerMini";
import {
    displayedBeat,
    useTimelineSelectionStore,
} from "@/stores/TimelineSelectionStore";
import { useTimingObjects } from "@/hooks";
import {
    allItemsQueryOptions,
    itemGeometryQueryOptions,
    setItemGeometryMutationOptions,
    updateItemsMutationOptions,
} from "@/hooks/queries/useItems";
import type { LeadingEdge, SurfaceType } from "@/db-functions/items";
import { schema } from "@/global/database/db";
import {
    beatIndexesById,
    itemOutlineChanges,
    outlineWriteBeat,
} from "@/items/itemOutlineTimeline";
import { parsePropColor, propColorToString } from "@/items/propColor";
import EquipmentModelControl from "@/components/frontEnsemble/EquipmentModelControl";
import PropModelRow from "./propReplace/PropModelRow";
import { showAssetsQueryOptions } from "@/hooks/queries/useShowAssets";
import { showAssetRefValue } from "@/showAssets/ref";
import {
    hasModelHeight,
    libraryModels,
    proportionalSize,
    type ModelSide,
} from "@/showAssets/libraryModels";
import { useShowLengths, type ShowLengths } from "@/hooks/useMeasurementSystem";
import { drillNumber, type ItemWithMarcher } from "./ItemRows";
import { nearestEquivalentDegrees } from "@openmarch/core";
import { itemGeometryWithTurn } from "@/items/propTurns";
import { usePropTurns } from "@/items/usePropTurns";
import { usePropTurnWrite } from "@/items/usePropTurnWrite";

/**
 * The color of `items` (one prop, or the props selected on the field), on the field and in the 3D
 * View. Setting or clearing it is one undo step for all of them. The button shows the color's hex,
 * "None", or "Mixed" when the props differ.
 */
export function PropColorControl({
    items,
}: {
    items: readonly ItemWithMarcher[];
}) {
    const { t } = useTranslate();
    const queryClient = useQueryClient();
    const updateItems = useMutation(updateItemsMutationOptions(queryClient));
    const stored = items.map((item) =>
        propColorToString(parsePropColor(item.color)),
    );
    const mixed = stored.some((c) => c !== stored[0]);
    const shared = mixed ? null : stored[0];
    const initialColor = useMemo(() => parsePropColor(shared), [shared]);
    return (
        <ColorPickerMini
            label={
                initialColor
                    ? rgbaToHex(initialColor).toUpperCase()
                    : mixed
                      ? t("props.colorMixed")
                      : t("props.colorNone")
            }
            initialColor={initialColor}
            onBlur={(color) => {
                const next = propColorToString(color);
                const changed = items.filter((_, i) => stored[i] !== next);
                if (changed.length === 0) return;
                updateItems.mutate(
                    changed.map((item) => ({ itemId: item.id, color: next })),
                );
            }}
            className="px-0"
        />
    );
}

/** A number field that commits on blur or Enter, and shows the stored value again otherwise */
function CommitNumber({
    value,
    unit,
    min,
    step,
    label,
    onCommit,
}: {
    value: number;
    unit: string;
    min: number;
    step: number;
    label: string;
    onCommit: (value: number) => void;
}) {
    const [draft, setDraft] = useState<string | null>(null);
    const commit = () => {
        if (draft === null) return;
        // An emptied box isn't 0
        const parsed = draft.trim() === "" ? NaN : Number(draft);
        setDraft(null);
        if (Number.isFinite(parsed) && parsed >= min && parsed !== value)
            onCommit(parsed);
    };
    return (
        <label className="text-body flex flex-col gap-4">
            <span className="text-text/70">{label}</span>
            <UnitInput
                compact
                unit={unit}
                step={step}
                min={min}
                aria-label={label}
                value={draft ?? String(Number(value.toFixed(3)))}
                onChange={(e) => setDraft(e.target.value)}
                onBlur={commit}
                onKeyDown={(e) => {
                    if (e.key === "Enter") commit();
                }}
            />
        </label>
    );
}

/**
 * A length field: the stored meters in the show's units (`6' 11 7/8"`, or `2.13 m`). It takes
 * any length typed (`4'6"`, `4.5 ft`, `54 in`, `1.4 m`; a bare number is in the unit the box
 * shows) and commits on blur or Enter. Text it can't use shows the stored value again and says
 * why under the box.
 */
function CommitLength({
    meters,
    minMeters,
    label,
    lengths,
    onCommit,
}: {
    meters: number;
    minMeters: number;
    label: string;
    lengths: ShowLengths;
    onCommit: (meters: number) => void;
}) {
    const { t } = useTranslate();
    const [draft, setDraft] = useState<string | null>(null);
    const [refused, setRefused] = useState<string | null>(null);
    const errorId = useId();
    const shown = lengths.format(meters);
    const commit = () => {
        if (draft === null) return;
        setDraft(null);
        if (draft.trim() === shown) return;
        const parsed = lengths.parse(draft, meters);
        if (parsed === null)
            setRefused(t("props.lengthUnreadable", { text: draft.trim() }));
        else if (parsed < minMeters)
            setRefused(
                t("props.lengthTooSmall", { min: lengths.format(minMeters) }),
            );
        else if (parsed !== meters) onCommit(parsed);
    };
    return (
        <label className="text-body flex flex-col gap-4">
            <span className="text-text/70">{label}</span>
            <Input
                compact
                aria-label={label}
                aria-invalid={refused !== null}
                aria-describedby={refused ? errorId : undefined}
                value={draft ?? shown}
                onChange={(e) => {
                    setDraft(e.target.value);
                    setRefused(null);
                }}
                onBlur={commit}
                onKeyDown={(e) => {
                    if (e.key === "Enter") commit();
                }}
            />
            {refused && (
                <span
                    id={errorId}
                    role="alert"
                    className="text-sub text-red"
                    data-testid="item-length-refused"
                >
                    {refused}
                </span>
            )}
        </label>
    );
}

/** An angle as 0° to 359°: a prop's turn after spins, as the Props panel shows it */
const withinATurn = (degrees: number) => ((degrees % 360) + 360) % 360 || 0;

/**
 * An item's edit view, shared by the Props and Front ensemble panels: its name, its model (a
 * prop's with Change model… when `onChangeModel` is given; equipment's variant), its lock, its
 * color and surface (for a prop), and its Outline at the playhead.
 */
export function ItemEditor({
    itemId,
    onChangeModel,
}: {
    itemId: number;
    /** Opens Change model for this prop */
    onChangeModel?: () => void;
}) {
    const { t } = useTranslate();
    const queryClient = useQueryClient();
    const { data: items } = useQuery(allItemsQueryOptions());
    const { data: rows } = useQuery(itemGeometryQueryOptions());
    const { beats } = useTimingObjects()!;
    const beat = useTimelineSelectionStore(displayedBeat);
    const updateItems = useMutation(updateItemsMutationOptions(queryClient));
    const setGeometry = useMutation(
        setItemGeometryMutationOptions(queryClient),
    );
    const [name, setName] = useState<string | null>(null);
    const { data: assets } = useQuery(showAssetsQueryOptions());
    // Sizes are stored in meters and shown in the show's units (props-spec §3)
    const lengths = useShowLengths();
    const library = useMemo(() => libraryModels(assets), [assets]);
    // A prop's turn is its Facing (ADR 0015, 2026-12-05 amendment)
    const turns = usePropTurns(items);
    const turnProp = usePropTurnWrite();

    const item = items?.find((i) => i.id === itemId);
    // An imported model's prop keeps its proportions: its sides change together (#1078)
    const model = item?.model ? library.get(item.model) : undefined;
    const standsUp = model ? hasModelHeight(model.sidecar.sizeM) : false;
    // Names an imported model the show no longer has (removed, then an undo brought it back)
    const modelMissing =
        !!assets &&
        !!item?.model?.startsWith("library:") &&
        !assets.some((asset) => showAssetRefValue(asset) === item.model);
    const changes = useMemo(
        () =>
            item && rows
                ? (itemOutlineChanges({
                      items: [item],
                      geometry: rows,
                      beatIndexes: beatIndexesById(beats),
                  }).get(item.marcher_id) ?? [])
                : [],
        [item, rows, beats],
    );
    if (!item) return null;

    const shown = itemGeometryWithTurn(
        changes,
        beat,
        turns.get(item.marcher_id),
    );
    const writeBeat = outlineWriteBeat(beats, beat);
    const existing = rows?.find(
        (r) => r.item_id === item.id && r.beat_id === writeBeat?.id,
    );

    const writeOutline = (patch: {
        width?: number;
        depth?: number;
        height?: number;
        rotation?: number;
        transitionLength?: number;
        rollsOutFrom?: LeadingEdge | null;
    }) => {
        if (!shown || !writeBeat) return;
        setGeometry.mutate({
            itemId: item.id,
            beatId: writeBeat.id,
            geometry: {
                outlineType: shown.outlineType,
                customOutline: shown.customOutline ?? null,
                width: patch.width ?? shown.width,
                depth: patch.depth ?? shown.depth,
                height: patch.height ?? shown.height,
                rotation: patch.rotation ?? shown.rotation,
                transitionLength:
                    patch.transitionLength ?? existing?.transition_length ?? 1,
                rollsOutFrom:
                    patch.rollsOutFrom !== undefined
                        ? patch.rollsOutFrom
                        : shown.rollsOut
                          ? shown.leadingEdge
                          : null,
            },
        });
    };

    /** Sets one side: with a model, the other two follow in its proportions. */
    const writeSide = (side: ModelSide, value: number) =>
        writeOutline(
            (model && proportionalSize(model.sidecar.sizeM, side, value)) ?? {
                [side]: value,
            },
        );

    const commitName = () => {
        if (name === null) return;
        const next = name.trim() || null;
        setName(null);
        if (next !== item.marcher.name)
            updateItems.mutate([{ itemId: item.id, name: next }]);
    };

    return (
        <div className="flex flex-col gap-16">
            <label className="text-body flex flex-col gap-4">
                <span className="text-text/70">
                    <T keyName="props.name" />
                </span>
                <Input
                    compact
                    value={name ?? item.marcher.name ?? ""}
                    placeholder={drillNumber(item)}
                    onChange={(e) => setName(e.target.value)}
                    onBlur={commitName}
                    onKeyDown={(e) => {
                        if (e.key === "Enter") commitName();
                    }}
                />
            </label>
            {item.kind === "prop" && onChangeModel && (
                <PropModelRow item={item} onChangeModel={onChangeModel} />
            )}
            <EquipmentModelControl item={item} />
            <label className="text-body flex items-center justify-between gap-12">
                <span className="flex flex-col gap-2">
                    <span className="text-text/70 flex items-center gap-4">
                        <LockSimpleIcon size={12} aria-hidden />
                        <T keyName="props.lockLabel" />
                    </span>
                    <span className="text-text/50">
                        <T keyName="props.lockHint" />
                    </span>
                </span>
                <Switch
                    aria-label={t("props.lockLabel")}
                    checked={item.locked}
                    onCheckedChange={(locked) =>
                        updateItems.mutate([{ itemId: item.id, locked }])
                    }
                />
            </label>
            {item.kind === "prop" && (
                <div className="text-body flex flex-col gap-4">
                    <span className="text-text/70">
                        <T keyName="props.color" />
                    </span>
                    <PropColorControl key={item.id} items={[item]} />
                </div>
            )}
            {item.kind === "prop" && (
                <label className="text-body flex flex-col gap-4">
                    <span className="text-text/70">
                        <T keyName="props.surfaceLabel" />
                    </span>
                    <Select
                        value={item.surface_type ?? "obstacle"}
                        onValueChange={(value) =>
                            updateItems.mutate([
                                {
                                    itemId: item.id,
                                    surfaceType: value as SurfaceType,
                                },
                            ])
                        }
                    >
                        <SelectTriggerCompact
                            label={t(
                                `props.surface.${item.surface_type ?? "obstacle"}`,
                            )}
                        />
                        <SelectContent>
                            {schema.SURFACE_TYPES.map((surface) => (
                                <SelectItem key={surface} value={surface}>
                                    {t(`props.surface.${surface}`)}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </label>
            )}
            <div className="border-stroke flex flex-col gap-12 border-t pt-12">
                <h5 className="text-text/70 text-body font-medium">
                    {writeBeat ? (
                        <T
                            keyName="props.outlineFrom"
                            params={{ count: writeBeat.index }}
                        />
                    ) : (
                        <T keyName="props.outlineTitle" />
                    )}
                </h5>
                {modelMissing && (
                    <p
                        className="text-sub text-text-subtitle"
                        data-testid="item-model-missing"
                    >
                        <T keyName="props.modelMissing" />
                    </p>
                )}
                {shown ? (
                    <div className="grid grid-cols-2 gap-12">
                        <CommitLength
                            label={t("props.width")}
                            lengths={lengths}
                            minMeters={0.01}
                            meters={shown.width}
                            onCommit={(width) => writeSide("width", width)}
                        />
                        <CommitLength
                            label={t("props.depth")}
                            lengths={lengths}
                            minMeters={0.01}
                            meters={shown.depth}
                            onCommit={(depth) => writeSide("depth", depth)}
                        />
                        <CommitLength
                            label={t("props.height")}
                            lengths={lengths}
                            minMeters={standsUp ? 0.01 : 0}
                            meters={shown.height}
                            onCommit={(height) => writeSide("height", height)}
                        />
                        <CommitNumber
                            label={t("props.rotation")}
                            unit="°"
                            min={-360}
                            step={15}
                            value={
                                item.kind === "prop"
                                    ? withinATurn(shown.rotation)
                                    : shown.rotation
                            }
                            onCommit={(rotation) =>
                                item.kind === "prop"
                                    ? // A prop turns the short way round to a typed angle (#1087)
                                      void turnProp(
                                          item.marcher_id,
                                          nearestEquivalentDegrees(
                                              rotation,
                                              shown.rotation,
                                          ),
                                      )
                                    : writeOutline({ rotation })
                            }
                        />
                        <CommitNumber
                            label={t("props.transition")}
                            unit={t("props.counts")}
                            min={1}
                            step={1}
                            value={existing?.transition_length ?? 1}
                            onCommit={(transitionLength) =>
                                writeOutline({
                                    transitionLength:
                                        Math.round(transitionLength),
                                })
                            }
                        />
                        {standsUp && (
                            <p
                                className="text-sub text-text-subtitle col-span-2"
                                data-testid="item-keeps-proportions"
                            >
                                <T keyName="props.keepsProportions" />
                            </p>
                        )}
                    </div>
                ) : (
                    <p className="text-text/50 text-body">
                        <T keyName="props.offField" />
                    </p>
                )}
                {shown && item.surface_type === "floor" && (
                    <label className="text-body flex flex-col gap-4">
                        <span className="text-text/70">
                            <T keyName="props.rollOut.label" />
                        </span>
                        <Select
                            value={
                                shown.rollsOut
                                    ? (shown.leadingEdge ?? "none")
                                    : "none"
                            }
                            onValueChange={(value) =>
                                writeOutline({
                                    rollsOutFrom:
                                        value === "none"
                                            ? null
                                            : (value as LeadingEdge),
                                })
                            }
                        >
                            <SelectTriggerCompact
                                label={t(
                                    `props.rollOut.${shown.rollsOut ? (shown.leadingEdge ?? "none") : "none"}`,
                                )}
                            />
                            <SelectContent>
                                {(
                                    ["none", ...schema.LEADING_EDGES] as const
                                ).map((edge) => (
                                    <SelectItem key={edge} value={edge}>
                                        {t(`props.rollOut.${edge}`)}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    </label>
                )}
            </div>
        </div>
    );
}
