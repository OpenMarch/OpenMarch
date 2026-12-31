/**
 * The show's music in the playback engine: the selected file read, decoded and sent once, and
 * where it goes sent again each time it moves, which reads and copies nothing. Also the waveform
 * lane's envelope, measured by a worker that lives as long as the music does.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type AudioFile from "@/global/classes/AudioFile";
import { recordingClip } from "@/timeline/audioClips";
import type { AudioEnvelope } from "@/timeline/audioEnvelope";
import type { StretchMessage } from "@/timeline/timeStretchMessages";
import type { EnvelopeRequest } from "@/workers/audioEnvelope.worker";
import { readMusic, type Placement } from "./readMusic";

/** The music the engine has, and the worker that keeps its loudness */
interface Music {
    /** The audio file's id, which the engine and the worker hold its samples under */
    key: number;
    worker: Worker;
    /** Where it was to go when it was read, which its first envelope is for */
    measured: Placement;
}

interface Engine {
    send: (message: StretchMessage, transfer?: Transferable[]) => void;
}

// eslint-disable-next-line max-lines-per-function
export function useShowMusic({
    audioContext,
    engine,
    selectedAudioFile,
    ready,
    offsetSeconds,
    minimumDuration,
    onUnreadable,
}: {
    audioContext: Pick<AudioContext, "decodeAudioData"> | null;
    engine: Engine | null;
    selectedAudioFile: AudioFile | null;
    /** The show's length is known. Silence standing in for no music is made that long */
    ready: boolean;
    offsetSeconds: number;
    /** The envelope runs at least this long */
    minimumDuration: number;
    /** The music can't be played. Once for a file */
    onUnreadable: () => void;
}) {
    // The engine has the music, or plays it as silence
    const [loaded, setLoaded] = useState(false);
    const [processing, setProcessing] = useState(false);
    const [envelope, setEnvelope] = useState<AudioEnvelope | null>(null);
    const [failed, setFailed] = useState(false);
    const [music, setMusic] = useState<Music | null>(null);
    const musicRef = useRef<Music | null>(null);
    // The file whose music the engine has, or plays as silence
    const loadedFileId = useRef<number | null>(null);

    const placement = useMemo(
        () => ({ offsetSeconds, minimumDuration }),
        [offsetSeconds, minimumDuration],
    );
    const placementRef = useRef(placement);
    const onUnreadableRef = useRef(onUnreadable);
    useEffect(() => {
        placementRef.current = placement;
        onUnreadableRef.current = onUnreadable;
    }, [placement, onUnreadable]);

    // Takes `next` as the music, ending the worker of the one before
    const keep = useCallback((next: Music | null) => {
        if (musicRef.current?.worker !== next?.worker)
            musicRef.current?.worker.terminate();
        musicRef.current = next;
        setMusic(next);
    }, []);

    // Another engine has none of it
    useEffect(
        () => () => {
            keep(null);
            loadedFileId.current = null;
            setLoaded(false);
        },
        [engine, keep],
    );

    // The file already reported as one that can't play: one message is enough however often it
    // is tried again
    const reportedFileId = useRef<number | null>(null);
    useEffect(() => {
        reportedFileId.current = null;
    }, [selectedAudioFile?.id]);
    // Set while the selected file couldn't be read, to where it was to go
    const unread = useRef<Placement | null>(null);
    const [retries, setRetries] = useState(0);

    // Reads and sends the selected file's music
    useEffect(() => {
        if (!audioContext || !engine || !selectedAudioFile || !ready) return;
        const key = selectedAudioFile.id;
        const asked = placementRef.current;
        unread.current = null;

        // Lets the engine drop the file before, once it isn't `next`
        const removeBefore = (next: number | null) => {
            const before = musicRef.current;
            if (before && before.key !== next)
                engine.send({ type: "removeSource", key: before.key });
        };

        // Music that can't play is silent: Play still runs the show and its metronome, and the
        // music and waveform of the file before it go away
        const playWithoutMusic = (error: unknown) => {
            console.error("Audio decode error", error);
            if (reportedFileId.current !== key) onUnreadableRef.current();
            reportedFileId.current = key;
            loadedFileId.current = key;
            removeBefore(null);
            keep(null);
            unread.current = asked;
            setEnvelope(null);
            setFailed(true);
            setLoaded(true);
            setProcessing(false);
        };

        const cancel = readMusic(audioContext, selectedAudioFile, asked, {
            decoding: () => setProcessing(true),
            loaded: (worker, { channels, envelope }) => {
                removeBefore(key);
                engine.send(
                    { type: "source", key, channels },
                    channels.map((c) => c.buffer as ArrayBuffer),
                );
                keep({ key, worker, measured: asked });
                // If the music moved while it was read, the measure that follows is the one to show
                if (asked === placementRef.current) setEnvelope(envelope);
                loadedFileId.current = key;
                setLoaded(true);
                setProcessing(false);
            },
            measured: setEnvelope,
            unplayable: playWithoutMusic,
            // A failed read of the file already loaded keeps its music. Another file's must
            // not play on under this one's name
            unread: (error) => {
                if (loadedFileId.current !== key) playWithoutMusic(error);
                else console.error("Audio read error", error);
            },
        });

        return () => {
            cancel();
            setProcessing(false);
        };
    }, [audioContext, engine, selectedAudioFile, ready, retries, keep]);

    // A file that couldn't be read is tried again after an offset or length change
    useEffect(() => {
        if (!unread.current || unread.current === placement) return;
        unread.current = null;
        setRetries((n) => n + 1);
    }, [placement]);

    // Moving the music sends only where it goes
    useEffect(() => {
        if (engine && music)
            engine.send({
                type: "clips",
                clips: [recordingClip(music.key, offsetSeconds)],
            });
    }, [engine, music, offsetSeconds]);

    // ...and measures the envelope again
    useEffect(() => {
        if (!music || music.measured === placement) return;
        const request: EnvelopeRequest = {
            type: "measure",
            clips: [recordingClip(music.key, placement.offsetSeconds)],
            minimumDuration: placement.minimumDuration,
        };
        music.worker.postMessage(request);
    }, [music, placement]);

    return { loaded, processing, envelope, failed };
}
