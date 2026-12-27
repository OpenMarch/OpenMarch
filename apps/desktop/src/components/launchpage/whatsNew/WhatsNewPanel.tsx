import type { MouseEventHandler, Ref } from "react";
import { Button } from "@openmarch/ui";
import { SidebarSimpleIcon, XIcon } from "@phosphor-icons/react";
import { T, useTranslate } from "@tolgee/react";
import type { FeedItem } from "@/startFeed/startFeed";
import { FeedCard, FeedRow } from "./FeedItems";

/** The newest videos and posts, beside the start page's files. */
export function WhatsNewPanel({
    items,
    onClose,
    onSeeAll,
    closeRef,
}: {
    items: FeedItem[];
    onClose: MouseEventHandler;
    onSeeAll: () => void;
    closeRef: Ref<HTMLButtonElement>;
}) {
    const { t } = useTranslate();
    const [latest, ...rest] = items;
    return (
        <aside
            aria-labelledby="whats-new-panel-title"
            className="border-stroke flex w-[288px] shrink-0 flex-col gap-12 overflow-y-auto border-l py-12 pr-6 pl-16"
        >
            <div className="flex items-center justify-between gap-8">
                <h3 id="whats-new-panel-title" className="text-h5">
                    <T keyName="launchpage.whatsNew.title" />
                </h3>
                <Button
                    ref={closeRef}
                    variant="ghost"
                    size="compact"
                    content="icon"
                    aria-label={t("launchpage.whatsNew.close")}
                    tooltipText={t("launchpage.whatsNew.close")}
                    onClick={onClose}
                >
                    <XIcon size={16} />
                </Button>
            </div>
            <FeedCard item={latest} play />
            {rest.map((item) => (
                <FeedRow key={item.id} item={item} />
            ))}
            <button
                type="button"
                onClick={onSeeAll}
                className="text-body text-text-subtitle hover:text-text touch:min-h-44 w-fit"
            >
                <T keyName="launchpage.whatsNew.seeAll" />
            </button>
        </aside>
    );
}

/** The closed panel: only the latest item, in the sidebar. */
export function WhatsNewCard({
    item,
    onExpand,
    expandRef,
}: {
    item: FeedItem;
    /** Left out when the window has no room for the panel */
    onExpand?: MouseEventHandler;
    expandRef: Ref<HTMLButtonElement>;
}) {
    const { t } = useTranslate();
    return (
        <section
            aria-labelledby="whats-new-card-title"
            className="bg-fg-2 border-stroke rounded-6 flex flex-col gap-8 border p-8"
        >
            <div className="flex items-center justify-between gap-8">
                <h3 id="whats-new-card-title" className="text-body font-medium">
                    <T keyName="launchpage.whatsNew.title" />
                </h3>
                {onExpand && (
                    <Button
                        ref={expandRef}
                        variant="ghost"
                        size="compact"
                        content="icon"
                        aria-label={t("launchpage.whatsNew.expand")}
                        tooltipText={t("launchpage.whatsNew.expand")}
                        tooltipSide="top"
                        onClick={onExpand}
                    >
                        <SidebarSimpleIcon size={18} mirrored />
                    </Button>
                )}
            </div>
            {/* A short window keeps the words and drops the picture */}
            <FeedCard
                item={item}
                play
                pictureClassName="[@media(max-height:760px)]:hidden"
            />
        </section>
    );
}
