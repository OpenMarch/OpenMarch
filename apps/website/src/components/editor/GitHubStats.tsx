import { useState, useEffect } from "react";
import { fetchFromGitHub, fetchGitHubCount } from "@/utils/gitHubApi";
import { SealWarningIcon } from "@phosphor-icons/react";
import { Button, Skeleton } from "@openmarch/ui";

interface GitHubContributor {
    login?: string;
    avatar_url: string;
    html_url: string;
    contributions: number;
}

interface GitHubSearchResponse {
    total_count: number;
}

interface Contributor {
    username: string;
    avatar: string;
}

interface GitHubStatsData {
    year: number;
    totalContributors: number;
    commits: number;
    mergedPRs: number;
    topContributors: Contributor[];
}

const OWNER = "OpenMarch";
const REPO = "OpenMarch";
const CACHE_TIME = 600;

export default function GitHubStats() {
    const [stats, setStats] = useState<GitHubStatsData | null>(null);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);

    async function fetchAllPages<T>(endpoint: string): Promise<T[]> {
        const results: T[] = [];
        let page = 1;

        for (;;) {
            const data = await fetchFromGitHub<T[]>(
                `${endpoint}&per_page=100&page=${page}`,
                600,
            );

            results.push(...data);

            if (data.length < 100) break;

            page++;
        }

        return results;
    }

    const fetchStats = async () => {
        try {
            setLoading(true);
            setError(null);

            const year = new Date().getUTCFullYear();
            const repo = `repos/${OWNER}/${REPO}`;

            const since = `${year}-01-01`;
            const until = `${year}-12-31`;

            const [contributors, totalContributors, commits, prResults] =
                await Promise.all([
                    // Only fetch the first 100 contributors
                    fetchFromGitHub<GitHubContributor[]>(
                        `${repo}/contributors?anon=1&per_page=100`,
                        CACHE_TIME,
                    ).then((contributors) =>
                        contributors.filter(
                            (contributor) =>
                                contributor.login !== "dependabot[bot]",
                        ),
                    ),

                    // Get total contributor count from pagination headers
                    fetchGitHubCount(`${repo}/contributors?anon=1`, CACHE_TIME),

                    // Get commit count without downloading all commits
                    fetchGitHubCount(
                        `${repo}/commits?since=${since}T00:00:00Z&until=${year + 1}-01-01T00:00:00Z`,
                        CACHE_TIME,
                    ),

                    // GitHub Search API already provides total_count
                    fetchFromGitHub<GitHubSearchResponse>(
                        `search/issues?q=${encodeURIComponent(
                            `repo:${OWNER}/${REPO} is:pr is:merged merged:${since}..${until}`,
                        )}&per_page=1`,
                        CACHE_TIME,
                    ),
                ]);

            const topContributors = contributors
                .filter(
                    (
                        contributor,
                    ): contributor is GitHubContributor & {
                        login: string;
                    } => Boolean(contributor.login),
                )
                .slice(0, 12)
                .map((contributor) => ({
                    username: contributor.login,
                    avatar: contributor.avatar_url,
                }));

            setStats({
                year,
                totalContributors,
                commits,
                mergedPRs: prResults.total_count,
                topContributors,
            });
        } catch (err) {
            setError(
                err instanceof Error
                    ? err.message
                    : "Failed to fetch GitHub statistics",
            );

            console.error("Error fetching GitHub statistics:", err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        void fetchStats();
    }, []);

    return (
        <section
            id="github-stats"
            className="flex w-full flex-col items-center gap-12"
        >
            <h2 className="text-h1 max-[950px]:text-h2 max-[520px]:text-h3 text-center">
                Open source, community based core
            </h2>

            {loading ? (
                <>
                    {/* Top contributors */}
                    <div className="grid w-full grid-cols-12 place-items-center gap-x-8 gap-y-24 max-[768px]:grid-cols-4 max-[520px]:grid-cols-3 max-[520px]:gap-x-16">
                        {Array.from({ length: 12 }).map((_, i) => (
                            <div
                                className="size-48 self-center rounded-full"
                                key={i}
                            >
                                <Skeleton />
                            </div>
                        ))}
                    </div>

                    {/* Statistics */}
                    <div className="h-24 w-128">
                        <Skeleton className="h-5 w-56" />
                    </div>
                </>
            ) : error ? (
                <div className="flex w-full flex-col items-center gap-8">
                    <SealWarningIcon size={24} className="text-red" />

                    <p className="text-sub text-text">
                        Error loading GitHub statistics: {error}
                    </p>

                    <Button
                        variant="red"
                        size="compact"
                        onClick={() => void fetchStats()}
                    >
                        Try Again
                    </Button>
                </div>
            ) : stats ? (
                <>
                    {/* Top contributors */}
                    <div className="grid w-full grid-cols-12 place-items-center gap-x-8 gap-y-24 max-[768px]:grid-cols-4 max-[520px]:grid-cols-3 max-[520px]:gap-x-16">
                        {stats.topContributors.map((contributor) => (
                            <a
                                key={contributor.username}
                                href={`https://github.com/${contributor.username}`}
                                target="_blank"
                                rel="noopener noreferrer"
                            >
                                <img
                                    src={contributor.avatar}
                                    alt={`${contributor.username}'s GitHub avatar`}
                                    loading="lazy"
                                    className="size-48 rounded-full"
                                />
                            </a>
                        ))}
                    </div>
                    {/* Statistics */}
                    <div className="flex gap-24 max-[768px]:flex-col max-[768px]:items-center max-[768px]:gap-8">
                        <p className="font-mono max-[768px]:text-center">
                            <span className="text-accent">
                                {stats.totalContributors.toLocaleString()}
                            </span>
                            &nbsp;Contributors
                        </p>

                        <p className="font-mono max-[768px]:text-center">
                            <span className="text-accent">
                                {stats.commits.toLocaleString()}
                            </span>
                            &nbsp;Commits in {stats.year}
                        </p>

                        <p className="font-mono max-[768px]:text-center">
                            <span className="text-accent">
                                {stats.mergedPRs.toLocaleString()}
                            </span>
                            &nbsp;Merged PRs in {stats.year}
                        </p>
                    </div>
                    <a
                        href="https://github.com/OpenMarch/OpenMarch"
                        target="_blank"
                        rel="noreferrer noopener"
                    >
                        <Button>Find us on GitHub</Button>
                    </a>
                </>
            ) : null}
        </section>
    );
}
