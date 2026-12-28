import {
    BufferAttribute,
    DataTexture,
    DoubleSide,
    DynamicDrawUsage,
    InstancedBufferAttribute,
    InstancedBufferGeometry,
    LinearFilter,
    LinearMipmapLinearFilter,
    Mesh,
    RedFormat,
    ShaderMaterial,
    UnsignedByteType,
} from "three";

/**
 * Text as signed-distance-field (SDF) glyphs (ADR 0005 D-2): one glyph atlas
 * per font, built in the browser, and one instanced draw for every label in a
 * {@link TextBatch}. SDF glyphs stay sharp at any zoom.
 *
 * The distance field is computed with the Felzenszwalb distance transform
 * (the TinySDF approach), so there is no font build step. Units are field
 * units with y growing downward, as everywhere on the new field.
 */

const FONT_PX = 48;
const BUFFER = 8;
const RADIUS = 12;
const CUTOFF = 0.25;
const CELL = FONT_PX + BUFFER * 2;
const COLS = 16;
/** Distance-field margin kept around the ink, in atlas pixels. */
const INK_MARGIN = 5;
/**
 * A thinned label (`TextLabel.weight`) keeps its thinnest strokes at least
 * `MIN_STROKE_PX` screen pixels wide, so small text never breaks up: the
 * thinning eases off as the text gets smaller, and is gone once those
 * strokes are that thin already. `THINNEST_STROKE_EM` is the marcher label
 * font's (bold Courier New's curves), the only text drawn thinner.
 */
const THINNEST_STROKE_EM = 0.07;
const MIN_STROKE_PX = 0.8;

type Glyph = {
    /** Cell origin in the atlas, pixels. */
    x: number;
    y: number;
    /** Advance in em. */
    advance: number;
    /** The ink box plus the margin, in cell pixels (y down). Empty for a space. */
    rx: number;
    ry: number;
    rw: number;
    rh: number;
};

/** Baseline from the top of a cell, pixels. */
const BASELINE = BUFFER + Math.round(FONT_PX * 0.8);

const FIRST_CHAR = 32;
const LAST_CHAR = 126;

/**
 * The printable ASCII glyphs of one font, as a distance field. Each glyph has a fixed cell and is
 * drawn into it the first time a label uses it: a field shows few of the characters.
 */
class GlyphSheet {
    readonly width = COLS * CELL;
    readonly height: number;
    readonly data: Uint8Array<ArrayBuffer>;
    private readonly glyphs = new Map<string, Glyph>();
    private readonly ctx: CanvasRenderingContext2D;

    constructor(family: string) {
        const rows = Math.ceil((LAST_CHAR - FIRST_CHAR + 1) / COLS);
        this.height = 1 << Math.ceil(Math.log2(rows * CELL));
        this.data = new Uint8Array(this.width * this.height);

        const canvas = document.createElement("canvas");
        canvas.width = CELL;
        canvas.height = CELL;
        this.ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        this.ctx.font = fontWithSize(family, FONT_PX);
        this.ctx.textBaseline = "alphabetic";
        this.ctx.fillStyle = "black";
    }

    /** How many glyphs are drawn so far. */
    get drawn(): number {
        return this.glyphs.size;
    }

    /** The glyph, or `?`'s for a character outside the sheet. */
    glyph(ch: string): Glyph {
        const code = ch.length === 1 ? ch.charCodeAt(0) : -1;
        const known = code >= FIRST_CHAR && code <= LAST_CHAR ? ch : "?";
        return this.glyphs.get(known) ?? this.draw(known);
    }

    private draw(ch: string): Glyph {
        const { ctx, data, width } = this;
        const i = ch.charCodeAt(0) - FIRST_CHAR;
        const cx = (i % COLS) * CELL;
        const cy = Math.floor(i / COLS) * CELL;
        ctx.clearRect(0, 0, CELL, CELL);
        ctx.fillText(ch, BUFFER, BASELINE);
        const advance = ctx.measureText(ch).width / FONT_PX;
        const [ix0, iy0, ix1, iy1] = writeDistanceField(
            ctx.getImageData(0, 0, CELL, CELL).data,
            data,
            cy * width + cx,
            width,
            scratch,
        );
        const rx = Math.max(0, ix0 - INK_MARGIN);
        const ry = Math.max(0, iy0 - INK_MARGIN);
        const rw = ix1 < 0 ? 0 : Math.min(CELL, ix1 + 1 + INK_MARGIN) - rx;
        const rh = iy1 < 0 ? 0 : Math.min(CELL, iy1 + 1 + INK_MARGIN) - ry;
        const glyph = { x: cx, y: cy, advance, rx, ry, rw, rh };
        this.glyphs.set(ch, glyph);
        return glyph;
    }
}

/** Every font's sheet, kept because the field can mount several times as a show opens. */
const sheets = new Map<string, GlyphSheet>();

function glyphSheet(family: string): GlyphSheet {
    let sheet = sheets.get(family);
    if (!sheet) {
        sheet = new GlyphSheet(family);
        sheets.set(family, sheet);
    }
    return sheet;
}

/** One font's {@link GlyphSheet} as a texture. Atlases of the same font share the sheet. */
export class GlyphAtlas {
    readonly texture: DataTexture;
    private readonly sheet: GlyphSheet;
    /** The sheet's glyphs that are in the texture, or will be at its next upload. */
    private uploaded: number;

    /** @param family - a CSS font, without its size (`bold "Courier New", monospace`) */
    constructor(family: string) {
        this.sheet = glyphSheet(family);
        this.uploaded = this.sheet.drawn;
        this.texture = new DataTexture(
            this.sheet.data,
            this.sheet.width,
            this.sheet.height,
            RedFormat,
            UnsignedByteType,
        );
        this.texture.magFilter = LinearFilter;
        this.texture.minFilter = LinearMipmapLinearFilter;
        this.texture.generateMipmaps = true;
        this.texture.needsUpdate = true;
    }

    /** A glyph's quad and texture coordinates, or `?`'s for a character outside the atlas. */
    glyph(ch: string): Glyph {
        const glyph = this.sheet.glyph(ch);
        // Drawn just now, or by another atlas of the font since this texture's last upload
        if (this.uploaded !== this.sheet.drawn) {
            this.uploaded = this.sheet.drawn;
            this.texture.needsUpdate = true;
        }
        return glyph;
    }

    /** A string's advance in em. */
    measure(text: string): number {
        let width = 0;
        for (const ch of text) width += this.glyph(ch).advance;
        return width;
    }

    /**
     * Writes one glyph's quad (left, top, width, height in em, relative to the
     * pen on the baseline, y down) and texture rectangle (u0, v0, u1, v1).
     */
    writeGlyph(
        glyph: Glyph,
        pen: number,
        baseline: number,
        quad: Float32Array,
        uv: Float32Array,
        at: number,
    ) {
        quad[at] = pen + (glyph.rx - BUFFER) / FONT_PX;
        quad[at + 1] = baseline + (glyph.ry - BASELINE) / FONT_PX;
        quad[at + 2] = glyph.rw / FONT_PX;
        quad[at + 3] = glyph.rh / FONT_PX;
        uv[at] = (glyph.x + glyph.rx) / this.sheet.width;
        uv[at + 1] = (glyph.y + glyph.ry) / this.sheet.height;
        uv[at + 2] = (glyph.x + glyph.rx + glyph.rw) / this.sheet.width;
        uv[at + 3] = (glyph.y + glyph.ry + glyph.rh) / this.sheet.height;
    }

    dispose() {
        this.texture.dispose();
    }
}

const fontWithSize = (family: string, px: number) => {
    // `bold "Courier New", monospace` → `bold 48px "Courier New", monospace`
    const match =
        /^((?:(?:normal|italic|bold|bolder|lighter|\d{3})\s+)*)(.*)$/.exec(
            family,
        );
    return `${match?.[1] ?? ""}${px}px ${match?.[2] ?? family}`;
};

/**
 * Seeds the outer and inner squared distances from a cell's alpha, and returns
 * its ink box (x0, y0, x1, y1; x1 is -1 for a blank glyph).
 */
function seedDistances(
    img: Uint8ClampedArray,
    outer: Float64Array,
    inner: Float64Array,
): [number, number, number, number] {
    let ix0 = CELL;
    let iy0 = CELL;
    let ix1 = -1;
    let iy1 = -1;
    for (let p = 0; p < CELL * CELL; p++) {
        const a = img[p * 4 + 3] / 255;
        if (a > 0) {
            const px = p % CELL;
            const py = (p / CELL) | 0;
            if (px < ix0) ix0 = px;
            if (px > ix1) ix1 = px;
            if (py < iy0) iy0 = py;
            if (py > iy1) iy1 = py;
        }
        if (a === 1) {
            outer[p] = 0;
            inner[p] = 1e20;
        } else if (a === 0) {
            outer[p] = 1e20;
            inner[p] = 0;
        } else {
            const d = 0.5 - a;
            outer[p] = d > 0 ? d * d : 0;
            inner[p] = d < 0 ? d * d : 0;
        }
    }
    return [ix0, iy0, ix1, iy1];
}

type Scratch = {
    outer: Float64Array;
    inner: Float64Array;
    f: Float64Array;
    v: Uint16Array;
    z: Float64Array;
};

export const createScratch = (): Scratch => ({
    outer: new Float64Array(CELL * CELL),
    inner: new Float64Array(CELL * CELL),
    f: new Float64Array(CELL),
    v: new Uint16Array(CELL),
    z: new Float64Array(CELL + 1),
});

/** Work space for one glyph at a time, which every sheet shares. */
const scratch = createScratch();

/** Pixels from the ink at which the distance field has faded to 0. */
const REACH = Math.ceil(RADIUS * (1 - CUTOFF));

/**
 * Writes one cell's distance field into `out`, which starts zeroed, and
 * returns the glyph's ink box as {@link seedDistances} does.
 *
 * Every app start draws its fonts' glyphs this way, so it only works out the pixels
 * that can be anything but 0, those within {@link REACH} of the ink. The
 * result is the same as transforming the whole cell.
 */
export function writeDistanceField(
    img: Uint8ClampedArray,
    out: Uint8Array,
    offset: number,
    stride: number,
    scratch: Scratch,
): [number, number, number, number] {
    const { outer, inner } = scratch;
    const ink = seedDistances(img, outer, inner);
    const [ix0, iy0, ix1, iy1] = ink;
    if (ix1 < 0) return ink;

    const around = (margin: number): Box => ({
        x0: Math.max(0, ix0 - margin),
        y0: Math.max(0, iy0 - margin),
        x1: Math.min(CELL - 1, ix1 + margin),
        y1: Math.min(CELL - 1, iy1 + margin),
    });
    const reach = around(REACH);
    // A column without ink has no distance to spread down it
    edt(outer, reach, ix0, ix1, scratch);
    // The nearest blank pixel to any ink is at most one outside the ink box
    const inside = around(1);
    edt(inner, inside, inside.x0, inside.x1, scratch);

    for (let y = reach.y0; y <= reach.y1; y++) {
        for (let x = reach.x0; x <= reach.x1; x++) {
            const p = y * CELL + x;
            const d = Math.sqrt(outer[p]) - Math.sqrt(inner[p]);
            const value = Math.round(255 - 255 * (d / RADIUS + CUTOFF));
            out[offset + y * stride + x] = Math.max(0, Math.min(255, value));
        }
    }
    return ink;
}

/** Both corners are inside the box. */
type Box = { x0: number; y0: number; x1: number; y1: number };

/**
 * 2D Euclidean distance transform (Felzenszwalb & Huttenlocher) of a box in a
 * cell, in place. Only columns `fromX` to `toX` hold distances to start from.
 */
function edt(
    data: Float64Array,
    { x0, y0, x1, y1 }: Box,
    fromX: number,
    toX: number,
    { f, v, z }: Scratch,
) {
    for (let x = fromX; x <= toX; x++)
        edt1d(data, y0 * CELL + x, CELL, y1 - y0 + 1, f, v, z);
    for (let y = y0; y <= y1; y++)
        edt1d(data, y * CELL + x0, 1, x1 - x0 + 1, f, v, z);
}

function edt1d(
    grid: Float64Array,
    offset: number,
    stride: number,
    length: number,
    f: Float64Array,
    v: Uint16Array,
    z: Float64Array,
) {
    v[0] = 0;
    z[0] = -1e20;
    z[1] = 1e20;
    f[0] = grid[offset];
    for (let q = 1, k = 0, s = 0; q < length; q++) {
        f[q] = grid[offset + q * stride];
        const q2 = q * q;
        do {
            const r = v[k];
            s = (f[q] - f[r] + q2 - r * r) / (q - r) / 2;
        } while (s <= z[k] && --k > -1);
        k++;
        v[k] = q;
        z[k] = s;
        z[k + 1] = 1e20;
    }
    for (let q = 0, k = 0; q < length; q++) {
        while (z[k + 1] < q) k++;
        const r = v[k];
        const qr = q - r;
        grid[offset + q * stride] = f[r] + qr * qr;
    }
}

const VERTEX = /* glsl */ `
attribute vec2 aAnchor;
attribute vec4 aGlyph;    // left, top, width, height in em from the label's anchor, y down
attribute vec4 aUv;       // u0, v0, u1, v1
attribute vec2 aScaleRot; // field units per em, rotation in radians
attribute vec4 aColor;
attribute float aWeight;  // em thinner off each side of a stroke; 0 as drawn
uniform vec2 uOffset;
uniform vec2 uUpright; // cos and sin of the turn that keeps it upright under a turned camera (uprightAngle)
vec2 upright(vec2 v) { return vec2(v.x * uUpright.x - v.y * uUpright.y, v.x * uUpright.y + v.y * uUpright.x); }
varying vec2 vUv;
varying vec4 vColor;
varying float vWeight;
void main() {
    vec2 local = (aGlyph.xy + position.xy * aGlyph.zw) * aScaleRot.x;
    float c = cos(aScaleRot.y), s = sin(aScaleRot.y);
    local = vec2(local.x * c - local.y * s, local.x * s + local.y * c);
    vUv = mix(aUv.xy, aUv.zw, position.xy);
    vColor = aColor;
    vWeight = aWeight;
    gl_Position = projectionMatrix * viewMatrix * vec4(aAnchor + upright(uOffset + local), 0.0, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uAtlas;
uniform vec2 uAtlasSize;
uniform float uOpacity;
varying vec2 vUv;
varying vec4 vColor;
varying float vWeight;
void main() {
    float d = texture2D(uAtlas, vUv).r;
    float w = max(fwidth(d) * 0.7, 0.002);
    // A lighter weight moves the edge into the stroke: one em is
    // ${FONT_PX} atlas pixels, and the field changes by 1 over ${RADIUS} of them.
    // Small on screen, never thinner than leaves the thinnest strokes
    // ${MIN_STROKE_PX} px wide
    vec2 texels = fwidth(vUv) * uAtlasSize;
    float emPx = ${FONT_PX.toFixed(1)} / max(max(texels.x, texels.y), 1e-4);
    float thin = min(vWeight, max(0.0, (${THINNEST_STROKE_EM.toFixed(3)} - ${MIN_STROKE_PX.toFixed(1)} / emPx) * 0.5));
    float edge = ${(1 - CUTOFF).toFixed(3)} + thin * ${(FONT_PX / RADIUS).toFixed(3)};
    float a = smoothstep(edge - w, edge + w, d) * vColor.a * uOpacity;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vColor.rgb, a);
}`;

export type TextLabel = {
    text: string;
    /** Field units per em (a CSS font size). */
    size: number;
    /** Radians, about the anchor. */
    rotation?: number;
    /** Which edge of the text the anchor is on, horizontally. Default center. */
    align?: "left" | "center" | "right";
    /** The baseline's offset below the anchor, in em. */
    baseline?: number;
    /** Extra space between characters, in em (not after the last). */
    letterSpacing?: number;
    /** `[r, g, b, a]`, 0 to 1. */
    color: readonly [number, number, number, number];
    /**
     * How much lighter than the font the strokes are drawn, in em off each
     * side of a stroke (0, the default, draws them as the font does).
     */
    weight?: number;
};

/**
 * Many labels in one draw call. Each glyph is one instance, anchored at its
 * label's anchor, so moving labels rewrites one vec2 per glyph
 * ({@link setAnchors}) and allocates nothing.
 */
export class TextBatch {
    readonly mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
    private anchors = new Float32Array(0);
    private anchorAttr: InstancedBufferAttribute | null = null;
    private colorAttr: InstancedBufferAttribute | null = null;
    private weightAttr: InstancedBufferAttribute | null = null;
    /** The label of each glyph. */
    private owner = new Int32Array(0);

    constructor(private readonly atlas: GlyphAtlas) {
        const geometry = new InstancedBufferGeometry();
        geometry.setAttribute(
            "position",
            new BufferAttribute(
                new Float32Array([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0]),
                3,
            ),
        );
        geometry.setIndex([0, 1, 2, 0, 2, 3]);
        geometry.instanceCount = 0;
        const material = new ShaderMaterial({
            vertexShader: VERTEX,
            fragmentShader: FRAGMENT,
            uniforms: {
                uAtlas: { value: atlas.texture },
                uAtlasSize: {
                    value: [
                        atlas.texture.image.width,
                        atlas.texture.image.height,
                    ],
                },
                uOpacity: { value: 1 },
                uOffset: { value: [0, 0] },
                uUpright: { value: [1, 0] },
            },
            transparent: true,
            depthTest: false,
            depthWrite: false,
            side: DoubleSide,
        });
        this.mesh = new Mesh(geometry, material);
        this.mesh.frustumCulled = false;
    }

    /** Lays out `labels`. Their anchors are all (0, 0) until {@link setAnchors}. */
    setLabels(labels: readonly TextLabel[]) {
        // Frees the old buffers; three uploads the new ones on the next draw
        this.mesh.geometry.dispose();
        let count = 0;
        // Code points, as the layout loop below walks them
        for (const label of labels) count += [...label.text].length;
        const quad = new Float32Array(count * 4);
        const uv = new Float32Array(count * 4);
        const scaleRot = new Float32Array(count * 2);
        const color = new Float32Array(count * 4);
        const weight = new Float32Array(count);
        this.owner = new Int32Array(count);
        this.anchors = new Float32Array(count * 2);
        let g = 0;
        labels.forEach((label, li) => {
            const spacing = label.letterSpacing ?? 0;
            const width =
                this.atlas.measure(label.text) +
                spacing * Math.max(0, [...label.text].length - 1);
            let pen =
                label.align === "left"
                    ? 0
                    : label.align === "right"
                      ? -width
                      : -width / 2;
            for (const ch of label.text) {
                const glyph = this.atlas.glyph(ch);
                this.atlas.writeGlyph(
                    glyph,
                    pen,
                    label.baseline ?? 0,
                    quad,
                    uv,
                    g * 4,
                );
                scaleRot[g * 2] = label.size;
                scaleRot[g * 2 + 1] = label.rotation ?? 0;
                color.set(label.color, g * 4);
                weight[g] = label.weight ?? 0;
                this.owner[g] = li;
                pen += glyph.advance + spacing;
                g++;
            }
        });
        const geometry = this.mesh.geometry;
        geometry.setAttribute("aGlyph", new InstancedBufferAttribute(quad, 4));
        geometry.setAttribute("aUv", new InstancedBufferAttribute(uv, 4));
        geometry.setAttribute(
            "aScaleRot",
            new InstancedBufferAttribute(scaleRot, 2),
        );
        this.colorAttr = new InstancedBufferAttribute(color, 4);
        this.colorAttr.setUsage(DynamicDrawUsage);
        geometry.setAttribute("aColor", this.colorAttr);
        this.weightAttr = new InstancedBufferAttribute(weight, 1);
        this.weightAttr.setUsage(DynamicDrawUsage);
        geometry.setAttribute("aWeight", this.weightAttr);
        this.anchorAttr = new InstancedBufferAttribute(this.anchors, 2);
        this.anchorAttr.setUsage(DynamicDrawUsage);
        geometry.setAttribute("aAnchor", this.anchorAttr);
        geometry.instanceCount = count;
    }

    /**
     * Moves every label: `xy` holds one anchor per label (x0, y0, x1, y1, …).
     * Labels past the end of `xy` keep their anchors. Allocates nothing.
     */
    setAnchors(xy: ArrayLike<number>) {
        const owner = this.owner;
        const out = this.anchors;
        for (let g = 0; g < owner.length; g++) {
            const li = owner[g] * 2;
            if (li + 1 >= xy.length) continue;
            out[g * 2] = xy[li];
            out[g * 2 + 1] = xy[li + 1];
        }
        if (this.anchorAttr) this.anchorAttr.needsUpdate = true;
    }

    /**
     * Recolors every label (`colorOf` by label index, as given to
     * {@link setLabels}) without laying the text out again: only the color
     * buffer is rewritten and uploaded. Allocates nothing.
     */
    setColors(colorOf: (label: number) => TextLabel["color"]) {
        const attr = this.colorAttr;
        if (!attr) return;
        const out = attr.array as Float32Array;
        const owner = this.owner;
        for (let g = 0; g < owner.length; g++)
            out.set(colorOf(owner[g]), g * 4);
        attr.needsUpdate = true;
    }

    /**
     * Sets every label's weight (`weightOf` by label index, as given to
     * {@link setLabels}; see `TextLabel.weight`) without laying the text out
     * again: only the weight buffer is rewritten and uploaded. Allocates nothing.
     */
    setWeights(weightOf: (label: number) => number) {
        const attr = this.weightAttr;
        if (!attr) return;
        const out = attr.array as Float32Array;
        const owner = this.owner;
        for (let g = 0; g < owner.length; g++) out[g] = weightOf(owner[g]);
        attr.needsUpdate = true;
    }

    /** Moves every label by the same amount, in field units. */
    setOffset(x: number, y: number) {
        this.mesh.material.uniforms.uOffset.value = [x, y];
    }

    /**
     * Drawn under a turned camera (`aimFieldCamera`): each label is turned `angle` radians
     * (`uprightAngle`) about its anchor, offset included, so it reads upright on screen where it
     * would sit unturned.
     */
    set upright(angle: number) {
        this.mesh.material.uniforms.uUpright.value = [
            Math.round(Math.cos(angle) * 1e9) / 1e9,
            Math.round(Math.sin(angle) * 1e9) / 1e9,
        ];
    }

    set opacity(value: number) {
        this.mesh.material.uniforms.uOpacity.value = value;
    }

    dispose() {
        this.mesh.geometry.dispose();
        this.mesh.material.dispose();
    }
}
