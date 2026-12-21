/**
 * The flags' silks as 2D figures show them (`silkFigure.ts`), for a
 * `SilkSet` that draws those: each one's pole where it stands now, laid out
 * for the shader in a small float texture.
 */
import * as THREE from "three";
import {
    SILK_FIGURE_TEXELS,
    silkFigureWay,
    writeSilkFigure,
} from "@/view3d/core/instruments/silkFigure";
import { silkPhase } from "@/view3d/core/instruments/silkSheet";
import { silkFrameAt, silkSpace, silkSpaceAt, type SilkOf } from "./silkPole";
import type { SilkBones } from "./silkSet";

/** Symbols to a row of the texture. */
export const SILK_FIGURES_PER_ROW = 256;

export class SilkFigures {
    /** The symbols as the shader reads them (`writeSilkFigure`). */
    readonly data: Float32Array;
    readonly texture: THREE.DataTexture;

    constructor(
        private readonly silks: readonly SilkOf[],
        /** How tall a performer stands in their own space, m: what the silks go around. */
        private readonly body: number,
    ) {
        const rows = Math.max(
            1,
            Math.ceil(silks.length / SILK_FIGURES_PER_ROW),
        );
        const width = SILK_FIGURES_PER_ROW * SILK_FIGURE_TEXELS;
        this.data = new Float32Array(width * rows * 4);
        this.texture = new THREE.DataTexture(
            this.data,
            width,
            rows,
            THREE.RGBAFormat,
            THREE.FloatType,
        );
    }

    /** Writes every symbol, its pole where `bones` has it at count clock `count`. */
    write(bones: SilkBones, count: number): void {
        const bone = new Float32Array(16);
        const frame = new Float32Array(16);
        const { feet, side, down, ...rest } = silkSpace();
        this.silks.forEach((s, i) => {
            bones.boneInto(s.slot, count, s.values.aSilk[3], bone);
            silkFrameAt(bone, s.values, frame);
            silkSpaceAt(frame, { feet, side, down, ...rest });
            writeSilkFigure(
                this.data,
                i * SILK_FIGURE_TEXELS * 4,
                {
                    way: silkFigureWay(down, feet, s.values.aSilk[1]),
                    height: frame[13],
                    down,
                    feet,
                    tall: this.body,
                    across: side,
                },
                silkPhase(0, 0, s.seed),
            );
        });
        this.texture.needsUpdate = true;
    }

    dispose(): void {
        this.texture.dispose();
    }
}
