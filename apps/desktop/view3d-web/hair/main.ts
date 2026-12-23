/**
 * TEMPORARY (see ../README.md). The hair page: any lineup of guards in any
 * hair, standing, marching or tossing, drawn by the window's own
 * `MarcherBodies`. It has no controls: `sheet.mjs` and `video.mjs` drive it
 * through `window.hair`.
 */
import {
    ACESFilmicToneMapping,
    Color,
    Mesh,
    MeshStandardMaterial,
    NoToneMapping,
    PerspectiveCamera,
    PlaneGeometry,
    SRGBColorSpace,
    Scene,
    WebGLRenderer,
} from "three";
import {
    createEnvironment,
    createEnvironmentMap,
} from "@/view3d/core/environment";
import {
    BODY_TYPES,
    SKIN_TONES,
    defaultPerformerBody,
    sectionUniform,
    type BodyType,
} from "@/view3d/core/marchers/looks";
import {
    HAIR_COLORS,
    HAIR_STYLES,
    type HairColorName,
    type HairStyle,
} from "@/view3d/core/marchers/hair";
import type { GuardFamilyId } from "@/view3d/core/guard";
import {
    loadBodies,
    loadClassClips,
    loadManifest,
} from "@/view3d/window/performers/marchers/marcherAssets";
import {
    HairStage,
    type HairPerformer,
} from "@/view3d/window/performers/__test__/hairStage";

/** A performer, in plain values: what the scripts send. */
export interface PageGuard {
    /** A marcher ID, whose own body and hair they get where nothing says otherwise. */
    id?: number;
    style?: HairStyle;
    color?: HairColorName;
    body?: BodyType;
    tone?: number;
    length?: number;
    volume?: number;
    piece?: GuardFamilyId;
    /** Where they stand at each count, m, and which way they face, degrees. */
    path?: [number, number][];
    heading?: number[];
    cues?: HairPerformer["cues"];
}
interface PageShot {
    count: number;
    /** Where the camera is and looks, m, and its angle of view, degrees. */
    from: [number, number, number];
    at: [number, number, number];
    fov: number;
    closed?: boolean;
}

const canvas = document.getElementById("stage") as HTMLCanvasElement;
const renderer = new WebGLRenderer({
    canvas,
    antialias: true,
    alpha: true,
    preserveDrawingBuffer: true,
});
renderer.toneMapping = ACESFilmicToneMapping;
renderer.outputColorSpace = SRGBColorSpace;
renderer.setClearColor(new Color("#a9b4c2"));
const scene = new Scene();
const env = createEnvironment({ quality: "low" });
env.sky.mesh.visible = false;
env.setLighting("day", [0, 0, 0]);
renderer.toneMappingExposure = env.exposure;
scene.add(env.root);
scene.environment = createEnvironmentMap(renderer, "day").texture;
scene.environmentIntensity = 0.6;
const ground = new Mesh(
    new PlaneGeometry(200, 200),
    new MeshStandardMaterial({ color: 0x5d7a52, roughness: 1 }),
);
ground.rotation.x = -Math.PI / 2;
scene.add(ground);
const camera = new PerspectiveCamera(30, 1, 0.05, 300);

const [bodies, clips, manifest] = await Promise.all([
    loadBodies(),
    loadClassClips(1),
    loadManifest(),
]);
const assets = {
    bodies,
    clips: new Map(clips.map((c) => [c.name, c])),
    manifest,
};
let stage: HairStage | null = null;

const api = {
    styles: HAIR_STYLES,
    bodies: BODY_TYPES,
    /** Puts `guards` on the field. */
    cast(
        guards: PageGuard[],
        options: {
            counts?: number;
            bpm?: number;
            quality?: "high" | "low";
        } = {},
    ): void {
        if (stage) {
            scene.remove(stage.bodies.group);
            stage.dispose();
        }
        stage = new HairStage(
            assets,
            guards.map((g, i): HairPerformer => {
                const body = defaultPerformerBody(g.id ?? i);
                const { path, heading } = g;
                return {
                    look: {
                        body: {
                            ...body,
                            bodyType: g.body ?? body.bodyType,
                            skinTone:
                                g.tone === undefined
                                    ? body.skinTone
                                    : SKIN_TONES[g.tone],
                            hair: {
                                style: g.style ?? body.hair!.style,
                                color: g.color
                                    ? HAIR_COLORS[g.color]
                                    : body.hair!.color,
                                length:
                                    g.length ??
                                    (g.style ? 1 : body.hair!.length),
                                volume:
                                    g.volume ??
                                    (g.style ? 1 : body.hair!.volume),
                            },
                        },
                        uniform: sectionUniform(
                            "Color Guard",
                            "up",
                            undefined,
                            g.piece === "rifle" || g.piece === "sabre"
                                ? g.piece
                                : undefined,
                        ),
                    },
                    piece: g.piece,
                    path: path
                        ? (k) => path[Math.min(k, path.length - 1)]
                        : undefined,
                    heading: heading
                        ? (k) =>
                              (heading[Math.min(k, heading.length - 1)] *
                                  Math.PI) /
                              180
                        : undefined,
                    cues: g.cues,
                };
            }),
            options,
        );
        scene.add(stage.bodies.group);
    },
    /** A picture of the field, `width` × `height` px, as a data URL. */
    shot(
        s: PageShot,
        width: number,
        height: number,
        type = "image/png",
    ): string {
        if (!stage) throw new Error("nobody is on the field");
        renderer.setPixelRatio(1);
        renderer.setSize(width, height, false);
        camera.fov = s.fov;
        camera.aspect = width / height;
        camera.position.set(...s.from);
        camera.lookAt(...s.at);
        camera.updateProjectionMatrix();
        stage.set(s.count, s.closed, s.from);
        stage.bodies.compose(renderer, true);
        renderer.render(scene, camera);
        return canvas.toDataURL(type, 0.93);
    },
    /**
     * Each style's portrait for the app's looks panel (`portraits.mjs`): hair
     * in red, skin in green and the rest in blue, each as bright as the light
     * makes it, over nothing. The panel tints the three
     * (`window/overlay/portraits.ts`).
     */
    portraits(size: number): string[] {
        const blue = (o: object) =>
            Object.fromEntries(Object.keys(o).map((k) => [k, 0x0000ff]));
        const uniform = sectionUniform("Color Guard", "up");
        if (stage) {
            scene.remove(stage.bodies.group);
            stage.dispose();
        }
        stage = new HairStage(
            assets,
            HAIR_STYLES.map(
                (style, i): HairPerformer => ({
                    look: {
                        body: {
                            ...defaultPerformerBody(1),
                            bodyType: "neutral-average",
                            skinTone: 0x00ff00,
                            hair: {
                                style,
                                color: 0xff0000,
                                length: 1,
                                volume: 1,
                            },
                        },
                        uniform: {
                            ...uniform,
                            colors: blue(
                                uniform.colors,
                            ) as typeof uniform.colors,
                            // no flagpole beside the head
                            options: { ...uniform.options, carry: undefined },
                        },
                    },
                    path: () => [i * 6, 0],
                    heading: () => (105 * Math.PI) / 180,
                }),
            ),
            { counts: 4, quality: "high" },
        );
        scene.add(stage.bodies.group);
        ground.visible = false;
        env.root.traverse((o) => {
            if (o instanceof Mesh) o.visible = false;
        });
        renderer.toneMapping = NoToneMapping;
        renderer.setClearColor(0x000000, 0);
        return HAIR_STYLES.map((_, i) =>
            api.shot(
                {
                    count: 1,
                    from: [i * 6, 1.72, 3.4],
                    at: [i * 6, 1.6, 0],
                    fov: 10.5,
                },
                size,
                size,
            ),
        );
    },
    drawCalls: () => renderer.info.render.calls,
};
declare global {
    interface Window {
        hair?: typeof api;
    }
}
window.hair = api;
