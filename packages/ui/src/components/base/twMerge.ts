import { extendTailwindMerge } from "tailwind-merge";

/**
 * `twMerge` that knows this theme's font sizes (`text-body`, `text-sub`, `text-h5`, ...).
 * The stock one reads them as text colors, so `text-body text-text` kept only the color and a
 * control rendered at the size of whatever it sat in (16 px in most windows) instead of
 * `text-body`. With these as font sizes, a size and a color both survive, and a size passed
 * through `className` replaces the control's own.
 */
export const twMerge = extendTailwindMerge({
    extend: {
        classGroups: {
            "font-size": [
                {
                    text: [
                        "micro",
                        "sub",
                        "body",
                        "h5",
                        "h4",
                        "h3",
                        "h2",
                        "h1",
                    ],
                },
            ],
        },
    },
});
