/**
 * The show's music in the playback engine: the selected file read, decoded and sent once, and
 * where it goes sent again each time it moves, which reads and copies nothing. Also the waveform
 * lane's envelope, joined again from the music's loudness each time it moves.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import type AudioFile from "@/global/classes/AudioFile";
import { recordingClip } from "@/timeline/audioClips";
import { clipsEnvelope } from "@/timeline/audioEnvelope";
import type { StretchMessage } from "@/timeline/timeStretchMessages";
import { readMusic, type LoadedMusic } from "./readMusic";

/** The music last read, but for its samples, which the engine has */
interface Music extends Omit<LoadedMusic, "channels"> {
    /** The audio file's id, which the engine holds the samples under */
    key: number;
}

/** Where the music goes and how long the show is: a change to these reads nothing again */
interface Placement {
    offsetSeconds: number;
    minimumDuration: number;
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
    const [failed, setFailed] = useState(false);
    const [music, setMusic] = useState<Music | null>(null);
    // The recording the engine has
    const sourceRef = useRef<number | null>(null);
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

    // Another engine has none of it. The envelope stays until the file is read again
    useEffect(
        () => () => {
            sourceRef.current = null;
            loadedFileId.current = null;
            setLoaded(false);
        },
        [engine],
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

        // Has the engine drop the recording it had, when `next` isn't the same one
        const replaceSource = (next: number | null) => {
            const before = sourceRef.current;
            if (before !== null && before !== next)
                engine.send({ type: "removeSource", key: before });
            sourceRef.current = next;
        };

        // Music that can't play is silent: Play still runs the show and its metronome, and the
        // music and waveform of the file before it go away
        const playWithoutMusic = (error: unknown) => {
            console.error("Audio decode error", error);
            if (reportedFileId.current !== key) onUnreadableRef.current();
            reportedFileId.current = key;
            loadedFileId.current = key;
            replaceSource(null);
            setMusic(null);
            unread.current = asked;
            setFailed(true);
            setLoaded(true);
            setProcessing(false);
        };

        const cancel = readMusic(
            audioContext,
            selectedAudioFile,
            asked.minimumDuration,
            {
                decoding: () => setProcessing(true),
                loaded: ({ channels, ...measured }) => {
                    replaceSource(key);
                    engine.send(
                        { type: "source", key, channels },
                        channels.map((c) => c.buffer as ArrayBuffer),
                    );
                    setMusic({ key, ...measured });
                    loadedFileId.current = key;
                    setLoaded(true);
                    setProcessing(false);
                },
                unplayable: playWithoutMusic,
                // A failed read of the file already loaded keeps its music. Another file's
                // must not play on under this one's name
                unread: (error) => {
                    if (loadedFileId.current !== key) playWithoutMusic(error);
                    else console.error("Audio read error", error);
                },
            },
        );

        return () => {
            cancel();
            setProcessing(false);
        };
    }, [audioContext, engine, selectedAudioFile, ready, retries]);

    // A file that couldn't be read is tried again after an offset or length change
    useEffect(() => {
        if (!unread.current || unread.current === placement) return;
        unread.current = null;
        setRetries((n) => n + 1);
    }, [placement]);

    // Moving the music sends only where it goes
    useEffect(() => {
        // A new engine gets these before the file is read for it again: silent until then
        if (engine && music)
            engine.send({
                type: "clips",
                clips: [recordingClip(music.key, offsetSeconds)],
            });
    }, [engine, music, offsetSeconds]);

    // ...and joins the envelope again
    const envelope = useMemo(
        () =>
            music &&
            clipsEnvelope({
                clips: [recordingClip(music.key, offsetSeconds)],
                recordings: new Map([[music.key, music.loudness]]),
                sampleRate: music.sampleRate,
                minimumDuration,
            }),
        [music, offsetSeconds, minimumDuration],
    );

    return { loaded, processing, envelope, failed };
}
