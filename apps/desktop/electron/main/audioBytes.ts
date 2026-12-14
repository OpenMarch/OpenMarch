/**
 * What `audio:insertBytes` accepts: music the renderer already holds, stored without a file
 * picker. The channel exists because a drill package carries its own music: the renderer has the
 * bytes once the drill is read, so asking the user to find the same file again would be a
 * needless step, and the file may not exist on disk at all. The desktop handler
 * (`electron/main/index.ts`) and the web handler (`web/renderer/handlers.ts`) both check through
 * here, so they refuse the same things the same way.
 */

const MB = 1024 * 1024;

/**
 * The largest music `audio:insertBytes` stores, in bytes: 200 MB. Well past a show's music (an
 * uncompressed WAV of 15 minutes is about 150 MB), and the whole file crosses IPC in one message
 * and is kept in the show file, so anything larger is refused rather than stored.
 */
export const MAX_AUDIO_BYTES = 200 * MB;

/** A refusal, as a translation key and its params, for the handler to word */
export type AudioBytesCheck =
    | { ok: true; name: string; data: Uint8Array }
    | {
          ok: false;
          messageKey: "audio.insert.invalidAudio" | "audio.insert.tooLarge";
          params: Record<string, number>;
      };

/**
 * Whether `audio` is a name and bytes no larger than `limit`. The renderer is not trusted to send
 * the shape the preload declares, so anything else is refused as unreadable.
 */
export function checkAudioBytes(
    audio: unknown,
    limit: number = MAX_AUDIO_BYTES,
): AudioBytesCheck {
    const name: unknown = (audio as { name?: unknown } | null)?.name;
    const data: unknown = (audio as { data?: unknown } | null)?.data;
    if (typeof name !== "string" || !(data instanceof Uint8Array))
        return {
            ok: false,
            messageKey: "audio.insert.invalidAudio",
            params: {},
        };
    if (data.byteLength > limit)
        return {
            ok: false,
            messageKey: "audio.insert.tooLarge",
            params: { limit: Math.round(limit / MB) },
        };
    return { ok: true, name, data };
}
