import * as Tabs from "@radix-ui/react-tabs";
import { BookOpenIcon, YoutubeLogoIcon } from "@phosphor-icons/react";
import { T } from "@tolgee/react";
import { siteUrl } from "@/global/siteUrl";
import type { StartFeed } from "@/startFeed/startFeed";
import { FeedCard, FeedRow } from "../whatsNew/FeedItems";
import TroubleshootingTips from "./TroubleshootingTips";

const TUTORIALS_URL =
    "https://www.youtube.com/playlist?list=PLQYV6VxuRWjz-1XwK9aDtEvHqdBJunZHn";

const LINK_ROW_CLASS =
    "text-body hover:bg-fg-2 touch:min-h-44 flex items-center gap-8 p-12";

export default function LearnContent({
    feed,
}: {
    feed: StartFeed | undefined;
}) {
    const [first, ...tutorials] = feed?.tutorials ?? [];
    const guides = feed?.guides ?? [];
    return (
        <Tabs.Content
            value="learn"
            className="@container flex w-full min-w-0 flex-col gap-24 overflow-y-auto p-12 select-text"
        >
            <h2 className="text-h3 font-medium">
                <T keyName="launchpage.learn.title" />
            </h2>
            {first && (
                <FeedRow
                    item={first}
                    pictureClassName="w-[240px] max-w-[50%]"
                />
            )}
            <section className="flex flex-col gap-12">
                <h3 className="text-h5">
                    <T keyName="launchpage.learn.tutorials.title" />
                </h3>
                {tutorials.length > 0 ? (
                    <div className="grid grid-cols-2 gap-12 @min-[700px]:grid-cols-3 @min-[1050px]:grid-cols-4 @min-[1630px]:grid-cols-5">
                        {tutorials.map((item) => (
                            <FeedCard key={item.id} item={item} />
                        ))}
                    </div>
                ) : (
                    // No feed has ever loaded here
                    <a
                        href={TUTORIALS_URL}
                        target="_blank"
                        rel="noreferrer"
                        className={`${LINK_ROW_CLASS} border-stroke rounded-6 border`}
                    >
                        <YoutubeLogoIcon size={16} className="shrink-0" />
                        <T keyName="launchpage.learn.tutorials.onYouTube" />
                    </a>
                )}
            </section>
            <section className="flex flex-col gap-12">
                <h3 className="text-h5">
                    <T keyName="launchpage.learn.userGuide.title" />
                </h3>
                <ul className="border-stroke rounded-6 divide-stroke flex flex-col divide-y border">
                    {guides.map((guide) => (
                        <li key={guide.url}>
                            <a
                                href={guide.url}
                                target="_blank"
                                rel="noreferrer"
                                className={LINK_ROW_CLASS}
                            >
                                <BookOpenIcon size={16} className="shrink-0" />
                                {guide.title}
                            </a>
                        </li>
                    ))}
                    <li>
                        <a
                            href={siteUrl("/guides/")}
                            target="_blank"
                            rel="noreferrer"
                            className={LINK_ROW_CLASS}
                        >
                            <BookOpenIcon size={16} className="shrink-0" />
                            <T keyName="launchpage.learn.userGuide.all" />
                        </a>
                    </li>
                </ul>
            </section>
            <TroubleshootingTips />
        </Tabs.Content>
    );
}
