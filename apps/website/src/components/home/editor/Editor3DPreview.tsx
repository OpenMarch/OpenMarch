import { useState } from "react";
import { Switch } from "@openmarch/ui";

interface Props {
    indoorSrc: string;
    outdoorSrc: string;
}

export default function Editor3DPreview({ indoorSrc, outdoorSrc }: Props) {
    const [outdoor, setOutdoor] = useState(false);
    return (
        <div className="rounded-6 border-stroke bg-fg-1 flex flex-col gap-16 border p-16 max-[600px]:p-8">
            <div className="flex items-center justify-between gap-12 max-[640px]:flex-col max-[640px]:items-center">
                <h2 className="text-h2 max-[640px]:text-h3 max-[640px]:text-center">
                    Preview your drill in 3D from the stands
                </h2>
                <div className="flex shrink-0 items-center gap-8">
                    <span className="text-h4">Indoor</span>
                    <Switch
                        aria-label="Show outdoor 3D preview"
                        checked={outdoor}
                        onCheckedChange={setOutdoor}
                    />
                    <span className="text-h4">Outdoor</span>
                </div>
            </div>
            <div
                aria-label={
                    outdoor ? "Outdoor 3D preview" : "Indoor 3D preview"
                }
                role="img"
                className="rounded-6 aspect-1696/644 w-full bg-cover bg-center transition-[background-image] duration-300"
                style={{
                    backgroundImage: `url(${outdoor ? outdoorSrc : indoorSrc})`,
                }}
            />
        </div>
    );
}
