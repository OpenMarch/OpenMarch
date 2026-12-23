import { useQuery } from "@tanstack/react-query";
import { CubeIcon } from "@phosphor-icons/react";
import { T, useTranslate } from "@tolgee/react";
import { Button } from "@openmarch/ui";
import { showAssetsQueryOptions } from "@/hooks/queries/useShowAssets";
import type { ShowAsset } from "@/db-functions/showAssets";
import { showAssetRefValue } from "@/showAssets/ref";
import type { ItemWithMarcher } from "../ItemRows";
import { ModelThumbnail } from "../modelImport/ImportedModels";

/** What a prop's Model row shows for its `items.model` */
export type PropModelShown =
    | { kind: "none" }
    | { kind: "missing" }
    | { kind: "model"; name: string; thumbnailHash?: string };

export function propModelShown(
    model: string | null,
    assets: readonly ShowAsset[] | undefined,
): PropModelShown {
    if (!model) return { kind: "none" };
    const asset = assets?.find((a) => showAssetRefValue(a) === model);
    if (asset)
        return {
            kind: "model",
            name: asset.name,
            thumbnailHash: asset.parts.thumbnail,
        };
    // A built-in id names itself; an imported model the show lacks is missing
    return model.startsWith("library:")
        ? { kind: "missing" }
        : { kind: "model", name: model };
}

/**
 * A prop's Model row in its Edit panel: the model it's drawn as (its picture and name, or a plain
 * block), and Change model…, which `onChangeModel` opens.
 */
export default function PropModelRow({
    item,
    onChangeModel,
}: {
    item: ItemWithMarcher;
    onChangeModel: () => void;
}) {
    const { t } = useTranslate();
    const { data: assets } = useQuery(showAssetsQueryOptions());
    const shown = propModelShown(item.model, assets);
    return (
        <div
            className="text-body flex flex-col gap-4"
            role="group"
            aria-label={t("props.model.label")}
            data-testid="prop-model-row"
        >
            <span className="text-text/70">
                <T keyName="props.model.label" />
            </span>
            <div className="flex items-center gap-8">
                {shown.kind === "model" && shown.thumbnailHash ? (
                    <ModelThumbnail
                        hash={shown.thumbnailHash}
                        className="border-stroke h-36 w-48 shrink-0 border"
                    />
                ) : (
                    <span className="rounded-4 bg-fg-2 border-stroke text-text-subtitle flex h-36 w-48 shrink-0 items-center justify-center border">
                        <CubeIcon size={20} aria-hidden />
                    </span>
                )}
                <span className="min-w-0 grow truncate">
                    {shown.kind === "model" ? (
                        shown.name
                    ) : (
                        <span className="text-text-subtitle">
                            <T keyName={`props.model.${shown.kind}`} />
                        </span>
                    )}
                </span>
                <Button
                    size="compact"
                    variant="secondary"
                    className="shrink-0"
                    onClick={onChangeModel}
                >
                    <T keyName="props.model.change" />
                </Button>
            </div>
        </div>
    );
}
