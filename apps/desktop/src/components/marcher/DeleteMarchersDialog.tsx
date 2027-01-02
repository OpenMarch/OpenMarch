import { useEffect, useMemo, useRef } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogTitle,
    Button,
} from "@openmarch/ui";
import { T, useTranslate } from "@tolgee/react";
import Shortcut from "@/components/ui/Shortcut";
import {
    allMarchersQueryOptions,
    deleteMarchersMutationOptions,
} from "@/hooks/queries";
import { getEffectiveBindings } from "@/shortcuts/keymap";
import { useDeleteMarchersDialogStore } from "@/stores/DeleteMarchersDialogStore";
import {
    getSelectedMarchers,
    setSelectedMarchers,
} from "@/stores/SelectedMarchersStore";
import { useShortcutOverridesStore } from "@/stores/ShortcutOverridesStore";
import { formatList } from "@/utilities/formatList";

/** How many drill numbers the warning names; more are counted, so it stays short */
const NAMED_MARCHERS = 12;

/**
 * What deleting marchers does, for the question before it: who goes, that they go from every
 * page, and how to undo it. Shared by the Marchers panel and the field.
 */
export function DeleteMarchersWarning({
    drillNumbers,
}: {
    drillNumbers: readonly string[];
}) {
    const { t } = useTranslate();
    // False when the person has unbound Undo: the warning then names no shortcut
    const overrides = useShortcutOverridesStore((s) => s.overrides);
    const hasUndo = getEffectiveBindings("performUndo", overrides).length > 0;
    const more = drillNumbers.length - NAMED_MARCHERS;
    const named = formatList(drillNumbers.slice(0, NAMED_MARCHERS));
    const marchers =
        more > 0
            ? t("marchers.deleteAndMore", { marchers: named, count: more })
            : named;
    return (
        <div className="flex flex-col gap-8">
            <p>
                {hasUndo ? (
                    <T
                        keyName="marchers.deleteWarningWithShortcut"
                        params={{
                            marchers,
                            keys: () => <Shortcut action="performUndo" />,
                        }}
                    />
                ) : (
                    <T
                        keyName="marchers.deleteWarningNoShortcut"
                        params={{ marchers }}
                    />
                )}
            </p>
            <p>
                <T
                    keyName="marchers.deleteEveryPage"
                    params={{ count: drillNumbers.length }}
                />
            </p>
        </div>
    );
}

/** The question's Delete and Cancel buttons, shared by the Marchers panel and the field */
export function DeleteMarchersButtons({
    onDelete,
    onCancel,
}: {
    onDelete: () => void;
    onCancel?: () => void;
}) {
    return (
        <>
            <AlertDialogAction>
                <Button variant="red" size="compact" onClick={onDelete}>
                    <T keyName="marchers.deleteButton" />
                </Button>
            </AlertDialogAction>
            <AlertDialogCancel>
                <Button variant="secondary" size="compact" onClick={onCancel}>
                    <T keyName="marchers.cancelDeleteButton" />
                </Button>
            </AlertDialogCancel>
        </>
    );
}

/**
 * Asks before the `deleteSelectedMarchers` action deletes the performers selected on the field,
 * then deletes them in one undo step, as the Marchers panel does, and deselects them.
 */
export default function DeleteMarchersDialog() {
    const { t } = useTranslate();
    const queryClient = useQueryClient();
    const { asked, close } = useDeleteMarchersDialogStore();
    const { data: marchers } = useQuery(allMarchersQueryOptions());
    const { mutate: deleteMarchers } = useMutation(
        deleteMarchersMutationOptions(queryClient),
    );
    // Only those still in the show: one can go while the question is open (an agent's edit)
    const targets = useMemo(() => {
        const ids = new Set(asked?.marcherIds);
        return (marchers ?? []).filter((marcher) => ids.has(marcher.id));
    }, [asked, marchers]);
    // Once none of those it showed are left the question is over, so an undo that brings them back
    // doesn't open it again. Performers just added may not be in `marchers` yet: it waits for them
    const shownFor = useRef<typeof asked>(null);
    useEffect(() => {
        if (targets.length > 0) shownFor.current = asked;
        else if (asked && shownFor.current === asked) close();
    }, [asked, targets, close]);
    // A show that closes (this unmounts) takes its question with it
    useEffect(() => close, [close]);

    return (
        <AlertDialog
            open={targets.length > 0}
            onOpenChange={(open) => {
                if (!open) close();
            }}
        >
            <AlertDialogContent>
                <AlertDialogTitle>
                    {t("marchers.deleteFromShowTitle", {
                        count: targets.length,
                        marcher: targets[0]?.drill_number ?? "",
                    })}
                </AlertDialogTitle>
                <AlertDialogDescription>
                    <DeleteMarchersWarning
                        drillNumbers={targets.map((m) => m.drill_number)}
                    />
                    {asked?.itemsStay && (
                        <p className="mt-8">
                            <T keyName="marchers.deleteItemsStay" />
                        </p>
                    )}
                </AlertDialogDescription>
                <div className="flex w-full justify-end gap-8">
                    <DeleteMarchersButtons
                        onDelete={() => {
                            const ids = new Set(targets.map((m) => m.id));
                            deleteMarchers(ids, {
                                // Props that stay in the show stay selected
                                onSuccess: () =>
                                    setSelectedMarchers(
                                        getSelectedMarchers().filter(
                                            (m) => !ids.has(m.id),
                                        ),
                                    ),
                            });
                        }}
                    />
                </div>
            </AlertDialogContent>
        </AlertDialog>
    );
}
