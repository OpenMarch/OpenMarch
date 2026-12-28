import { useQueryClient } from "@tanstack/react-query";
import { useTranslate } from "@tolgee/react";
import { useSelectedPage } from "@/context/SelectedPageContext";
import { isPageDeleteRunning } from "@/hooks/queries/usePageFlags";
import { useRecordModeLock } from "@/pathways/recordModeLock";
import { useActionHandler } from "@/shortcuts/useActionHandler";

/**
 * The page box menu's **Delete page** and **Delete page and its moves** as commands (#1500): the
 * palette, and a key of the user's own. The menu deletes the page that was right-clicked; a
 * command has no such page, so it takes the selected page, the one the field shows (it follows
 * the paused playhead), as Define as shown and Clear this page do. Both run the menu's own
 * deletes, so the undo step and the toast are the menu's.
 *
 * Off, saying why, on the first page (the show's start has no flag to delete, and the menu never
 * opens on it), while the show plays (the selected page isn't the one on screen then), and in
 * Record mode, which makes the timeline inert. Also off, with nothing to say, while a page delete
 * runs, so a second press can't delete the same page again.
 */
export function usePageDeleteCommands({
    isPlaying,
    onDeleteFlag,
    onDeleteWithMoves,
}: {
    isPlaying: boolean;
    onDeleteFlag: (pageId: number) => void;
    onDeleteWithMoves: (pageId: number) => void;
}): void {
    const { t } = useTranslate();
    const page = useSelectedPage()?.selectedPage ?? null;
    const recordLock = useRecordModeLock();
    const reason = !page
        ? undefined
        : (recordLock ??
          (isPlaying
              ? t("timeline.rangeMenu.deletePaused")
              : page.previousPageId === null
                ? t("pages.firstPageIsStart")
                : undefined));
    const queryClient = useQueryClient();
    const options = {
        enabled: () =>
            !!page && reason === undefined && !isPageDeleteRunning(queryClient),
        disabledReason: reason,
    };
    useActionHandler(
        "pageDelete",
        () => {
            if (page) onDeleteFlag(page.id);
        },
        options,
    );
    useActionHandler(
        "pageDeleteWithMoves",
        () => {
            if (page) onDeleteWithMoves(page.id);
        },
        options,
    );
}
