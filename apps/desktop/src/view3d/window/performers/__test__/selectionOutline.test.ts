// @vitest-environment node
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import { SelectionOutline, screenRect } from "../marchers/selectionOutline";

const camera = () => {
    const c = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 1000);
    c.position.set(0, 2, 50);
    c.lookAt(0, 1.3, 0);
    c.updateMatrixWorld();
    return c;
};

describe("selection outline", () => {
    const outline = () => {
        const mesh = new THREE.InstancedMesh(
            new THREE.BoxGeometry(),
            new THREE.MeshBasicMaterial(),
            3,
        );
        const set = new SelectionOutline(3, [
            { meshes: [mesh], material: new THREE.MeshDepthMaterial() },
        ]);
        return { set, mesh };
    };

    it("draws only while somebody is marked", () => {
        const { set } = outline();
        const xz = new Float32Array(6);
        expect(set.mesh.visible).toBe(false);
        set.mark(Uint8Array.of(0, 1, 0), xz, null);
        expect(set.mesh.visible).toBe(true);
        set.mark(Uint8Array.of(0, 0, 0), xz, null);
        expect(set.mesh.visible).toBe(false);
        set.mark(Uint8Array.of(1, 0, 0), xz, null);
        set.mark(null, xz, null);
        expect(set.mesh.visible).toBe(false);
    });

    it("leaves the performers' own geometry alone when disposed", () => {
        const { set, mesh } = outline();
        let disposed = false;
        mesh.geometry.addEventListener("dispose", () => (disposed = true));
        set.dispose();
        expect(disposed).toBe(false);
    });
});

describe("the outline's rectangle", () => {
    const rect = (...chests: number[]) =>
        screenRect(chests, camera(), new THREE.Vector4());

    it("covers a far performer with room for a flag, not the whole screen", () => {
        const r = rect(0, 1.3, 0);
        const head = new THREE.Vector3(2.5, 3.5, 0).project(camera());
        expect(head.x).toBeLessThan(r.z);
        expect(head.y).toBeLessThan(r.w);
        expect(r.z - r.x).toBeLessThan(0.5);
    });

    it("covers the screen for a performer beside the camera", () => {
        expect(rect(0, 1.3, 48).toArray()).toEqual([-1, -1, 1, 1]);
    });

    it("is empty for performers behind the camera", () => {
        const r = rect(0, 1.3, 90);
        expect(r.x).toBeGreaterThanOrEqual(r.z);
    });
});
