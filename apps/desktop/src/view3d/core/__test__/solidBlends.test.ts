import {
    BoxGeometry,
    Float32BufferAttribute,
    Group,
    Mesh,
    MeshStandardMaterial,
    Texture,
} from "three";
import { describe, expect, it } from "vitest";
import { solidifyOpaqueBlends } from "../solidBlends";

/** A blending material as GLTFLoader makes one */
const blending = (
    more: ConstructorParameters<typeof MeshStandardMaterial>[0] = {},
) =>
    new MeshStandardMaterial({ transparent: true, depthWrite: false, ...more });

const withVertexColors = (size: 3 | 4) => {
    const geometry = new BoxGeometry();
    const count = geometry.attributes.position.count;
    geometry.setAttribute(
        "color",
        new Float32BufferAttribute(new Float32Array(count * size), size),
    );
    return geometry;
};

const solidify = (...meshes: Mesh[]) =>
    solidifyOpaqueBlends(new Group().add(...meshes));

describe("solidifyOpaqueBlends", () => {
    it("draws a blending material at full opacity as solid", () => {
        const material = blending();
        solidify(new Mesh(new BoxGeometry(), material));
        expect(material.transparent).toBe(false);
        expect(material.depthWrite).toBe(true);
    });

    it.each([
        ["partly see-through", blending({ opacity: 0.5 })],
        ["textured", blending({ map: new Texture() })],
    ])("keeps a %s material blending", (_, material) => {
        solidify(new Mesh(new BoxGeometry(), material));
        expect(material.transparent).toBe(true);
        expect(material.depthWrite).toBe(false);
    });

    it("keeps blending where vertex colors carry alpha, even if shared", () => {
        const shared = blending();
        solidify(
            new Mesh(new BoxGeometry(), shared),
            new Mesh(withVertexColors(4), shared),
        );
        expect(shared.transparent).toBe(true);

        const plain = blending();
        solidify(new Mesh(withVertexColors(3), plain));
        expect(plain.transparent).toBe(false);
    });
});
