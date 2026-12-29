import { useState } from "react";
import clsx from "clsx";
import {
    InstagramLogoIcon,
    NewspaperIcon,
    PlayIcon,
    VideoIcon,
} from "@phosphor-icons/react";
import { useTolgee } from "@tolgee/react";
import { formatLocale } from "@/utilities/formatLocale";
import { formatPublished, isVideo, type FeedItem } from "@/startFeed/startFeed";

const KIND_ICONS = {
    video: VideoIcon,
    short: VideoIcon,
    post: NewspaperIcon,
    instagram: InstagramLogoIcon,
};

const LINK_CLASS =
    "group rounded-6 focus-visible:outline-accent flex min-w-0 outline-hidden focus-visible:outline-2 focus-visible:outline-offset-2";

/** A picture that couldn't load (offline, or taken down) leaves the kind's icon. */
function Picture({
    item,
    play,
    className,
}: {
    item: FeedItem;
    play?: boolean;
    className?: string;
}) {
    const [failed, setFailed] = useState(false);
    const Icon = KIND_ICONS[item.kind];
    return (
        <span
            className={clsx(
                "bg-fg-2 border-stroke rounded-6 group-hover:border-accent relative flex aspect-video shrink-0 items-center justify-center overflow-hidden border transition-colors duration-150",
                className,
            )}
        >
            {item.image && !failed ? (
                <img
                    src={item.image}
                    alt=""
                    className="h-full w-full object-cover"
                    onError={() => setFailed(true)}
                />
            ) : (
                <Icon size={24} className="text-text/40" />
            )}
            {play && isVideo(item) && (
                <span className="bg-bg-1/75 text-text absolute right-6 bottom-6 flex size-28 items-center justify-center rounded-full">
                    <PlayIcon size={16} weight="fill" />
                </span>
            )}
        </span>
    );
}

function Words({ item }: { item: FeedItem }) {
    const { t, getLanguage } = useTolgee(["language"]);
    return (
        <span className="flex min-w-0 flex-col gap-2">
            <span className="text-body line-clamp-2 font-medium break-words">
                {item.title}
            </span>
            <span className="text-sub text-text-subtitle">
                {item.appVersion
                    ? t("launchpage.learn.tutorials.version", {
                          version: item.appVersion,
                      })
                    : formatPublished(
                          item.published,
                          new Date(),
                          formatLocale(getLanguage()),
                      )}
            </span>
        </span>
    );
}

interface FeedLinkProps {
    item: FeedItem;
    className?: string;
    pictureClassName?: string;
}

/** A video or post with its picture on top. Opens in the browser. */
export function FeedCard({
    item,
    play,
    className,
    pictureClassName,
}: FeedLinkProps & { play?: boolean }) {
    return (
        <a
            href={item.url}
            target="_blank"
            rel="noreferrer"
            className={clsx(LINK_CLASS, "flex-col gap-8", className)}
        >
            <Picture
                item={item}
                play={play}
                className={clsx("w-full", pictureClassName)}
            />
            <Words item={item} />
        </a>
    );
}

/** A video or post with its picture at the left. Opens in the browser. */
export function FeedRow({
    item,
    className,
    pictureClassName = "w-[88px]",
}: FeedLinkProps) {
    return (
        <a
            href={item.url}
            target="_blank"
            rel="noreferrer"
            className={clsx(LINK_CLASS, "items-center gap-12", className)}
        >
            <Picture item={item} className={pictureClassName} />
            <Words item={item} />
        </a>
    );
}
