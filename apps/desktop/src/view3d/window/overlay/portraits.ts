/**
 * A small picture of each performer for the looks panel: their hairstyle in
 * their own hair color and skin tone. Tinted from one sheet of every style
 * (`assets/hair-portraits/portraits.webp`, made by `view3d-web/hair/portraits.mjs`),
 * where red is how bright the hair is, green the skin and blue the uniform.
 */
import { useEffect, useState } from "react";
import sheetUrl from "../../assets/hair-portraits/portraits.webp";
import { HAIR_STYLES, type HairStyle } from "@/view3d/core/marchers/hair";

export const PORTRAIT_PX = 128;
const COLUMNS = 8;
const UNIFORM = 0x3b3f6b;
/** The sheet's light is dimmer than a picture this small wants. */
const GAIN = 1.25;

/** Turns the sheet's three channels into hair, skin and uniform, in place. */
export function tint(
    data: Uint8ClampedArray,
    hair: number,
    skin: number,
    uniform = UNIFORM,
): void {
    const parts = [hair, skin, uniform];
    for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] === 0) continue;
        const light = [data[i], data[i + 1], data[i + 2]];
        for (let c = 0; c < 3; c++) {
            const shift = 16 - c * 8;
            let sum = 0;
            for (let p = 0; p < 3; p++)
                sum += (light[p] / 255) * ((parts[p] >> shift) & 255);
            data[i + c] = sum * GAIN;
        }
    }
}

let sheet: Promise<ImageBitmap> | null = null;
const loadSheet = () =>
    (sheet ??= (async () => {
        const image = new Image();
        image.src = sheetUrl;
        await image.decode();
        return await createImageBitmap(image);
    })());

const made = new Map<string, string>();

const keyOf = (style: HairStyle, hair: number, skin: number) =>
    `${style}:${hair}:${skin}`;

async function portrait(
    style: HairStyle,
    hair: number,
    skin: number,
): Promise<string> {
    const key = keyOf(style, hair, skin);
    const known = made.get(key);
    if (known) return known;
    const source = await loadSheet();
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = PORTRAIT_PX;
    const ctx = canvas.getContext("2d");
    if (!ctx) return "";
    const at = HAIR_STYLES.indexOf(style);
    ctx.drawImage(
        source,
        -(at % COLUMNS) * PORTRAIT_PX,
        -Math.floor(at / COLUMNS) * PORTRAIT_PX,
    );
    const pixels = ctx.getImageData(0, 0, PORTRAIT_PX, PORTRAIT_PX);
    tint(pixels.data, hair, skin);
    ctx.putImageData(pixels, 0, 0);
    const url = canvas.toDataURL();
    made.set(key, url);
    return url;
}

/** The picture's URL, or undefined while it is made. */
export function usePortrait(
    style: HairStyle,
    hair: number,
    skin: number,
): string | undefined {
    const key = keyOf(style, hair, skin);
    const [, drawn] = useState("");
    useEffect(() => {
        let current = true;
        portrait(style, hair, skin).then(
            () => current && drawn(key),
            (error: unknown) =>
                console.warn("3D View: couldn't draw a portrait", error),
        );
        return () => {
            current = false;
        };
    }, [key, style, hair, skin]);
    return made.get(key);
}
