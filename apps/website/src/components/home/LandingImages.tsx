import { useEffect, useState } from "react";
import { Switch } from "@openmarch/ui";

import fieldDark from "@/assets/editor/field.dark.png";
import fieldLight from "@/assets/editor/field.light.png";
import threeDsideline from "@/assets/editor/3d/sideline.png";

export default function LandingImages() {
    const [showFullscreen, setShowFullscreen] = useState(false);

    useEffect(() => {
        const timeout = window.setTimeout(() => setShowFullscreen(true), 1250);
        return () => window.clearTimeout(timeout);
    }, []);

    return (
        <>
            <div className="motion-preset-fade-lg motion-duration-300 flex items-center gap-12">
                <h3 className="text-h4">Editor</h3>
                <Switch
                    aria-label="Show fullscreen view"
                    checked={showFullscreen}
                    onCheckedChange={setShowFullscreen}
                />
                <h3 className="text-h4">3D Preview</h3>
            </div>
            <div className="motion-preset-fade-lg motion-delay-150 motion-duration-300 relative aspect-1578/950">
                <div
                    aria-hidden={showFullscreen}
                    className={`absolute inset-0 transition-opacity duration-400 ease-out ${showFullscreen ? "opacity-0" : "opacity-100"}`}
                >
                    <img
                        src={fieldDark.src}
                        alt="Editor Screenshot"
                        width={1578}
                        height={950}
                        className="border-stroke rounded-6 z-30 hidden aspect-1578/950 w-full border dark:block"
                    />
                    <img
                        src={fieldLight.src}
                        alt="Editor Screenshot"
                        width={1578}
                        height={950}
                        className="border-stroke rounded-6 z-30 block aspect-1578/950 w-full border dark:hidden"
                    />
                </div>
                <div
                    aria-hidden={!showFullscreen}
                    className={`absolute inset-0 transition-opacity duration-400 ease-out ${showFullscreen ? "opacity-100" : "opacity-0"}`}
                >
                    <img
                        src={threeDsideline.src}
                        alt="3D stadium screenshot"
                        width={1578}
                        height={950}
                        className="border-stroke rounded-6 z-30 aspect-1578/950 w-full border"
                    />
                </div>
            </div>
        </>
    );
}
