// cspell:ignore fract
/**
 * A debugging aid for Automatic quality (`qualityLadder.ts`): with
 * `?view3dGpuLoad=<n>` in the window's URL, every frame also draws one
 * full-screen pass that runs `n` loop iterations per pixel and adds nothing
 * visible. Its cost grows with the pixels drawn, as a slow GPU's does, so the
 * ladder's render-scale steps really help. `window.__view3dGpuLoad = n`
 * changes the load while the window runs (0 turns it off).
 *
 * Without the parameter it mounts nothing.
 */
import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import { AdditiveBlending, Mesh, PlaneGeometry, ShaderMaterial } from "three";

declare global {
    interface Window {
        __view3dGpuLoad?: number;
    }
}

/** The load the URL asks for, or 0. */
export function gpuLoadFromUrl(search: string): number {
    const n = Number(new URLSearchParams(search).get("view3dGpuLoad"));
    return Number.isFinite(n) && n > 0 ? Math.min(Math.round(n), 100_000) : 0;
}

const VERTEX = /* glsl */ `
void main() {
    gl_Position = vec4(position.xy, 0.0, 1.0);
}
`;

const FRAGMENT = /* glsl */ `
uniform int uIterations;
void main() {
    vec2 p = gl_FragCoord.xy * 0.001;
    float a = 0.0;
    for (int i = 0; i < 100000; i++) {
        if (i >= uIterations) break;
        a = fract(sin(dot(p + a, vec2(12.9898, 78.233))) * 43758.5453);
    }
    // Too faint to see, but the compiler can't drop the loop.
    gl_FragColor = vec4(vec3(a * 1e-6), 1.0);
}
`;

export default function DebugGpuLoad() {
    const mesh = useMemo(() => {
        const material = new ShaderMaterial({
            uniforms: { uIterations: { value: 0 } },
            vertexShader: VERTEX,
            fragmentShader: FRAGMENT,
            blending: AdditiveBlending,
            transparent: true,
            depthTest: false,
            depthWrite: false,
            fog: false,
            toneMapped: false,
        });
        const m = new Mesh(new PlaneGeometry(2, 2), material);
        m.name = "view3d-debug-gpu-load";
        m.frustumCulled = false;
        m.renderOrder = 1e6;
        return m;
    }, []);
    useEffect(
        () => () => {
            mesh.geometry.dispose();
            (mesh.material as ShaderMaterial).dispose();
        },
        [mesh],
    );
    useFrame(() => {
        const n = Math.max(0, Math.round(window.__view3dGpuLoad ?? 0));
        (mesh.material as ShaderMaterial).uniforms.uIterations.value = n;
        mesh.visible = n > 0;
    });
    return <primitive object={mesh} />;
}
