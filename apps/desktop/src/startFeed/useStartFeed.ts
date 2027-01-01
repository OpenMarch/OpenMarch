import { useCallback, useState } from "react";
import { queryOptions, useQuery } from "@tanstack/react-query";
import {
    fetchStartFeed,
    newestPublished,
    readCachedStartFeed,
    type StartFeed,
} from "./startFeed";

const startFeedQueryOptions = () =>
    queryOptions({
        queryKey: ["startFeed"],
        queryFn: fetchStartFeed,
        // Shown at once, and always checked against the website
        initialData: readCachedStartFeed,
        initialDataUpdatedAt: 0,
        staleTime: 60 * 60 * 1000,
        retry: 1,
    });

/** The start page's feed; undefined until one has loaded on this computer. */
export const useStartFeed = (): StartFeed | undefined =>
    useQuery(startFeedQueryOptions()).data;

/** A string this computer keeps between launches. */
function useStored(key: string): [string | null, (value: string) => void] {
    const [value, setValue] = useState(() => localStorage.getItem(key));
    const store = useCallback(
        (next: string) => {
            setValue(next);
            try {
                localStorage.setItem(key, next);
            } catch {
                // Storage is full or blocked: it holds until the app closes
            }
        },
        [key],
    );
    return [value, store];
}

/** Whether the What's New panel is open beside the files; closed, it's a card in the sidebar. */
export function useWhatsNewPanel() {
    const [stored, store] = useStored("openmarch:whatsNewPanel");
    const setOpen = useCallback(
        (open: boolean) => store(open ? "open" : "closed"),
        [store],
    );
    return { open: stored !== "closed", setOpen };
}

/** Whether the feed has something newer than the last look at the What's New tab. */
export function useUnseenNews(feed: StartFeed | undefined) {
    const [seen, store] = useStored("openmarch:whatsNewSeen");
    const newest = newestPublished(feed);
    const markSeen = useCallback(() => {
        if (newest) store(newest);
    }, [newest, store]);
    return {
        unseen:
            newest !== null &&
            (seen === null || Date.parse(newest) > Date.parse(seen)),
        markSeen,
    };
}
