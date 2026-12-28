import { useIsPlaying } from "@/context/IsPlayingContext";
import { ClockIcon } from "@phosphor-icons/react";
import { useLayoutEffect, useMemo, useRef } from "react";
import { useTolgee } from "@tolgee/react";
import { getLivePlaybackPosition } from "@/components/timeline/audio/AudioPlayer";
import { useSelectedPage } from "@/context/SelectedPageContext";

/** The language's decimal separator ("." in English, "," in French) */
export const decimalSeparator = (language: string | undefined): string =>
    new Intl.NumberFormat(language ?? "en")
        .formatToParts(1.5)
        .find((part) => part.type === "decimal")?.value ?? ".";

/** A time in MM:SS.mmm, with `decimal` before the milliseconds */
export const formatTime = (seconds: number, decimal = ".") => {
    const ms = Math.floor((seconds % 1) * 1000);
    const totalSeconds = Math.floor(seconds);
    const minutes = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${minutes.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}${decimal}${ms.toString().padStart(3, "0")}`;
};

/**
 * Live clock component that displays the current playback position. While paused it shows
 * `pausedSeconds` when given (timeline mode passes the time at the playhead, UI-12), else the
 * selected page's end.
 */
export function AudioClock({ pausedSeconds }: { pausedSeconds?: number }) {
    const { isPlaying } = useIsPlaying()!;
    const { selectedPage } = useSelectedPage()!;
    const pausedTime =
        pausedSeconds ??
        (selectedPage?.timestamp ?? 0) + (selectedPage?.duration ?? 0);
    const roomRef = useRef<HTMLSpanElement>(null);
    const textRef = useRef<HTMLSpanElement>(null);
    const language = useTolgee(["language"]).getLanguage();
    const decimal = useMemo(() => decimalSeparator(language), [language]);

    // The text is written here, before paint: while playing, every animation frame, without
    // re-rendering the clock or the transport around it
    useLayoutEffect(() => {
        const text = textRef.current;
        const room = roomRef.current;
        if (!text || !room) return;
        const write = (seconds: number) => {
            const next = formatTime(seconds, decimal);
            if (text.textContent === next) return;
            text.textContent = next;
            // Only a time with more digits (100 minutes) changes how wide the clock is
            const digits = next.replace(/\d/g, "0");
            if (room.dataset.room !== digits) room.dataset.room = digits;
        };
        if (!isPlaying) {
            write(pausedTime);
            return;
        }
        let rafId = 0;
        const update = () => {
            write(getLivePlaybackPosition());
            rafId = requestAnimationFrame(update);
        };
        update();
        return () => cancelAnimationFrame(rafId);
    }, [isPlaying, pausedTime, decimal]);

    return (
        <div className="text-text flex items-center gap-6">
            <ClockIcon size={14} />
            {/* An unseen time in the same digits takes the room, and the time shown is laid out by
                itself over it: writing it every frame then doesn't lay out the timeline again */}
            <span
                ref={roomRef}
                className="text-sub relative font-mono before:invisible before:content-[attr(data-room)]"
            >
                <span
                    ref={textRef}
                    className="absolute inset-0 whitespace-nowrap contain-layout contain-size"
                />
            </span>
        </div>
    );
}
