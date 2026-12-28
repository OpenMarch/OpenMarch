import { useEffect, useRef, useState } from "react";
import { Switch } from "@openmarch/ui";

interface Props {
    /** The editor in the dark theme, resized for the page (Landing.astro) */
    editorDarkSrc: string;
    /** The editor in the light theme */
    editorLightSrc: string;
    /** The show in the 3D View */
    previewSrc: string;
}

export default function LandingImages({
    editorDarkSrc,
    editorLightSrc,
    previewSrc,
}: Props) {
    const [showFullscreen, setShowFullscreen] = useState(false);

    const autoSwitch = useRef<number | undefined>(undefined);

    useEffect(() => {
        autoSwitch.current = window.setTimeout(
            () => setShowFullscreen(true),
            1250,
        );
        return () => window.clearTimeout(autoSwitch.current);
    }, []);

    return (
        <div className="motion-preset-fade-lg motion-delay-350 motion-duration-300 relative aspect-1578/950">
            <div
                role="img"
                aria-label="The OpenMarch Editor"
                aria-hidden={showFullscreen}
                className={`rounded-8 absolute inset-0 overflow-hidden bg-cover bg-center transition-opacity duration-400 ease-out ${showFullscreen ? "opacity-0" : "opacity-100"}`}
                style={{ backgroundImage: `url(${editorLightSrc})` }}
            >
                <div
                    aria-hidden="true"
                    className="absolute inset-0 hidden bg-cover bg-center dark:block"
                    style={{ backgroundImage: `url(${editorDarkSrc})` }}
                />
            </div>
            <div
                role="img"
                aria-label="The same show in the 3D View"
                aria-hidden={!showFullscreen}
                className={`rounded-8 absolute inset-0 overflow-hidden bg-cover bg-center transition-opacity duration-400 ease-out ${showFullscreen ? "opacity-100" : "opacity-0"}`}
                style={{ backgroundImage: `url(${previewSrc})` }}
            ></div>
            <div className="border-stroke bg-modal backdrop-blur-32 absolute bottom-8 left-8 z-30 flex items-center gap-8 rounded-full border px-16 py-8 shadow-lg">
                <span className="text-body text-text">Editor</span>
                <Switch
                    aria-label="Show 3D preview"
                    checked={showFullscreen}
                    onCheckedChange={(checked) => {
                        window.clearTimeout(autoSwitch.current);
                        setShowFullscreen(checked);
                    }}
                />
                <span className="text-body text-text">3D Preview</span>
            </div>
        </div>
    );
}
