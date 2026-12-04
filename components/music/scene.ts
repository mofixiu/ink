// The Music library's records in 3D, on a see-through canvas laid over the page.
//
// The page lays out the Figma: a grid of cover buttons and the turntable tile. This scene puts a
// real record over each button (a sleeve with the cover on it and a disc inside), locked to where
// the button is on screen, so scrolling and resizing just work. Pull one out and it flies to the
// spot the page marks for it, turning over on the way; its disc slides out of the sleeve; drag the
// disc onto the turntable and it lands on the platter and spins while the song plays. Pick it up
// off the platter again and the song stops: let go over the turntable and it plays on, anywhere
// else and the disc goes home to its sleeve.
//
// The turntable's arm (tonearm.ts) is drawn here too, over the disc. While a song plays it sits on
// the record and creeps in from the edge towards the label, as far as the song has got; otherwise
// it rests. Pick it up and the song stops; put the needle down on the record and it plays from
// there (nearer the label is later in the song).
//
// World units are CSS pixels at z = 0, with the origin in the middle of the window, so a DOM
// rect maps straight onto the scene. React owns what's pulled out and what's on the turntable;
// this only draws that and reports taps and drags back through `hooks`.
import * as THREE from "three";
import type { Release } from "@/lib/releases";
import { FURTHEST, GRID, PIVOT, REST, angleAt, armCells, armHit, songAt } from "./tonearm";

export type SceneState = {
  /** the record that's out of the grid, or null */
  pulled: number | null;
  /** the record whose disc is on the turntable, or null */
  deck: number | null;
  /** the turntable is turning (a song is actually playing) */
  spinning: boolean;
  /** how far through the song the needle is (0 the start, 1 the end) while one plays or is about
   *  to; null with the arm at rest */
  needle: number | null;
  /** the song's length in seconds, so the needle creeps on between updates */
  length: number;
};

export type SceneHooks = {
  /** another sleeve was tapped while a record is out */
  pull(index: number): void;
  /** a tap on empty space while a record is out */
  putBack(): void;
  /** the pulled record's disc was let go over the turntable */
  drop(index: number): void;
  /** the disc on the turntable was picked up off it: the needle lifts, so the song stops */
  lift(): void;
  /** the disc picked up off the turntable was let go: back over the turntable (it plays on) or
   *  anywhere else (it goes home to its sleeve) */
  land(onDeck: boolean): void;
  /** a disc is being carried, whether it's over the turntable, and whether it came off it */
  carry(carrying: boolean, overDeck: boolean, fromDeck: boolean): void;
  /** a tap on the turntable while a record is out but already playing there */
  deckTap(): void;
  /** the arm was picked up: the needle comes off the record, so the song stops */
  armLift(): void;
  /** the arm was let go with its needle `at` of the way through the song (it plays from there), or
   *  off the record (null: it stays stopped and the arm goes back to rest) */
  armDrop(at: number | null): void;
  /** the arm is held or not, and where its needle would land in the song (null: off the record) */
  arm(held: boolean, at: number | null): void;
  /** every cover is in: the flat ones underneath can go */
  ready(): void;
  /** the browser took the 3D away (e.g. a phone backgrounding the tab): show the flat covers */
  lost(): void;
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
// on phones the turntable sits right beside the record, so less of the disc shows
const PEEK_COMPACT = 0.3;
const PEEK_HOVER = 0.11;
// Where the platter is on record-player.png (512×384), and the record's radius on it.
const PLATTER = { x: 196 / 512, y: 204 / 384, r: 117 / 512 };
const CARRY_Z = 140;
// the arm's sheet: just above the disc on the platter (z = 6), under a disc being carried
const ARM_Z = 10;
// how quickly the arm swings to where it's going (per second): about half a second across
const ARM_SWING = 6;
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

// For a cover that won't load: the cover's accent colour with the title set in the pixel font, so
// the record still has a face and still lines up with its button.
function fallbackCover(release: Release, font: string) {
  const N = 560;
  const { c, g } = canvas2d(N, N);
  g.fillStyle = release.accent;
  g.fillRect(0, 0, N, N);
  g.fillStyle = "#000000";
  g.textBaseline = "top";
  g.font = `400 40px ${font}`;
  g.fillText(release.title.toUpperCase(), 40, 48, N - 80);
  g.font = `400 22px ${font}`;
  g.fillText(release.artist.toUpperCase(), 40, 112, N - 80);
  return pixelTexture(c);
}

// The cover, drawn through a shader that can show it as coarse pixels: it "boots up" from big
// cells to the real thing when the page opens and when a record is pulled out.
function coverMaterial() {
  const cells = { value: 6 };
  const material = new THREE.MeshBasicMaterial({ color: 0x141414, transparent: true });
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

// a press being followed
type Press = {
  id: number;
  x: number;
  y: number;
  /** what a drag from here picks up: the disc of the record that's out, the one on the turntable,
   *  the turntable's arm, or nothing */
  from: "sleeve" | "deck" | "arm" | null;
  /** the record under it, for a tap */
  target: number | null;
  touch: boolean;
  /** what caught it: the stage (while a record is out) or the turntable's own button (while none is) */
  via: "stage" | "deck";
};

class Record {
  readonly root = new THREE.Group();
  readonly sleeve: THREE.Mesh;
  readonly face: THREE.Mesh;
  readonly back: THREE.Mesh;
  readonly faceMat: THREE.MeshBasicMaterial;
  readonly cells: { value: number };
  // transparent so the other records can fade right out on a phone while one is out
  readonly edgeMat = new THREE.MeshBasicMaterial({ color: 0xd9c9bb, transparent: true });
  readonly backMat = new THREE.MeshBasicMaterial({ color: 0xfff1e8, transparent: true });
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
  fade = 0;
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
  // the one pointer being followed; a second finger is ignored until it lets go
  private down: Press | null = null;
  private readonly sized = new ResizeObserver(() => this.resize());
  private compact = false;
  /** the disc in hand, and where it was picked up from */
  private carried: { index: number; from: "sleeve" | "deck" } | null = null;
  private overDeck = false;
  /** the turntable's own button, which gets the presses on its disc while no record is out */
  private readonly deckButton: HTMLButtonElement | null;
  /** the turntable tile's styles, live: what's drawn on it fades in and out with it */
  private readonly deckStyle: CSSStyleDeclaration | null;
  /** a drag that began on that button ends in a click on it, which isn't a tap */
  private swallowClickUntil = 0;
  private contextLost = false;
  private readonly carryAt = new THREE.Vector3();
  private readonly carryVel = new THREE.Vector2();
  /** from the pointer to the carried disc's centre, on screen */
  private readonly grab = new THREE.Vector2();
  /** the carried disc's centre, on screen */
  private readonly carryScreen = new THREE.Vector2();
  private lastMove = { x: 0, y: 0, t: 0 };
  private disposed = false;
  // Drawing only when something on screen has changed saves a phone's battery: a still library
  // costs nothing. `dirty` forces the next frame (a texture arrived, the window changed size).
  private dirty = true;
  private lastFrameKey = NaN;

  // The arm: drawn cell by cell on a canvas the size of the record player's pixel grid, on a sheet
  // laid exactly over the picture.
  private readonly armDraw: CanvasRenderingContext2D;
  private readonly armTexture: THREE.CanvasTexture;
  private readonly armMat: THREE.MeshBasicMaterial;
  private readonly armSheet: THREE.Mesh;
  private armAngle = REST;
  private armDrawn = "";
  /** the arm in hand, and the pointer's angle round the pivot at its last move */
  private armHeld: { pointer: number } | null = null;
  /** what React was last told about the arm */
  private armTold: { held: boolean; at: number | null } = { held: false, at: null };
  /** let go on the record: it stays where it was put while the song starts up from there */
  private armSettle: { angle: number; until: number } | null = null;
  /** when the needle's place in the song last came from React */
  private needleSince = performance.now();

  // scratch objects, reused every frame
  private readonly v = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly ndc = new THREE.Vector2();
  private readonly snap = new THREE.Vector3();
  private readonly onScreen = new THREE.Vector3();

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

    const { c: armCanvas, g: armDraw } = canvas2d(GRID.cols, GRID.rows);
    this.armDraw = armDraw;
    this.armTexture = pixelTexture(armCanvas);
    this.armTexture.minFilter = THREE.NearestFilter;
    this.armTexture.generateMipmaps = false;
    this.textures.push(this.armTexture);
    const sheet = new THREE.PlaneGeometry(1, 1);
    this.geometries.push(sheet);
    this.armMat = new THREE.MeshBasicMaterial({ map: this.armTexture, transparent: true, depthWrite: false });
    this.armSheet = new THREE.Mesh(sheet, this.armMat);
    this.armSheet.visible = false;
    this.scene.add(this.armSheet);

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
        this.dirty = true;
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
          this.dirty = true;
          record.vinylMat.map = vinyl;
          record.vinylMat.needsUpdate = true;
          record.loaded = true;
          record.reveal = this.reduced.matches ? 1 : 0;
          this.loaded();
        },
        undefined,
        () => {
          if (this.disposed) return;
          const texture = fallbackCover(release, font);
          this.textures.push(texture);
          record.faceMat.map = texture;
          record.faceMat.color.set(0xffffff);
          record.faceMat.needsUpdate = true;
          record.loaded = true;
          record.reveal = 1;
          this.dirty = true;
          this.loaded();
        },
      );
      // until the cover's in, the label is the accent colour
      const plain = vinylTexture(null, release.accent);
      this.textures.push(plain);
      record.vinylMat.map = plain;
    });

    this.resize();
    // the canvas's own size, not the window's: a scrollbar coming or going changes it without a
    // resize event
    this.sized.observe(el.canvas);
    el.stage.addEventListener("pointerdown", this.onDown);
    el.stage.addEventListener("pointermove", this.onMove);
    el.stage.addEventListener("pointerup", this.onUp);
    el.stage.addEventListener("pointercancel", this.onCancel);
    el.stage.addEventListener("touchend", this.onTouchEnd, { passive: false });
    // With no record out the stage stands aside, and the turntable's own button gets the presses:
    // one on its disc can pick it up.
    this.deckButton = el.deckArt.closest("button");
    const tile = el.deckArt.closest("[data-state]");
    this.deckStyle = tile ? getComputedStyle(tile) : null;
    this.deckButton?.addEventListener("pointerdown", this.onDeckDown);
    this.deckButton?.addEventListener("pointermove", this.onMove);
    this.deckButton?.addEventListener("pointerup", this.onUp);
    this.deckButton?.addEventListener("pointercancel", this.onCancel);
    this.deckButton?.addEventListener("click", this.onDeckClick, true);
    el.canvas.addEventListener("webglcontextlost", this.onLost);
    el.canvas.addEventListener("webglcontextrestored", this.onRestored);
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
    // What's out or what's on the turntable changed mid-drag (a key press, say): the drag's over,
    // the disc goes back where it came from, and this press picks nothing else up.
    if (this.carried && (next.pulled !== prev.pulled || next.deck !== prev.deck)) {
      if (this.down) this.down.from = null;
      this.endCarry("silent");
    }
    if (next.needle !== prev.needle || next.spinning !== prev.spinning) this.needleSince = performance.now();
    // the song has started from where the needle was put down: the arm follows it from here
    if (next.needle !== null) this.armSettle = null;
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
    this.sized.disconnect();
    this.el.stage.removeEventListener("pointerdown", this.onDown);
    this.el.stage.removeEventListener("pointermove", this.onMove);
    this.el.stage.removeEventListener("pointerup", this.onUp);
    this.el.stage.removeEventListener("pointercancel", this.onCancel);
    this.el.stage.removeEventListener("touchend", this.onTouchEnd);
    this.deckButton?.removeEventListener("pointerdown", this.onDeckDown);
    this.deckButton?.removeEventListener("pointermove", this.onMove);
    this.deckButton?.removeEventListener("pointerup", this.onUp);
    this.deckButton?.removeEventListener("pointercancel", this.onCancel);
    this.deckButton?.removeEventListener("click", this.onDeckClick, true);
    if (this.deckButton) this.deckButton.style.cursor = "";
    this.el.canvas.removeEventListener("webglcontextlost", this.onLost);
    this.el.canvas.removeEventListener("webglcontextrestored", this.onRestored);
    for (const record of this.records) {
      record.faceMat.dispose();
      record.edgeMat.dispose();
      record.backMat.dispose();
      record.vinylMat.dispose();
      record.shineMat.dispose();
    }
    this.armMat.dispose();
    for (const geometry of this.geometries) geometry.dispose();
    for (const texture of this.textures) texture.dispose();
    this.renderer.dispose();
  }

  // After a tap here, Android Chrome would send a click to whatever is under the finger once the
  // stage has stepped aside (a put-back hides it), pulling out another record or pressing Eject.
  private readonly onTouchEnd = (event: TouchEvent) => {
    if (event.cancelable) event.preventDefault();
  };

  private readonly onLost = (event: Event) => {
    event.preventDefault(); // ask for it back
    this.contextLost = true;
    this.hooks.lost();
  };

  private readonly onRestored = () => {
    this.contextLost = false;
    this.dirty = true;
    this.hooks.ready();
  };

  private loaded() {
    this.loadedCount++;
    if (!this.readyFired && this.loadedCount >= this.records.length) {
      this.readyFired = true;
      this.hooks.ready();
    }
  }

  private readonly resize = () => {
    this.dirty = true;
    this.width = Math.max(1, this.el.canvas.clientWidth || window.innerWidth);
    this.height = Math.max(1, this.el.canvas.clientHeight || window.innerHeight);
    // the same test as the page's phone and short-landscape layouts
    this.compact = this.width / this.height <= 0.9 || this.width <= 760 || this.height <= 500;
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

  // Over the turntable: anywhere on its tile, or near the platter. A finger gets a wider margin.
  private isOverDeck(x: number, y: number, touch = false) {
    const { sx, sy, sr, rect } = this.platter();
    if (!rect.width) return false;
    const pad = touch ? 44 : 28;
    const inTile = x > rect.left - pad && x < rect.right + pad && y > rect.top - pad && y < rect.bottom + pad;
    return inTile || Math.hypot(x - sx, y - sy) < sr * (touch ? 3 : 2.2);
  }

  // Close to the record that's out: its sleeve, and the disc showing out of its right-hand side.
  // A finger only has to come near it.
  private nearPulled(x: number, y: number, touch: boolean) {
    const { pulled } = this.state;
    if (pulled === null || this.records[pulled].flight < 0.9) return false;
    const r = this.el.spot.getBoundingClientRect();
    const size = Math.min(r.width, r.height);
    const pad = touch ? 28 : 4;
    const peek = this.compact ? PEEK_COMPACT : PEEK_PULLED;
    return x > r.left - pad && x < r.left + size * (0.5 + peek + DISC_R) + pad && y > r.top - pad && y < r.top + size + pad;
  }

  /** A record's disc on screen: its centre and radius in CSS px. */
  private discOnScreen(index: number) {
    const disc = this.records[index].disc;
    this.onScreen.copy(disc.position).project(this.camera);
    const depth = this.camera.position.z / Math.max(1, this.camera.position.z - disc.position.z);
    return {
      x: ((this.onScreen.x + 1) / 2) * this.width,
      y: ((1 - this.onScreen.y) / 2) * this.height,
      r: DISC_R * disc.scale.x * depth,
    };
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

  /** On the disc that's on the turntable. A finger gets a margin round it. */
  private onDeckDisc(x: number, y: number, touch: boolean) {
    const { deck } = this.state;
    const record = deck === null ? null : this.records[deck];
    // only while it's drawn there: not before the covers are in, or with the 3D gone
    if (!record?.loaded || record.mode !== "deck" || !this.readyFired || this.contextLost) return false;
    const { sx, sy, sr, rect } = this.platter();
    return rect.width > 0 && Math.hypot(x - sx, y - sy) < sr + (touch ? 14 : 2);
  }

  /** On the turntable's picture, give or take `pad`. */
  private overDeckArt(x: number, y: number, pad: number) {
    const art = this.el.deckArt.getBoundingClientRect();
    return art.width > 0 && x > art.left - pad && x < art.right + pad && y > art.top - pad && y < art.bottom + pad;
  }

  /** On the turntable's arm, while it's drawn here. A finger gets a margin round it. */
  private onArm(x: number, y: number, touch: boolean) {
    if (!this.armSheet.visible || this.contextLost) return false;
    const art = this.el.deckArt.getBoundingClientRect();
    if (!art.width) return false;
    const cell = art.width / GRID.cols;
    return armHit(this.armAngle, ((x - art.left) / art.width) * GRID.cols, ((y - art.top) / art.height) * GRID.rows, (touch ? 14 : 4) / cell);
  }

  /** The pointer's angle round the arm's pivot, on screen. */
  private aroundPivot(x: number, y: number) {
    const art = this.el.deckArt.getBoundingClientRect();
    return Math.atan2(y - (art.top + (PIVOT.y / GRID.rows) * art.height), x - (art.left + (PIVOT.x / GRID.cols) * art.width));
  }

  /** Follow a press: its moves and its let-go come to `via` wherever the pointer goes. */
  private press(event: PointerEvent, how: Omit<Press, "id" | "x" | "y">) {
    this.down = { id: event.pointerId, x: event.clientX, y: event.clientY, ...how };
    this.lastMove = { x: event.clientX, y: event.clientY, t: performance.now() };
    try {
      (how.via === "deck" ? this.deckButton : this.el.stage)?.setPointerCapture(event.pointerId);
    } catch {
      // the pointer has already gone; its move and up events still come here
    }
  }

  private readonly onDown = (event: PointerEvent) => {
    const { pulled } = this.state;
    if (pulled === null || (event.pointerType === "mouse" && event.button !== 0)) return;
    if (this.down) return; // a second finger while one is already down
    const touch = event.pointerType !== "mouse";
    // on the turntable's arm, which lies over the disc: a drag swings it (a tap is a tap on the
    // turntable)
    if (this.onArm(event.clientX, event.clientY, touch)) {
      this.press(event, { from: "arm", target: null, touch, via: "stage" });
      return;
    }
    // on the disc on the turntable: a drag picks it up off it (a tap still plays or pauses)
    if (this.onDeckDisc(event.clientX, event.clientY, touch)) {
      this.press(event, { from: "deck", target: null, touch, via: "stage" });
      return;
    }
    const hit = this.pick(event.clientX, event.clientY);
    // near the record that's out counts as on it, so a thumb doesn't pull out the one behind
    const onPulled = hit === pulled || this.nearPulled(event.clientX, event.clientY, touch);
    this.press(event, { from: onPulled ? "sleeve" : null, target: onPulled ? pulled : hit, touch, via: "stage" });
  };

  // With no record out, a press on the turntable's arm or on its disc comes through the turntable's
  // own button. Anywhere else on the button is a tap, which its click handles.
  private readonly onDeckDown = (event: PointerEvent) => {
    if (this.state.pulled !== null || this.down || (event.pointerType === "mouse" && event.button !== 0)) return;
    const touch = event.pointerType !== "mouse";
    if (this.onArm(event.clientX, event.clientY, touch)) {
      this.press(event, { from: "arm", target: null, touch, via: "deck" });
      return;
    }
    if (!this.onDeckDisc(event.clientX, event.clientY, touch)) return;
    this.press(event, { from: "deck", target: null, touch, via: "deck" });
  };

  private readonly onMove = (event: PointerEvent) => {
    const { pulled, deck } = this.state;
    const down = this.down;
    if (down && event.pointerId !== down.id) return;
    if (!down) {
      // hovering: the cursor says what a press would do
      if (event.pointerType !== "mouse") return;
      const grabbable = this.onArm(event.clientX, event.clientY, false) || this.onDeckDisc(event.clientX, event.clientY, false);
      if (event.currentTarget === this.deckButton) {
        if (this.deckButton && pulled === null) this.deckButton.style.cursor = grabbable ? "grab" : "";
        return;
      }
      if (pulled === null) return;
      const hit = this.pick(event.clientX, event.clientY);
      const onPulled = hit === pulled || this.nearPulled(event.clientX, event.clientY, false);
      this.el.stage.style.cursor = grabbable
        ? "grab"
        : onPulled
          ? deck === pulled
            ? "default"
            : "grab"
          : hit !== null || this.overDeckArt(event.clientX, event.clientY, 0)
            ? "pointer"
            : "zoom-out";
      return;
    }
    const moved = Math.hypot(event.clientX - down.x, event.clientY - down.y);
    if (down.from === "arm") {
      if (!this.armHeld && moved > (down.touch ? 4 : 3)) this.holdArm(down);
      if (this.armHeld) this.swingArm(event.clientX, event.clientY);
      return;
    }
    if (!this.carried && moved > (down.touch ? 4 : 6)) {
      if (down.from === "sleeve" && pulled !== null && deck !== pulled) this.startCarry(pulled, "sleeve", down);
      else if (down.from === "deck" && deck !== null) this.startCarry(deck, "deck", down);
    }
    const carried = this.carried;
    if (!carried) return;
    const now = performance.now();
    const dt = Math.max(1, now - this.lastMove.t);
    // smoothed, so the last stretch of a flick reads as a flick rather than one jittery step
    this.carryVel.set(
      this.carryVel.x * 0.55 + ((event.clientX - this.lastMove.x) / dt) * 0.45,
      this.carryVel.y * 0.55 + ((event.clientY - this.lastMove.y) / dt) * 0.45,
    );
    this.lastMove = { x: event.clientX, y: event.clientY, t: now };
    // it eases to sit just above a finger, where the thumb doesn't hide it (and centred under a mouse)
    const lift = down.touch ? Math.min(96, this.discOnScreen(carried.index).r * 0.85) : 0;
    this.grab.x += -this.grab.x * 0.2;
    this.grab.y += (-lift - this.grab.y) * 0.2;
    this.carryScreen.set(event.clientX + this.grab.x, event.clientY + this.grab.y);
    this.screenToWorld(this.carryScreen.x, this.carryScreen.y, CARRY_Z, this.carryAt);
    const over = this.isOverDeck(this.carryScreen.x, this.carryScreen.y, down.touch);
    if (over !== this.overDeck) {
      this.overDeck = over;
      this.hooks.carry(true, over, carried.from === "deck");
      if (over) navigator.vibrate?.(8);
    }
  };

  private startCarry(index: number, from: "sleeve" | "deck", down: Press) {
    this.carried = { index, from };
    const layer = down.via === "deck" ? this.deckButton : this.el.stage;
    if (layer) layer.style.cursor = "grabbing";
    // pick the disc up where it is, so it doesn't jump to the pointer: measured from where the
    // press began, since a fast drag can be far from there by its first move event
    const disc = this.discOnScreen(index);
    this.grab.set(disc.x - down.x, disc.y - down.y);
    this.carryVel.set(0, 0);
    if (from === "deck") {
      // lifted off the platter, still over the turntable: the needle comes up and the song stops
      this.overDeck = true;
      this.hooks.carry(true, true, true);
      this.hooks.lift();
      navigator.vibrate?.(8);
    } else this.hooks.carry(true, false, false);
  }

  // The arm picked up: the needle comes off the record and the song stops. It turns round its pivot
  // with the pointer, from where it was (so it doesn't jump to the pointer).
  private holdArm(down: Press) {
    this.armSettle = null;
    this.armHeld = { pointer: this.aroundPivot(down.x, down.y) };
    const layer = down.via === "deck" ? this.deckButton : this.el.stage;
    if (layer) layer.style.cursor = "grabbing";
    this.hooks.armLift();
    this.tellArm();
    navigator.vibrate?.(8);
  }

  private swingArm(x: number, y: number) {
    const held = this.armHeld;
    if (!held) return;
    const pointer = this.aroundPivot(x, y);
    // by however far the pointer went round, the short way (so passing ±180° doesn't flip it)
    const turn = Math.atan2(Math.sin(pointer - held.pointer), Math.cos(pointer - held.pointer));
    held.pointer = pointer;
    this.armAngle = THREE.MathUtils.clamp(this.armAngle + turn, REST, FURTHEST);
    this.tellArm();
  }

  // React shows where the needle would land, to the hundredth of the song, so only changes go back
  private tellArm() {
    const held = this.armHeld !== null;
    const at = held ? songAt(this.armAngle) : null;
    const rounded = at === null ? null : Math.round(at * 100) / 100;
    if (held === this.armTold.held && rounded === this.armTold.at) return;
    this.armTold = { held, at: rounded };
    this.hooks.arm(held, rounded);
  }

  // Let go: with the needle on a record, the song plays from there; anywhere else it stays stopped
  // and the arm swings back to rest. `cancelled`: taken away mid-drag, so it goes back to rest too.
  private letGoArm(cancelled: boolean) {
    if (!this.armHeld) return;
    this.armHeld = null;
    this.el.stage.style.cursor = "";
    if (this.deckButton) this.deckButton.style.cursor = "";
    const at = cancelled ? null : songAt(this.armAngle);
    if (at !== null && this.state.deck !== null) {
      this.armSettle = { angle: this.armAngle, until: performance.now() + 800 };
      navigator.vibrate?.(16);
    }
    this.tellArm();
    if (!cancelled) this.hooks.armDrop(at);
  }

  private readonly onUp = (event: PointerEvent) => {
    const down = this.down;
    if (!down || event.pointerId !== down.id) return;
    this.down = null;
    try {
      (down.via === "deck" ? this.deckButton : this.el.stage)?.releasePointerCapture(event.pointerId);
    } catch {
      // it wasn't captured
    }
    if (this.armHeld) {
      // the turntable's button takes this let-go as a click, and a click there plays or pauses
      if (down.via === "deck") this.swallowClickUntil = performance.now() + 400;
      this.letGoArm(false);
      return;
    }
    if (this.carried) {
      const { touch } = down;
      // let go over the turntable, or flick the record towards it, and it lands
      let drop = this.isOverDeck(this.carryScreen.x, this.carryScreen.y, touch);
      const fresh = performance.now() - this.lastMove.t < 90;
      const speed = this.carryVel.length();
      if (!drop && fresh && speed > 0.45) {
        // follow the flick's path a little way (further the faster it was): if the turntable is on
        // it, the record lands
        const reach = Math.min(480, speed * 220);
        const dx = this.carryVel.x / speed;
        const dy = this.carryVel.y / speed;
        for (let d = 20; d <= reach && !drop; d += 20) {
          drop = this.isOverDeck(this.carryScreen.x + dx * d, this.carryScreen.y + dy * d, touch);
        }
      }
      // the turntable's button takes this let-go as a click, and a click there plays or pauses
      if (down.via === "deck") this.swallowClickUntil = performance.now() + 400;
      this.endCarry(drop ? "deck" : "away");
      return;
    }
    // a tap on the turntable's own button: its click does what a tap there does
    if (down.via === "deck") return;
    if (Math.hypot(event.clientX - down.x, event.clientY - down.y) > 10) return;
    // Buttons on the turntable's tile (Eject) sit under this layer: a tap on one presses it.
    const artButton = this.el.deckArt.closest("button");
    const tile = this.el.deckArt.closest("[data-state]");
    const pressed = document
      .elementsFromPoint(event.clientX, event.clientY)
      .map((el) => el.closest("button"))
      .find((button) => button && button !== artButton && tile?.contains(button));
    if (pressed) {
      pressed.click();
      return;
    }
    // a tap on the turntable plays the record that's out (or pauses it if it's already on)
    if (this.overDeckArt(event.clientX, event.clientY, down.touch ? 20 : 12)) {
      const { pulled, deck } = this.state;
      if (pulled !== null && deck !== pulled) this.hooks.drop(pulled);
      else this.hooks.deckTap();
      return;
    }
    if (down.target === null) this.hooks.putBack();
    else if (down.target !== this.state.pulled) this.hooks.pull(down.target);
  };

  private readonly onCancel = (event: PointerEvent) => {
    if (!this.down || event.pointerId !== this.down.id) return;
    this.down = null;
    // taken away mid-drag (by the browser, or the phone): the disc goes back where it came from,
    // and the arm to rest
    if (this.carried) this.endCarry("silent");
    this.letGoArm(true);
  };

  private readonly onDeckClick = (event: MouseEvent) => {
    if (performance.now() > this.swallowClickUntil) return;
    this.swallowClickUntil = 0;
    event.preventDefault();
    event.stopPropagation();
  };

  // "deck": let go over the turntable. "away": anywhere else. "silent": the drag was cut short, so
  // the disc just goes back where it came from (one lifted off the turntable stays paused there).
  private endCarry(outcome: "deck" | "away" | "silent") {
    const carried = this.carried;
    this.carried = null;
    this.overDeck = false;
    this.el.stage.style.cursor = "";
    if (this.deckButton) this.deckButton.style.cursor = "";
    this.carryVel.set(0, 0);
    this.hooks.carry(false, false, false);
    if (!carried || outcome === "silent") return;
    if (outcome === "deck") navigator.vibrate?.(16);
    if (carried.from === "deck") this.hooks.land(outcome === "deck");
    else if (outcome === "deck") this.hooks.drop(carried.index);
  }

  /** Where the arm is going: on the record at the song's place while one plays, otherwise to rest. */
  private armTarget(now: number) {
    if (this.armSettle) {
      if (now < this.armSettle.until) return this.armSettle.angle;
      this.armSettle = null;
    }
    const { needle, spinning, length } = this.state;
    if (needle === null) return REST;
    // it creeps on between React's updates, which come a few times a second
    return angleAt(needle + (spinning ? Math.max(0, now - this.needleSince) / 1000 / Math.max(1, length) : 0));
  }

  // Redraws the arm's canvas, but only when a cell of it has changed.
  private drawArm(lifted: boolean) {
    const cells = armCells(this.armAngle, lifted);
    let key = lifted ? "^" : "";
    for (const { x, y } of cells) key += `${x},${y};`;
    if (key === this.armDrawn) return;
    this.armDrawn = key;
    const image = this.armDraw.createImageData(GRID.cols, GRID.rows);
    for (const { x, y, rgba } of cells) {
      if (x >= 0 && y >= 0 && x < GRID.cols && y < GRID.rows) image.data.set(rgba, (y * GRID.cols + x) * 4);
    }
    this.armDraw.putImageData(image, 0, 0);
    this.armTexture.needsUpdate = true;
    this.dirty = true;
  }

  private readonly frame = (now: number) => {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    const { pulled, deck, spinning } = this.state;
    const reduced = this.reduced.matches;
    const spot = this.boxOf(this.el.spot);
    const spotSize = Math.max(40, Math.min(spot.w, spot.h));
    const platter = this.platter();
    // the tile steps in and out of its corner on a phone: the disc on it and its arm go with it
    const deckOpacity = Number(this.deckStyle?.opacity ?? 1);
    const { compact } = this;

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
      // on a phone there's no room for the rest of the shelf round the one that's out: it fades
      // away, leaving the record, the turntable under it, and the card
      record.fade = THREE.MathUtils.damp(record.fade, compact && pulled !== null && !isPulled ? 1 : 0, 10, dt);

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
      record.root.visible = record.loaded && record.fade < 0.99;
      const shade = 1 - record.dim * 0.72;
      if (record.loaded) record.faceMat.color.setScalar(shade);
      record.edgeMat.color.setRGB(0.85 * shade, 0.79 * shade, 0.73 * shade);
      record.vinylMat.color.setScalar(shade);
      const opacity = 1 - record.fade;
      record.faceMat.opacity = opacity;
      record.edgeMat.opacity = opacity;
      record.backMat.opacity = opacity;

      // the disc: in its sleeve, in your hand, or on the turntable
      const mode: DiscMode = this.carried?.index === index ? "carry" : deck === index ? "deck" : "sleeve";
      if (mode !== record.mode) {
        // glide from wherever the disc is now to its new place
        record.from = { p: record.disc.position.clone(), q: record.disc.quaternion.clone(), s: record.disc.scale.x };
        record.blend = 0;
        record.mode = mode;
      }
      const peekTarget = mode !== "sleeve" ? 0 : isPulled && record.flight > 0.85 ? (compact ? PEEK_COMPACT : PEEK_PULLED) : hovering ? PEEK_HOVER : 0;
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
        // its sleeve's size in the hand, shrinking towards the platter's as it nears the turntable,
        // and it snaps over it
        const near = clamp01(1 - Math.hypot(this.carryScreen.x - platter.sx, this.carryScreen.y - platter.sy) / Math.max(1, platter.sr * 7));
        const sleeve = record.root.scale.x;
        wantScale = sleeve + (platter.sr / DISC_R - sleeve) * near;
        if (this.overDeck) want.lerp(this.screenToWorld(platter.sx, platter.sy, CARRY_Z * 0.4, this.snap), this.down?.touch ? 0.7 : 0.55);
        const vx = THREE.MathUtils.clamp(this.carryVel.x, -3, 3);
        const vy = THREE.MathUtils.clamp(this.carryVel.y, -3, 3);
        wantQ.setFromEuler(this.e.set(vy * 0.22, vx * 0.22, -vx * 0.08));
      } else {
        record.root.localToWorld(want.set(record.peek, 0, 0));
        wantScale = record.root.scale.x;
        wantQ.copy(record.root.quaternion);
      }
      record.blend = reduced ? 1 : Math.min(1, record.blend + dt / (mode === "carry" ? 0.12 : 0.5));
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
      record.disc.visible = record.loaded && (mode !== "sleeve" || ((record.peek > 0.004 || record.blend < 1) && record.fade < 0.99));
      record.vinylMat.opacity = mode === "deck" ? deckOpacity : 1;
      record.shineMat.opacity = record.vinylMat.opacity;

      // the platter spins up and runs down like a real one
      record.spinRate = THREE.MathUtils.damp(record.spinRate, mode === "deck" && spinning ? SPIN : 0, mode === "deck" && spinning ? 2.4 : 1.6, dt);
      record.spinner.rotation.z -= record.spinRate * dt;
    }

    // the arm: in the hand, or swinging to where it's going and then following the song
    const armTo = this.armTarget(now);
    if (!this.armHeld) {
      this.armAngle = reduced ? armTo : THREE.MathUtils.damp(this.armAngle, armTo, ARM_SWING, dt);
      if (Math.abs(this.armAngle - armTo) < 0.001) this.armAngle = armTo;
    }
    const art = platter.rect;
    this.armMat.opacity = deckOpacity;
    this.armSheet.visible = this.readyFired && art.width > 0 && deckOpacity > 0;
    if (this.armSheet.visible) {
      // the sheet covers the picture exactly, at its height above the page
      const topLeft = this.screenToWorld(art.left, art.top, ARM_Z, this.snap);
      const bottomRight = this.screenToWorld(art.right, art.bottom, ARM_Z, this.v);
      this.armSheet.position.set((topLeft.x + bottomRight.x) / 2, (topLeft.y + bottomRight.y) / 2, ARM_Z);
      this.armSheet.scale.set(bottomRight.x - topLeft.x, topLeft.y - bottomRight.y, 1);
      // held, or on its way between rest and the record: the needle's up, and it casts a shadow
      this.drawArm(this.armHeld !== null || Math.abs(this.armAngle - armTo) > 0.02);
    }

    // a rounded fingerprint of everything that moves; if it's the same as last frame, skip drawing
    let key = 0;
    const add = (v: number) => {
      key = (key * 31 + Math.round(v * 100)) % 1_000_000_007;
    };
    for (const record of this.records) {
      const { root, disc } = record;
      add(root.position.x); add(root.position.y); add(root.position.z); add(root.scale.x);
      add(root.rotation.x * 100); add(root.rotation.y * 100);
      add(disc.position.x); add(disc.position.y); add(disc.position.z); add(disc.scale.x);
      add(disc.quaternion.x * 100); add(disc.quaternion.y * 100); add(disc.quaternion.z * 100);
      add(record.spinner.rotation.z * 100);
      add(record.cells.value); add(record.faceMat.color.r * 100); add(record.faceMat.opacity * 100);
      add(root.visible ? 1 : 0); add(disc.visible ? 1 : 0);
    }
    const sheet = this.armSheet;
    add(sheet.position.x); add(sheet.position.y); add(sheet.scale.x); add(sheet.scale.y); add(sheet.visible ? 1 : 0);
    add(deckOpacity * 100);
    if (this.dirty || key !== this.lastFrameKey) {
      this.renderer.render(this.scene, this.camera);
      this.lastFrameKey = key;
      this.dirty = false;
    }
  };
}
