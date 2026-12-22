import { QueryCache, QueryClient } from "@tanstack/react-query";

/**
 * The app's one query client. It lives in its own module so code outside React
 * (commands, services) can read and invalidate queries without importing `App`.
 */
export const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            networkMode: "always",
        },
        // The show is on this device: without this, an edit made offline waits for a connection
        mutations: {
            networkMode: "always",
        },
    },
    queryCache: new QueryCache({
        onError: (_error, query) => {
            if (query?.meta?.errorMessage) {
                console.error(query.meta.errorMessage);
            }
        },
    }),
});
