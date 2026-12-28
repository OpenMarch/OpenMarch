import {
    CylinderGeometry,
    Group,
    Mesh,
    MeshStandardMaterial,
    PlaneGeometry,
    SpotLight,
    Vector3,
    type CanvasTexture,
    type Vector3Tuple,
} from "three";
import type { FieldLamp } from "../types";
import type { GlareSprite } from "./lampGlare";
import { LAMP_WHITE, setLightIntensity } from "./lighting";
import type { SharedMaterials } from "./materials";
import { paintCanvasTexture } from "./textures";
import { ft } from "./units";

export interface LightPole {
    /** Pole, lamp head and spot light. Its origin is the pole's base. */
    object: Group;
    /**
     * The head as a lamp that lights the field (for the field's light
     * pools), relative to the pole's base.
     */
    lamp: FieldLamp;
    /** The head's glare (`lampGlare.ts`), relative to the pole's base. */
    glare: GlareSprite;
    /** Turns the lamp on or off; `k` scales the spot (dusk uses 0.6). */
    setOn(on: boolean, k?: number): void;
    dispose(): void;
}

/** The head: a grid of floods on a frame, 22 by 12 ft. */
const HEAD_W = ft(22);
const HEAD_H = ft(12);
const HEAD_D = ft(2);
/** Lamps across and down the head. */
const LAMP_COLUMNS = 6;
const LAMP_ROWS = 3;
/**
 * A lit lamp's face against white. Over the bloom threshold, so with the
 * post pass each lens glows on its own; the glare quad makes the burnt-out
 * core seen down the beam.
 */
const LAMP_LEVEL = 7;

/**
 * The head's face: round lenses in a dark frame. Used as the color map by
 * day (gray glass) and as the emissive map at night (hot white lenses with a
 * warm rim), so a close view reads as a rack of lamps, not a white sign.
 */
function lampFaceTexture(): CanvasTexture {
    return paintCanvasTexture(
        192,
        96,
        (g, w, h) => {
            g.fillStyle = "#08090b";
            g.fillRect(0, 0, w, h);
            const cw = w / LAMP_COLUMNS;
            const ch = h / LAMP_ROWS;
            const r = Math.min(cw, ch) * 0.42;
            for (let i = 0; i < LAMP_COLUMNS; i++)
                for (let j = 0; j < LAMP_ROWS; j++) {
                    const x = (i + 0.5) * cw;
                    const y = (j + 0.5) * ch;
                    const grad = g.createRadialGradient(x, y, 0, x, y, r);
                    grad.addColorStop(0, "#ffffff");
                    grad.addColorStop(0.45, "#fff3dc");
                    grad.addColorStop(0.8, "#a08a68");
                    grad.addColorStop(1, "#1a1a1c");
                    g.fillStyle = grad;
                    g.beginPath();
                    g.arc(x, y, r, 0, Math.PI * 2);
                    g.fill();
                }
        },
        { anisotropy: 4 },
    );
}

/**
 * A stadium light pole with a lamp head and one spot light. Position `object`
 * at the pole's base. `lookAt` is in the same frame as `object.position` is
 * (the pole's parent), so the head and spot aim at it from wherever you place
 * the pole: pass the target relative to the base. Heights are meters.
 *
 * The head tilts down toward its target, a dark housing with a face of lamps.
 *
 * The pole body uses `shared.metal`, so the caller disposes that with the
 * shared materials; `dispose()` here frees only what the pole created.
 */
export function lightPole(
    height: number,
    lookAt: Vector3Tuple,
    shared: SharedMaterials,
): LightPole {
    const object = new Group();
    object.name = "lightPole";
    const poleGeo = new CylinderGeometry(ft(0.9), ft(1.4), height, 10);
    const pole = new Mesh(poleGeo, shared.metal);
    pole.position.y = height / 2;
    pole.castShadow = true;

    const housingMat = new MeshStandardMaterial({
        color: 0x2a2d33,
        roughness: 0.7,
        metalness: 0.3,
    });
    const faceTexture = lampFaceTexture();
    const faceMat = new MeshStandardMaterial({
        color: 0x9aa0a8,
        map: faceTexture,
        roughness: 0.35,
        emissive: 0xffffff,
        emissiveMap: faceTexture,
        emissiveIntensity: 0,
    });
    const headY = height + ft(4);
    const head = new Group();
    head.name = "lightPole.head";
    head.position.set(0, headY, 0);
    head.lookAt(...lookAt);
    const housing = new Mesh(shared.unitBox, housingMat);
    housing.scale.set(HEAD_W, HEAD_H, HEAD_D);
    housing.castShadow = true;
    const faceGeo = new PlaneGeometry(HEAD_W * 0.96, HEAD_H * 0.92);
    const face = new Mesh(faceGeo, faceMat);
    face.position.z = HEAD_D / 2 + 0.02;
    head.add(housing, face);

    const spot = new SpotLight(LAMP_WHITE, 0, 0, 0.62, 0.6, 0);
    spot.position.set(0, headY, 0);
    spot.target.position.set(...lookAt);
    spot.visible = false;
    object.add(pole, head, spot, spot.target);

    const center: Vector3Tuple = [0, headY, 0];
    const aim = new Vector3(...lookAt).sub(new Vector3(...center)).normalize();
    const facePoint: Vector3Tuple = [
        aim.x * (HEAD_D / 2),
        headY + aim.y * (HEAD_D / 2),
        aim.z * (HEAD_D / 2),
    ];

    return {
        object,
        lamp: { position: center, target: [...lookAt], power: 1 },
        glare: {
            position: facePoint,
            aim: [aim.x, aim.y, aim.z],
            size: HEAD_W * 0.2,
            power: 1,
        },
        setOn(on, k = 1) {
            faceMat.emissiveIntensity = on ? LAMP_LEVEL * k : 0;
            setLightIntensity(spot, on ? 1.6 * k : 0);
        },
        dispose() {
            poleGeo.dispose();
            faceGeo.dispose();
            housingMat.dispose();
            faceMat.dispose();
            faceTexture.dispose();
            spot.dispose();
        },
    };
}

/** A lamp or glare given relative to a pole's base, moved to `base`. */
export function atBase<T extends { position: Vector3Tuple }>(
    item: T,
    base: Vector3Tuple,
): T {
    return {
        ...item,
        position: [
            item.position[0] + base[0],
            item.position[1] + base[1],
            item.position[2] + base[2],
        ],
        ...("target" in item
            ? {
                  target: (item.target as Vector3Tuple).map(
                      (v, i) => v + base[i],
                  ) as Vector3Tuple,
              }
            : {}),
    };
}
