import {
  AmbientLight,
  BoxGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  OrthographicCamera,
  PerspectiveCamera,
  Quaternion,
  Raycaster,
  Scene,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { SLOTS_PER_DAY } from "../lib/time";

/**
 * The week as a cylinder. One ring per day, one slat per quarter hour.
 *
 *  hero   perspective view, bleeds off the sign-in page
 *  sheet  straight-on view whose rings line up with the day columns below it
 */
export type SlatKind = "free" | "past" | "now" | "task" | "recurring" | "block";

export interface DrumColors {
  slat: string;
  lit: string;
  core: string;
  task: string;
  recurring: string;
  block: string;
  now: string;
}

const STEP = (Math.PI * 2) / SLOTS_PER_DAY;
const LIFT: Record<SlatKind, number> = {
  free: 0,
  past: -0.5,
  now: 1.1,
  task: 0.8,
  recurring: 0.8,
  block: 0.45,
};
const X_AXIS = new Vector3(1, 0, 0);
const HERO_DISTANCE = 12;

export class Drum {
  private canvas: HTMLCanvasElement;
  private view: "hero" | "sheet";
  private rings: number;
  private colors: DrumColors;
  private still: boolean;

  private renderer: WebGLRenderer;
  private scene = new Scene();
  private body = new Group();
  private camera: PerspectiveCamera | OrthographicCamera;
  private slats: InstancedMesh<BoxGeometry, MeshStandardMaterial>;
  private core: Mesh<CylinderGeometry, MeshStandardMaterial>;
  private kinds: SlatKind[] = [];
  private lift: Float32Array;
  private tint: Float32Array;
  private lit: number;
  private focus: number;
  private focusTarget: number;
  private pointer: Vector2 | null = null;
  private lean = { x: 0, y: 0 };
  private hover: { ring: number; slot: number } | null = null;
  private frame = 0;
  private last = 0;
  private visible = true;
  private radius = 1.55;
  private ray = new Raycaster();
  private resizer: ResizeObserver;
  private watcher: IntersectionObserver;

  constructor(
    canvas: HTMLCanvasElement,
    view: "hero" | "sheet",
    rings: number,
    colors: DrumColors,
    still: boolean,
  ) {
    this.canvas = canvas;
    this.view = view;
    this.rings = rings;
    this.colors = colors;
    this.still = still;
    this.lit = view === "sheet" ? rings : 0;
    const now = new Date();
    this.focus = this.focusTarget = now.getHours() * 4 + now.getMinutes() / 15;

    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.camera =
      view === "hero"
        ? new PerspectiveCamera(30, 1, 0.1, 80)
        : new OrthographicCamera(-1, 1, 1, -1, 0.1, 80);
    this.camera.position.z = HERO_DISTANCE;

    const key = new DirectionalLight(0xffffff, 3);
    key.position.set(-3, 5, 5);
    const fill = new DirectionalLight(0xffffff, 1);
    fill.position.set(4, -3, 3);
    this.scene.add(key, fill, new AmbientLight(0xffffff, 0.8), this.body);
    if (view === "hero") this.body.rotation.z = -0.3;

    const count = rings * SLOTS_PER_DAY;
    this.lift = new Float32Array(count);
    this.tint = new Float32Array(count * 3).fill(-1);
    this.slats = new InstancedMesh(
      new BoxGeometry(1, 1, 1),
      new MeshStandardMaterial({ metalness: 0.2, roughness: 0.45 }),
      count,
    );
    this.slats.frustumCulled = false;
    this.core = new Mesh(
      new CylinderGeometry(1, 1, 1, 96),
      new MeshStandardMaterial({ color: colors.core, metalness: 0.3, roughness: 0.6 }),
    );
    this.core.rotation.z = Math.PI / 2;
    this.body.add(this.slats, this.core);

    this.resizer = new ResizeObserver(() => this.resize());
    this.resizer.observe(canvas);
    this.watcher = new IntersectionObserver(([entry]) => {
      this.visible = entry.isIntersecting;
      this.wake();
    });
    this.watcher.observe(canvas);
    this.resize();
  }

  setKinds(kinds: SlatKind[]) {
    this.kinds = kinds;
    this.wake();
  }

  /** How many rings are awake. The loading screen raises this once per finished step. */
  setLit(count: number) {
    this.lit = count;
    this.wake();
  }

  /** The quarter hour that faces the viewer. Follows scrolling, so it never eases. */
  setFocus(slot: number) {
    this.focus = this.focusTarget = slot;
    this.wake();
  }

  setColors(colors: DrumColors) {
    this.colors = colors;
    this.core.material.color.set(colors.core);
    this.tint.fill(-1);
    this.wake();
  }

  /** Canvas coordinates from -1 to 1, or null when the pointer is elsewhere. */
  setPointer(point: { x: number; y: number } | null) {
    if (!point && !this.pointer) return;
    this.pointer = point && new Vector2(point.x, point.y);
    this.wake();
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.visible = false;
    this.resizer.disconnect();
    this.watcher.disconnect();
    this.slats.geometry.dispose();
    this.slats.material.dispose();
    this.slats.dispose();
    this.core.geometry.dispose();
    this.core.material.dispose();
    this.renderer.dispose();
  }

  private resize() {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    if (this.camera instanceof PerspectiveCamera) {
      this.camera.aspect = width / height;
    } else {
      // One world unit per day column, so rings and columns share their edges.
      const half = this.rings / 2;
      this.camera.left = -half;
      this.camera.right = half;
      this.camera.top = (half * height) / width;
      this.camera.bottom = -this.camera.top;
      this.radius = this.camera.top * 0.84;
    }
    this.camera.updateProjectionMatrix();
    this.core.scale.set(this.radius * 0.95, this.rings * 0.995, this.radius * 0.95);
    // Drawn now: waiting a frame would show a stretched or empty canvas.
    this.draw(0);
    this.wake();
  }

  private wake() {
    if (this.frame || !this.visible) return;
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.tick);
  }

  private tick = (time: number) => {
    this.frame = 0;
    const dt = Math.min(0.05, Math.max(0, (time - this.last) / 1000));
    this.last = time;
    if (this.draw(dt) && this.visible) this.frame = requestAnimationFrame(this.tick);
  };

  /** Renders one frame. Returns true while something is still moving. */
  private draw(dt: number) {
    let busy = false;
    const ease = (from: number, to: number, speed: number) => {
      if (this.still || Math.abs(to - from) < 0.0008) return to;
      busy = true;
      return from + (to - from) * (1 - Math.exp(-speed * dt));
    };

    this.focus = ease(this.focus, this.focusTarget, 5);
    if (this.view === "hero") {
      this.lean.x = ease(this.lean.x, this.pointer?.x ?? 0, 4);
      this.lean.y = ease(this.lean.y, this.pointer?.y ?? 0, 4);
      this.body.rotation.y = -0.45 + this.lean.x * 0.12;
      this.body.rotation.x = 0.15 - this.lean.y * 0.1;
    }
    this.hover = this.findHover();

    const matrix = new Matrix4();
    const turn = new Quaternion();
    const at = new Vector3();
    const size = new Vector3();
    const target = new Color();
    const shown = new Color();
    const core = new Color(this.colors.core);
    const R = this.radius;
    const thick = R * 0.06;
    const wide = R * STEP * 0.68;

    for (let ring = 0; ring < this.rings; ring++) {
      const resting = ring < this.lit ? this.colors.lit : this.colors.slat;
      for (let slot = 0; slot < SLOTS_PER_DAY; slot++) {
        const i = ring * SLOTS_PER_DAY + slot;
        const kind = this.kinds[i] ?? "free";
        // Distance from the front, so a change ripples around the cylinder.
        const turned = (slot - this.focus + SLOTS_PER_DAY * 2) % SLOTS_PER_DAY;
        const away = Math.min(turned, SLOTS_PER_DAY - turned) / (SLOTS_PER_DAY / 2);

        let lift = LIFT[kind];
        if (this.hover) {
          const gap = Math.abs(slot - this.hover.slot);
          const ds = Math.min(gap, SLOTS_PER_DAY - gap) / 4;
          const dr = (ring - this.hover.ring) / 0.8;
          lift += 2.8 * Math.exp(-(ds * ds + dr * dr));
        }
        this.lift[i] = ease(this.lift[i], lift, 13 - away * 7);

        const height = thick * (1 + this.lift[i] * 1.2);
        const angle = (slot - this.focus) * STEP;
        const r = R * 0.94 + height / 2;
        turn.setFromAxisAngle(X_AXIS, angle);
        at.set(ring - (this.rings - 1) / 2, -Math.sin(angle) * r, Math.cos(angle) * r);
        size.set(0.95, wide, height);
        this.slats.setMatrixAt(i, matrix.compose(at, turn, size));

        target.set(kind === "free" || kind === "past" ? resting : this.colors[kind]);
        if (kind === "past") target.lerp(core, 0.45);
        const c = i * 3;
        // Negative means never drawn, or the theme changed: take the colour as is.
        if (this.tint[c] < 0) this.tint.set([target.r, target.g, target.b], c);
        const speed = 8 - away * 6;
        this.tint[c] = ease(this.tint[c], target.r, speed);
        this.tint[c + 1] = ease(this.tint[c + 1], target.g, speed);
        this.tint[c + 2] = ease(this.tint[c + 2], target.b, speed);
        shown.setRGB(this.tint[c], this.tint[c + 1], this.tint[c + 2]);
        this.slats.setColorAt(i, shown);
      }
    }
    this.slats.instanceMatrix.needsUpdate = true;
    if (this.slats.instanceColor) this.slats.instanceColor.needsUpdate = true;
    this.renderer.render(this.scene, this.camera);
    return busy;
  }

  private findHover() {
    if (!this.pointer || this.still) return null;
    this.body.updateMatrixWorld();
    this.ray.setFromCamera(this.pointer, this.camera);
    const hit = this.ray.intersectObject(this.core)[0];
    if (!hit) return null;
    const p = this.body.worldToLocal(hit.point.clone());
    const slot = Math.atan2(-p.y, p.z) / STEP + this.focus;
    return {
      ring: p.x + (this.rings - 1) / 2,
      slot: (slot + SLOTS_PER_DAY * 2) % SLOTS_PER_DAY,
    };
  }
}
