import React, { useEffect, useId } from "react";
import { InspectorCollapsible } from "./InspectorCollapsible";
import { Button, Switch } from "@openmarch/ui";
import { measureRangeString } from "../../global/classes/Page";
import { T, useTranslate } from "@tolgee/react";
import { updatePagesMutationOptions } from "../../hooks/queries";
import { useQueryClient, useMutation } from "@tanstack/react-query";
import { useSplitPage } from "./PageEditorUtils";
import { useInspectorPage } from "./InspectorPageContext";
import { Help } from "./InspectorFields";
import { useCompactInspector } from "./useCompactInspector";
import { useAutoFold } from "./useAutoFold";
import { useSelectedMarchers } from "@/context/SelectedMarchersContext";
import { useActionHandler } from "@/shortcuts/useActionHandler";
import { useRecordModeLock } from "@/pathways/recordModeLock";
import { Tip } from "@/components/ui/Tip";
import { getEffectiveBindings } from "@/shortcuts/keymap";
import { useShortcutOverridesStore } from "@/stores/ShortcutOverridesStore";

/**
 * Split page's tooltip, once the user has given its command a key: the button's name and that
 * key. With no key it has none, as before: its name is already written on it.
 */
function SplitKeyTip({ children }: { children: React.ReactElement }) {
    const { t } = useTranslate();
    const bound = useShortcutOverridesStore(
        (s) => getEffectiveBindings("pageSplit", s.overrides).length > 0,
    );
    return (
        <Tip
            label={bound ? t("inspector.page.splitPage") : undefined}
            action="pageSplit"
        >
            {children}
        </Tip>
    );
}

// TODO: figure out how to make this work with the new music system
function PageEditor() {
    const queryClient = useQueryClient();
    // While timeline playback runs, the page being played (the selected page waits for the stop)
    const { page: selectedPage, playing } = useInspectorPage();
    const updatePagesMutation = useMutation(
        updatePagesMutationOptions(queryClient),
    );
    const { mutate: splitPage, isPending: splitting } = useSplitPage();
    const isFirstPage = selectedPage?.previousPageId === null;
    // Tablet layout: fold the page section while marchers are selected so their
    // coordinates fit; it goes back to how it was when the selection clears
    const compact = useCompactInspector();
    const hasMarchersSelected =
        (useSelectedMarchers()?.selectedMarchers.length ?? 0) > 0;
    const folded = compact && hasMarchersSelected;
    const [open, setOpen] = useAutoFold(folded);

    const countsInputId = "page-counts";
    const subsetInputId = "page-subset";
    const formId = "edit-page-form";
    // A page of 1 count can't be cut in two: the button says why instead of failing
    const tooShortToSplit = (selectedPage?.beats.length ?? 0) <= 1;
    const splitReasonId = useId();

    // #1500: Split page and the Subset switch are commands too (the palette, and a key of the
    // user's own), on the page shown here. Each is off where its control is, and says why. The
    // controls call the same two functions themselves instead of running the commands: a command
    // run puts a held preview frame back on the playhead (`useTimelineActionEffects`), as every
    // edit from a key does, and a click on these never did
    const split = () => {
        if (selectedPage) splitPage({ page: selectedPage });
    };
    const toggleSubset = () => {
        if (selectedPage)
            updatePagesMutation.mutate({
                modifiedPagesArgs: [
                    { id: selectedPage.id, is_subset: !selectedPage.isSubset },
                ],
            });
    };
    const { t } = useTranslate();
    // Record mode makes the Inspector inert
    const recordLock = useRecordModeLock();
    const pageReason = !selectedPage
        ? undefined
        : (recordLock ??
          (playing
              ? t("inspector.page.paused")
              : isFirstPage
                ? t("pages.firstPageIsStart")
                : undefined));
    const canEditPage = !!selectedPage && pageReason === undefined;
    useActionHandler("pageSplit", split, {
        enabled: canEditPage && !tooShortToSplit && !splitting,
        disabledReason:
            pageReason ??
            (selectedPage && tooShortToSplit
                ? t("pages.splitNeedsTwoCounts")
                : undefined),
    });
    useActionHandler("pageToggleSubset", toggleSubset, {
        enabled: canEditPage,
        disabledReason: pageReason,
        label: selectedPage?.isSubset
            ? t("actions.timeline.unmarkPageAsSubset")
            : undefined,
    });

    const resetForm = () => {
        const form = document.getElementById(formId) as HTMLFormElement;
        if (form) form.reset();
    };

    // Reset the form when the selected page changes so the values are correct
    useEffect(() => {
        if (selectedPage) resetForm();
    }, [selectedPage]);

    if (selectedPage)
        return (
            <InspectorCollapsible
                // Folding keeps the form mounted, so a half-typed value survives
                open={open}
                onOpenChange={setOpen}
                keepMounted
                translatableTitle={{
                    keyName: "inspector.page.title",
                    parameters: { pageNumber: selectedPage.name },
                }}
                className="mt-12"
            >
                <form
                    className="edit-group flex w-full flex-col gap-16 px-6"
                    id={formId}
                    onSubmit={(e) => e.preventDefault()}
                >
                    {/* <div className="input-group">
                    <label htmlFor="page-name">Name</label>
                    <Input type="text" value={selectedPage.name} onChange={undefined} id="page-name" />
                </div> */}
                    <div className="flex w-full items-center justify-between">
                        <label
                            className="text-body text-text/80 w-full"
                            htmlFor={countsInputId}
                        >
                            <T keyName="inspector.page.counts" />
                        </label>
                        <div className="w-fit min-w-0">
                            {isFirstPage ? 0 : selectedPage.counts.toString()}
                        </div>
                    </div>
                    <div className="flex w-full items-center justify-between gap-8">
                        <label
                            htmlFor={subsetInputId}
                            className="text-body text-text/80"
                        >
                            <T keyName="inspector.page.subset" />
                        </label>
                        <Switch
                            disabled={isFirstPage || playing}
                            onClick={toggleSubset}
                            checked={selectedPage?.isSubset || false}
                            id={subsetInputId}
                        />
                    </div>
                    <div className="flex w-full items-center justify-between">
                        <label className="text-body text-text/80">
                            <T keyName="inspector.page.measures" />
                        </label>
                        <p className="text-body text-text leading-none">
                            {measureRangeString(selectedPage)}
                        </p>
                    </div>
                    {/* The first page is the show's 0-count start: there's nothing to split */}
                    {!isFirstPage && (
                        <SplitKeyTip>
                            <Button
                                variant="secondary"
                                size="compact"
                                onClick={split}
                                disabled={
                                    tooShortToSplit || playing || splitting
                                }
                                aria-describedby={
                                    tooShortToSplit && !playing
                                        ? splitReasonId
                                        : undefined
                                }
                            >
                                <T keyName="inspector.page.splitPage" />
                            </Button>
                        </SplitKeyTip>
                    )}
                    {!isFirstPage && tooShortToSplit && !playing && (
                        <Help
                            id={splitReasonId}
                            testId="inspector-page-split-reason"
                        >
                            <T keyName="pages.splitNeedsTwoCounts" />
                        </Help>
                    )}
                    {/* The page being played changes under the pointer: its edits wait */}
                    {playing && (
                        <Help testId="inspector-page-paused">
                            <T keyName="inspector.page.paused" />
                        </Help>
                    )}
                </form>
            </InspectorCollapsible>
        );
}

export default PageEditor;
