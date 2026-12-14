import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
    BufferAttribute,
    DoubleSide,
    DynamicDrawUsage,
    InstancedBufferAttribute,
    InstancedBufferGeometry,
    Mesh,
    ShaderMaterial,
} from "three";
import type { FieldTheme } from "@openmarch/core";
import { resolveMarcherLook } from "@/entity-components/appearance";
import type { FieldMarchers } from "../fieldMarchers";
import type { FieldDimming } from "../fieldDimming";
import { notDefinedAmount, type FieldNotDefined } from "../fieldNotDefined";
import { figureOf, type FigureAtlas } from "../figures/figureAtlas";
import type { FigureKeys } from "../figures/showFigures";
import type { FigurePick } from "../figures/figureLooks";
import { writeFigureTurns } from "../figures/figureTurn";
import type { FieldFacing } from "@/cues/useFieldFacing";

/**
 * Every performer's figure (fork #1319) in one instanced draw: a square of the figure atlas per
 * performer, to scale, its performer's spot on their position. Nothing 3D: one texture, one draw,
 * as cheap as the dots. Under the dots, which draw on top or give way (`MarchersLayer`).
 * Each square holds two pictures, faded by `aMix`: across a horns-up or other transition the
 * figure fades from one hold to the next (#1368); otherwise both are the same picture.
 * Each square turns around its performer's spot to their facing at the beat drawn (`aTurn`,
 * #1371), the direction the facing carets point (`figureTurn.ts`).
 */
const VERTEX = /* glsl */ `
attribute vec2 aPos;
attribute vec2 aTurn;
attribute vec4 aUvA;
attribute vec2 aSizeA;
attribute vec2 aAnchorA;
attribute vec4 aUvB;
attribute vec2 aSizeB;
attribute vec2 aAnchorB;
attribute float aMix;
attribute float aOpacity;
varying vec2 vLocal;
varying vec4 vUvA;
varying vec4 vRectA;
varying vec4 vUvB;
varying vec4 vRectB;
varying float vMix;
varying float vOpacity;
void main() {
    vOpacity = aOpacity;
    if (aOpacity <= 0.0) {
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
    }
    // the square covers both pictures, y down as on the field; each picture's top-left sits
    // -anchor from the performer's spot
    vec2 lo = min(-aAnchorA, -aAnchorB);
    vec2 hi = max(aSizeA - aAnchorA, aSizeB - aAnchorB);
    vLocal = mix(lo, hi, position.xy);
    vUvA = aUvA;
    vRectA = vec4(aAnchorA, aSizeA);
    vUvB = aUvB;
    vRectB = vec4(aAnchorB, aSizeB);
    vMix = aMix;
    // turned around the performer's spot to face aTurn (figureTurn.ts's turnedPoint)
    vec2 turned = vec2(
        vLocal.x * aTurn.y + vLocal.y * aTurn.x,
        -vLocal.x * aTurn.x + vLocal.y * aTurn.y
    );
    gl_Position = projectionMatrix * viewMatrix * vec4(aPos + turned, 0.0, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uAtlas;
varying vec2 vLocal;
varying vec4 vUvA;
varying vec4 vRectA;
varying vec4 vUvB;
varying vec4 vRectB;
varying float vMix;
varying float vOpacity;
// one picture at this point: transparent outside it
vec4 picture(vec4 uv, vec4 rect) {
    vec2 q = (vLocal + rect.xy) / rect.zw;
    float inside = step(0.0, q.x) * step(q.x, 1.0) * step(0.0, q.y) * step(q.y, 1.0);
    return texture2D(uAtlas, mix(uv.xy, uv.zw, clamp(q, 0.0, 1.0))) * inside;
}
void main() {
    vec4 a = picture(vUvA, vRectA);
    vec4 b = picture(vUvB, vRectB);
    // a crossfade of straight-alpha colors
    float alpha = mix(a.a, b.a, vMix);
    vec3 rgb = mix(a.rgb * a.a, b.rgb * b.a, vMix) / max(alpha, 1e-4);
    float o = alpha * vOpacity;
    if (o < 0.004) discard;
    gl_FragColor = vec4(rgb, o);
}`;

/** A Not defined performer's figure is this faint at full strength (#478). */
const NOT_DEFINED_OPACITY = 0.45;

type Drawn = {
    version: number;
    idsVersion: number;
    appearanceVersion: number;
    dimVersion: number;
    lookVersion: number;
    theme: FieldTheme | null;
    keys: ReadonlyMap<number, FigurePick> | null;
    facing: FieldFacing | null;
};

/** The performers as figures, while the show's `atlas` is ready, at every zoom. */
export default function FiguresLayer({
    marchers,
    dimming,
    look,
    theme,
    atlas,
    figureKeys,
    facing,
    renderOrder,
}: {
    marchers: FieldMarchers;
    dimming: FieldDimming;
    look: FieldNotDefined;
    theme: FieldTheme;
    atlas: FigureAtlas;
    /** Each performer's figure at a beat, by marcher id: what they hold then (`useFigureKeys`) */
    figureKeys: FigureKeys;
    /** Which way each performer faces, as the facing carets read it; null faces everyone front */
    facing: FieldFacing | null;
    renderOrder: number;
}) {
    const invalidate = useThree((s) => s.invalidate);
    const drawn = useRef<Drawn>({
        version: -1,
        idsVersion: -1,
        appearanceVersion: -1,
        dimVersion: -1,
        lookVersion: -1,
        theme: null,
        keys: null,
        facing: null,
    });

    const mesh = useMemo(() => {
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
        const figures = new Mesh(
            geometry,
            new ShaderMaterial({
                vertexShader: VERTEX,
                fragmentShader: FRAGMENT,
                uniforms: { uAtlas: { value: atlas.texture } },
                transparent: true,
                depthTest: false,
                depthWrite: false,
                side: DoubleSide,
            }),
        );
        figures.frustumCulled = false;
        return figures;
    }, [atlas]);
    mesh.renderOrder = renderOrder;

    useEffect(
        () => invalidate(),
        [theme, figureKeys, facing, mesh, invalidate],
    );
    useEffect(() => dimming.subscribe(invalidate), [dimming, invalidate]);
    useEffect(() => look.subscribe(invalidate), [look, invalidate]);
    useEffect(
        () => () => {
            mesh.geometry.dispose();
            mesh.material.dispose();
        },
        [mesh],
    );

    useFrame(() => {
        const last = drawn.current;
        const keys = figureKeys.at(marchers.drawnBeat);
        const geometry = mesh.geometry;
        const resized =
            marchers.idsVersion !== last.idsVersion ||
            !geometry.getAttribute("aPos");
        const restyled =
            resized ||
            keys !== last.keys ||
            marchers.appearanceVersion !== last.appearanceVersion ||
            dimming.version !== last.dimVersion ||
            look.version !== last.lookVersion ||
            theme !== last.theme;
        if (
            !restyled &&
            marchers.version === last.version &&
            facing === last.facing
        )
            return;
        const n = marchers.ids.length;
        if (resized) {
            geometry.dispose();
            const dynamic = (array: Float32Array, size: number) => {
                const a = new InstancedBufferAttribute(array, size);
                a.setUsage(DynamicDrawUsage);
                return a;
            };
            geometry.setAttribute("aPos", dynamic(new Float32Array(n * 2), 2));
            geometry.setAttribute("aTurn", dynamic(new Float32Array(n * 2), 2));
            for (const side of ["A", "B"]) {
                geometry.setAttribute(
                    `aUv${side}`,
                    dynamic(new Float32Array(n * 4), 4),
                );
                geometry.setAttribute(
                    `aSize${side}`,
                    dynamic(new Float32Array(n * 2), 2),
                );
                geometry.setAttribute(
                    `aAnchor${side}`,
                    dynamic(new Float32Array(n * 2), 2),
                );
            }
            geometry.setAttribute("aMix", dynamic(new Float32Array(n), 1));
            geometry.setAttribute("aOpacity", dynamic(new Float32Array(n), 1));
            geometry.instanceCount = n;
        }
        const instanced = (name: string) =>
            geometry.getAttribute(name) as InstancedBufferAttribute;
        if (restyled) {
            const sides = (["A", "B"] as const).map((side) => ({
                uv: instanced(`aUv${side}`),
                size: instanced(`aSize${side}`),
                anchor: instanced(`aAnchor${side}`),
            }));
            const mix = instanced("aMix");
            const opacity = instanced("aOpacity");
            const mixes = mix.array as Float32Array;
            const opacities = opacity.array as Float32Array;
            marchers.ids.forEach((id, i) => {
                const shown =
                    !marchers.isItem[i] &&
                    !marchers.hidden[i] &&
                    resolveMarcherLook(marchers.stacks[i] ?? [], theme).visible;
                const amount = notDefinedAmount(dimming, look, id);
                const pick = keys.get(id);
                // a field item, or a performer the field has before the show's figures do: none
                opacities[i] =
                    shown && pick
                        ? dimming.opacityOf(id) *
                          (1 - (1 - NOT_DEFINED_OPACITY) * amount)
                        : 0;
                const pictures = [pick?.from, pick?.to];
                sides.forEach((side, k) => {
                    const figure = figureOf(atlas, pictures[k]);
                    (side.uv.array as Float32Array).set(figure.uv, i * 4);
                    (side.size.array as Float32Array).set(figure.size, i * 2);
                    (side.anchor.array as Float32Array).set(
                        figure.anchor,
                        i * 2,
                    );
                });
                mixes[i] = pick?.mix ?? 1;
            });
            for (const side of sides) {
                side.uv.needsUpdate = true;
                side.size.needsUpdate = true;
                side.anchor.needsUpdate = true;
            }
            mix.needsUpdate = true;
            opacity.needsUpdate = true;
        }
        const positions = instanced("aPos");
        (positions.array as Float32Array).set(marchers.positions);
        positions.needsUpdate = true;
        // Facing turns with the beat: written on every fill, from the carets' own directions
        const turns = instanced("aTurn");
        const beat = marchers.drawnBeat;
        writeFigureTurns(
            facing && beat !== null
                ? facing.directions(marchers.ids, beat)
                : null,
            turns.array as Float32Array,
        );
        turns.needsUpdate = true;
        drawn.current = {
            version: marchers.version,
            idsVersion: marchers.idsVersion,
            appearanceVersion: marchers.appearanceVersion,
            dimVersion: dimming.version,
            lookVersion: look.version,
            theme,
            keys,
            facing,
        };
    });

    return <primitive object={mesh} />;
}
