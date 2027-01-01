import FieldModal from "@/components/field/FieldModal";
import MarchersModal from "@/components/marcher/MarchersModal";
import MetronomeModal from "@/components/music/MetronomeModal";
import WorkspaceSettingsModal from "@/components/sidebar/WorkspaceSettingsModal";
import AppearanceModal from "@/components/marcher/appearance/AppearanceModal";
import MobileExportModal from "../mobile/MobileExportModal";
import PropsModal from "@/components/items/PropsModal";

export default function Sidebar() {
    return (
        <div
            id="sidebar"
            // It ends at the field's edge: in a short pane (a small window in Animate, where the
            // timeline is tall) its buttons scroll inside it, and never run down over the
            // timeline's transport (docs/timeline/ui.md, UI-41)
            className="bg-fg-1 border-stroke rounded-6 touch:w-[88px] touch:items-stretch flex h-full min-h-0 w-fit flex-col justify-between gap-16 overflow-y-auto border px-8 py-16 [scrollbar-width:none]"
        >
            <div className="flex flex-col gap-16">
                <MarchersModal />
                {/* The music is edited on the timeline: Edit music (owner, 2026-11-04) */}
                <FieldModal />
                <MetronomeModal />
                <AppearanceModal />
                <PropsModal />
            </div>
            <div className="flex flex-col gap-16">
                {/* On the web, where sign-in can't run the panel says so. */}
                <MobileExportModal />
                <WorkspaceSettingsModal />
            </div>
        </div>
    );
}
