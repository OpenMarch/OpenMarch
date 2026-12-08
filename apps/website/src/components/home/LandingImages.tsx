import { useEffect, useState } from "react";
import { Switch } from "@openmarch/ui";
import fullscreenDark from "@/assets/desktop/perdark.png";
import fullscreenLight from "@/assets/desktop/perlight.png";
import editorDark from "@/assets/desktop/landerdark.png";
import editorLight from "@/assets/desktop/landerlight.png";

export default function LandingImages() {
    const [showFullscreen, setShowFullscreen] = useState(false);

    useEffect(() => {
        const timeout = window.setTimeout(() => setShowFullscreen(true), 2000);
        return () => window.clearTimeout(timeout);
    }, []);

    return (
        <>
            <div className="flex items-center gap-12">
                <h3 className="text-h4">Editor</h3>
                <Switch
                    aria-label="Show fullscreen view"
                    checked={showFullscreen}
                    onCheckedChange={setShowFullscreen}
                />
                <h3 className="text-h4">3D Preview</h3>
            </div>
            <div className="relative aspect-1578/950">
                <div
                    aria-hidden={showFullscreen}
                    className={`absolute inset-0 transition-opacity duration-400 ease-out ${showFullscreen ? "opacity-0" : "opacity-100"}`}
                >
                    <img
                        src={editorDark.src}
                        alt="Editor Screenshot"
                        width={1578}
                        height={950}
                        className="border-stroke rounded-6 z-30 hidden aspect-1578/950 w-full border dark:block"
                    />
                    <img
                        src={editorLight.src}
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
                        src={fullscreenDark.src}
                        alt="Fullscreen Screenshot"
                        width={1578}
                        height={950}
                        className="border-stroke rounded-6 z-30 hidden aspect-1578/950 w-full border dark:block"
                    />
                    <img
                        src={fullscreenLight.src}
                        alt="Fullscreen Screenshot"
                        width={1578}
                        height={950}
                        className="border-stroke rounded-6 z-30 block aspect-1578/950 w-full border dark:hidden"
                    />
                </div>
            </div>
        </>
    );
}
