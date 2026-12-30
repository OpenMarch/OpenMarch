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
import type { FieldMarchers } from "../fieldMarchers";
import type { FieldDimming } from "../fieldDimming";
import { useFieldDraw } from "../fieldDrawContext";
import { fieldDirection } from "../fieldView";
import type { EquipmentPips, FieldPips } from "@/cues/useEquipmentPips";
import { pipColors, pipSizes, PIP_TONES, themeColor } from "../fieldPips";

/**
 * Equipment pips (docs/timeline/ui.md, UI-35): beside the dot of every performer a cue hands
 * something, a small disc in that value's lane color, in one instanced draw shaded in the
 * fragment shader (as the facing carets). Each instance is a quad down and to the left of its dot
 * on screen, whichever way the view is turned; the disc is the tone's fill inside a rim, edged
 * with a halo of the field's background so it reads over yard lines, paths and neighbors.
 *
 * Drawn over the dots, so a close neighbor's dot never hides whose pip it is.
 */
const VERTEX = /* glsl */ `
attribute vec2 aPos;
attribute vec3 aStyle;
uniform vec2 uAway;
uniform float uReach;
uniform float uSelectedReach;
uniform float uHalf;
uniform vec3 uFill[${PIP_TONES.length}];
uniform vec3 uRim[${PIP_TONES.length}];
varying vec2 vLocal;
varying float vOpacity;
varying vec3 vFill;
varying vec3 vRim;
void main() {
    vOpacity = aStyle.y;
    if (aStyle.x < 0.0 || aStyle.y <= 0.0) {
        // No pip: off screen
        vFill = vec3(0.0);
        vRim = vec3(0.0);
        vLocal = vec2(0.0);
        gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
        return;
    }
    int tone = int(aStyle.x + 0.5);
    vFill = uFill[tone];
    vRim = uRim[tone];
    // Past the dot, or past a selected marcher's ring (aStyle.z)
    float reach = aStyle.z > 0.5 ? uSelectedReach : uReach;
    vLocal = position.xy * uHalf;
    gl_Position = projectionMatrix * viewMatrix * vec4(aPos + uAway * reach + vLocal, 0.0, 1.0);
}`;

const FRAGMENT = /* glsl */ `
uniform float uRadius;
uniform float uRimWidth;
uniform float uHalo;
uniform vec3 uHaloColor;
varying vec2 vLocal;
varying float vOpacity;
varying vec3 vFill;
varying vec3 vRim;
void main() {
    float d = length(vLocal) - uRadius;
    float aa = 0.5 * fwidth(d);
    float fill = 1.0 - smoothstep(-aa, aa, d + uRimWidth);
    float body = 1.0 - smoothstep(-aa, aa, d);
    float edge = 1.0 - smoothstep(uHalo - aa, uHalo + aa, d);
    float a = edge * vOpacity;
    if (a < 0.004) discard;
    vec3 rgb = mix(uHaloColor, mix(vRim, vFill, fill), body / max(edge, 1e-4));
    gl_FragColor = vec4(rgb, a);
}`;

type Drawn = {
    version: number;
    idsVersion: number;
    appearanceVersion: number;
    dimVersion: number;
    selectionVersion: number;
    pips: FieldPips | null;
};

const rgb01 = (c: { r: number; g: number; b: number }) =>
    [c.r / 255, c.g / 255, c.b / 255] as const;

const TONE_INDEX = new Map(PIP_TONES.map((tone, i) => [tone, i]));

/** Each performer's Equipment pip at the beat drawn, while the Equipment tab is open. */
export default function EquipmentPipsLayer({
    marchers,
    dimming,
    theme,
    pips,
    appTheme,
}: {
    marchers: FieldMarchers;
    /** Marchers drawn dimmed (#201): their pips fade as their dots do */
    dimming: FieldDimming;
    theme: FieldTheme;
    /** What a cue has each performer hold at a beat; null draws no pips */
    pips: EquipmentPips | null;
    /** The app's theme: the pips take its colors, as the lanes' bars and the chips' dots do */
    appTheme: string;
}) {
    const invalidate = useThree((s) => s.invalidate);
    const draw = useFieldDraw();
    const drawn = useRef<Drawn>({
        version: -1,
        idsVersion: -1,
        appearanceVersion: -1,
        dimVersion: -1,
        selectionVersion: -1,
        pips: null,
    });

    const mesh = useMemo(() => {
        const geometry = new InstancedBufferGeometry();
        geometry.setAttribute(
            "position",
            new BufferAttribute(
                new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]),
                3,
            ),
        );
        geometry.setIndex([0, 1, 2, 0, 2, 3]);
        geometry.instanceCount = 0;
        const discs = new Mesh(
            geometry,
            new ShaderMaterial({
                vertexShader: VERTEX,
                fragmentShader: FRAGMENT,
                uniforms: {
                    uAway: { value: [0, 0] },
                    uReach: { value: 0 },
                    uSelectedReach: { value: 0 },
                    uHalf: { value: 0 },
                    uRadius: { value: 0 },
                    uRimWidth: { value: 0 },
                    uHalo: { value: 0 },
                    uHaloColor: { value: [1, 1, 1] },
                    uFill: { value: new Float32Array(PIP_TONES.length * 3) },
                    uRim: { value: new Float32Array(PIP_TONES.length * 3) },
                },
                transparent: true,
                depthTest: false,
                depthWrite: false,
                side: DoubleSide,
            }),
        );
        discs.frustumCulled = false;
        // Over the dots (2)
        discs.renderOrder = 2.05;
        return discs;
    }, []);

    // The tones' colors on this field in the app's theme, read when the pips come on and when
    // the theme changes: again a frame later, once the dark class follows
    const on = pips !== null;
    useEffect(() => {
        if (!on) return;
        const paint = () => {
            const { fill, rim } = pipColors({
                colorOf: themeColor,
                ink: theme.defaultMarcher.label,
                background: theme.background,
            });
            mesh.material.uniforms.uFill.value = fill;
            mesh.material.uniforms.uRim.value = rim;
            mesh.material.uniforms.uHaloColor.value = rgb01(theme.background);
            invalidate();
        };
        paint();
        const frame = window.requestAnimationFrame(paint);
        return () => window.cancelAnimationFrame(frame);
    }, [mesh, theme, appTheme, on, invalidate]);
    useEffect(() => invalidate(), [pips, invalidate]);
    useEffect(() => dimming.subscribe(invalidate), [dimming, invalidate]);
    useEffect(
        () => () => {
            mesh.geometry.dispose();
            mesh.material.dispose();
        },
        [mesh],
    );

    useFrame(() => {
        mesh.visible = pips !== null;
        if (!pips) {
            drawn.current.pips = null;
            return;
        }
        const view = draw.view.getState();
        const sizes = pipSizes(view.zoom);
        const { uniforms } = mesh.material;
        // Down and to the left on screen, whichever way the view is turned
        const away = fieldDirection(view, -Math.SQRT1_2, Math.SQRT1_2);
        uniforms.uAway.value = [away.x, away.y];
        uniforms.uReach.value = sizes.reach;
        uniforms.uSelectedReach.value = sizes.selectedReach;
        uniforms.uHalf.value = sizes.radius + sizes.halo + 1 / view.zoom;
        uniforms.uRadius.value = sizes.radius;
        uniforms.uRimWidth.value = sizes.rim;
        uniforms.uHalo.value = sizes.halo;

        const last = drawn.current;
        const now = pips.at(marchers.drawnBeat);
        const resized = marchers.idsVersion !== last.idsVersion;
        const restyled =
            resized ||
            now !== last.pips ||
            marchers.appearanceVersion !== last.appearanceVersion ||
            dimming.version !== last.dimVersion ||
            marchers.selectionVersion !== last.selectionVersion;
        if (!restyled && marchers.version === last.version) return;
        const geometry = mesh.geometry;
        if (resized || !geometry.getAttribute("aPos")) {
            geometry.dispose();
            const n = marchers.ids.length;
            const dynamic = (array: Float32Array, size: number) => {
                const a = new InstancedBufferAttribute(array, size);
                a.setUsage(DynamicDrawUsage);
                return a;
            };
            geometry.setAttribute("aPos", dynamic(new Float32Array(n * 2), 2));
            geometry.setAttribute(
                "aStyle",
                dynamic(new Float32Array(n * 3), 3),
            );
            geometry.instanceCount = n;
        }
        const instanced = (name: string) =>
            geometry.getAttribute(name) as InstancedBufferAttribute;
        if (restyled) {
            // Which tone (none: -1), how opaque (hidden marchers and items have no pip), and
            // whether it clears a selection ring
            const style = instanced("aStyle");
            const styles = style.array as Float32Array;
            marchers.ids.forEach((id, i) => {
                const tone = now.tones.get(id);
                const shown = !marchers.hidden[i] && !marchers.isItem[i];
                styles[i * 3] =
                    tone === undefined ? -1 : (TONE_INDEX.get(tone) ?? -1);
                styles[i * 3 + 1] = shown ? dimming.opacityOf(id) : 0;
                styles[i * 3 + 2] = marchers.selected[i] ?? 0;
            });
            style.needsUpdate = true;
        }
        const positions = instanced("aPos");
        (positions.array as Float32Array).set(marchers.positions);
        positions.needsUpdate = true;
        drawn.current = {
            version: marchers.version,
            idsVersion: marchers.idsVersion,
            appearanceVersion: marchers.appearanceVersion,
            dimVersion: dimming.version,
            selectionVersion: marchers.selectionVersion,
            pips: now,
        };
    });

    return <primitive object={mesh} />;
}
