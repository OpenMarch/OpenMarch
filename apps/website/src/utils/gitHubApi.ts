interface CacheEntry<T> {
    data: T;
    timestamp: number;
}

export class GitHubPendingError extends Error {
    endpoint: string;
    status: number;

    constructor(endpoint: string) {
        super(
            `GitHub API request for ${endpoint} is still processing (202 Accepted).`,
        );
        this.name = "GitHubPendingError";
        this.endpoint = endpoint;
        this.status = 202;
    }
}

interface FetchFromGitHubOptions<T> {
    skipCache?: boolean;
    shouldCache?: (data: T) => boolean;
}

// Simple in-memory cache
const cache = new Map<string, CacheEntry<any>>();

/**
 * Fetch data from GitHub API with caching.
 */
export async function fetchFromGitHub<T = any>(
    endpoint: string,
    cacheTimeSeconds: number = 300,
    options: FetchFromGitHubOptions<T> = {},
): Promise<T> {
    const cacheTime = cacheTimeSeconds * 1000;
    const cacheKey = endpoint;
    const { skipCache = false, shouldCache } = options;

    const cached = cache.get(cacheKey) as CacheEntry<T> | undefined;

    if (!skipCache && cached && Date.now() - cached.timestamp < cacheTime) {
        return cached.data;
    }

    try {
        const cleanEndpoint = endpoint.startsWith("/")
            ? endpoint.slice(1)
            : endpoint;

        const url = `https://api.github.com/${cleanEndpoint}`;

        const response = await fetch(url, {
            headers: {
                Accept: "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
                "User-Agent": "OpenMarch-Website",
            },
        });

        if (response.status === 202) {
            throw new GitHubPendingError(endpoint);
        }

        if (!response.ok) {
            throw new Error(
                `GitHub API request failed: ${response.status} ${response.statusText}`,
            );
        }

        const data = (await response.json()) as T;

        if (!skipCache && (shouldCache ? shouldCache(data) : true)) {
            cache.set(cacheKey, {
                data,
                timestamp: Date.now(),
            });
        }

        return data;
    } catch (error) {
        if (!skipCache && cached) {
            console.warn(
                "GitHub API request failed, returning cached data:",
                error,
            );
            return cached.data;
        }

        throw error;
    }
}

/**
 * Fetch all pages of a paginated GitHub endpoint.
 */
export async function fetchAllFromGitHub<T = any>(
    endpoint: string,
    cacheTimeSeconds: number = 300,
): Promise<T[]> {
    const results: T[] = [];
    let page = 1;

    for (;;) {
        const separator = endpoint.includes("?") ? "&" : "?";

        const data = await fetchFromGitHub<T[]>(
            `${endpoint}${separator}per_page=100&page=${page}`,
            cacheTimeSeconds,
        );

        if (!Array.isArray(data) || data.length === 0) {
            break;
        }

        results.push(...data);

        if (data.length < 100) {
            break;
        }

        page++;
    }

    return results;
}

/**
 * Fetch only one item from a paginated GitHub endpoint
 * and determine the total count from GitHub's Link header.
 *
 * Requires an endpoint that returns an array.
 */
export async function fetchGitHubCount(
    endpoint: string,
    cacheTimeSeconds: number = 300,
): Promise<number> {
    const cacheKey = `count:${endpoint}`;
    const cacheTime = cacheTimeSeconds * 1000;

    const cached = cache.get(cacheKey) as CacheEntry<number> | undefined;

    if (cached && Date.now() - cached.timestamp < cacheTime) {
        return cached.data;
    }

    try {
        const separator = endpoint.includes("?") ? "&" : "?";
        const url = `https://api.github.com/${endpoint.replace(/^\/+/, "")}${separator}per_page=1`;

        const response = await fetch(url, {
            headers: {
                Accept: "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
                "User-Agent": "OpenMarch-Website",
            },
        });

        if (response.status === 202) {
            throw new GitHubPendingError(endpoint);
        }

        if (!response.ok) {
            throw new Error(
                `GitHub API request failed: ${response.status} ${response.statusText}`,
            );
        }

        const data = await response.json();

        const linkHeader = response.headers.get("Link");

        // If GitHub provides a last page, its page number
        // is our total count because per_page=1.
        const lastLink = linkHeader
            ?.split(",")
            .find((link) => link.includes('rel="last"'));

        let count = 0;

        if (lastLink) {
            const match = lastLink.match(/<([^>]+)>/);

            if (match) {
                const lastPage = new URL(match[1]).searchParams.get("page");
                count = Number(lastPage);
            }
        } else {
            // No pagination means zero or one result.
            count = Array.isArray(data) ? data.length : 0;
        }

        cache.set(cacheKey, {
            data: count,
            timestamp: Date.now(),
        });

        return count;
    } catch (error) {
        if (cached) {
            console.warn(
                "GitHub count request failed, returning cached data:",
                error,
            );
            return cached.data;
        }

        throw error;
    }
}

/**
 * Clear all cached data.
 */
export function clearCache(): void {
    cache.clear();
}
