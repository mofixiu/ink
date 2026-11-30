// The Music library's records in 3D, on a see-through canvas laid over the page.
//
// The page lays out the Figma: a grid of cover buttons and the turntable tile. This scene puts a
// real record over each button (a sleeve with the cover on it and a disc inside), locked to where
// the button is on screen, so scrolling and resizing just work. Pull one out and it flies to the
// spot the page marks for it, turning over on the way; its disc slides out of the sleeve; drag the
// disc onto the turntable and it lands on the platter and spins while the song plays.
//
// World units are CSS pixels at z = 0, with the origin in the middle of the window, so a DOM
// rect maps straight onto the scene. React owns what's pulled out and what's on the turntable;
// this only draws that and reports taps and drags back through `hooks`.
import * as THREE from "three";
import type { Release } from "@/lib/releases";

export type SceneState = {
  /** the record that's out of the grid, or null */
  pulled: number | null;
  /** the record whose disc is on the turntable, or null */
  deck: number | null;
  /** the turntable is turning (a song is actually playing) */
  spinning: boolean;
};

export type SceneHooks = {
  /** another sleeve was tapped while a record is out */
  pull(index: number): void;
  /** a tap on empty space while a record is out */
  putBack(): void;
  /** the pulled record's disc was let go over the turntable */
  drop(index: number): void;
  /** the disc is being carried, and whether it's over the turntable */
  carry(carrying: boolean, overDeck: boolean): void;
  /** a tap on the turntable while a record is out but already playing there */
  deckTap(): void;
  /** every cover is in: the flat ones underneath can go */
  ready(): void;
};

export type SceneElements = {
  canvas: HTMLCanvasElement;
  /** the cover buttons in the grid, in release order */
  slots: HTMLElement[];
  /** an empty box the page positions for a pulled-out record */
  spot: HTMLElement;
  /** record-player.png on the turntable tile */
  deckArt: HTMLElement;
  /** the layer that catches taps and drags while a record is out */
  stage: HTMLElement;
};

// Sizes in sleeve widths.
const DEPTH = 0.022;
const CORNER = 5 / 279; // the Figma covers' 5px corners at 279px
const DISC_R = 0.47;
const PEEK_PULLED = 0.5;
const PEEK_HOVER = 0.11;
// Where the platter is on record-player.png (512×384), and the record's radius on it.
const PLATTER = { x: 196 / 512, y: 204 / 384, r: 117 / 512 };
const CARRY_Z = 140;
const SPIN = 3.6; // rad/s, a little faster than 33⅓ so the label reads as turning
const COVER_CELLS = 160; // the covers are 160 cells across; the reveal counts up to it

const ease = (t: number) => 1 - Math.pow(1 - t, 3);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

function roundedSquare(radius: number) {
  const h = 0.5;
  const r = radius;
  const s = new THREE.Shape();
  s.moveTo(-h + r, -h);
  s.lineTo(h - r, -h);
  s.quadraticCurveTo(h, -h, h, -h + r);
  s.lineTo(h, h - r);
  s.quadraticCurveTo(h, h, h - r, h);
  s.lineTo(-h + r, h);
  s.quadraticCurveTo(-h, h, -h, h - r);
  s.lineTo(-h, -h + r);
  s.quadraticCurveTo(-h, -h, -h + r, -h);
  return s;
}

// A flat face in the shape of the sleeve, with UVs running 0–1 across it.
function faceGeometry() {
  const geometry = new THREE.ShapeGeometry(roundedSquare(CORNER), 4);
  const pos = geometry.attributes.position;
  const uv = geometry.attributes.uv;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) + 0.5, pos.getY(i) + 0.5);
  uv.needsUpdate = true;
  return geometry;
}

function canvas2d(w: number, h: number) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d");
  if (!g) throw new Error("No 2D canvas");
  return { c, g };
}

function pixelTexture(c: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.NearestFilter;
  t.anisotropy = 4;
  return t;
}

// The disc as pixel art: grooves in rings, a run-out band, the cover cut round for a label with
// a ring of the cover's accent colour, and the spindle hole.
function vinylTexture(label: HTMLImageElement | null, accent: string) {
  const N = 160;
  const R = N / 2;
  const labelR = R * 0.36;
  const { c, g } = canvas2d(N, N);
  const image = g.createImageData(N, N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const d = Math.hypot(x + 0.5 - R, y + 0.5 - R);
      const i = (y * N + x) * 4;
      if (d > R - 0.5) continue;
      let v: number;
      if (d > R - 2.5) v = 0x34;
      else if (d < labelR + 4) v = 0x0d;
      else {
        const ring = Math.floor((d - labelR) / 2.5);
        v = ring % 6 === 0 ? 0x26 : ring % 2 ? 0x15 : 0x1c;
      }
      image.data[i] = v;
      image.data[i + 1] = v;
      image.data[i + 2] = v + 3;
      image.data[i + 3] = 255;
    }
  }
  g.putImageData(image, 0, 0);
  g.save();
  g.beginPath();
  g.arc(R, R, labelR, 0, Math.PI * 2);
  g.clip();
  if (label) g.drawImage(label, R - labelR, R - labelR, labelR * 2, labelR * 2);
  else {
    g.fillStyle = accent;
    g.fillRect(0, 0, N, N);
  }
  g.restore();
  g.strokeStyle = accent;
  g.lineWidth = 2;
  g.beginPath();
  g.arc(R, R, labelR + 1, 0, Math.PI * 2);
  g.stroke();
  g.fillStyle = "#000";
  g.fillRect(R - 2, R - 2, 4, 4);
  return pixelTexture(c);
}

// The light catching the grooves. It doesn't turn with the record, which is what sells the spin.
function shineTexture() {
  const N = 160;
  const R = N / 2;
  const { c, g } = canvas2d(N, N);
  const image = g.createImageData(N, N);
  const gap = (a: number, b: number) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const dx = x + 0.5 - R;
      const dy = y + 0.5 - R;
      const d = Math.hypot(dx, dy);
      if (d < R * 0.36 + 7 || d > R - 4) continue;
      const a = Math.atan2(dy, dx);
      let alpha = 0;
      if (gap(a, -2.3) < 0.24) alpha = gap(a, -2.3) < 0.1 ? 0.26 : 0.14;
      else if (gap(a, 0.84) < 0.16) alpha = gap(a, 0.84) < 0.06 ? 0.18 : 0.09;
      const i = (y * N + x) * 4;
      image.data[i] = 255;
      image.data[i + 1] = 255;
      image.data[i + 2] = 255;
      image.data[i + 3] = Math.round(alpha * 255);
    }
  }
  g.putImageData(image, 0, 0);
  return pixelTexture(c);
}

// The back of the sleeve, printed like a record's: title, tracklist and the label, on the same
// PICO-8 paper as the covers. You see it as a record turns over on its way out.
function backTexture(release: Release, font: string) {
  const N = 560;
  const { c, g } = canvas2d(N, N);
  g.fillStyle = "#fff1e8";
  g.fillRect(0, 0, N, N);
  g.strokeStyle = "#1d2b53";
  g.lineWidth = 4;
  g.strokeRect(22, 22, N - 44, N - 44);
  g.fillStyle = "#1d2b53";
  g.textBaseline = "top";
  g.font = `400 34px ${font}`;
  g.fillText(release.title.toUpperCase(), 48, 52, N - 96);
  g.font = `400 18px ${font}`;
  g.fillStyle = "#83769c";
  g.fillText(`${release.artist} · ${release.kind} · ${release.year}`.toUpperCase(), 48, 100, N - 96);
  g.fillStyle = "#1d2b53";
  release.tracks.slice(0, 8).forEach((track, i) => {
    g.font = `400 20px ${font}`;
    g.fillText(`${i + 1}. ${track.title}`.toUpperCase(), 48, 160 + i * 40, N - 96);
  });
  g.font = `400 16px ${font}`;
  g.fillStyle = "#83769c";
  g.fillText(`INK LAB INC. · ${release.label}`.toUpperCase(), 48, N - 66, N - 96);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// The cover, drawn through a shader that can show it as coarse pixels: it "boots up" from big
// cells to the real thing when the page opens and when a record is pulled out.
function coverMaterial() {
  const cells = { value: 6 };
  const material = new THREE.MeshBasicMaterial({ color: 0x141414 });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uCells = cells;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform float uCells;")
      .replace(
        "#include <map_fragment>",
        `#ifdef USE_MAP
          vec2 inkUv = uCells > 0.5 ? ( floor( vMapUv * uCells ) + 0.5 ) / uCells : vMapUv;
          vec4 sampledDiffuseColor = uCells > 0.5 ? textureLod( map, inkUv, 0.0 ) : texture2D( map, vMapUv );
          diffuseColor *= sampledDiffuseColor;
        #endif`,
      );
  };
  material.customProgramCacheKey = () => "ink-cover";
  return { material, cells };
}

type DiscMode = "sleeve" | "carry" | "deck";

type Pose = { p: THREE.Vector3; q: THREE.Quaternion; s: number };

class Record {
  readonly root = new THREE.Group();
  readonly sleeve: THREE.Mesh;
  readonly face: THREE.Mesh;
  readonly back: THREE.Mesh;
  readonly faceMat: THREE.MeshBasicMaterial;
  readonly cells: { value: number };
  readonly edgeMat = new THREE.MeshBasicMaterial({ color: 0xd9c9bb });
  readonly backMat = new THREE.MeshBasicMaterial({ color: 0xfff1e8 });
  readonly disc = new THREE.Group();
  readonly spinner = new THREE.Group();
  readonly vinylMat = new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide });
  readonly shineMat: THREE.MeshBasicMaterial;

  flight = 0; // 0 in the grid, 1 at the pulled-out spot
  lift = 0;
  tiltX = 0;
  tiltY = 0;
  hover: { px: number; py: number } | null = null;
  peek = 0;
  dim = 0;
  reveal = -1; // -1 waiting for the cover; 0–1 sharpening; 1 done
  revealDelay = 0;
  spinRate = 0;
  mode: DiscMode = "sleeve";
  from: Pose = { p: new THREE.Vector3(), q: new THREE.Quaternion(), s: 1 };
  blend = 1;
  loaded = false;

  constructor(
    readonly index: number,
    readonly release: Release,
    shapes: { face: THREE.BufferGeometry; body: THREE.BufferGeometry; disc: THREE.BufferGeometry },
    shine: THREE.Texture,
  ) {
    const { material, cells } = coverMaterial();
    this.faceMat = material;
    this.cells = cells;
    this.sleeve = new THREE.Mesh(shapes.body, [this.backMat, this.edgeMat]);
    this.face = new THREE.Mesh(shapes.face, this.faceMat);
    this.face.position.z = DEPTH / 2 + 0.0006;
    this.back = new THREE.Mesh(shapes.face, this.backMat);
    this.back.position.z = -DEPTH / 2 - 0.0006;
    this.back.rotation.y = Math.PI;
    this.root.add(this.sleeve, this.face, this.back);
    for (const part of [this.sleeve, this.face, this.back]) part.userData.record = index;

    const vinyl = new THREE.Mesh(shapes.disc, this.vinylMat);
    vinyl.userData.record = index;
    vinyl.userData.disc = true;
    this.spinner.add(vinyl);
    this.shineMat = new THREE.MeshBasicMaterial({ map: shine, transparent: true, depthWrite: false });
    const glint = new THREE.Mesh(shapes.disc, this.shineMat);
    glint.position.z = 0.001;
    this.disc.add(this.spinner, glint);
    this.disc.visible = false;
  }
}

export class LibraryScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(30, 1, 1, 20000);
  private readonly records: Record[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private readonly reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly textures: THREE.Texture[] = [];
  private state: SceneState;
  private width = 1;
  private height = 1;
  private last = performance.now();
  private loadedCount = 0;
  private readyFired = false;
  private down: { x: number; y: number; onPulled: boolean; target: number | null; id: number } | null = null;
  private carrying = false;
  private overDeck = false;
  private readonly carryAt = new THREE.Vector3();
  private readonly carryVel = new THREE.Vector2();
  private lastMove = { x: 0, y: 0, t: 0 };
  private disposed = false;

  // scratch objects, reused every frame
  private readonly v = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly ndc = new THREE.Vector2();
  private readonly snap = new THREE.Vector3();

  constructor(
    private readonly el: SceneElements,
    releases: Release[],
    private readonly hooks: SceneHooks,
    initial: SceneState,
  ) {
    this.state = initial;
    this.renderer = new THREE.WebGLRenderer({ canvas: el.canvas, alpha: true, antialias: true, powerPreference: "high-performance" });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    const body = new THREE.ExtrudeGeometry(roundedSquare(CORNER), { depth: 1, bevelEnabled: false, curveSegments: 4 });
    body.translate(0, 0, -0.5);
    body.scale(1, 1, DEPTH);
    const face = faceGeometry();
    const disc = new THREE.CircleGeometry(DISC_R, 72);
    this.geometries.push(body, face, disc);
    const shine = shineTexture();
    this.textures.push(shine);

    const font = getComputedStyle(document.body).fontFamily || "monospace";
    const loader = new THREE.ImageLoader();
    releases.forEach((release, index) => {
      const record = new Record(index, release, { face, body, disc }, shine);
      record.revealDelay = index * 0.09;
      this.records.push(record);
      this.scene.add(record.root, record.disc);
      // the back of the sleeve is set in the pixel font, so wait for it
      document.fonts.ready.then(() => {
        if (this.disposed) return;
        const back = backTexture(release, font);
        this.textures.push(back);
        record.backMat.map = back;
        record.backMat.color.set(0xffffff);
        record.backMat.needsUpdate = true;
      });
      loader.load(
        release.cover,
        (image) => {
          if (this.disposed) return;
          const texture = new THREE.Texture(image);
          texture.colorSpace = THREE.SRGBColorSpace;
          texture.anisotropy = 8;
          texture.needsUpdate = true;
          const vinyl = vinylTexture(image, release.accent);
          this.textures.push(texture, vinyl);
          record.faceMat.map = texture;
          record.faceMat.color.set(0xffffff);
          record.faceMat.needsUpdate = true;
          record.vinylMat.map = vinyl;
          record.vinylMat.needsUpdate = true;
          record.loaded = true;
          record.reveal = this.reduced.matches ? 1 : 0;
          this.loaded();
        },
        undefined,
        () => this.loaded(),
      );
      // until the cover's in, the label is the accent colour
      const plain = vinylTexture(null, release.accent);
      this.textures.push(plain);
      record.vinylMat.map = plain;
    });

    this.resize();
    window.addEventListener("resize", this.resize);
    el.stage.addEventListener("pointerdown", this.onDown);
    el.stage.addEventListener("pointermove", this.onMove);
    el.stage.addEventListener("pointerup", this.onUp);
    el.stage.addEventListener("pointercancel", this.onCancel);
    this.renderer.setAnimationLoop(this.frame);
  }

  /** React tells the scene what's out and what's playing. */
  update(next: SceneState) {
    const prev = this.state;
    this.state = next;
    if (next.pulled !== null && next.pulled !== prev.pulled) {
      const record = this.records[next.pulled];
      // a quick re-sharpen as it comes out
      if (record?.loaded && !this.reduced.matches) record.reveal = Math.min(record.reveal, 0.45);
    }
    if (next.pulled === null && this.carrying) this.endCarry(false);
  }

  /** The pointer is over a cover in the grid (px, py from -0.5 to 0.5 across it). */
  hover(index: number, px: number, py: number) {
    const record = this.records[index];
    if (record) record.hover = { px, py };
  }

  unhover(index: number) {
    const record = this.records[index];
    if (record) record.hover = null;
  }

  dispose() {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    window.removeEventListener("resize", this.resize);
    this.el.stage.removeEventListener("pointerdown", this.onDown);
    this.el.stage.removeEventListener("pointermove", this.onMove);
    this.el.stage.removeEventListener("pointerup", this.onUp);
    this.el.stage.removeEventListener("pointercancel", this.onCancel);
    for (const record of this.records) {
      record.faceMat.dispose();
      record.edgeMat.dispose();
      record.backMat.dispose();
      record.vinylMat.dispose();
      record.shineMat.dispose();
    }
    for (const geometry of this.geometries) geometry.dispose();
    for (const texture of this.textures) texture.dispose();
    this.renderer.dispose();
  }

  private loaded() {
    this.loadedCount++;
    if (!this.readyFired && this.loadedCount >= this.records.length) {
      this.readyFired = true;
      this.hooks.ready();
    }
  }

  private readonly resize = () => {
    this.width = Math.max(1, window.innerWidth);
    this.height = Math.max(1, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(this.width, this.height, false);
    this.camera.aspect = this.width / this.height;
    // far enough back that the window is exactly `height` world units tall at z = 0
    this.camera.position.set(0, 0, this.height / 2 / Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)));
    this.camera.near = 10;
    this.camera.far = this.camera.position.z * 4;
    this.camera.updateProjectionMatrix();
  };

  /** A screen point (CSS px) as a world point on the z = `z` plane. */
  private screenToWorld(x: number, y: number, z: number, out: THREE.Vector3) {
    if (z === 0) return out.set(x - this.width / 2, this.height / 2 - y, 0);
    this.ndc.set((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const ray = this.raycaster.ray;
    const t = (z - ray.origin.z) / ray.direction.z;
    return out.copy(ray.origin).addScaledVector(ray.direction, t);
  }

  /** Where a DOM box is, as a centre and size in the world. */
  private boxOf(el: Element) {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2 - this.width / 2, y: this.height / 2 - (r.top + r.height / 2), w: r.width, h: r.height, rect: r };
  }

  private platter() {
    const r = this.el.deckArt.getBoundingClientRect();
    const sx = r.left + PLATTER.x * r.width;
    const sy = r.top + PLATTER.y * r.height;
    return { sx, sy, sr: PLATTER.r * r.width, rect: r };
  }

  private isOverDeck(x: number, y: number) {
    const { sx, sy, sr, rect } = this.platter();
    if (!rect.width) return false;
    const pad = 28;
    const inTile = x > rect.left - pad && x < rect.right + pad && y > rect.top - pad && y < rect.bottom + pad;
    return inTile || Math.hypot(x - sx, y - sy) < sr * 2.2;
  }

  private pick(x: number, y: number) {
    this.ndc.set((x / this.width) * 2 - 1, -(y / this.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const targets: THREE.Object3D[] = [];
    for (const record of this.records) targets.push(record.root, record.disc);
    const shown = (o: THREE.Object3D | null): boolean => !o || (o.visible && shown(o.parent));
    const hit = this.raycaster.intersectObjects(targets, true).find((h) => typeof h.object.userData.record === "number" && shown(h.object));
    return hit ? (hit.object.userData.record as number) : null;
  }

  private readonly onDown = (event: PointerEvent) => {
    if (this.state.pulled === null || (event.pointerType === "mouse" && event.button !== 0)) return;
    const target = this.pick(event.clientX, event.clientY);
    this.down = { x: event.clientX, y: event.clientY, onPulled: target === this.state.pulled, target, id: event.pointerId };
    this.lastMove = { x: event.clientX, y: event.clientY, t: performance.now() };
    this.el.stage.setPointerCapture?.(event.pointerId);
  };

  private readonly onMove = (event: PointerEvent) => {
    const { pulled, deck } = this.state;
    if (!this.down) {
      // hovering while a record is out: say what a press would do
      if (pulled === null || event.pointerType !== "mouse") return;
      const target = this.pick(event.clientX, event.clientY);
      this.el.stage.style.cursor = target === pulled ? (deck === pulled ? "default" : "grab") : target !== null ? "pointer" : "zoom-out";
      return;
    }
    const moved = Math.hypot(event.clientX - this.down.x, event.clientY - this.down.y);
    if (!this.carrying && this.down.onPulled && pulled !== null && deck !== pulled && moved > 6) {
      this.carrying = true;
      this.el.stage.style.cursor = "grabbing";
      this.screenToWorld(event.clientX, event.clientY, CARRY_Z, this.carryAt);
      this.hooks.carry(true, false);
    }
    if (this.carrying) {
      const now = performance.now();
      const dt = Math.max(1, now - this.lastMove.t);
      this.carryVel.set((event.clientX - this.lastMove.x) / dt, (event.clientY - this.lastMove.y) / dt);
      this.lastMove = { x: event.clientX, y: event.clientY, t: now };
      this.screenToWorld(event.clientX, event.clientY, CARRY_Z, this.carryAt);
      const over = this.isOverDeck(event.clientX, event.clientY);
      if (over !== this.overDeck) {
        this.overDeck = over;
        this.hooks.carry(true, over);
      }
    }
  };

  private readonly onUp = (event: PointerEvent) => {
    const down = this.down;
    this.down = null;
    this.el.stage.releasePointerCapture?.(event.pointerId);
    if (this.carrying) {
      this.endCarry(this.isOverDeck(event.clientX, event.clientY));
      return;
    }
    if (!down || Math.hypot(event.clientX - down.x, event.clientY - down.y) > 8) return;
    // a tap on the turntable plays the record that's out (or pauses it if it's already on)
    const art = this.el.deckArt.getBoundingClientRect();
    if (art.width && event.clientX > art.left - 12 && event.clientX < art.right + 12 && event.clientY > art.top - 12 && event.clientY < art.bottom + 12) {
      const { pulled, deck } = this.state;
      if (pulled !== null && deck !== pulled) this.hooks.drop(pulled);
      else this.hooks.deckTap();
      return;
    }
    if (down.target === null) this.hooks.putBack();
    else if (down.target !== this.state.pulled) this.hooks.pull(down.target);
  };

  private readonly onCancel = () => {
    this.down = null;
    if (this.carrying) this.endCarry(false);
  };

  private endCarry(drop: boolean) {
    const pulled = this.state.pulled;
    this.carrying = false;
    this.overDeck = false;
    this.el.stage.style.cursor = "";
    this.carryVel.set(0, 0);
    this.hooks.carry(false, false);
    if (drop && pulled !== null) this.hooks.drop(pulled);
  }

  private readonly frame = (now: number) => {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const { pulled, deck, spinning } = this.state;
    const reduced = this.reduced.matches;
    const spot = this.boxOf(this.el.spot);
    const spotSize = Math.max(40, Math.min(spot.w, spot.h));
    const platter = this.platter();

    for (const record of this.records) {
      const { index } = record;
      const slot = this.el.slots[index];
      if (!slot) continue;
      const home = this.boxOf(slot);
      const isPulled = pulled === index;

      // flying between the grid and the pulled-out spot
      record.flight = reduced ? (isPulled ? 1 : 0) : THREE.MathUtils.damp(record.flight, isPulled ? 1 : 0, 5.2, dt);
      if (Math.abs(record.flight - (isPulled ? 1 : 0)) < 0.0005) record.flight = isPulled ? 1 : 0;
      const k = ease(record.flight);

      // hovering in the grid: it lifts and leans towards the pointer
      const hovering = record.hover && record.flight < 0.02 && pulled === null;
      record.lift = THREE.MathUtils.damp(record.lift, hovering ? 1 : 0, 12, dt);
      record.tiltX = THREE.MathUtils.damp(record.tiltX, hovering ? -(record.hover?.py ?? 0) * 0.5 : 0, 12, dt);
      record.tiltY = THREE.MathUtils.damp(record.tiltY, hovering ? -(record.hover?.px ?? 0) * 0.6 : 0, 12, dt);
      record.dim = THREE.MathUtils.damp(record.dim, pulled !== null && !isPulled ? 1 : 0, 8, dt);

      const x = home.x + (spot.x - home.x) * k;
      const y = home.y + (spot.y - home.y) * k;
      const size = home.w + (spotSize - home.w) * k;
      // it comes towards you mid-flight and turns over once on the way
      const arc = reduced ? 0 : Math.sin(record.flight * Math.PI) * 180;
      const turn = reduced ? 0 : record.flight * Math.PI * 2;
      record.root.position.set(x, y, record.lift * 26 + arc + (isPulled ? 40 * k : 0));
      record.root.rotation.set(record.tiltX, record.tiltY + turn, 0);
      record.root.scale.setScalar(Math.max(1, size) * (1 + record.lift * 0.035));
      record.root.updateMatrixWorld();

      // the cover booting up from big pixels
      if (record.reveal >= 0 && record.reveal < 1) {
        if (record.revealDelay > 0) record.revealDelay -= dt;
        else record.reveal = Math.min(1, record.reveal + dt / 0.7);
        const t = ease(clamp01(record.reveal));
        record.cells.value = record.reveal >= 1 ? 0 : 5 + (COVER_CELLS - 5) * t * t;
      } else if (record.reveal >= 1) record.cells.value = 0;

      // nothing until the cover's in: the flat cover underneath shows till then
      record.root.visible = record.loaded;
      const shade = 1 - record.dim * 0.72;
      if (record.loaded) record.faceMat.color.setScalar(shade);
      record.edgeMat.color.setRGB(0.85 * shade, 0.79 * shade, 0.73 * shade);
      record.vinylMat.color.setScalar(shade);

      // the disc: in its sleeve, in your hand, or on the turntable
      const mode: DiscMode = deck === index ? "deck" : this.carrying && isPulled ? "carry" : "sleeve";
      if (mode !== record.mode) {
        // glide from wherever the disc is now to its new place
        record.from = { p: record.disc.position.clone(), q: record.disc.quaternion.clone(), s: record.disc.scale.x };
        record.blend = 0;
        record.mode = mode;
      }
      const peekTarget = mode !== "sleeve" ? 0 : isPulled && record.flight > 0.85 ? PEEK_PULLED : hovering ? PEEK_HOVER : 0;
      record.peek = THREE.MathUtils.damp(record.peek, peekTarget, isPulled ? 6 : 10, dt);

      const want = this.v;
      let wantScale: number;
      const wantQ = this.q;
      if (mode === "deck") {
        this.screenToWorld(platter.sx, platter.sy, 0, want);
        want.z = 6;
        wantScale = platter.sr / DISC_R;
        wantQ.identity();
      } else if (mode === "carry") {
        want.copy(this.carryAt);
        // shrinks towards the platter's size as it nears the turntable, and snaps over it
        const near = clamp01(1 - Math.hypot(this.lastMove.x - platter.sx, this.lastMove.y - platter.sy) / Math.max(1, platter.sr * 7));
        wantScale = spotSize + (platter.sr / DISC_R - spotSize) * near;
        if (this.overDeck) want.lerp(this.screenToWorld(platter.sx, platter.sy, CARRY_Z * 0.4, this.snap), 0.55);
        const vx = THREE.MathUtils.clamp(this.carryVel.x, -3, 3);
        const vy = THREE.MathUtils.clamp(this.carryVel.y, -3, 3);
        wantQ.setFromEuler(this.e.set(vy * 0.22, vx * 0.22, -vx * 0.08));
      } else {
        record.root.localToWorld(want.set(record.peek, 0, 0));
        wantScale = record.root.scale.x;
        wantQ.copy(record.root.quaternion);
      }
      record.blend = reduced ? 1 : Math.min(1, record.blend + dt / (mode === "carry" ? 0.18 : 0.5));
      const b = ease(record.blend);
      if (b >= 1) {
        record.disc.position.copy(want);
        record.disc.quaternion.copy(wantQ);
        record.disc.scale.setScalar(wantScale);
      } else {
        record.disc.position.lerpVectors(record.from.p, want, b);
        record.disc.quaternion.slerpQuaternions(record.from.q, wantQ, b);
        record.disc.scale.setScalar(record.from.s + (wantScale - record.from.s) * b);
      }
      record.disc.visible = record.loaded && (mode !== "sleeve" || record.peek > 0.004 || record.blend < 1);

      // the platter spins up and runs down like a real one
      record.spinRate = THREE.MathUtils.damp(record.spinRate, mode === "deck" && spinning ? SPIN : 0, mode === "deck" && spinning ? 2.4 : 1.6, dt);
      record.spinner.rotation.z -= record.spinRate * dt;
    }

    this.renderer.render(this.scene, this.camera);
  };
}
