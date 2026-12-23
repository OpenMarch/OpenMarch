import { create } from "zustand";
import { ReactNode } from "react";
import { T } from "@tolgee/react";
import { useMobileUploadDraftStore } from "@/components/mobile/mobileUploadDraftStore";
import { usePendingMarcherDeletionsStore } from "@/stores/PendingMarcherDeletionsStore";

type SidebarModalStore = {
    isOpen: boolean;
    content: ReactNode;
    contentId: string;
    highlightSelection: boolean;
    toggleOpen: () => void;
    setOpen: (open: boolean) => void;
    setContent: (content: ReactNode, id: string) => void;
    setHighlightSelection: (highlight: boolean) => void;
};

/** Drops what a panel holds unsaved once the sidebar closes */
const resetOnClose = () => {
    useMobileUploadDraftStore.getState().reset();
    usePendingMarcherDeletionsStore.getState().reset();
};

// stores its open state and the content inside

export const useSidebarModalStore = create<SidebarModalStore>((set) => ({
    isOpen: false,
    highlightSelection: false,
    content: (
        <h4 className="text-h4 text-red">
            <T keyName="sidebar.renderFail" />
        </h4>
    ), // default
    contentId: "",
    toggleOpen: () =>
        set((state) => {
            const nextOpen = !state.isOpen;
            if (!nextOpen) resetOnClose();
            return { isOpen: nextOpen };
        }),
    setOpen: (open) =>
        set(() => {
            if (!open) resetOnClose();
            return { isOpen: open };
        }),
    setContent: (newContent, id) =>
        set(() => {
            if (id !== "mobile-export")
                useMobileUploadDraftStore.getState().reset();
            // The Marchers panel's own views share its id
            if (id !== "marchers")
                usePendingMarcherDeletionsStore.getState().reset();
            return {
                content: newContent,
                contentId: id,
            };
        }),
    setHighlightSelection: (highlight) =>
        set(() => ({
            highlightSelection: highlight,
        })),
}));
