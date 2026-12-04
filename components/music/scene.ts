// The Music library as the records corner of a small room, in 3D, over the starfield. It's the
// records corner of the 3D shelf (shelf.mofiyinebo.com/room) in INK's colours: LEM.'s records stand
// in two wooden crates on the floor, the singles in one and the EP in the other, in front of a
// sideboard with a turntable on it.
//
// Hover over a crate to flip through it: the records in front of the one under the pointer tip
// forward to show its cover. Tap one and it comes out to you, turning round on the way, and its
// disc slides out of the sleeve. Drag the record, or just its disc, onto the turntable (or tap the
// turntable) and the camera goes over to it: the disc lands on the platter and spins while the song
// plays, and the sleeve stands up on the sideboard beside it. Pick the disc up off the platter and
// the song stops: let go back over the turntable and it plays on, anywhere else and it goes back in
// its sleeve.
//
// The arm swings over by itself when a song starts, and its needle creeps in from the edge of the
// record towards the label as the song goes. Pick it up and the song stops; put the needle down on
// the record and it plays from there (nearer the label is later in the song); put it back on its
// rest and it stays stopped.
//
// React owns what's out and what's on the turntable; this draws that and reports taps and drags
// back through `hooks`. Underneath it the page has a button for each record, for keyboards and
// screen readers, and shows them as flat covers if the 3D can't run.
import * as THREE from "three";
import type { Release } from "@/lib/releases";

export type SceneState = {
  /** the record that's out of its crate, or null */
  pulled: number | null;
  /** the record on the turntable, or null */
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
  /** a record in a crate was tapped, with none out */
  pull(index: number): void;
  /** a tap away from the record that's out */
  putBack(): void;
  /** the record that's out, or just its disc, was let go over the turntable (or the turntable was
   *  tapped): it goes on and plays */
  drop(index: number): void;
  /** the disc on the turntable was picked up off it: the needle lifts, so the song stops */
  lift(): void;
  /** the disc picked up off the turntable was let go: back over the turntable (it plays on) or
   *  anywhere else (it goes back in its sleeve) */
  land(onDeck: boolean): void;
  /** a record or a disc is being carried, whether it's over the turntable, and whether it came
   *  off it */
  carry(carrying: boolean, overDeck: boolean, fromDeck: boolean): void;
  /** a tap on the turntable with a record on it: play or pause */
  deckTap(): void;
  /** the arm was picked up: the needle comes off the record, so the song stops */
  armLift(): void;
  /** the arm was let go with its needle `at` of the way through the song (it plays from there), or
   *  off the record (null: it stays stopped and the arm goes back to its rest) */
  armDrop(at: number | null): void;
  /** the arm is held or not, and where its needle would land in the song (null: off the record) */
  arm(held: boolean, at: number | null): void;
  /** every cover is in: the corner can show */
  ready(): void;
  /** the browser took the 3D away (e.g. a phone backgrounding the tab): show the flat covers */
  lost(): void;
};

export type SceneElements = {
  canvas: HTMLCanvasElement;
  /** the name of the record under the pointer: this fills it in and moves it about */
  tip: HTMLElement;
  /** what the turntable says (the page fills it in): this keeps it over the turntable */
  tag: HTMLElement;
};

type Dims = { w: number; h: number; t: number };
// As on the shelf: a 12-inch sleeve for the EP, a 7-inch one for the singles. Metres.
const TWELVE: Dims = { w: 0.31, h: 0.31, t: 0.007 };
const SEVEN: Dims = { w: 0.18, h: 0.18, t: 0.006 };
const DISC_R = 0.47; // the disc's radius, in sleeve widths
const DISC_T = 0.003;
const COVER_CELLS = 160; // the covers "boot up" from big pixels to this many across, then sharp

// INK's colours (app/globals.css), and a PICO-8 green from the covers for the plant
const INK = {
  black: "#000000",
  outline: "#181410",
  paper: "#fff1e8",
  yellow: "#ffd93b",
  yellowDeep: "#aa700a",
  greyLight: "#d6d6d6",
  grey: "#a8a8a8",
  greyMid: "#707074",
  greyDark: "#48484e",
  starBlue: "#7fa8ff",
  green: "#008751",
  floor: "#2a2930",
  vinyl: "#0d0d10",
};

// ---------- where everything is ----------
// The sideboard stands at the back with the turntable on it; the crates sit on the floor in front.
const SIDEBOARD = new THREE.Vector3(0, 0, -0.95);
const SIDEBOARD_TOP = 0.6;
const TURNTABLE = new THREE.Vector3(-0.2, SIDEBOARD_TOP, 0.02); // on the sideboard
const PLATTER = { x: -0.04, y: 0.085, z: 0, r: 0.15 }; // on the turntable
// The arm turns round its pivot on the turntable; its needle is `length` along it. At `rest` it
// lies on its rest beside the platter.
const ARM = { x: 0.17, y: 0.12, z: -0.12, length: 0.27, rest: 0.15 };
// the disc on the platter: just above it, lying face up
const ON_PLATTER_P = new THREE.Vector3(0, 0.009, 0);
const ON_PLATTER_Q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-Math.PI / 2, 0, 0));
// the sleeve of the record that's playing, standing on the sideboard beside the turntable, cover out
const STAND = { x: 0.28, z: -0.1, lean: new THREE.Euler(-0.14, -0.12, 0) };
// the crates, each turned a little so they don't look lined up with a ruler
type CrateAt = { x: number; z: number; w: number; d: number; lean: number };
const CRATES: { twelve: CrateAt; seven: CrateAt } = {
  twelve: { x: -0.3, z: -0.22, w: 0.34, d: 0.26, lean: 0.06 },
  seven: { x: 0.06, z: -0.24, w: 0.2, d: 0.34, lean: -0.04 },
};

// Where the camera looks from: over the crates, at the turntable with a record out beside it, and
// at the turntable with a record on. A wide window and a tall one each have their own. target: what
// to look at; dir: where the camera sits from it; size: what must fit in view (across, up); look:
// how far the camera turns off the target, keeping its place (the card covers the rest of the view).
type SpotName = "records" | "out" | "deck";
type Frame = { target: THREE.Vector3; dir: THREE.Vector3; size: [number, number]; look?: THREE.Vector3 };
const RECORDS_WIDE: Frame = { target: new THREE.Vector3(-0.1, 0.36, -0.5), dir: new THREE.Vector3(0.05, 0.95, 1), size: [1.6, 1.42] };
const SPOTS: { [name in SpotName]: { wide: Frame; tall: Frame } } = {
  records: {
    wide: RECORDS_WIDE,
    // the crates and the turntable, with the ends of the sideboard (and the plant) off the sides
    // on a phone, so a record is big enough for a thumb
    tall: { target: new THREE.Vector3(-0.1, 0.36, -0.5), dir: new THREE.Vector3(0.05, 0.95, 1), size: [0.92, 1.42] },
  },
  out: {
    // on a wide window the record comes out to the left of the card, in front of the corner
    wide: RECORDS_WIDE,
    // on a tall one the card covers the crates, so the camera comes up to the turntable: it sits on
    // the right of the view, the record out on the left
    tall: { target: new THREE.Vector3(-0.48, 0.62, -0.85), dir: new THREE.Vector3(0, 0.8, 1), size: [1.2, 0.5] },
  },
  deck: {
    wide: { target: new THREE.Vector3(-0.17, 0.72, -0.75), dir: new THREE.Vector3(-0.05, 0.55, 1), size: [1.75, 1.0], look: new THREE.Vector3(0.245, 0, 0) },
    // the turntable on the left and the sleeve standing on the right, over the card
    tall: { target: new THREE.Vector3(-0.02, 0.7, -0.82), dir: new THREE.Vector3(-0.05, 0.62, 1), size: [0.92, 0.5] },
  },
};
const FOV = 42;
const TAN_HALF = Math.tan(THREE.MathUtils.degToRad(FOV / 2));
// On a tall window, a record that's out has INK's card under it from halfway down the canvas, or
// higher on a phone, where the stage over it needn't be much taller than it's wide (as the page's
// CSS has it, --stage); with none out the hint sits along the bottom. The corner is framed into the
// part above.
const TALL_CARD_TOP = 0.5;
const TALL_STAGE_ASPECT = 1.3;
const TALL_HINT = 64;

// ---------- the arm, seen from above in the turntable's own space ----------
// Turned by θ, the needle is at PIVOT + length·(sin θ, cos θ) in (x, z). The song runs from the
// outermost groove in to the innermost: 0.95 to 0.47 of the record's radius.
const OUTER = 0.95;
const INNER = 0.47;
const ARM_A = Math.hypot(ARM.x - PLATTER.x, ARM.z - PLATTER.z);
const ARM_PSI = Math.atan2(ARM.z - PLATTER.z, ARM.x - PLATTER.x);

/** How far the needle is from the middle of the record with the arm turned to `angle`. */
function needleRadius(angle: number) {
  const L = ARM.length;
  return Math.sqrt(Math.max(0, ARM_A * ARM_A + L * L + 2 * L * ARM_A * Math.sin(angle + ARM_PSI)));
}

/** The arm's angle that puts the needle `r` from the middle of the record (coming in from its rest). */
function angleForRadius(r: number) {
  const L = ARM.length;
  return Math.asin(THREE.MathUtils.clamp((r * r - ARM_A * ARM_A - L * L) / (2 * L * ARM_A), -1, 1)) - ARM_PSI;
}

/** The arm's angle for a place in the song (0–1), on a record of radius `R`. */
function angleAt(at: number, R: number) {
  return angleForRadius(R * (OUTER - (OUTER - INNER) * clamp01(at)));
}

/** Where in the song (0–1) the needle is at `angle` on a record of radius `R`; null off the record. */
function songAt(angle: number, R: number): number | null {
  const r = needleRadius(angle);
  return r > R ? null : clamp01((R * OUTER - r) / (R * (OUTER - INNER)));
}

/** As far in as the arm goes: just past the last groove. */
function furthest(R: number) {
  return angleForRadius(R * INNER - 0.008);
}

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));
const damp = THREE.MathUtils.damp;
const UP = new THREE.Vector3(0, 1, 0);
const IDENTITY = new THREE.Quaternion();
const TAU = Math.PI * 2;
// the parts of a world matrix that say where something is and which way it faces
const TRACKED = [0, 1, 2, 4, 5, 6, 8, 9, 10, 12, 13, 14];

/** Drawn: it and everything it's in are visible. */
const shown = (o: THREE.Object3D | null): boolean => !o || (o.visible && shown(o.parent));

// ---------- textures ----------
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
// PICO-8 paper as the covers. You see it as a record turns round on its way out.
function backTexture(release: Release, font: string) {
  const N = 560;
  const { c, g } = canvas2d(N, N);
  g.fillStyle = INK.paper;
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

// For a cover that won't load: the cover's accent colour with the title set in the pixel font.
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

// A paper label for the front of a crate, like a record shop's divider, in the pixel type.
function labelTexture(word: string, font: string) {
  const { c, g } = canvas2d(512, 128);
  g.fillStyle = INK.paper;
  g.fillRect(0, 0, 512, 128);
  g.strokeStyle = INK.outline;
  g.lineWidth = 8;
  g.strokeRect(12, 12, 488, 104);
  g.fillStyle = INK.outline;
  g.font = `400 58px ${font}`;
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(word.toUpperCase(), 256, 68, 452);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// The floor: a round patch of it under the corner, fading out into the stars in a pixel dither.
function floorTexture() {
  const N = 256;
  const { c, g } = canvas2d(N, N);
  const image = g.createImageData(N, N);
  const bayer = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const d = Math.hypot(x + 0.5 - N / 2, y + 0.5 - N / 2) / (N / 2);
      const v = 1 - THREE.MathUtils.smoothstep(d, 0.42, 0.98);
      const on = v > (bayer[(y % 4) * 4 + (x % 4)] + 0.5) / 16 ? 255 : 0;
      const i = (y * N + x) * 4;
      image.data[i] = on;
      image.data[i + 1] = on;
      image.data[i + 2] = on;
      image.data[i + 3] = 255;
    }
  }
  g.putImageData(image, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.magFilter = THREE.NearestFilter;
  t.minFilter = THREE.NearestFilter;
  t.generateMipmaps = false;
  return t;
}

// The cover, drawn through a shader that can show it as coarse pixels: it "boots up" from big
// cells to the real thing when the corner first shows and when a record is pulled out.
function coverMaterial() {
  const cells = { value: 6 };
  const material = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.55 });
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

// ---------- a record: its sleeve, and the disc inside it ----------
type Pose = { p: THREE.Vector3; q: THREE.Quaternion };
/** where a sleeve is: in its crate, out in front of you, or standing by the turntable */
type Place = "home" | "out" | "stand";
/** where a disc is: in (or just out of) its sleeve, in your hand, or on the platter */
type DiscMode = "sleeve" | "carry" | "deck";
type Shapes = { sleeve: THREE.BufferGeometry; face: THREE.BufferGeometry; rim: THREE.BufferGeometry };

class Item {
  readonly mesh: THREE.Mesh;
  readonly disc = new THREE.Group();
  readonly spinner = new THREE.Group();
  readonly coverMat: THREE.MeshStandardMaterial;
  readonly cells: { value: number };
  readonly edgeMat: THREE.MeshStandardMaterial;
  readonly backMat = new THREE.MeshStandardMaterial({ color: INK.paper, roughness: 0.7 });
  readonly vinylMat = new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.05 });
  readonly shineMat: THREE.MeshBasicMaterial;
  /** it has a song with a preview, so it can go on the turntable */
  readonly playable: boolean;
  /** the disc's radius */
  readonly radius: number;
  /** its place in its crate */
  home: { parent: THREE.Object3D; p: THREE.Vector3; q: THREE.Quaternion } | null = null;
  crate = -1;
  /** front to back in its crate: 0 is at the back */
  slot = 0;
  /** in the crate: lifted a little while it's under the pointer, and tipped forward or back */
  pop = 0;
  tilt = -0.1;
  place: Place = "home";
  /** on its way to its place, from where it was */
  flight: { t: number; dur: number; from: Pose; arc: number; turn: number } | null = null;
  discMode: DiscMode = "sleeve";
  discFlight: { t: number; dur: number; from: Pose; arc: number } | null = null;
  reveal = -1; // -1 waiting; 0–1 sharpening; 1 done
  revealDelay = 0;
  loaded = false;
  fallback = false;

  constructor(
    readonly index: number,
    readonly release: Release,
    readonly dims: Dims,
    shapes: Shapes,
    rimMat: THREE.Material,
    shine: THREE.Texture,
  ) {
    const { material, cells } = coverMaterial();
    this.coverMat = material;
    this.cells = cells;
    this.edgeMat = new THREE.MeshStandardMaterial({ color: release.accent, roughness: 0.6 });
    this.playable = release.tracks.some((track) => !!track.preview);
    this.radius = dims.w * DISC_R;
    // faces: +x, -x (the spine), +y, -y, +z (the cover), -z (the back)
    const edge = this.edgeMat;
    this.mesh = new THREE.Mesh(shapes.sleeve, [edge, edge, edge, edge, this.coverMat, this.backMat]);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.mesh.userData.record = index;

    const front = new THREE.Mesh(shapes.face, this.vinylMat);
    front.position.z = DISC_T / 2;
    const back = new THREE.Mesh(shapes.face, this.vinylMat);
    back.position.z = -DISC_T / 2;
    back.rotation.y = Math.PI;
    const rim = new THREE.Mesh(shapes.rim, rimMat);
    rim.rotation.x = Math.PI / 2;
    for (const part of [front, back, rim]) part.castShadow = true;
    this.spinner.add(front, back, rim);
    this.shineMat = new THREE.MeshBasicMaterial({ map: shine, transparent: true, depthWrite: false });
    const glint = new THREE.Mesh(shapes.face, this.shineMat);
    glint.position.z = DISC_T / 2 + 0.0004;
    this.disc.add(this.spinner, glint);
    this.disc.traverse((part) => {
      part.userData.record = index;
      part.userData.disc = true;
    });
    this.disc.visible = false;
    this.mesh.add(this.disc);
  }
}

// a press being followed
type Press = {
  id: number;
  x: number;
  y: number;
  lastX: number;
  touch: boolean;
  /** what a drag from here picks up or turns: the arm, the disc on the turntable, the disc of the
   *  record that's out, or that record's sleeve */
  from: "arm" | "deck" | "disc" | "sleeve" | null;
  /** the record under it, for a tap */
  target: number | null;
};

export class LibraryScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.03, 30);
  private readonly items: Item[] = [];
  private readonly raycaster = new THREE.Raycaster();
  private readonly reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly materials = new Map<string, THREE.MeshStandardMaterial>();
  private readonly ownMaterials: THREE.Material[] = [];
  private state: SceneState;
  private disposed = false;
  private contextLost = false;
  private loadedCount = 0;
  private readyFired = false;
  private readonly sized = new ResizeObserver(() => this.resize());
  private rect = new DOMRect(0, 0, 1, 1);
  /** a window taller than it's wide, as the page's CSS has it: the card goes under the record */
  private narrow = false;
  // The canvas (CSS px), and how much of it from the top the corner is framed into: all of it, or
  // on a tall window the part above the hint or the card. It eases with the camera.
  private canvasW = 1;
  private canvasH = 1;
  private stageH = 1;
  private stageKey = "";

  // the furniture
  private readonly sideboard = new THREE.Group();
  private readonly turntable = new THREE.Group();
  private readonly platter = new THREE.Group();
  private readonly platterSpin = new THREE.Group();
  private readonly armPivot = new THREE.Group();
  /** tips the arm up off the record and down onto it */
  private readonly armLift = new THREE.Group();
  private readonly armParts: THREE.Object3D[] = [];
  private readonly glowMat = new THREE.MeshBasicMaterial({ color: INK.yellow, transparent: true, opacity: 0, depthWrite: false });
  private readonly glow: THREE.Mesh;
  /** a shade between the room and the record that's out, so it reads against the corner */
  private readonly veilMat = new THREE.MeshBasicMaterial({ color: INK.black, transparent: true, opacity: 0, depthWrite: false });
  private readonly veil: THREE.Mesh;
  private veilDist = 1;
  private readonly crates: THREE.Group[] = [];

  // the camera glides between the crates and the turntable, leaning a touch with the mouse
  private readonly camPos = new THREE.Vector3();
  private readonly camLook = new THREE.Vector3();
  private readonly wantPos = new THREE.Vector3();
  private readonly wantLook = new THREE.Vector3();
  private placed = false;
  private readonly lean = new THREE.Vector2();

  private last = performance.now();
  private elapsed = 0;
  /** the record under the mouse (or with the keyboard's focus), with none out */
  private hovered: number | null = null;
  private focused: number | null = null;
  /** the tip follows the mouse, or sits over the record with the keyboard's focus */
  private tipAtPointer = false;
  /** stepping to the next record (1) or the one before (-1), or pulling one out of its crate (0) */
  private stepDir = 0;
  /** the record that's out, turned by a drag, and still turning a little after it */
  private userSpin = 0;
  private spinVel = 0;
  private turning = false;
  // the one pointer being followed; a second finger is ignored until it lets go
  private down: Press | null = null;
  /** what's in your hand: a disc (from the record that's out, or off the turntable) or a whole record */
  private carried: { index: number; from: "sleeve" | "deck"; disc: boolean } | null = null;
  /** the record last carried whole, which eases back to where it was */
  private carryIndex = -1;
  private carryBlend = 0;
  private carryDist = 1;
  private readonly carryPos = new THREE.Vector3();
  private readonly carryVel = new THREE.Vector2();
  private readonly carryAt = new THREE.Vector2();
  private lastMove = { x: 0, y: 0, t: 0 };
  private overDeck = false;
  /** just let go of over the turntable (or away from it): what React is about to say, said early so
   *  nothing sets off one way and then turns round */
  private landing: { index: number; onDeck: boolean; until: number } | null = null;
  private spinRate = 0;

  // the arm
  private armAngle = ARM.rest;
  /** the arm in hand, and the pointer's angle round the pivot at its last move */
  private armHeld: { pointer: number } | null = null;
  /** what React was last told about the arm */
  private armTold: { held: boolean; at: number | null } = { held: false, at: null };
  /** let go on the record: it stays where it was put while the song starts up from there */
  private armSettle: { angle: number; until: number } | null = null;
  /** when the needle's place in the song last came from React */
  private needleSince = performance.now();
  private tagAt = { x: NaN, y: NaN, shown: true };

  // Drawing only when something on screen has changed saves a phone's battery: a still corner
  // costs nothing. `dirty` forces the next frame (a texture arrived, the window changed size).
  private dirty = true;
  private lastFrameKey = NaN;

  // scratch objects, reused every frame
  private readonly v = new THREE.Vector3();
  private readonly w = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly pose: Pose = { p: new THREE.Vector3(), q: new THREE.Quaternion() };
  private readonly dummy = new THREE.Object3D();
  private readonly ndc = new THREE.Vector2();
  private readonly plane = new THREE.Plane();
  private readonly sa = { x: 0, y: 0 };
  private readonly sb = { x: 0, y: 0 };

  constructor(
    private readonly el: SceneElements,
    releases: Release[],
    private readonly hooks: SceneHooks,
    initial: SceneState,
  ) {
    this.state = initial;
    const small = Math.min(window.innerWidth, window.innerHeight) < 700;
    this.renderer = new THREE.WebGLRenderer({ canvas: el.canvas, alpha: true, antialias: true, powerPreference: "high-performance" });
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.75 : 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;

    // a soft light all round, the sun from the front left, and a cool light from behind that picks
    // the edges out against the black
    this.scene.add(new THREE.HemisphereLight("#ffffff", "#3b3542", 1.15));
    const sun = new THREE.DirectionalLight(INK.paper, 2.3);
    sun.position.set(-2.4, 4.2, 2.6);
    sun.target.position.set(0, 0, -0.45);
    sun.castShadow = true;
    sun.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
    Object.assign(sun.shadow.camera, { left: -1.7, right: 1.7, top: 1.7, bottom: -1.7, near: 1, far: 12 });
    sun.shadow.camera.updateProjectionMatrix();
    sun.shadow.bias = -0.0006;
    sun.shadow.normalBias = 0.02;
    const rim = new THREE.DirectionalLight(INK.starBlue, 0.9);
    rim.position.set(2.6, 2.2, -3.2);
    this.scene.add(sun, sun.target, rim);

    this.floor();
    this.furnish();
    this.glow = new THREE.Mesh(this.own(new THREE.TorusGeometry(0.19, 0.012, 8, 48)), this.glowMat);
    this.glow.rotation.x = Math.PI / 2;
    this.glow.position.set(PLATTER.x, 0.1, PLATTER.z);
    this.glow.userData.skip = true;
    this.turntable.add(this.glow);

    // the records, and the crates they stand in
    const font = getComputedStyle(document.body).fontFamily || "monospace";
    const shine = shineTexture();
    this.textures.push(shine);
    const rimMat = this.mat(INK.vinyl, { roughness: 0.5 });
    const shapesFor = (dims: Dims): Shapes => ({
      sleeve: this.own(new THREE.BoxGeometry(dims.w, dims.h, dims.t)),
      face: this.own(new THREE.CircleGeometry(dims.w * DISC_R, 64)),
      rim: this.own(new THREE.CylinderGeometry(dims.w * DISC_R, dims.w * DISC_R, DISC_T, 64, 1, true)),
    });
    const twelve = shapesFor(TWELVE);
    const seven = shapesFor(SEVEN);
    const loader = new THREE.ImageLoader();
    releases.forEach((release, index) => {
      const single = release.kind.toLowerCase() === "single";
      const item = new Item(index, release, single ? SEVEN : TWELVE, single ? seven : twelve, rimMat, shine);
      this.items.push(item);
      // until the cover's in, the disc's label is the accent colour
      const plain = vinylTexture(null, release.accent);
      this.textures.push(plain);
      item.vinylMat.map = plain;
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
          item.coverMat.map = texture;
          item.coverMat.color.set(0xffffff);
          item.coverMat.needsUpdate = true;
          item.vinylMat.map = vinyl;
          item.vinylMat.needsUpdate = true;
          this.loaded(item);
        },
        undefined,
        () => {
          if (this.disposed) return;
          const texture = fallbackCover(release, font);
          this.textures.push(texture);
          item.coverMat.map = texture;
          item.coverMat.color.set(0xffffff);
          item.coverMat.needsUpdate = true;
          item.fallback = true;
          this.loaded(item);
        },
      );
      // the back of the sleeve is set in the pixel font, so wait for it
      document.fonts.ready.then(() => {
        if (this.disposed) return;
        const back = backTexture(release, font);
        this.textures.push(back);
        item.backMat.map = back;
        item.backMat.color.set(0xffffff);
        item.backMat.needsUpdate = true;
        this.dirty = true;
      });
    });
    // the singles in one crate; the EP (and anything else that's 12 inches) in the other
    const big = this.items.filter((item) => item.dims === TWELVE);
    const small7 = this.items.filter((item) => item.dims === SEVEN);
    const bigWord = big.every((item) => item.release.kind === "EP") ? (big.length > 1 ? "EPs" : "EP") : "Albums";
    if (big.length) this.crate(CRATES.twelve, big, bigWord, font);
    if (small7.length) this.crate(CRATES.seven, small7, "Singles", font);

    this.veil = new THREE.Mesh(this.own(new THREE.PlaneGeometry(1, 1)), this.veilMat);
    this.veil.renderOrder = 1;
    this.veil.visible = false;
    this.scene.add(this.camera);
    this.camera.add(this.veil);

    this.resize();
    // the canvas's own size, not the window's: a scrollbar coming or going changes it without a
    // resize event
    this.sized.observe(el.canvas);
    const canvas = el.canvas;
    canvas.addEventListener("pointerdown", this.onDown);
    canvas.addEventListener("pointermove", this.onMove);
    canvas.addEventListener("pointerup", this.onUp);
    canvas.addEventListener("pointercancel", this.onCancel);
    canvas.addEventListener("pointerleave", this.onLeave);
    canvas.addEventListener("touchend", this.onTouchEnd, { passive: false });
    canvas.addEventListener("webglcontextlost", this.onLost);
    canvas.addEventListener("webglcontextrestored", this.onRestored);
    this.renderer.setAnimationLoop(this.frame);
  }

  /** React tells the scene what's out and what's playing. */
  update(next: SceneState) {
    const prev = this.state;
    this.state = next;
    const n = this.items.length;
    if (next.pulled !== prev.pulled) {
      this.stepDir = prev.pulled !== null && next.pulled !== null ? ((next.pulled - prev.pulled + n) % n === 1 ? 1 : -1) : 0;
      this.userSpin = 0;
      this.spinVel = 0;
      this.setHover(next.pulled === null ? this.focused : null);
      const item = next.pulled === null ? null : this.items[next.pulled];
      // a quick re-sharpen as it comes out
      if (item && item.reveal >= 0 && !item.fallback && !this.reduced.matches) item.reveal = Math.min(item.reveal, 0.45);
    }
    if (next.pulled !== prev.pulled || next.deck !== prev.deck) {
      this.landing = null;
      // What's out or what's on the turntable changed mid-drag (a key press, say): the drag's over,
      // and whatever was in hand goes back where it came from.
      if (this.carried) {
        if (this.down) this.down.from = null;
        this.endCarry("silent");
      }
    }
    if (next.needle !== prev.needle || next.spinning !== prev.spinning) this.needleSince = performance.now();
    // the song has started from where the needle was put down: the arm follows it from here
    if (next.needle !== null) this.armSettle = null;
    this.dirty = true;
  }

  /** A record's button has the keyboard's focus (null: none has): it's shown as if under the pointer. */
  focus(index: number | null) {
    this.focused = index;
    if (this.state.pulled === null) this.setHover(index);
  }

  dispose() {
    this.disposed = true;
    this.renderer.setAnimationLoop(null);
    this.sized.disconnect();
    const canvas = this.el.canvas;
    canvas.removeEventListener("pointerdown", this.onDown);
    canvas.removeEventListener("pointermove", this.onMove);
    canvas.removeEventListener("pointerup", this.onUp);
    canvas.removeEventListener("pointercancel", this.onCancel);
    canvas.removeEventListener("pointerleave", this.onLeave);
    canvas.removeEventListener("touchend", this.onTouchEnd);
    canvas.removeEventListener("webglcontextlost", this.onLost);
    canvas.removeEventListener("webglcontextrestored", this.onRestored);
    canvas.style.cursor = "";
    delete this.el.tip.dataset.on;
    for (const item of this.items) {
      item.coverMat.dispose();
      item.edgeMat.dispose();
      item.backMat.dispose();
      item.vinylMat.dispose();
      item.shineMat.dispose();
    }
    for (const material of this.materials.values()) material.dispose();
    for (const material of this.ownMaterials) material.dispose();
    this.glowMat.dispose();
    this.veilMat.dispose();
    for (const geometry of this.geometries) geometry.dispose();
    for (const texture of this.textures) texture.dispose();
    this.renderer.dispose();
  }

  // ---------- building the corner ----------

  private own<T extends THREE.BufferGeometry>(geometry: T) {
    this.geometries.push(geometry);
    return geometry;
  }

  private mat(color: string, options: THREE.MeshStandardMaterialParameters = {}) {
    const key = color + JSON.stringify(options);
    let material = this.materials.get(key);
    if (!material) {
      material = new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...options });
      this.materials.set(key, material);
    }
    return material;
  }

  private box(parent: THREE.Object3D, w: number, h: number, d: number, material: THREE.Material, x: number, y: number, z: number) {
    const m = new THREE.Mesh(this.own(new THREE.BoxGeometry(w, h, d)), material);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  private cyl(parent: THREE.Object3D, rTop: number, rBottom: number, h: number, material: THREE.Material, x: number, y: number, z: number, segments = 24) {
    const m = new THREE.Mesh(this.own(new THREE.CylinderGeometry(rTop, rBottom, h, segments)), material);
    m.position.set(x, y, z);
    m.castShadow = true;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  private floor() {
    const alpha = floorTexture();
    this.textures.push(alpha);
    const material = new THREE.MeshStandardMaterial({ color: INK.floor, roughness: 1, alphaMap: alpha, alphaTest: 0.5 });
    this.ownMaterials.push(material);
    const floor = new THREE.Mesh(this.own(new THREE.CircleGeometry(1.75, 64)), material);
    floor.rotation.x = -Math.PI / 2;
    floor.position.set(-0.05, 0, -0.45);
    floor.receiveShadow = true;
    this.scene.add(floor);
  }

  // The sideboard (INK's greys, from the Figma's record player), the turntable on it, and a plant.
  private furnish() {
    const { sideboard, turntable, platter, platterSpin, armPivot, armLift } = this;
    sideboard.position.copy(SIDEBOARD);
    this.scene.add(sideboard);
    this.box(sideboard, 1.5, 0.52, 0.42, this.mat(INK.greyDark, { roughness: 0.7 }), 0, 0.34, 0);
    for (const x of [-0.68, 0.68]) for (const z of [-0.16, 0.16]) this.box(sideboard, 0.04, 0.08, 0.04, this.mat(INK.outline), x, 0.04, z);
    for (const x of [-0.37, 0.37]) this.box(sideboard, 0.7, 0.44, 0.01, this.mat(INK.greyMid, { roughness: 0.7 }), x, 0.34, 0.215);
    for (const x of [-0.06, 0.06]) this.box(sideboard, 0.016, 0.06, 0.016, this.mat(INK.yellow, { roughness: 0.5 }), x, 0.36, 0.226);
    this.plant(sideboard, 0.6, SIDEBOARD_TOP, 0, 1);

    turntable.position.copy(TURNTABLE);
    sideboard.add(turntable);
    this.box(turntable, 0.46, 0.08, 0.36, this.mat(INK.greyLight, { roughness: 0.6 }), 0, 0.04, 0);
    platter.position.set(PLATTER.x, PLATTER.y, PLATTER.z);
    turntable.add(platter);
    platter.add(platterSpin);
    this.cyl(platterSpin, PLATTER.r, PLATTER.r, 0.012, this.mat(INK.outline, { roughness: 0.35 }), 0, 0, 0, 48);
    this.cyl(platterSpin, 0.05, 0.05, 0.014, this.mat(INK.yellow), 0, 0, 0, 24);
    this.box(platterSpin, 0.02, 0.016, 0.004, this.mat(INK.paper), 0.03, 0.002, 0);
    const metal = this.mat(INK.grey, { metalness: 0.6, roughness: 0.3 });
    this.cyl(platter, 0.004, 0.004, 0.03, metal, 0, 0.012, 0, 8); // the spindle
    // the arm's post, and the arm turning on it: a yellow headshell, as on the Figma's record player
    this.cyl(turntable, 0.03, 0.034, 0.04, this.mat(INK.greyMid), ARM.x, 0.1, ARM.z, 16);
    armPivot.position.set(ARM.x, ARM.y, ARM.z);
    armPivot.rotation.y = ARM.rest;
    turntable.add(armPivot);
    armPivot.add(armLift);
    this.cyl(armLift, 0.02, 0.02, 0.03, metal, 0, 0, 0, 12);
    this.box(armLift, 0.012, 0.012, ARM.length, metal, 0, 0, ARM.length / 2 - 0.005);
    this.box(armLift, 0.03, 0.016, 0.04, this.mat(INK.yellow, { roughness: 0.5 }), 0, -0.004, ARM.length);
    this.cyl(armLift, 0.018, 0.018, 0.035, this.mat(INK.outline), 0, 0, -0.04, 16).rotation.x = Math.PI / 2;
    this.armParts.push(...armLift.children);
  }

  private plant(parent: THREE.Object3D, x: number, y: number, z: number, scale: number) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    g.scale.setScalar(scale);
    this.cyl(g, 0.07, 0.055, 0.12, this.mat(INK.paper, { roughness: 0.6 }), 0, 0.06, 0);
    const leaf = this.mat(INK.green, { flatShading: true });
    const cone = this.own(new THREE.ConeGeometry(0.035, 0.22, 5));
    for (let i = 0; i < 7; i++) {
      const l = new THREE.Mesh(cone, leaf);
      const a = (i / 7) * TAU;
      l.position.set(Math.cos(a) * 0.035, 0.2, Math.sin(a) * 0.035);
      l.rotation.set(Math.sin(a) * 0.5, 0, -Math.cos(a) * 0.5);
      l.castShadow = true;
      g.add(l);
    }
    parent.add(g);
  }

  // A wooden crate on the floor with records standing in it, the first of them at the front.
  private crate(at: CrateAt, items: Item[], word: string, font: string) {
    const { x, z, w, d, lean } = at;
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    g.rotation.y = lean;
    this.scene.add(g);
    this.crates.push(g);
    const crate = this.crates.length - 1;
    const wood = this.mat(INK.yellowDeep, { roughness: 0.8 });
    const dark = this.mat(INK.outline);
    const h = items[0].dims.h * 0.72;
    this.box(g, w + 0.04, 0.02, d + 0.04, wood, 0, 0.01, 0);
    for (const sx of [-1, 1]) {
      this.box(g, 0.02, h, d + 0.04, wood, sx * (w / 2 + 0.01), h / 2, 0);
      this.box(g, 0.022, 0.03, d * 0.4, dark, sx * (w / 2 + 0.012), h - 0.04, 0); // a handle
    }
    for (const sz of [-1, 1]) this.box(g, w + 0.04, h, 0.02, wood, 0, h / 2, sz * (d / 2 + 0.01));
    const labelMat = new THREE.MeshStandardMaterial({ color: INK.paper, roughness: 0.9 });
    this.ownMaterials.push(labelMat);
    const lw = w * 0.86;
    const label = new THREE.Mesh(this.own(new THREE.PlaneGeometry(lw, lw / 4)), labelMat);
    label.position.set(0, h * 0.55, d / 2 + 0.022);
    g.add(label);
    document.fonts.ready.then(() => {
      if (this.disposed) return;
      const texture = labelTexture(word, font);
      this.textures.push(texture);
      labelMat.map = texture;
      labelMat.color.set(0xffffff);
      labelMat.needsUpdate = true;
      this.dirty = true;
    });
    const step = d / (items.length + 1);
    items.forEach((item, k) => {
      item.crate = crate;
      item.slot = items.length - 1 - k;
      const p = new THREE.Vector3(0, item.dims.h / 2 + 0.022, -d / 2 + step * (item.slot + 1));
      item.home = { parent: g, p, q: new THREE.Quaternion() };
      g.add(item.mesh);
      item.mesh.position.copy(p);
    });
  }

  private loaded(item: Item) {
    item.loaded = true;
    this.dirty = true;
    this.loadedCount++;
    if (this.readyFired || this.loadedCount < this.items.length) return;
    this.readyFired = true;
    // the covers boot up one after another, once the corner shows
    const reduced = this.reduced.matches;
    this.items.forEach((each, i) => {
      each.reveal = reduced || each.fallback ? 1 : 0;
      each.revealDelay = i * 0.09;
    });
    this.hooks.ready();
  }

  // ---------- the camera ----------

  private readonly resize = () => {
    this.dirty = true;
    const canvas = this.el.canvas;
    const width = Math.max(1, canvas.clientWidth || window.innerWidth);
    const height = Math.max(1, canvas.clientHeight || window.innerHeight);
    this.rect = canvas.getBoundingClientRect();
    const small = Math.min(window.innerWidth, window.innerHeight) < 700;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.75 : 2));
    this.renderer.setSize(width, height, false);
    this.narrow = window.innerWidth / Math.max(1, window.innerHeight) <= 0.9;
    // the stage keeps its share of the canvas, and settles where it's going from there
    const share = this.stageH / this.canvasH;
    this.canvasW = width;
    this.canvasH = height;
    this.stageH = this.placed ? share * height : this.wantStage(this.state.pulled);
    this.applyStage();
  };

  /** How much of the canvas from the top the corner is framed into. */
  private wantStage(pulled: number | null) {
    const H = this.canvasH;
    if (!this.narrow) return H;
    return Math.max(1, pulled !== null ? Math.min(H * TALL_CARD_TOP, this.canvasW / TALL_STAGE_ASPECT) - 6 : H - TALL_HINT);
  }

  // The camera sees as much as ever (42° up the canvas), but centred on the stage: as if the canvas
  // were only the stage, with the rest hanging off its bottom.
  private applyStage() {
    const camera = this.camera;
    const W = this.canvasW;
    const H = this.canvasH;
    const h = Math.min(H, Math.max(1, this.stageH));
    const key = `${W} ${H} ${h.toFixed(2)}`;
    if (key === this.stageKey) return;
    this.stageKey = key;
    camera.fov = THREE.MathUtils.radToDeg(2 * Math.atan((TAN_HALF * h) / H));
    camera.aspect = W / h;
    if (h < H - 0.5) camera.setViewOffset(W, h, 0, 0, W, H);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    this.dirty = true;
  }

  /** Where the camera wants to be to fit a spot into a stage `stageH` tall. */
  private frameSpot(name: SpotName, stageH: number) {
    const s = SPOTS[name][this.narrow ? "tall" : "wide"];
    const tanHalf = (TAN_HALF * stageH) / this.canvasH;
    const aspect = this.canvasW / stageH;
    const d = Math.max(s.size[1] / 2 / tanHalf, s.size[0] / 2 / (tanHalf * aspect)) * 1.08;
    this.wantLook.copy(s.target);
    if (s.look) this.wantLook.add(s.look);
    this.wantPos.copy(s.dir).normalize().multiplyScalar(d).add(s.target);
  }

  // The record that's out, in front of the camera and facing you: on a wide window to the left of
  // the card, on a tall one at the left of the stage above it, with the turntable to its right (and
  // there the disc out of the side of the sleeve has to fit too).
  private pulledPose(item: Item, out: Pose) {
    const camera = this.camera;
    const wide = !this.narrow;
    const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
    // where it sits on the stage (-1 to 1 across and up), and how much of it the record may fill
    const box = wide ? { x: -0.36, y: 0.02, w: 0.62, h: 0.42 } : { x: -0.48, y: 0, w: 0.42, h: 0.66 };
    const { w, h } = item.dims;
    const across = wide ? w : w * 1.46;
    const d = Math.max(h / (box.h * 2 * tanHalf), across / (box.w * 2 * tanHalf * camera.aspect));
    // the stage's top is the canvas's; its bottom may be above the canvas's
    const y = 1 - (1 - box.y) * (Math.min(this.stageH, this.canvasH) / this.canvasH);
    this.v.set(box.x, y, 0.5).unproject(camera).sub(camera.position).normalize();
    out.p.copy(camera.position).addScaledVector(this.v, d);
    // on a tall window, the sleeve and the disc out of its side sit there together
    if (!wide) out.p.addScaledVector(this.v.setFromMatrixColumn(camera.matrixWorld, 0), -w * 0.23);
    this.dummy.position.copy(out.p);
    this.dummy.up.copy(camera.up);
    this.dummy.lookAt(camera.position);
    out.q.copy(this.dummy.quaternion);
  }

  private standPose(item: Item, out: Pose) {
    this.sideboard.updateMatrixWorld();
    out.p.set(STAND.x, SIDEBOARD_TOP + item.dims.h / 2 + 0.004, STAND.z);
    this.sideboard.localToWorld(out.p);
    out.q.setFromEuler(STAND.lean);
  }

  // ---------- what's under the pointer ----------

  /** Aims the raycaster through a point on the screen (CSS px). */
  private aim(x: number, y: number) {
    const r = this.rect;
    this.ndc.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    this.raycaster.setFromCamera(this.ndc, this.camera);
  }

  /** A point in the world on the screen (CSS px); false if it's behind the camera. */
  private toScreen(p: THREE.Vector3, out: { x: number; y: number }) {
    this.w.copy(p).project(this.camera);
    const r = this.rect;
    out.x = r.left + ((this.w.x + 1) / 2) * r.width;
    out.y = r.top + ((1 - this.w.y) / 2) * r.height;
    return this.w.z < 1;
  }

  /** The deck's record, counting one just let go of as already on (or off) it. */
  private deckNow() {
    const { deck } = this.state;
    const l = this.landing;
    if (!l) return deck;
    return l.onDeck ? l.index : deck === l.index ? null : deck;
  }

  private discRadius() {
    const deck = this.deckNow();
    return deck === null ? TWELVE.w * DISC_R : this.items[deck].radius;
  }

  /** The record (sleeve or disc) under a point on the screen. */
  private pickItem(x: number, y: number) {
    this.aim(x, y);
    const targets: THREE.Object3D[] = [];
    for (const item of this.items) targets.push(item.mesh, item.disc);
    const hit = this.raycaster.intersectObjects(targets, true).find((h) => typeof h.object.userData.record === "number" && shown(h.object));
    return hit ? (hit.object.userData.record as number) : null;
  }

  /** On the disc showing out of the side of the record that's out. A finger gets a margin round it. */
  private onPulledDisc(x: number, y: number, touch: boolean) {
    const { pulled } = this.state;
    if (pulled === null) return false;
    const item = this.items[pulled];
    if (item.place !== "out" || item.disc.parent !== item.mesh || !item.disc.visible) return false;
    const points = touch ? [[0, 0], [14, 0], [-14, 0], [0, 14], [0, -14], [10, 10], [10, -10], [-10, 10], [-10, -10]] : [[0, 0]];
    return points.some(([dx, dy]) => {
      this.aim(x + dx, y + dy);
      const first = this.raycaster.intersectObject(item.mesh, true).find((h) => shown(h.object));
      return !!first?.object.userData.disc;
    });
  }

  /** On the record that's out, or the bit of its disc out of its side. A finger only has to come near. */
  private onPulled(x: number, y: number, touch: boolean) {
    const { pulled } = this.state;
    if (pulled === null) return false;
    const item = this.items[pulled];
    if (this.pickItem(x, y) === pulled) return true;
    if (item.place !== "out") return false;
    const { w, h } = item.dims;
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    for (const [cx, cy] of [[-w / 2, -h / 2], [w * 0.93, -h / 2], [-w / 2, h / 2], [w * 0.93, h / 2]]) {
      if (!this.toScreen(item.mesh.localToWorld(this.v.set(cx, cy, 0)), this.sa)) return false;
      left = Math.min(left, this.sa.x);
      right = Math.max(right, this.sa.x);
      top = Math.min(top, this.sa.y);
      bottom = Math.max(bottom, this.sa.y);
    }
    const pad = touch ? 24 : 4;
    return x > left - pad && x < right + pad && y > top - pad && y < bottom + pad;
  }

  /** On the disc on the turntable. A finger gets a margin round it. */
  private onDeckDisc(x: number, y: number, touch: boolean) {
    const deck = this.deckNow();
    if (deck === null || !this.readyFired || this.contextLost) return false;
    const item = this.items[deck];
    if (item.disc.parent !== this.platter) return false;
    this.aim(x, y);
    if (this.raycaster.intersectObject(item.disc, true).length) return true;
    if (!touch) return false;
    if (!this.toScreen(this.platter.localToWorld(this.v.set(0, 0, 0)), this.sa)) return false;
    if (!this.toScreen(this.platter.localToWorld(this.v.set(item.radius, 0, 0)), this.sb)) return false;
    return Math.hypot(x - this.sa.x, y - this.sa.y) < Math.hypot(this.sb.x - this.sa.x, this.sb.y - this.sa.y) + 14;
  }

  /** Over the turntable, or near enough to it on screen. A finger gets more room. */
  private isOverTurntable(x: number, y: number, touch: boolean) {
    this.aim(x, y);
    if (this.raycaster.intersectObject(this.turntable, true).some((h) => !h.object.userData.skip && shown(h.object))) return true;
    if (!this.toScreen(this.turntable.localToWorld(this.v.set(PLATTER.x, 0.08, 0)), this.sa)) return false;
    return Math.hypot(this.sa.x - x, this.sa.y - y) < (touch ? 96 : 80);
  }

  /** On the turntable's arm. A finger gets a margin round it. */
  private onArm(x: number, y: number, touch: boolean) {
    if (!this.readyFired || this.contextLost) return false;
    this.aim(x, y);
    if (this.raycaster.intersectObjects(this.armParts, false).length) return true;
    const a = this.toScreen(this.armLift.localToWorld(this.v.set(0, 0, 0)), this.sa);
    const b = this.toScreen(this.armLift.localToWorld(this.v.set(0, 0, ARM.length + 0.02)), this.sb);
    if (!a || !b) return false;
    // how far the point is from the arm, on screen
    const dx = this.sb.x - this.sa.x;
    const dy = this.sb.y - this.sa.y;
    const t = clamp01(((x - this.sa.x) * dx + (y - this.sa.y) * dy) / Math.max(1, dx * dx + dy * dy));
    return Math.hypot(x - (this.sa.x + dx * t), y - (this.sa.y + dy * t)) < (touch ? 20 : 7);
  }

  /** The pointer's angle round the arm's pivot, seen from above. */
  private aroundPivot(x: number, y: number) {
    this.aim(x, y);
    this.turntable.localToWorld(this.v.set(ARM.x, ARM.y, ARM.z));
    this.plane.set(UP, -this.v.y);
    const hit = this.raycaster.ray.intersectPlane(this.plane, this.w);
    if (!hit) return null;
    this.turntable.worldToLocal(hit);
    return Math.atan2(hit.x - ARM.x, hit.z - ARM.z);
  }

  /** The nearest record in a crate to a point on the screen, within `within` px. */
  private nearest(x: number, y: number, within: number) {
    let best: number | null = null;
    let bestD = within;
    for (const item of this.items) {
      if (item.place !== "home" || item.flight) continue;
      if (!this.toScreen(item.mesh.getWorldPosition(this.v), this.sa)) continue;
      const d = Math.hypot(this.sa.x - x, this.sa.y - y);
      if (d < bestD) {
        bestD = d;
        best = item.index;
      }
    }
    return best;
  }

  // The record under the mouse (or with the keyboard's focus), and its name beside it.
  private setHover(index: number | null, x?: number, y?: number) {
    this.hovered = index;
    const tip = this.el.tip;
    if (index === null) {
      delete tip.dataset.on;
      return;
    }
    const { release } = this.items[index];
    const text = `${release.kind} · ${release.title}`;
    if (tip.textContent !== text) tip.textContent = text;
    tip.dataset.on = "";
    this.tipAtPointer = x !== undefined && y !== undefined;
    if (this.tipAtPointer) tip.style.transform = `translate(${Math.round((x ?? 0) + 14)}px, ${Math.round((y ?? 0) + 14)}px)`;
  }

  // ---------- pointers ----------

  // After a tap here, a phone sends a click to whatever is under the finger by then: the card that
  // has just come up over where a record was, say.
  private readonly onTouchEnd = (event: TouchEvent) => {
    if (event.cancelable) event.preventDefault();
  };

  private readonly onLeave = () => {
    if (this.down) return;
    this.lean.set(0, 0);
    if (this.state.pulled === null) this.setHover(this.focused);
  };

  private readonly onDown = (event: PointerEvent) => {
    if (event.pointerType === "mouse" && event.button !== 0) return;
    if (this.down || !this.readyFired || this.contextLost) return; // a second finger while one is down
    const x = event.clientX;
    const y = event.clientY;
    const touch = event.pointerType !== "mouse";
    const { pulled } = this.state;
    let from: Press["from"] = null;
    if (this.onArm(x, y, touch)) from = "arm";
    else if (this.onDeckDisc(x, y, touch)) from = "deck";
    else if (pulled !== null && this.items[pulled].place === "out") {
      if (this.onPulledDisc(x, y, touch)) from = "disc";
      else if (this.onPulled(x, y, touch)) from = "sleeve";
    }
    this.down = { id: event.pointerId, x, y, lastX: x, touch, from, target: this.pickItem(x, y) };
    this.lastMove = { x, y, t: performance.now() };
    if (event.pointerType === "mouse") this.lean.set(0, 0);
    try {
      this.el.canvas.setPointerCapture(event.pointerId);
    } catch {
      // the pointer has already gone; its move and up events still come here
    }
  };

  private readonly onMove = (event: PointerEvent) => {
    const x = event.clientX;
    const y = event.clientY;
    const down = this.down;
    if (!down) {
      if (event.pointerType === "mouse") this.hoverAt(x, y);
      return;
    }
    if (event.pointerId !== down.id) return;
    const moved = Math.hypot(x - down.x, y - down.y);
    if (down.from === "arm") {
      if (!this.armHeld && moved > (down.touch ? 4 : 3)) this.holdArm(down);
      if (this.armHeld) this.swingArm(x, y);
      return;
    }
    const { pulled } = this.state;
    if (!this.carried && !this.turning && moved > 6) {
      const deck = this.deckNow();
      // the disc alone, or the whole record, gets carried; a drag anywhere else turns the record
      if (down.from === "disc" && pulled !== null) this.startCarry(pulled, "sleeve", true);
      else if (down.from === "sleeve" && pulled !== null && this.items[pulled].playable) this.startCarry(pulled, "sleeve", false);
      else if (down.from === "deck" && deck !== null) this.startCarry(deck, "deck", true);
      else if (pulled !== null && this.items[pulled].place === "out") this.turning = true;
    }
    const carried = this.carried;
    if (carried) {
      const now = performance.now();
      const dt = Math.max(1, now - this.lastMove.t);
      // smoothed, so the last stretch of a flick reads as a flick rather than one jittery step
      this.carryVel.set(
        this.carryVel.x * 0.55 + ((x - this.lastMove.x) / dt) * 0.45,
        this.carryVel.y * 0.55 + ((y - this.lastMove.y) / dt) * 0.45,
      );
      this.lastMove = { x, y, t: now };
      this.carryAt.set(x, y);
      this.aim(x, y);
      this.carryPos.copy(this.camera.position).addScaledVector(this.raycaster.ray.direction, this.carryDist);
      const over = this.isOverTurntable(x, y, down.touch);
      if (over !== this.overDeck) {
        this.overDeck = over;
        this.hooks.carry(true, over, carried.from === "deck");
        if (over) navigator.vibrate?.(8);
      }
    } else if (this.turning) {
      const dx = x - down.lastX;
      this.userSpin += dx * 0.012;
      this.spinVel = dx * 0.012 * 60;
      down.lastX = x;
    }
  };

  // The cursor says what a press would do, and the record under the mouse shows itself.
  private hoverAt(x: number, y: number) {
    if (!this.readyFired || this.contextLost) return;
    const { pulled } = this.state;
    const r = this.rect;
    this.lean.set(((x - r.left) / r.width) * 2 - 1, -((y - r.top) / r.height) * 2 + 1);
    let cursor = "";
    if (this.onArm(x, y, false) || this.onDeckDisc(x, y, false)) {
      cursor = "grab";
      if (pulled === null) this.setHover(null);
    } else if (pulled === null) {
      const hit = this.pickItem(x, y);
      const index = hit !== null && this.items[hit].place === "home" ? hit : null;
      // off the records, the one with the keyboard's focus (if any) keeps its name up
      if (index !== null) this.setHover(index, x, y);
      else this.setHover(this.focused);
      cursor = index !== null || (this.deckNow() !== null && this.isOverTurntable(x, y, false)) ? "pointer" : "";
    } else {
      const item = this.items[pulled];
      if (item.place === "out" && this.onPulledDisc(x, y, false)) cursor = "grab";
      else if (this.pickItem(x, y) === pulled || this.onPulled(x, y, false)) cursor = item.place === "out" && item.playable ? "grab" : "default";
      else if (this.isOverTurntable(x, y, false)) cursor = "pointer";
      else cursor = "zoom-out";
    }
    this.el.canvas.style.cursor = cursor;
  }

  private startCarry(index: number, from: "sleeve" | "deck", disc: boolean) {
    const item = this.items[index];
    this.carried = { index, from, disc };
    if (!disc) this.carryIndex = index;
    this.el.canvas.style.cursor = "grabbing";
    // picked up where it is, so it doesn't jump to the pointer
    const at = disc ? item.disc.getWorldPosition(this.v) : item.mesh.getWorldPosition(this.v);
    this.carryDist = this.camera.position.distanceTo(at);
    this.carryPos.copy(at);
    this.carryVel.set(0, 0);
    if (from === "deck") {
      // lifted off the platter, still over the turntable: the needle comes up and the song stops
      this.overDeck = true;
      this.hooks.carry(true, true, true);
      this.hooks.lift();
      navigator.vibrate?.(8);
    } else {
      this.overDeck = false;
      this.hooks.carry(true, false, false);
    }
  }

  // The arm picked up: the needle comes off the record and the song stops. It turns round its pivot
  // with the pointer, from where it was (so it doesn't jump to the pointer).
  private holdArm(down: Press) {
    this.armSettle = null;
    this.armHeld = { pointer: this.aroundPivot(down.x, down.y) ?? 0 };
    this.el.canvas.style.cursor = "grabbing";
    this.hooks.armLift();
    this.tellArm();
    navigator.vibrate?.(8);
  }

  private swingArm(x: number, y: number) {
    const held = this.armHeld;
    if (!held) return;
    const pointer = this.aroundPivot(x, y);
    if (pointer === null) return;
    // by however far the pointer went round, the short way (so passing ±180° doesn't flip it)
    const turn = Math.atan2(Math.sin(pointer - held.pointer), Math.cos(pointer - held.pointer));
    held.pointer = pointer;
    this.armAngle = THREE.MathUtils.clamp(this.armAngle + turn, furthest(this.discRadius()), ARM.rest);
    this.tellArm();
  }

  // React shows where the needle would land, to the hundredth of the song, so only changes go back
  private tellArm() {
    const held = this.armHeld !== null;
    const at = held ? songAt(this.armAngle, this.discRadius()) : null;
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
    this.el.canvas.style.cursor = "";
    const at = cancelled ? null : songAt(this.armAngle, this.discRadius());
    if (at !== null && this.deckNow() !== null) {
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
      this.el.canvas.releasePointerCapture(event.pointerId);
    } catch {
      // it wasn't captured
    }
    const x = event.clientX;
    const y = event.clientY;
    if (this.armHeld) {
      this.letGoArm(false);
      return;
    }
    if (this.carried) {
      // let go over the turntable, or flick the record towards it, and it lands
      let drop = this.isOverTurntable(this.carryAt.x, this.carryAt.y, down.touch);
      const speed = this.carryVel.length();
      if (!drop && performance.now() - this.lastMove.t < 90 && speed > 0.45) {
        // follow the flick's path a little way (further the faster it was)
        const reach = Math.min(480, speed * 220);
        const dx = this.carryVel.x / speed;
        const dy = this.carryVel.y / speed;
        for (let d = 20; d <= reach && !drop; d += 20) drop = this.isOverTurntable(this.carryAt.x + dx * d, this.carryAt.y + dy * d, down.touch);
      }
      this.endCarry(drop ? "deck" : "away");
      return;
    }
    if (this.turning) {
      this.turning = false;
      return;
    }
    if (Math.hypot(x - down.x, y - down.y) > (down.touch ? 12 : 8)) return;
    this.tap(x, y, down);
  };

  private tap(x: number, y: number, down: Press) {
    const { pulled } = this.state;
    const deck = this.deckNow();
    if (pulled === null) {
      // a thumb is wider than a sleeve's edge: take the nearest one to the tap
      const target = down.target !== null && this.items[down.target].place === "home" ? down.target : this.nearest(x, y, down.touch ? 64 : 40);
      if (target !== null) this.hooks.pull(target);
      else if (deck !== null && this.isOverTurntable(x, y, down.touch)) this.hooks.deckTap();
      return;
    }
    const item = this.items[pulled];
    if (item.place === "out") {
      // on the record that's out: nothing. On the turntable: it goes on. Anywhere else: it goes back.
      if (this.onPulled(x, y, down.touch)) return;
      if (!this.isOverTurntable(x, y, down.touch)) this.hooks.putBack();
      else if (item.playable) {
        this.landing = { index: pulled, onDeck: true, until: performance.now() + 600 };
        this.hooks.drop(pulled);
      }
      return;
    }
    // playing: on its sleeve standing by the turntable, nothing; on the turntable (its disc
    // included), play or pause; anywhere else, it goes back in its crate
    this.aim(x, y);
    if (this.raycaster.intersectObject(item.mesh, false).length) return;
    if (this.isOverTurntable(x, y, down.touch)) this.hooks.deckTap();
    else this.hooks.putBack();
  }

  private readonly onCancel = (event: PointerEvent) => {
    if (!this.down || event.pointerId !== this.down.id) return;
    this.down = null;
    this.turning = false;
    // taken away mid-drag (by the browser, or the phone): what was in hand goes back where it came
    // from, and the arm to rest
    if (this.carried) this.endCarry("silent");
    this.letGoArm(true);
  };

  // "deck": let go over the turntable. "away": anywhere else. "silent": the drag was cut short, so
  // whatever was in hand goes back where it came from (a disc lifted off the turntable stays paused
  // there).
  private endCarry(outcome: "deck" | "away" | "silent") {
    const carried = this.carried;
    this.carried = null;
    this.overDeck = false;
    this.el.canvas.style.cursor = "";
    this.carryVel.set(0, 0);
    this.hooks.carry(false, false, false);
    if (!carried || outcome === "silent") return;
    if (outcome === "deck") navigator.vibrate?.(16);
    const until = performance.now() + 600;
    if (carried.from === "deck") {
      this.landing = { index: carried.index, onDeck: outcome === "deck", until };
      this.hooks.land(outcome === "deck");
    } else if (outcome === "deck") {
      this.landing = { index: carried.index, onDeck: true, until };
      this.hooks.drop(carried.index);
    }
  }

  /** Where the arm is going: on the record at the song's place while one plays, otherwise to rest. */
  private armTarget(now: number) {
    if (this.armSettle) {
      if (now < this.armSettle.until) return this.armSettle.angle;
      this.armSettle = null;
    }
    const { needle, spinning, length } = this.state;
    if (needle === null || this.deckNow() === null) return ARM.rest;
    // it creeps on between React's updates, which come a few times a second
    return angleAt(needle + (spinning ? Math.max(0, now - this.needleSince) / 1000 / Math.max(1, length) : 0), this.discRadius());
  }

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

  // ---------- every frame ----------

  private readonly frame = (now: number) => {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.elapsed += dt;
    if (this.contextLost) return;
    if (this.landing && now >= this.landing.until) this.landing = null;
    const reduced = this.reduced.matches;
    const { pulled, spinning } = this.state;
    const deck = this.deckNow();
    const camera = this.camera;

    // the camera: over the crates, or at the turntable while the record that's out plays on it (on
    // a tall window, as soon as it's out); framed into the part of the canvas the card leaves
    const rate = reduced ? 30 : 3.2;
    const stageTo = this.wantStage(pulled);
    this.stageH = this.placed ? damp(this.stageH, stageTo, rate, dt) : stageTo;
    if (Math.abs(this.stageH - stageTo) < 0.5) this.stageH = stageTo;
    this.applyStage();
    this.frameSpot(pulled === null ? "records" : deck === pulled ? "deck" : "out", stageTo);
    if (!this.placed) {
      this.camPos.copy(this.wantPos);
      this.camLook.copy(this.wantLook);
      this.placed = true;
    }
    const lean = pulled === null && !this.down ? 1 : 0;
    this.camPos.x = damp(this.camPos.x, this.wantPos.x + this.lean.x * 0.12 * lean, rate, dt);
    this.camPos.y = damp(this.camPos.y, this.wantPos.y + this.lean.y * 0.06 * lean, rate, dt);
    this.camPos.z = damp(this.camPos.z, this.wantPos.z, rate, dt);
    this.camLook.x = damp(this.camLook.x, this.wantLook.x, rate, dt);
    this.camLook.y = damp(this.camLook.y, this.wantLook.y, rate, dt);
    this.camLook.z = damp(this.camLook.z, this.wantLook.z, rate, dt);
    camera.position.copy(this.camPos);
    camera.lookAt(this.camLook);
    camera.updateMatrixWorld();

    // the record that's out keeps turning a little after a drag lets go of it
    if (!this.turning) {
      this.userSpin += this.spinVel * dt;
      this.spinVel = damp(this.spinVel, 0, 3, dt);
    }
    this.carryBlend = damp(this.carryBlend, this.carried && !this.carried.disc ? 1 : 0, 14, dt);
    const hovered = pulled === null && this.hovered !== null ? this.items[this.hovered] : null;
    for (const item of this.items) {
      this.placeItem(item, pulled, deck, hovered, dt, reduced);
      this.placeDisc(item, deck, dt, reduced);
      // the cover booting up from big pixels
      if (item.reveal >= 0 && item.reveal < 1) {
        if (item.revealDelay > 0) item.revealDelay -= dt;
        else item.reveal = Math.min(1, item.reveal + dt / 0.7);
        const t = easeOut(clamp01(item.reveal));
        item.cells.value = item.reveal >= 1 ? 0 : 5 + (COVER_CELLS - 5) * t * t;
      } else if (item.reveal >= 1) item.cells.value = 0;
    }

    // the platter spins up and runs down like a real one, and the record on it with it
    this.spinRate = damp(this.spinRate, spinning && deck !== null ? 3.5 : 0, spinning ? 2.4 : 1.6, dt);
    if (this.spinRate > 0.001) {
      this.platterSpin.rotation.y = (this.platterSpin.rotation.y - this.spinRate * dt) % TAU;
      const on = deck === null ? null : this.items[deck];
      if (on && on.discMode === "deck") on.spinner.rotation.z = (on.spinner.rotation.z - this.spinRate * dt) % TAU;
    }

    // the arm: in the hand, or swinging to where it's going and then following the song
    const armTo = this.armTarget(now);
    if (!this.armHeld) {
      this.armAngle = reduced ? armTo : damp(this.armAngle, armTo, 4, dt);
      if (Math.abs(this.armAngle - armTo) < 0.001) this.armAngle = armTo;
    }
    this.armPivot.rotation.y = this.armAngle;
    // up while it's held or on its way somewhere; down on the record while a song plays
    const swinging = this.armHeld !== null || Math.abs(this.armAngle - armTo) > 0.02;
    const onRecord = deck !== null && songAt(this.armAngle, this.discRadius()) !== null;
    const tipTo = swinging ? -0.07 : onRecord ? 0.045 : 0;
    this.armLift.rotation.x = reduced ? tipTo : damp(this.armLift.rotation.x, tipTo, 10, dt);

    // the ring round the turntable glows where a record could go, brighter with one over it
    const out = pulled === null ? null : this.items[pulled];
    const ready = !!out && out.place === "out" && out.playable;
    const glowTo = this.overDeck ? 1 : ready ? (reduced ? 0.6 : 0.45 + Math.sin(this.elapsed * 4) * 0.25) : 0;
    this.glowMat.opacity = damp(this.glowMat.opacity, glowTo, 8, dt);
    this.glow.scale.setScalar(this.overDeck ? 1.12 : 1);
    this.glow.visible = this.glowMat.opacity > 0.01;

    // the shade sits just behind the record that's out and covers the whole view
    const veiled = !!out && out.place === "out" && !this.carried;
    this.veilMat.opacity = damp(this.veilMat.opacity, veiled ? 0.5 : 0, 6, dt);
    this.veil.visible = this.veilMat.opacity > 0.01;
    if (this.veil.visible) {
      if (veiled && out) this.veilDist = camera.position.distanceTo(out.mesh.position) + 0.25;
      // big enough for the whole canvas, however far down it hangs from the stage's middle
      const h = 2 * this.veilDist * TAN_HALF * 2.2;
      this.veil.position.set(0, 0, -this.veilDist);
      this.veil.scale.set((h * this.canvasW) / this.canvasH, h, 1);
    }

    // the record with the keyboard's focus has its name over it
    if (this.hovered !== null && !this.tipAtPointer && pulled === null) {
      const item = this.items[this.hovered];
      item.mesh.localToWorld(this.v.set(0, item.dims.h / 2, 0));
      if (this.toScreen(this.v, this.sa)) this.el.tip.style.transform = `translate(${Math.round(this.sa.x)}px, ${Math.round(this.sa.y - 12)}px) translate(-50%, -100%)`;
    }
    // what the turntable says sits over it
    const shownTag = this.toScreen(this.turntable.localToWorld(this.v.set(PLATTER.x, 0.34, 0)), this.sb);
    const tx = Math.round(this.sb.x);
    // kept clear of the header: on a short window the camera's close enough that it'd go up under it
    const ty = Math.round(Math.max(this.sb.y, this.rect.top + 40));
    if (tx !== this.tagAt.x || ty !== this.tagAt.y || shownTag !== this.tagAt.shown) {
      this.tagAt = { x: tx, y: ty, shown: shownTag };
      this.el.tag.style.transform = `translate(${tx}px, ${ty}px) translate(-50%, -100%)`;
      this.el.tag.style.visibility = shownTag ? "" : "hidden";
    }

    // a rounded fingerprint of everything that moves; if it's the same as last frame, skip drawing
    this.scene.updateMatrixWorld();
    let key = 0;
    const add = (n: number) => {
      key = (key * 31 + Math.round(n * 1000)) % 1_000_000_007;
    };
    const track = (o: THREE.Object3D) => {
      const e = o.matrixWorld.elements;
      for (const i of TRACKED) add(e[i]);
      add(o.visible ? 1 : 0);
    };
    track(camera);
    for (const item of this.items) {
      track(item.mesh);
      track(item.disc);
      track(item.spinner);
      add(item.cells.value);
    }
    track(this.platterSpin);
    track(this.armLift);
    add(this.stageH);
    add(this.glowMat.opacity);
    add(this.glow.scale.x);
    add(this.veilMat.opacity);
    if (this.dirty || key !== this.lastFrameKey) {
      this.renderer.render(this.scene, camera);
      this.lastFrameKey = key;
      this.dirty = false;
    }
  };

  // Where a sleeve goes: out in front of you, standing by the turntable, or home in its crate (and
  // in the crate, lifted and tipped as you flip through).
  private placeItem(item: Item, pulled: number | null, deck: number | null, hovered: Item | null, dt: number, reduced: boolean) {
    const m = item.mesh;
    const want: Place = deck === item.index ? "stand" : pulled === item.index ? "out" : "home";
    if (want !== item.place) {
      // it sets off from wherever it is now
      if (m.parent !== this.scene) this.scene.attach(m);
      // out of its crate it turns right round on the way; stepping along, it turns a little
      const turn = want !== "out" || item.place === "stand" ? 0 : this.stepDir === 0 ? TAU : -this.stepDir * 0.9;
      item.flight = {
        t: reduced ? 1 : 0,
        dur: want === "stand" ? 0.8 : want === "out" ? 0.75 : 0.55,
        from: { p: m.position.clone(), q: m.quaternion.clone() },
        arc: want === "stand" ? 0.12 : want === "out" ? 0.08 : 0,
        turn,
      };
      item.place = want;
    }
    const f = item.flight;
    if (f && f.t < 1) f.t = Math.min(1, f.t + dt / f.dur);
    const e = f ? easeOut(f.t) : 1;
    if (item.place === "out") {
      this.pulledPose(item, this.pose);
      if (f && f.t < 1) {
        m.position.lerpVectors(f.from.p, this.pose.p, e);
        m.position.y += Math.sin(e * Math.PI) * f.arc;
        m.quaternion.slerpQuaternions(f.from.q, this.pose.q, e);
      } else {
        m.position.copy(this.pose.p);
        m.quaternion.copy(this.pose.q);
      }
      // carried by its sleeve, it follows the pointer
      if (this.carryBlend > 0.001 && this.carryIndex === item.index) m.position.lerp(this.carryPos, this.carryBlend);
      const sway = reduced ? 0 : Math.sin(this.elapsed * 0.9) * 0.14 * e;
      this.q.setFromAxisAngle(UP, (f ? (1 - e) * f.turn : 0) + sway + this.userSpin);
      m.quaternion.multiply(this.q);
      return;
    }
    if (item.place === "stand") {
      this.standPose(item, this.pose);
      if (f && f.t < 1) {
        m.position.lerpVectors(f.from.p, this.pose.p, e);
        m.position.y += Math.sin(e * Math.PI) * f.arc;
        m.quaternion.slerpQuaternions(f.from.q, this.pose.q, e);
      } else {
        m.position.copy(this.pose.p);
        m.quaternion.copy(this.pose.q);
      }
      return;
    }
    const home = item.home;
    if (!home) return;
    if (f && m.parent === this.scene) {
      // flying home
      home.parent.updateMatrixWorld();
      home.parent.localToWorld(this.v.copy(home.p));
      home.parent.getWorldQuaternion(this.q).multiply(home.q);
      m.position.lerpVectors(f.from.p, this.v, e);
      m.quaternion.slerpQuaternions(f.from.q, this.q, e);
      if (f.t < 1) return;
      home.parent.attach(m);
      item.pop = 0;
    }
    item.flight = null;
    // in its crate: lifted if it's under the pointer, and the ones in front of it tip forward
    let tiltTo = -0.1;
    if (hovered && hovered.crate === item.crate && hovered.place === "home") tiltTo = item.slot > hovered.slot ? 0.62 : item === hovered ? 0.05 : -0.14;
    item.pop = reduced ? (item === hovered ? 1 : 0) : damp(item.pop, item === hovered ? 1 : 0, 12, dt);
    item.tilt = reduced ? tiltTo : damp(item.tilt, tiltTo, 10, dt);
    m.position.copy(home.p);
    m.position.y += item.pop * 0.07;
    m.quaternion.copy(home.q);
    m.rotateX(item.tilt);
    // tipping on its bottom edge, not round its middle
    m.position.z += Math.sin(item.tilt) * item.dims.h * 0.5;
    m.position.y -= (1 - Math.cos(item.tilt)) * item.dims.h * 0.5;
  }

  // Where a disc goes: on the platter, in your hand, or in its sleeve (out of the side of it while
  // the record is out).
  private placeDisc(item: Item, deck: number | null, dt: number, reduced: boolean) {
    const d = item.disc;
    const mode: DiscMode = this.carried?.index === item.index && this.carried.disc ? "carry" : deck === item.index ? "deck" : "sleeve";
    const parent = mode === "carry" ? this.scene : mode === "deck" ? this.platter : item.mesh;
    if (d.parent !== parent) {
      // it sets off from where it is now, without a jump
      parent.attach(d);
      const fromHand = item.discMode === "carry";
      item.discFlight = { t: reduced ? 1 : 0, dur: fromHand ? 0.35 : 0.8, from: { p: d.position.clone(), q: d.quaternion.clone() }, arc: fromHand ? 0.04 : 0.2 };
    }
    item.discMode = mode;
    if (mode === "deck") {
      const f = item.discFlight;
      if (f && f.t < 1) {
        f.t = Math.min(1, f.t + dt / f.dur);
        const k = easeOut(f.t);
        d.position.lerpVectors(f.from.p, ON_PLATTER_P, k);
        d.position.y += Math.sin(k * Math.PI) * f.arc;
        d.quaternion.slerpQuaternions(f.from.q, ON_PLATTER_Q, k);
      } else {
        d.position.copy(ON_PLATTER_P);
        d.quaternion.copy(ON_PLATTER_Q);
      }
    } else if (mode === "carry") {
      this.v.copy(this.carryPos);
      // over the turntable it's drawn towards the platter
      if (this.overDeck) this.v.lerp(this.platter.localToWorld(this.w.set(0, 0.1, 0)), 0.5);
      d.position.lerp(this.v, 1 - Math.exp(-20 * dt));
      item.spinner.rotation.z = (item.spinner.rotation.z - dt * 2) % TAU;
    } else {
      // out of the side of its sleeve once the record is nearly out, settling back after being carried
      const f = item.flight;
      const out = item.place === "out" ? (f ? Math.max(0, (f.t - 0.55) / 0.45) : 1) : 0;
      const x = easeOut(out) * item.dims.w * 0.46;
      d.position.x = reduced ? x : damp(d.position.x, x, 14, dt);
      d.position.y = reduced ? 0 : damp(d.position.y, 0, 10, dt);
      d.position.z = reduced ? 0 : damp(d.position.z, 0, 10, dt);
      if (reduced) d.quaternion.identity();
      else d.quaternion.slerp(IDENTITY, 1 - Math.exp(-10 * dt));
      if (d.position.lengthSq() < 1e-8 && item.place !== "out") {
        d.position.set(0, 0, 0);
        d.quaternion.identity();
      }
      if (item.place === "out") item.spinner.rotation.z = (item.spinner.rotation.z - dt * 0.7) % TAU;
    }
    // tucked away in its sleeve, there's nothing to draw
    d.visible = item.loaded && (mode !== "sleeve" || item.place === "out" || d.position.lengthSq() > 1e-8 || d.quaternion.angleTo(IDENTITY) > 0.001);
  }
}
