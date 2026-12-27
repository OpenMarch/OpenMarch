import { useState } from "react";
import * as Tabs from "@radix-ui/react-tabs";
import { getButtonClassName } from "@openmarch/ui";
import { T, useTranslate } from "@tolgee/react";
import clsx from "clsx";
import type { FeedItem, StartFeed } from "@/startFeed/startFeed";
import { FeedRow } from "./FeedItems";

const FILTERS = [
    { id: "all", labelKey: "launchpage.whatsNew.all", shows: () => true },
    {
        id: "videos",
        labelKey: "launchpage.whatsNew.videos",
        shows: (item: FeedItem) => item.kind !== "post",
    },
    {
        id: "posts",
        labelKey: "launchpage.whatsNew.posts",
        shows: (item: FeedItem) => item.kind === "post",
    },
] as const;

/** Everything in the feed: videos, Shorts and blog posts. */
export default function WhatsNewContent({
    feed,
}: {
    feed: StartFeed | undefined;
}) {
    const { t } = useTranslate();
    const [filter, setFilter] = useState<(typeof FILTERS)[number]>(FILTERS[0]);
    const items = (feed?.items ?? []).filter(filter.shows);
    return (
        <Tabs.Content
            value="whatsNew"
            className="flex w-full min-w-0 flex-col gap-12 overflow-y-auto p-12"
        >
            <div className="flex flex-wrap items-center justify-between gap-12">
                <h2 className="text-h3 font-medium">
                    <T keyName="launchpage.whatsNew.title" />
                </h2>
                <div className="flex gap-6">
                    {FILTERS.map((option) => (
                        <button
                            key={option.id}
                            type="button"
                            aria-pressed={option === filter}
                            onClick={() => setFilter(option)}
                            className={clsx(
                                getButtonClassName({
                                    variant: "secondary",
                                    size: "compact",
                                }),
                                "text-body",
                                option === filter && "border-accent!",
                            )}
                        >
                            {t(option.labelKey)}
                        </button>
                    ))}
                </div>
            </div>
            {items.length === 0 ? (
                <p className="text-body text-text-subtitle">
                    <T keyName="launchpage.whatsNew.empty" />
                </p>
            ) : (
                <ul className="border-stroke rounded-6 divide-stroke flex flex-col divide-y border">
                    {items.map((item) => (
                        <li key={item.id}>
                            <FeedRow
                                item={item}
                                className="hover:bg-fg-2 p-8 -outline-offset-2!"
                            />
                        </li>
                    ))}
                </ul>
            )}
        </Tabs.Content>
    );
}
