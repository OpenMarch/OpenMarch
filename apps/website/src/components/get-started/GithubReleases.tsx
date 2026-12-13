import { useState, useEffect } from "react";
import { fetchFromGitHub } from "@/utils/gitHubApi";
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
    url: string;
    contributions: number;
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
const CACHE_TIME = 600; // 10 minutes

export default function GitHubStats() {
    const [stats, setStats] = useState<GitHubStatsData | null>(null);
    const [loading, setLoading] = useState<boolean>(true);
    const [error, setError] = useState<string | null>(null);

    const fetchStats = async () => {
        try {
            setLoading(true);
            setError(null);

            const year = new Date().getUTCFullYear();
            const repo = `repos/${OWNER}/${REPO}`;

            const since = `${year}-01-01`;
            const until = `${year}-12-31`;

            // Fetch all contributor pages
            const contributors: GitHubContributor[] = [];
            let page = 1;

            for (;;) {
                const data = await fetchFromGitHub<GitHubContributor[]>(
                    `${repo}/contributors?anon=1&per_page=100&page=${page}`,
                    CACHE_TIME,
                );

                contributors.push(...data);

                if (data.length < 100) break;

                page++;
            }

            // Count commits and merged PRs using GitHub Search API
            const [commitResults, prResults] = await Promise.all([
                fetchFromGitHub<GitHubSearchResponse>(
                    `search/commits?q=${encodeURIComponent(
                        `repo:${OWNER}/${REPO} committer-date:${since}..${until}`,
                    )}&per_page=1`,
                    CACHE_TIME,
                ),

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
                    url: contributor.html_url,
                    contributions: contributor.contributions,
                }));

            setStats({
                year,
                totalContributors: contributors.length,
                commits: commitResults.total_count,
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
        <section id="github-stats" className="flex w-full flex-col gap-12">
            <h2 className="text-h2 max-[520px]:text-h3">OpenMarch Community</h2>

            {loading ? (
                <div
                    className="flex w-full flex-col gap-8"
                    role="status"
                    aria-label="Loading GitHub statistics"
                >
                    <div className="grid grid-cols-3 gap-8 max-[520px]:grid-cols-1">
                        {Array.from({ length: 3 }).map((_, index) => (
                            <div
                                key={index}
                                className="border-stroke rounded-6 flex flex-col gap-8 border p-12"
                            >
                                <Skeleton className="h-32 w-64" />
                                <Skeleton className="h-20 w-96" />
                            </div>
                        ))}
                    </div>

                    <div className="flex flex-col gap-8">
                        <Skeleton className="h-28 w-192" />

                        <div className="grid grid-cols-6 gap-8 max-[768px]:grid-cols-4 max-[520px]:grid-cols-3">
                            {Array.from({ length: 12 }).map((_, index) => (
                                <div
                                    key={index}
                                    className="flex flex-col items-center gap-8 p-8"
                                >
                                    <Skeleton className="h-56 w-56 rounded-full" />
                                    <Skeleton className="h-16 w-64" />
                                </div>
                            ))}
                        </div>
                    </div>
                </div>
            ) : error ? (
                <div className="flex w-full flex-col gap-8">
                    <SealWarningIcon size={32} className="text-red" />

                    <p className="text-body text-text">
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
                    {/* Statistics */}
                    <div className="grid grid-cols-3 gap-8 max-[520px]:grid-cols-1">
                        <div className="border-stroke rounded-6 flex flex-col gap-4 border p-12">
                            <span className="text-h2">
                                {stats.totalContributors.toLocaleString()}
                            </span>
                            <span className="text-body text-text-subtitle">
                                Contributors
                            </span>
                        </div>

                        <div className="border-stroke rounded-6 flex flex-col gap-4 border p-12">
                            <span className="text-h2">
                                {stats.commits.toLocaleString()}
                            </span>
                            <span className="text-body text-text-subtitle">
                                Commits in {stats.year}
                            </span>
                        </div>

                        <div className="border-stroke rounded-6 flex flex-col gap-4 border p-12">
                            <span className="text-h2">
                                {stats.mergedPRs.toLocaleString()}
                            </span>
                            <span className="text-body text-text-subtitle">
                                Merged PRs in {stats.year}
                            </span>
                        </div>
                    </div>

                    {/* Top contributors */}
                    <div className="flex flex-col gap-8">
                        <h3 className="text-h4">Top Contributors</h3>

                        <div className="grid grid-cols-6 gap-8 max-[768px]:grid-cols-4 max-[520px]:grid-cols-3">
                            {stats.topContributors.map((contributor) => (
                                <a
                                    key={contributor.username}
                                    href={contributor.url}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    title={`${contributor.contributions.toLocaleString()} contributions`}
                                    className="rounded-6 hover:bg-fg-1 flex min-w-0 flex-col items-center gap-4 p-8 text-center transition-colors"
                                >
                                    <img
                                        src={contributor.avatar}
                                        alt={`${contributor.username}'s GitHub avatar`}
                                        loading="lazy"
                                        className="h-56 w-56 rounded-full"
                                    />

                                    <span className="text-body w-full truncate">
                                        {contributor.username}
                                    </span>

                                    <span className="text-caption text-text-subtitle">
                                        {contributor.contributions.toLocaleString()}{" "}
                                        contributions
                                    </span>
                                </a>
                            ))}
                        </div>
                    </div>
                </>
            ) : null}
        </section>
    );
}
