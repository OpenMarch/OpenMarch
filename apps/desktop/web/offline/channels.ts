/**
 * Channels whose builds keep themselves on the person's device and work offline (ADR 0028), each
 * with the branch its site is built from. Taking a channel out is the off switch: its next build
 * removes what earlier ones stored.
 */
const OFFLINE_CHANNELS: Record<string, string> = { nightly: "main" };

/**
 * Whether a build keeps itself on the device. `branch` is the one Cloudflare builds, undefined
 * anywhere else. Another branch's preview is a build of the same channel, but reopening it must
 * show the last push, not a stored version. A branch with "offline" in its name keeps itself
 * too, to try this out.
 */
export const worksOffline = (channel: string, branch: string | undefined) =>
    channel in OFFLINE_CHANNELS &&
    (branch === undefined ||
        branch === OFFLINE_CHANNELS[channel] ||
        branch.includes("offline"));
