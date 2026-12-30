import type { InstancedMesh, MeshStandardMaterial, Vector3 } from "three";
import type { Crowd } from "@/view3d/core/environment/crowd";
import type { SeatRow } from "@/view3d/core/types";

/** A stand of ten rows, 60 m wide, rising away from the field: `side` 1 is toward +Z, -1 away. */
export function stand(side: 1 | -1): SeatRow[] {
    return Array.from({ length: 10 }, (_, i) => ({
        points: [
            [-30, 1 + i * 0.4, side * (30 + i * 0.8)],
            [30, 1 + i * 0.4, side * (30 + i * 0.8)],
        ],
        closed: false,
        depth: 0.8,
        side: "home",
    }));
}

/**
 * Who a picture drawn now would show, by seat: as full figures, and at all. It reads what the GPU
 * is given (matrices and, for the people style's cards, the shader's uniforms), so it says what is
 * on screen whatever the crowd's own counts say.
 */
export function drawnNow(crowd: Crowd): {
    all: Set<string>;
    figures: Set<string>;
} {
    const all = new Set<string>();
    const figures = new Set<string>();
    if (!crowd.object.visible) return { all, figures };
    crowd.object.updateMatrixWorld(true);
    crowd.object.traverseVisible((object) => {
        const mesh = object as InstancedMesh;
        if (!mesh.isInstancedMesh) return;
        const uniforms = uniformsOf(mesh);
        const isNear = mesh.name.startsWith("crowd.near");
        const at = mesh.instanceMatrix.array;
        for (let k = 0; k < mesh.count; k++) {
            const i = k * 16;
            if (at[i] === 0 && at[i + 5] === 0) continue;
            const [x, y, z] = [at[i + 12], at[i + 13], at[i + 14]];
            const within = (center: string, reach: string) => {
                const c = uniforms[center]?.value as Vector3 | undefined;
                if (!c) return false;
                return (
                    (x - c.x) ** 2 + (y - c.y) ** 2 + (z - c.z) ** 2 <
                    (uniforms[reach].value as number)
                );
            };
            if (
                !isNear &&
                (within("uCrowdNear", "uCrowdNearR2") ||
                    within("uCrowdClear", "uCrowdClearR2"))
            )
                continue;
            const who = `${x.toFixed(2)},${z.toFixed(2)}`;
            all.add(who);
            if (isNear) figures.add(who);
        }
    });
    return { all, figures };
}

function uniformsOf(mesh: InstancedMesh): Record<string, { value: unknown }> {
    const material = mesh.material as MeshStandardMaterial;
    const shader = { uniforms: {}, vertexShader: "", fragmentShader: "" };
    material.onBeforeCompile(shader as never, undefined as never);
    return shader.uniforms;
}
