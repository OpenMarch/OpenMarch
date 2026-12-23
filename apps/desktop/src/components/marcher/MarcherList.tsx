import Shortcut from "@/components/ui/Shortcut";
import { useEffect, useMemo, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ListFormProps } from "../../global/Interfaces";
import Marcher from "@/global/classes/Marcher";
import { sectionDisplayName } from "@/components/marcher/sectionDisplayName";
import { Button, TooltipClassName } from "@openmarch/ui";
import {
    DotsThreeOutlineIcon,
    PencilIcon,
    TrashIcon,
} from "@phosphor-icons/react";
import { useSidebarModalStore } from "@/stores/SidebarModalStore";
import FormButtons from "../FormButtons";
import { AlertDialogAction, AlertDialogCancel } from "@openmarch/ui";
import { T, useTranslate } from "@tolgee/react";
import { getEffectiveBindings } from "@/shortcuts/keymap";
import { useShortcutOverridesStore } from "@/stores/ShortcutOverridesStore";
import { formatList } from "@/utilities/formatList";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
    deleteMarchersMutationOptions,
    allMarchersQueryOptions,
} from "@/hooks/queries";
import { usePendingMarcherDeletionsStore } from "@/stores/PendingMarcherDeletionsStore";
import { MarcherFormContents } from "@/components/marcher/MarchersModal";
import {
    Tooltip,
    TooltipContent,
    TooltipPortal,
    TooltipTrigger,
} from "@radix-ui/react-tooltip";
import * as Dropdown from "@radix-ui/react-dropdown-menu";
import clsx from "clsx";

// eslint-disable-next-line max-lines-per-function
export default function MarcherList({
    submitActivatorStateProp = undefined,
    cancelActivatorStateProp = undefined,
}: ListFormProps) {
    const queryClient = useQueryClient();
    const { mutate: deleteMarchers } = useMutation(
        deleteMarchersMutationOptions(queryClient),
    );
    const { t } = useTranslate();
    // False when the person has unbound Undo: the warning then names no shortcut
    const shortcutOverrides = useShortcutOverridesStore((s) => s.overrides);
    const hasUndo =
        getEffectiveBindings("performUndo", shortcutOverrides).length > 0;
    const [submitActivator, setSubmitActivator] = submitActivatorStateProp || [
        false,
        undefined,
    ];
    const [cancelActivator, setCancelActivator] = cancelActivatorStateProp || [
        false,
        undefined,
    ];
    const {
        data: marchers,
        isSuccess: marchersSuccess,
        isLoading: marchersLoading,
        isError: marchersError,
    } = useQuery(allMarchersQueryOptions()); // Performers: items are not edited as marchers

    const pendingIds = usePendingMarcherDeletionsStore((s) => s.ids);
    const addPendingDeletion = usePendingMarcherDeletionsStore((s) => s.add);
    const keepPendingDeletions = usePendingMarcherDeletionsStore(
        (s) => s.keepOnly,
    );
    const discardPendingDeletions = usePendingMarcherDeletionsStore(
        (s) => s.reset,
    );
    /** The marchers about to be deleted, in the order they were marked */
    const pendingMarchers = useMemo(() => {
        const byId = new Map(marchers?.map((marcher) => [marcher.id, marcher]));
        return pendingIds.flatMap((id) => byId.get(id) ?? []);
    }, [marchers, pendingIds]);
    /** The marchers in the table: all but the ones about to be deleted */
    const shownMarchers = useMemo(() => {
        const pending = new Set(pendingIds);
        return marchers?.filter((marcher) => !pending.has(marcher.id));
    }, [marchers, pendingIds]);
    /** Their drill numbers, as a list */
    const deletedMarchersText = () =>
        formatList(
            pendingMarchers.map(
                (marcher) => marcher.drill_number || t("marchers.list.unknown"),
            ),
        );

    // A marcher that is gone (saved, undone, deleted elsewhere) is no longer pending
    useEffect(() => {
        if (marchers)
            keepPendingDeletions(
                new Set(marchers.map((marcher) => marcher.id)),
            );
    }, [marchers, keepPendingDeletions]);

    function handleSubmit() {
        if (pendingMarchers.length > 0)
            deleteMarchers(
                new Set(pendingMarchers.map((marcher) => marcher.id)),
            );
    }

    // Activate submit with an external activator (like a button in a parent component)
    useEffect(() => {
        if (submitActivator) {
            handleSubmit();
            setSubmitActivator && setSubmitActivator(false);
        }
        // eslint-disable-next-line
    }, [submitActivator, setSubmitActivator]);

    // Activate cancel with an external activator (like a button in a parent component)
    useEffect(() => {
        if (cancelActivator) {
            discardPendingDeletions();
            setCancelActivator && setCancelActivator(false);
        }
        // eslint-disable-next-line
    }, [cancelActivator, setCancelActivator]);

    if (marchersLoading) {
        return (
            <div>
                <T keyName="marchers.list.loading" />
            </div>
        );
    }

    if (marchersError) {
        console.error(marchersError);
        return (
            <div>
                <T keyName="marchers.list.loadError" />
            </div>
        );
    }

    if (marchersSuccess && marchers.length > 0)
        return (
            <form
                id={"marcherListForm"}
                onSubmit={(event) => {
                    event.preventDefault();
                    handleSubmit();
                }}
                className="text-body text-text flex h-full flex-col gap-16 select-text"
            >
                <div className="flex h-32 w-full items-center justify-between">
                    <p className="text-body text-text">
                        <T keyName="marchers.listTitle" />
                    </p>
                    <div className="flex gap-8">
                        {pendingMarchers.length > 0 ? (
                            <FormButtons
                                variant="primary"
                                size="compact"
                                handleCancel={discardPendingDeletions}
                                handleSubmit={handleSubmit}
                                isDangerButton={true}
                                alertDialogTitle={t("marchers.deleteTitle")}
                                alertDialogDescription={
                                    hasUndo ? (
                                        <T
                                            keyName="marchers.deleteWarningWithShortcut"
                                            params={{
                                                marchers: deletedMarchersText(),
                                                keys: () => (
                                                    <Shortcut action="performUndo" />
                                                ),
                                            }}
                                        />
                                    ) : (
                                        <T
                                            keyName="marchers.deleteWarningNoShortcut"
                                            params={{
                                                marchers: deletedMarchersText(),
                                            }}
                                        />
                                    )
                                }
                                alertDialogActions={
                                    <>
                                        <AlertDialogAction>
                                            <Button
                                                variant="red"
                                                size="compact"
                                                onClick={handleSubmit}
                                            >
                                                <T keyName="marchers.deleteButton" />
                                            </Button>
                                        </AlertDialogAction>
                                        <AlertDialogCancel>
                                            <Button
                                                variant="secondary"
                                                size="compact"
                                                onClick={
                                                    discardPendingDeletions
                                                }
                                            >
                                                <T keyName="marchers.cancelDeleteButton" />
                                            </Button>
                                        </AlertDialogCancel>
                                    </>
                                }
                            />
                        ) : (
                            // exists to ensure default submit behavior
                            <button type="submit" hidden={true} />
                        )}
                    </div>
                </div>
                <div
                    id="table"
                    className="flex min-h-0 w-[27rem] min-w-0 flex-1 flex-col gap-10"
                >
                    {shownMarchers && (
                        <>
                            <div
                                id="key"
                                className="grid grid-cols-[1fr_2fr_2fr_1fr] grid-rows-1"
                            >
                                <div>
                                    <p className="text-sub text-text/90 font-mono">
                                        <T keyName="marchers.list.drillNumberTitle" />
                                    </p>
                                </div>
                                <div>
                                    <p className="text-sub text-text/90">
                                        <T keyName="marchers.list.sectionTitle" />
                                    </p>
                                </div>
                                <div>
                                    <p className="text-sub text-text/90">
                                        <T keyName="marchers.list.nameTitle" />
                                    </p>
                                </div>
                                <div>{/* actions */}</div>
                            </div>
                            <VirtualizedMarcherRows
                                marchers={shownMarchers}
                                handleDeleteMarcher={addPendingDeletion}
                            />
                        </>
                    )}
                </div>
            </form>
        );
    return (
        <div className="flex flex-col">
            <p className="text-body text-text/90">
                <T keyName="marchers.list.noMarchers" />
            </p>
        </div>
    );
}

interface VirtualizedMarcherRowsProps {
    marchers: Marcher[];
    handleDeleteMarcher: (marcherId: number) => void;
}

const ROW_HEIGHT = 34;

function VirtualizedMarcherRows({
    marchers,
    handleDeleteMarcher,
}: VirtualizedMarcherRowsProps) {
    const parentRef = useRef<HTMLDivElement>(null);

    const rowVirtualizer = useVirtualizer({
        count: marchers.length,
        getScrollElement: () => parentRef.current,
        estimateSize: () => ROW_HEIGHT,
        overscan: 5,
    });

    return (
        <div
            ref={parentRef}
            className="flex-1 overflow-auto pr-8"
            style={{ minHeight: 0 }}
        >
            <div
                style={{
                    height: `${rowVirtualizer.getTotalSize()}px`,
                    width: "100%",
                    position: "relative",
                }}
            >
                {rowVirtualizer.getVirtualItems().map((virtualItem) => {
                    const marcher = marchers[virtualItem.index];
                    return (
                        <div
                            key={marcher.id}
                            style={{
                                position: "absolute",
                                top: 0,
                                left: 0,
                                width: "100%",
                                height: `${virtualItem.size}px`,
                                transform: `translateY(${virtualItem.start}px)`,
                            }}
                        >
                            <MarcherRow
                                marcher={marcher}
                                onDelete={handleDeleteMarcher}
                            />
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

interface MarcherRowProps {
    marcher: Marcher;
    onDelete: (marcherId: number) => void;
}

function MarcherRow({ marcher, onDelete }: MarcherRowProps) {
    const { t } = useTranslate();
    const { setContent } = useSidebarModalStore();
    const [open, setOpen] = useState(false);

    return (
        <div
            data-testid={`marcher row`}
            id={`${marcher.drill_number} marcher row`}
            className="grid-rows-auto grid grid-cols-[1fr_2fr_2fr_1fr]"
        >
            <div data-testid="marcher-drill-number">
                <p className="text-body text-text font-mono">
                    {marcher.drill_prefix + marcher.drill_order}
                </p>
            </div>
            <div data-testid="marcher section">
                <p
                    className="text-body text-text"
                    data-testid="marcher-section"
                >
                    {sectionDisplayName(marcher.section, t)}
                </p>
            </div>
            <div className="truncate">
                <Tooltip>
                    <TooltipTrigger asChild>
                        <p
                            className="text-body text-text truncate"
                            data-testid="marcher-name-tooltip"
                        >
                            {marcher.name}
                        </p>
                    </TooltipTrigger>
                    <TooltipPortal>
                        <TooltipContent
                            side="bottom"
                            align="start"
                            className={clsx(
                                TooltipClassName,
                                "p-16 break-all whitespace-normal",
                            )}
                        >
                            <p
                                className="text-body text-text"
                                data-testid="marcher-name"
                            >
                                {marcher.name}
                            </p>
                        </TooltipContent>
                    </TooltipPortal>
                </Tooltip>
            </div>
            <div className="flex place-content-end gap-8">
                <Dropdown.Root open={open} onOpenChange={setOpen} modal={false}>
                    <Dropdown.Trigger asChild>
                        <Button
                            aria-label={t("marchers.list.moreOptions", {
                                marcher: marcher.drill_number,
                            })}
                            variant="ghost"
                            size="compact"
                            content="icon"
                        >
                            <DotsThreeOutlineIcon size={18} />
                        </Button>
                    </Dropdown.Trigger>
                    <Dropdown.Portal>
                        <Dropdown.Content
                            side="right"
                            align="start"
                            className={clsx(
                                TooltipClassName,
                                "p-16 break-all whitespace-normal",
                            )}
                        >
                            <Button
                                variant="ghost"
                                className="hover:text-accent"
                                size="compact"
                                content="text"
                                type="button"
                                onClick={() => {
                                    setContent(
                                        <MarcherFormContents
                                            marcherIdToEdit={marcher.id}
                                        />,
                                        "marchers",
                                    );
                                }}
                            >
                                <PencilIcon size={18} />
                                <T keyName="marchers.list.editButton" />
                            </Button>
                            <Button
                                variant="ghost"
                                className="hover:text-red"
                                size="compact"
                                content="text"
                                type="button"
                                onClick={() => onDelete(marcher.id)}
                            >
                                <TrashIcon size={18} />
                                <T keyName="marchers.list.deleteButton" />
                            </Button>
                        </Dropdown.Content>
                    </Dropdown.Portal>
                </Dropdown.Root>
            </div>
        </div>
    );
}
