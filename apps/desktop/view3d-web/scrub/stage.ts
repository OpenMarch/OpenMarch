/**
 * TEMPORARY (see ../README.md). The scrub page's stage: one performer drawn
 * by the window's own `MarcherBodies` (its bodies, instrument and silk
 * meshes, skinned from its composer), seen square-on from the front and
 * from the performer's right against a height ruler.
 *
 * What is the page's own, and so differs from the window: the two cameras
 * (orthographic, so a height reads the same at any depth), the backdrop in
 * place of a venue, and no shadows. The lights are the window's day preset
 * (`createEnvironment`, `createEnvironmentMap`).
 */
import type { BodyPose } from "@/view3d/core/marchers/postures";
import {
    ACESFilmicToneMapping,
    CanvasTexture,
    Color,
    Group,
    LinearMipmapLinearFilter,
    Mesh,
    MeshBasicMaterial,
    OrthographicCamera,
    PlaneGeometry,
    RepeatWrapping,
    SRGBColorSpace,
    Scene,
    WebGLRenderer,
} from "three";
import {
    createEnvironment,
    createEnvironmentMap,
} from "@/view3d/core/environment";
import { FRONT_HEADING } from "@/view3d/core/marchers/facing";
import type { MarcherBodies } from "@/view3d/window/performers/marchers/marcherBodies";
import type { SilkMotionFrame } from "@/view3d/window/performers/marchers/silkSet";
import type { SilkHistory } from "@/view3d/window/performers/marchers/silkNets";
import type { ChannelPlay, FeetPlay } from "@/view3d/render/channelState";
import { FT, STEP_M } from "./scrubState";

/** The backdrop's tile: 8 steps (5 yards) wide, 32 ft tall, with a band of ground under it. */
const TILE_STEPS = 8;
const TILE_W = TILE_STEPS * STEP_M;
const RULER_FT = 32;
const GROUND_M = 0.6;
const TILE_H = RULER_FT * FT + GROUND_M;
const PX_PER_M = 224;
const TILES = 16;
/** How far behind the performer each backdrop stands, clear of a level flag pole. */
const BEHIND_M = 2.5;

const BACKDROP = "#8e97a5";
const GROUND = "#3b4452";
const LINE = "#6b7483";
const INK = "#1f2937";
/** The strip of the ruler's numbers at each view's left edge: its width, meters. */
const LABEL_W = 0.4;
const PEAK = 0xf97316;

/** The ruler: a line every foot, heavier every 5 ft; a tick on the ground every step. */
function rulerTexture(): CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(TILE_W * PX_PER_M);
    canvas.height = Math.round(TILE_H * PX_PER_M);
    const g = canvas.getContext("2d")!;
    const y = (m: number) => canvas.height - (m + GROUND_M) * PX_PER_M;
    g.fillStyle = BACKDROP;
    g.fillRect(0, 0, canvas.width, canvas.height);
    g.fillStyle = GROUND;
    g.fillRect(0, y(0), canvas.width, canvas.height - y(0));
    for (let ft = 1; ft <= RULER_FT; ft++) {
        const five = ft % 5 === 0;
        g.fillStyle = five ? INK : LINE;
        g.fillRect(0, y(ft * FT) - (five ? 2 : 1), canvas.width, five ? 4 : 2);
    }
    // a step is 22.5 in; the tile's edges are yard lines
    g.fillStyle = "#e5e7eb";
    for (let s = 0; s <= TILE_STEPS; s++) {
        const edge = s === 0 || s === TILE_STEPS;
        const w = edge ? 6 : 3;
        g.fillRect(
            (s / TILE_STEPS) * canvas.width - w / 2,
            y(0),
            w,
            (edge ? 0.3 : 0.15) * PX_PER_M,
        );
    }
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    texture.wrapS = RepeatWrapping;
    texture.repeat.set(TILES, 1);
    texture.minFilter = LinearMipmapLinearFilter;
    texture.anisotropy = 8;
    return texture;
}

/** The ruler's numbers, a foot apart, on a clear strip. */
function labelTexture(): CanvasTexture {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(LABEL_W * PX_PER_M);
    canvas.height = Math.round(TILE_H * PX_PER_M);
    const g = canvas.getContext("2d")!;
    g.font = "600 26px ui-monospace, monospace";
    g.textBaseline = "bottom";
    g.fillStyle = INK;
    for (let ft = 1; ft <= RULER_FT; ft++)
        g.fillText(
            `${ft} ft`,
            8,
            canvas.height - (ft * FT + GROUND_M) * PX_PER_M - 3,
        );
    const texture = new CanvasTexture(canvas);
    texture.colorSpace = SRGBColorSpace;
    return texture;
}

export type StageView = "front" | "side";
/**
 * A view a contact sheet can shoot: the stage's two, the performer from
 * behind, or from straight above with the silk laid out as a 2D figure's is (`silkFigure.ts`),
 * 3.2 m across as a figure's tile is.
 */
export type ShotView = StageView | "back" | "figure";
const FIGURE_HALF_M = 1.6;

export interface StageFrame {
    /** The show's count clock. */
    count: number;
    /** How far forward of the origin the performer stands, meters. */
    z: number;
    /** The heights the views show, meters: their bottom and top edges. */
    bottom: number;
    top: number;
    /** A line on the ruler at this height, meters; null for none. */
    peak: number | null;
    /** The silk's motion: seconds since the clock's zero, ground speed in m/s, a count's length in seconds. */
    seconds: number;
    speed: number;
    secondsPerCount: number;
    /** What the Horn/Equipment channel played at an earlier count, for the silk's past. */
    hornAt?: (count: number) => ChannelPlay | null;
    /** What the Feet played then. */
    feetAt?: (count: number) => FeetPlay;
    /** How far that held the silk in the plane its pole turns in, 0 to 1. */
    inPlaneAt?: (count: number) => number;
    /** Where the lower body has the rest of the performer at a count; null standing. */
    bodyAt?: (count: number) => BodyPose | null;
}

export class ScrubStage {
    readonly renderer: WebGLRenderer;
    private readonly scene = new Scene();
    private readonly camera = new OrthographicCamera(-1, 1, 1, -1, 0.1, 60);
    private readonly env = createEnvironment({ quality: "low" });
    private readonly envMap: ReturnType<typeof createEnvironmentMap>;
    private readonly texture = rulerTexture();
    private readonly backdrops: Record<StageView, Group>;
    /** The ruler's numbers, moved to the left edge of each view as it draws. */
    private readonly labels: Mesh;
    private readonly peaks: Mesh[] = [];
    private readonly disposables: { dispose(): void }[] = [];
    private bodies: MarcherBodies | null = null;
    /** The canvas size last set for the page, so it is set only when it changes. */
    private size = "";
    private readonly xz = new Float32Array(2);
    private readonly heading = new Float32Array([FRONT_HEADING]);
    private readonly placed = new Uint8Array([1]);
    private readonly silk: SilkMotionFrame & { distance: number[] } = {
        seconds: 0,
        distance: [0],
    };
    /** The frame posed last: what the silk's history reads. */
    private posed: StageFrame | null = null;

    constructor(canvas: HTMLCanvasElement) {
        this.renderer = new WebGLRenderer({ canvas, antialias: true });
        this.renderer.toneMapping = ACESFilmicToneMapping;
        this.renderer.outputColorSpace = SRGBColorSpace;
        this.renderer.setClearColor(new Color(BACKDROP));
        // the window's day lighting, without its sky: the backdrop stands in
        this.env.sky.mesh.visible = false;
        this.env.setLighting("day", [0, 0, 0]);
        this.renderer.toneMappingExposure = this.env.exposure;
        this.scene.add(this.env.root);
        this.envMap = createEnvironmentMap(this.renderer, "day");
        this.scene.environment = this.envMap.texture;
        this.scene.environmentIntensity = 0.6;
        this.backdrops = { front: this.backdrop(), side: this.backdrop() };
        // the side's faces the performer's right, its +X the way they face
        this.backdrops.side.rotation.y = -Math.PI / 2;
        this.scene.add(this.backdrops.front, this.backdrops.side);
        const strip = new PlaneGeometry(LABEL_W, TILE_H);
        strip.translate(LABEL_W / 2, TILE_H / 2 - GROUND_M, 0);
        const numbers = labelTexture();
        const ink = new MeshBasicMaterial({
            map: numbers,
            transparent: true,
            toneMapped: false,
        });
        this.labels = new Mesh(strip, ink);
        this.scene.add(this.labels);
        this.disposables.push(strip, numbers, ink);
    }

    /** A ruler wall with the peak's line just in front of it. */
    private backdrop(): Group {
        const group = new Group();
        const wall = new PlaneGeometry(TILE_W * TILES, TILE_H);
        wall.translate(0, TILE_H / 2 - GROUND_M, 0);
        const paint = new MeshBasicMaterial({
            map: this.texture,
            toneMapped: false,
        });
        const line = new PlaneGeometry(TILE_W * TILES, 0.02);
        const orange = new MeshBasicMaterial({
            color: PEAK,
            toneMapped: false,
        });
        const peak = new Mesh(line, orange);
        peak.position.z = 0.01;
        this.peaks.push(peak);
        group.add(new Mesh(wall, paint), peak);
        this.disposables.push(wall, paint, line, orange);
        return group;
    }

    /** The performer to draw; the caller owns and disposes it. */
    setBodies(bodies: MarcherBodies | null): void {
        if (this.bodies) this.scene.remove(this.bodies.group);
        this.bodies = bodies;
        // another performer or another plan: another past
        this.silk.history = this.history();
        if (bodies) this.scene.add(bodies.group);
    }

    /** The silk's past: one tempo, one way of going, the feet as they stood. */
    private history(): SilkHistory {
        const now = () => this.posed!;
        return {
            countAt: (seconds) => seconds / now().secondsPerCount,
            motionAt: (_, __, out) => {
                out[0] = FRONT_HEADING;
                out[1] = 0;
                out[2] = now().speed;
            },
            hornAt: (_, count) => now().hornAt?.(count),
            feetAt: (_, count) => now().feetAt?.(count),
            inPlaneAt: (_, count) => now().inPlaneAt?.(count) ?? 0,
            bodyAt: (_, count) => now().bodyAt?.(count) ?? null,
            key: () => now().speed + 1000 * now().secondsPerCount,
        };
    }

    /** Places the performer and composes its bones at `frame`. */
    private pose(frame: StageFrame): void {
        const { bodies } = this;
        this.posed = frame;
        this.xz[1] = frame.z;
        this.backdrops.front.position.z = frame.z - BEHIND_M;
        this.backdrops.side.position.x = BEHIND_M;
        for (const p of this.peaks) {
            p.visible = frame.peak !== null;
            p.position.y = frame.peak ?? 0;
        }
        if (!bodies) return;
        this.silk.seconds = frame.seconds;
        this.silk.distance[0] = frame.z;
        bodies.writeFrame(
            this.xz,
            this.heading,
            this.placed,
            frame.count,
            null,
            this.silk,
        );
        bodies.compose(this.renderer, true);
    }

    /** Draws `view` into the rectangle (x, y, w, h) of the canvas, in CSS pixels from its lower left. */
    private drawView(
        view: StageView | "back",
        frame: StageFrame,
        [x, y, w, h]: [number, number, number, number],
    ): void {
        const half = ((frame.top - frame.bottom) / 2) * (w / h);
        const c = this.camera;
        c.left = -half;
        c.right = half;
        c.top = frame.top;
        c.bottom = frame.bottom;
        c.updateProjectionMatrix();
        // square-on from the ground's height, so a height reads off the ruler behind
        if (view === "front") c.position.set(0, 0, frame.z + 20);
        else if (view === "back") c.position.set(0, 0, frame.z - 20);
        else c.position.set(-20, 0, frame.z);
        c.rotation.set(
            0,
            view === "front" ? 0 : view === "back" ? Math.PI : -Math.PI / 2,
            0,
        );
        c.updateMatrixWorld();
        // the numbers stand at the view's left edge, just in front of its backdrop
        this.labels.rotation.y = c.rotation.y;
        if (view === "front")
            this.labels.position.set(-half, 0, frame.z - BEHIND_M + 0.02);
        else if (view === "back")
            this.labels.position.set(half, 0, frame.z + BEHIND_M - 0.02);
        else this.labels.position.set(BEHIND_M - 0.02, 0, frame.z - half);
        // the front's backdrop turns around to stand before the performer
        const back = view === "back";
        this.backdrops.front.rotation.y = back ? Math.PI : 0;
        this.backdrops.front.position.z =
            frame.z + (back ? BEHIND_M : -BEHIND_M);
        this.backdrops.front.visible = view === "front" || back;
        this.backdrops.side.visible = view === "side";
        this.renderer.setViewport(x, y, w, h);
        this.renderer.setScissor(x, y, w, h);
        this.renderer.render(this.scene, c);
    }

    /** Draws the performer from straight above, the front sideline down the picture, as a 2D figure is seen. */
    private drawFigure(frame: StageFrame, w: number, h: number): void {
        const c = this.camera;
        c.left = -FIGURE_HALF_M * (w / h);
        c.right = FIGURE_HALF_M * (w / h);
        c.top = FIGURE_HALF_M;
        c.bottom = -FIGURE_HALF_M;
        c.updateProjectionMatrix();
        c.position.set(0, 20, frame.z);
        c.up.set(0, 0, -1);
        c.lookAt(0, 0, frame.z);
        c.updateMatrixWorld();
        c.up.set(0, 1, 0);
        this.backdrops.front.visible = false;
        this.backdrops.side.visible = false;
        this.labels.visible = false;
        this.renderer.setViewport(0, 0, w, h);
        this.renderer.render(this.scene, c);
        this.labels.visible = true;
    }

    /** Draws the canvas: `views` side by side. */
    draw(frame: StageFrame, views: readonly StageView[]): void {
        const canvas = this.renderer.domElement;
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        if (w === 0 || h === 0) return;
        const ratio = Math.min(window.devicePixelRatio, 2);
        const size = `${w}x${h}@${ratio}`;
        if (size !== this.size) {
            this.size = size;
            this.renderer.setPixelRatio(ratio);
            this.renderer.setSize(w, h, false);
        }
        this.pose(frame);
        this.renderer.setScissorTest(true);
        const gap = views.length > 1 ? 2 : 0;
        const each = (w - gap * (views.length - 1)) / views.length;
        views.forEach((view, i) =>
            this.drawView(view, frame, [i * (each + gap), 0, each, h]),
        );
        this.renderer.setScissorTest(false);
    }

    /** One view of `frame` as a PNG data URL, `w` by `h` pixels: a contact sheet's tile. */
    shot(frame: StageFrame, view: ShotView, w: number, h: number): string {
        // the next `draw` sizes the canvas for the page again
        this.size = "";
        this.renderer.setPixelRatio(1);
        this.renderer.setSize(w, h, false);
        this.bodies?.setFigureSilks(view === "figure");
        this.pose(frame);
        this.renderer.setScissorTest(false);
        if (view === "figure") this.drawFigure(frame, w, h);
        else this.drawView(view, frame, [0, 0, w, h]);
        this.bodies?.setFigureSilks(false);
        // read in the same task as the draw, before the buffer is cleared
        return this.renderer.domElement.toDataURL("image/png");
    }

    dispose(): void {
        this.setBodies(null);
        for (const d of this.disposables) d.dispose();
        this.texture.dispose();
        this.envMap.dispose();
        this.env.dispose();
        this.renderer.dispose();
    }
}
