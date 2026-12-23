import { CaretLeftIcon, XIcon } from "@phosphor-icons/react";
import { useTranslate } from "@tolgee/react";
import { useSidebarModalStore } from "@/stores/SidebarModalStore";

/**
 * The header of the Props and Front ensemble panels: the title, a back button when `onBack` is
 * given, any `actions` (buttons beside the close button), and the close button. The actions keep
 * their labels on one line; when the panel is too narrow for everything (a long title, or a
 * language with longer words), the title wraps instead (fork #1068).
 */
export default function ItemPanelHeader({
    title,
    onBack,
    actions,
}: {
    title: React.ReactNode;
    onBack?: () => void;
    actions?: React.ReactNode;
}) {
    const { t } = useTranslate();
    const { toggleOpen } = useSidebarModalStore();
    return (
        <header className="flex items-center justify-between gap-24">
            <div className="flex min-w-0 items-center gap-8">
                {onBack && (
                    <button
                        onClick={onBack}
                        aria-label={t("props.back")}
                        title={t("props.back")}
                        className="hover:text-accent shrink-0 duration-150 ease-out"
                    >
                        <CaretLeftIcon size={24} />
                    </button>
                )}
                <h4 className="text-h4 leading-tight">{title}</h4>
            </div>
            <div className="flex shrink-0 items-center gap-8 whitespace-nowrap">
                {actions}
                <button
                    onClick={toggleOpen}
                    aria-label={t("props.close")}
                    title={t("props.close")}
                    className="hover:text-red duration-150 ease-out"
                >
                    <XIcon size={24} />
                </button>
            </div>
        </header>
    );
}
