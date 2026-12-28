// @vitest-environment node
import { describe, expect, it } from "vitest";
import * as THREE from "three";
import {
    SelectionOutline,
    copyMarked,
    maskCopy,
    screenRect,
    tileRect,
} from "../marchers/selectionOutline";

/** One mesh whose instances are slots 4, 2 and 7, standing at x = 40, 20 and 70. */
const bodies = () => {
    const g = new THREE.BoxGeometry();
    g.setAttribute(
        "aSlot",
        new THREE.InstancedBufferAttribute(Float32Array.of(4, 2, 7), 1),
    );
    const mesh = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial(), 3);
    [40, 20, 70].forEach((x, i) =>
        mesh.setMatrixAt(i, new THREE.Matrix4().makeTranslation(x, 0, 0)),
    );
    return mesh;
};

const camera = () => {
    const c = new THREE.PerspectiveCamera(45, 16 / 9, 0.1, 1000);
    c.position.set(0, 2, 50);
    c.lookAt(0, 1.3, 0);
    c.updateMatrixWorld();
    return c;
};

describe("selection outline", () => {
    const outline = () => {
        const mesh = bodies();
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
        expect(mesh.geometry.attributes.position).toBeDefined();
        expect(mesh.geometry.index).not.toBeNull();
    });
});

describe("the outline as the camera turns", () => {
    /** Slots 4 and 2 of three, at z = 0 in view and z = 90 behind the camera. */
    const setup = () => {
        const set = new SelectionOutline(8, [
            { meshes: [bodies()], material: new THREE.MeshDepthMaterial() },
        ]);
        const xz = new Float32Array(16);
        xz[2 * 2 + 1] = 90;
        let passes = 0;
        const renderer = {
            getRenderTarget: () => null,
            setRenderTarget: () => {},
            getDrawingBufferSize: (v: THREE.Vector2) => v.set(1280, 720),
            getPixelRatio: () => 1,
            getClearColor: () => {},
            getClearAlpha: () => 1,
            setClearColor: () => {},
            clear: () => {},
            render: () => passes++,
        };
        /** Selects `slot` and draws a frame: the passes run, and the rectangle's area. */
        const draw = (slot: number) => {
            const marked = new Uint8Array(8);
            marked[slot] = 1;
            set.mark(marked, xz, null);
            passes = 0;
            (set.mesh.onBeforeRender as unknown as (...a: unknown[]) => void)(
                renderer,
                null,
                camera(),
            );
            const r = (set.mesh.material as THREE.ShaderMaterial).uniforms.uRect
                .value as THREE.Vector4;
            return { passes, area: Math.abs((r.z - r.x) * (r.w - r.y)) };
        };
        return draw;
    };

    it("draws nothing for somebody behind the camera, not the last selection's outline", () => {
        const draw = setup();
        expect(draw(4).passes).toBe(2);
        expect(draw(4).area).toBeGreaterThan(0);
        expect(draw(2)).toEqual({ passes: 0, area: 0 });
        expect(draw(4).area).toBeGreaterThan(0);
    });
});

describe("the outline's own instances", () => {
    const setup = () => {
        const from = bodies();
        const c = maskCopy(from, new THREE.MeshDepthMaterial());
        const marks = new Uint8Array(8);
        const slots = () =>
            Array.from({ length: c.copy.count }, (_, i) => [
                c.copy.geometry.attributes.aSlot.getX(i),
                c.copy.instanceMatrix.array[i * 16 + 12],
            ]);
        return { from, c, marks, slots };
    };

    it("are the marked slots alone, where they stand", () => {
        const { c, marks, slots } = setup();
        marks[7] = marks[4] = 1;
        copyMarked(c, marks, 1);
        expect(slots()).toEqual([
            [4, 40],
            [7, 70],
        ]);
        expect(c.copy.visible).toBe(true);
        marks.fill(0);
        copyMarked(c, marks, 2);
        expect(c.copy.visible).toBe(false);
    });

    it("follow the performers when they move or are drawn less", () => {
        const { from, c, marks, slots } = setup();
        marks[7] = marks[4] = 1;
        copyMarked(c, marks, 1);
        from.setMatrixAt(0, new THREE.Matrix4().makeTranslation(41, 0, 0));
        from.instanceMatrix.needsUpdate = true;
        from.count = 2;
        copyMarked(c, marks, 1);
        expect(slots()).toEqual([[4, 41]]);
    });

    it("are not copied again while nothing changed", () => {
        const { c, marks } = setup();
        marks[2] = 1;
        copyMarked(c, marks, 1);
        const { version } = c.copy.instanceMatrix;
        copyMarked(c, marks, 1);
        expect(c.copy.instanceMatrix.version).toBe(version);
    });
});

describe("the outline's tiles", () => {
    const tiles = (rect: number[], reach: number) =>
        tileRect(
            new THREE.Vector4().fromArray(rect),
            new THREE.Vector2(100, 60),
            reach,
            new THREE.Vector4(),
        ).toArray();

    it("hold every pixel in reach of the rectangle", () => {
        // pixels 50 to 75 across and 30 to 45 up, 6 more each way
        expect(tiles([0, 0, 0.5, 0.5], 6)).toEqual([5, 3, 11, 7]);
    });

    it("stay on the screen, its last part tile included", () => {
        expect(tiles([-1, -1, 1, 1], 6)).toEqual([0, 0, 13, 8]);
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
