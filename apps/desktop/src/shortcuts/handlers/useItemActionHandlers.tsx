import { useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useTranslate } from "@tolgee/react";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import { isPerformer } from "@/global/classes/Marcher";
import { allItemsQueryOptions } from "@/hooks/queries/useItems";
import { setLockedMutationOptions } from "@/hooks/queries/useMarchers";
import { useLockedIds } from "@/items/lockedItems";
import {
    hideItemHandles,
    showItemHandles,
    useItemHandlesStore,
} from "@/items/itemHandlesStore";
import { itemLabel } from "@/components/items/ItemRows";
import { openItemEditor } from "@/components/items/openItemEditor";
import { openMarcherEditor } from "@/components/marcher/MarchersModal";
import { useActionHandler } from "../useActionHandler";
import { useSidebarModalStore } from "@/stores/SidebarModalStore";
import { useItemDrawingStore } from "@/stores/ItemDrawingStore";
import { showAssetsQueryOptions } from "@/hooks/queries/useShowAssets";
import { PropListContents } from "@/components/items/PropsModal";
import { importModel } from "@/components/items/modelImport/openModelImport";
import { showAssetsView } from "@/components/assets/openAssets";
import { showPropsPanel } from "@/components/items/openProps";
import { importedModels } from "@/components/items/modelImport/ImportedModels";
import { showAssetRefValue } from "@/showAssets/ref";

/**
 * Editing the one selected item (a prop, a piece of front ensemble equipment, a podium): opens its
 * edit view, as its row's edit button does. Right-clicking an item selects it, so the field's menu
 * offers "Edit <its name>" there (owner, 2026-11-15). A locked performer's own menu offers it too.
 *
 * And the lock: marchers lock as props and equipment do, one or everything selected.
 */
export function useItemActionHandlers() {
    const { t } = useTranslate();
    const selectedContext = useSelectedMarchers();
    const selected = selectedContext?.selectedMarchers ?? [];
    const setSelectedMarchers = selectedContext?.setSelectedMarchers;
    const lockedIds = useLockedIds();
    const { data: items } = useQuery(allItemsQueryOptions());
    const item =
        selected.length === 1
            ? items?.find((i) => i.marcher_id === selected[0].id)
            : undefined;
    const performer =
        selected.length === 1 && isPerformer(selected[0])
            ? selected[0]
            : undefined;
    const name = item ? itemLabel(item) : performer?.drill_number;
    const editsPerformer =
        performer !== undefined && lockedIds.has(performer.id);
    useActionHandler(
        "editSelectedItem",
        () => {
            if (item) openItemEditor(item);
            else if (performer) openMarcherEditor(performer.id);
        },
        {
            enabled: item !== undefined || editsPerformer,
            label:
                item || editsPerformer
                    ? t("actions.items.editNamed", { name })
                    : undefined,
        },
    );
    const queryClient = useQueryClient();
    const { mutate: setLocked } = useMutation(
        setLockedMutationOptions(queryClient),
    );
    // Props epic step 2: a lock keeps a marcher or item from being selected or moved on the field
    const locked = selected.filter((m) => lockedIds.has(m.id));
    const unlocked = selected.filter((m) => !lockedIds.has(m.id));
    useActionHandler(
        "unlockSelectedItem",
        () => {
            setLocked({ marcherIds: locked.map((m) => m.id), locked: false });
        },
        {
            enabled: locked.length > 0,
            label:
                locked.length === 0
                    ? undefined
                    : selected.length === 1
                      ? t("actions.items.unlockNamed", { name })
                      : t("actions.items.unlockCount", {
                            count: locked.length,
                        }),
        },
    );
    useActionHandler(
        "lockSelectedItem",
        () => {
            hideItemHandles();
            setLocked({ marcherIds: unlocked.map((m) => m.id), locked: true });
            // Locked, they can't be selected: let them go, as a click past them would
            setSelectedMarchers?.([]);
        },
        {
            enabled: unlocked.length > 0,
            label:
                unlocked.length === 0
                    ? undefined
                    : selected.length === 1
                      ? t("actions.items.lockNamed", { name })
                      : t("actions.items.lockCount", {
                            count: unlocked.length,
                        }),
        },
    );
    useActionHandler(
        "resizeSelectedItem",
        () => {
            if (item && !item.locked) showItemHandles(item.marcher_id);
        },
        { enabled: item !== undefined && !item.locked },
    );
    // The handles go with the selection: shown for one item, until anything else is selected
    const only = selected.length === 1 ? selected[0].id : null;
    useEffect(() => {
        const shown = useItemHandlesStore.getState().id;
        if (shown !== null && (shown !== only || item?.locked))
            hideItemHandles();
    }, [only, item?.locked]);
    useActionHandler("importModel", () => void importModel());
    useActionHandler("openAssets", () => showAssetsView());
    useActionHandler("addFlag", () => showPropsPanel({ addFlag: true }));
    useActionHandler("removeUnusedAssets", () =>
        showAssetsView({ openRemove: true }),
    );
    useActionHandler("placeImportedModel", (args) => {
        const { setContent, setOpen } = useSidebarModalStore.getState();
        const model = importedModels(
            queryClient.getQueryData(showAssetsQueryOptions().queryKey),
        ).find(
            (asset) =>
                asset.id === args?.id &&
                asset.versionHash === args?.versionHash,
        );
        if (!model) {
            // No model named (the palette): the Props panel, where the Imported group is
            setContent(<PropListContents />, "props");
            setOpen(true);
            return;
        }
        useItemDrawingStore.getState().placeModel({
            modelValue: showAssetRefValue(model),
            footprint: model.sidecar.sizeM,
            baseName: model.name,
        });
        // Close the panel to place it on the field, as front ensemble equipment does
        setOpen(false);
    });
}
