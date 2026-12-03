// The World globe as pixel art: the Earth seen from straight ahead, drawn CELLS×CELLS pixels on a
// small canvas that the page scales up with `image-rendering: pixelated`. It is lit from the upper
// left in three flat bands (lit, mid, night), with a graticule of lighter lines every 30°, a ring
// of lit air and a dark rim, as on the Figma.
//
// Turning it is one number, `turn`, in radians: a point at longitude `lon` faces the viewer when
// turn = -lon. `place` puts a point on the surface on screen with the same number, so the
// landmarks stay on the land they stand on.

export const CELLS = 46;
/** the sphere's radius in cells; the air and the rim take it out to 22 */
const RADIUS = 20;
const AIR = 21.2 / RADIUS;
const RIM = 22.4 / RADIUS;

/** the sphere's radius as a share of the canvas's width */
export const SPHERE_SHARE = RADIUS / CELLS;

const DEG = Math.PI / 180;
const TAU = Math.PI * 2;
const GRID_STEP = 30 * DEG;

type Rgb = readonly [number, number, number];

function rgb(hex: string): Rgb {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// [night, mid, lit]
const OCEAN = ["#17245a", "#2552b2", "#2f6ad6"].map(rgb);
const OCEAN_GRID = ["#2b4797", "#4579e0", "#5d93f6"].map(rgb);
const LAND = ["#1f5a43", "#2e8c5e", "#44b97c"].map(rgb);
const LAND_GRID = ["#357f5b", "#55c588", "#79e4aa"].map(rgb);
const AIR_COLOURS = ["#203c86", "#2d55b4"].map(rgb);
const RIM_COLOUR = rgb("#192962");

// The light comes from the upper left, a little in front.
const LIGHT = (() => {
  const v = [-0.72, 0.5, 0.48];
  const l = Math.hypot(...v);
  return v.map((n) => n / l);
})();

// ---------- the map ----------
// The land, 5° to a cell: for each band of latitude from the north pole down, the longitudes
// (west negative) where there is land. A cell is land if its middle falls inside a range.
const MAP_W = 72;
const MAP_H = 36;
const COASTS: ReadonlyArray<ReadonlyArray<readonly [number, number]>> = [
  [], //                                                                              85..90
  [[-75, -25]], //                                                                    80..85
  [[-120, -75], [-72, -18], [10, 30], [50, 65], [95, 110], [135, 150]], //            75..80
  [[-160, -150], [-125, -75], [-58, -20], [55, 60], [68, 180]], //                    70..75
  [[-168, -85], [-82, -62], [-55, -22], [12, 180]], //                                65..70
  [[-165, -95], [-78, -62], [-50, -40], [-24, -14], [5, 17], [25, 180]], //           60..65
  [[-165, -150], [-135, -95], [-78, -60], [-7, -2], [6, 18], [22, 140], [155, 163]], // 55..60
  [[-130, -82], [-79, -56], [-10, -6], [-5, 2], [4, 140], [142, 144], [156, 160]], // 50..55
  [[-125, -53], [-5, 47], [53, 140], [141, 146]], //                                  45..50
  [[-125, -70], [-9, 3], [10, 15], [19, 30], [40, 45], [55, 132], [139, 143]], //    40..45
  [[-123, -75], [-9, 0], [11, 14], [20, 125], [126, 129], [131, 141]], //             35..40
  [[-120, -79], [-10, 15], [20, 120], [130, 135]], //                                 30..35
  [[-115, -95], [-84, -80], [-15, 50], [55, 120]], //                                 25..30
  [[-106, -97], [-85, -75], [-15, 35], [40, 60], [65, 120]], //                       20..25
  [[-105, -85], [-73, -67], [-18, 40], [45, 55], [75, 85], [95, 110], [120, 124]], // 15..20
  [[-95, -84], [-15, 45], [75, 80], [95, 110], [120, 126]], //                        10..15
  [[-85, -55], [-15, 50], [76, 82], [98, 103], [121, 126]], //                         5..10
  [[-80, -50], [10, 45], [95, 105], [110, 129]], //                                    0..5
  [[-81, -40], [10, 40], [100, 106], [110, 118], [120, 124], [131, 146]], //          -5..0
  [[-80, -35], [12, 40], [105, 115], [137, 150]], //                                 -10..-5
  [[-78, -37], [12, 41], [47, 50], [125, 136], [141, 145]], //                       -15..-10
  [[-71, -39], [12, 38], [44, 50], [122, 146]], //                                   -20..-15
  [[-70, -41], [14, 35], [44, 48], [114, 151]], //                                   -25..-20
  [[-71, -48], [15, 33], [114, 154]], //                                             -30..-25
  [[-70, -52], [17, 31], [115, 125], [135, 153]], //                                 -35..-30
  [[-74, -56], [140, 150], [173, 179]], //                                           -40..-35
  [[-74, -63], [145, 149], [168, 175]], //                                           -45..-40
  [[-76, -66], [166, 170]], //                                                       -50..-45
  [[-75, -65], [-61, -57]], //                                                       -55..-50
  [], //                                                                             -60..-55
  [[-63, -55]], //                                                                   -65..-60
  [[-68, -60], [40, 165]], //                                                        -70..-65
  [[-100, -60], [-15, 170]], //                                                      -75..-70
  [[-180, 180]], //                                                                  -80..-75
  [[-180, 180]], //                                                                  -85..-80
  [[-180, 180]], //                                                                  -90..-85
];

const MAP = (() => {
  const map = new Uint8Array(MAP_W * MAP_H);
  COASTS.forEach((ranges, row) => {
    for (let col = 0; col < MAP_W; col++) {
      const lon = -177.5 + col * 5;
      if (ranges.some(([from, to]) => lon >= from && lon <= to)) map[row * MAP_W + col] = 1;
    }
  });
  return map;
})();

// ---------- the cells ----------
// Everything about a cell that doesn't change as the globe turns, worked out once.
const NONE = 0;
const SPHERE = 1;
const RING = 2;
const OUTLINE = 3;

type Cells = {
  kind: Uint8Array;
  /** longitude facing the viewer is 0; this is the cell's longitude before turning */
  lon: Float32Array;
  /** the row of the map the cell's latitude reads from */
  mapRow: Uint8Array;
  /** how far the cell faces the viewer (1 in the middle, 0 at the edge) */
  depth: Float32Array;
  /** 0 night, 1 mid, 2 lit */
  shade: Uint8Array;
  /** on a line of latitude */
  parallel: Uint8Array;
};

let cells: Cells | null = null;

function prepare(): Cells {
  const n = CELLS * CELLS;
  const c: Cells = {
    kind: new Uint8Array(n),
    lon: new Float32Array(n),
    mapRow: new Uint8Array(n),
    depth: new Float32Array(n),
    shade: new Uint8Array(n),
    parallel: new Uint8Array(n),
  };
  const band = new Int8Array(n);
  const centre = CELLS / 2;
  for (let row = 0; row < CELLS; row++) {
    for (let col = 0; col < CELLS; col++) {
      const i = row * CELLS + col;
      const x = (col + 0.5 - centre) / RADIUS;
      const y = (centre - row - 0.5) / RADIUS;
      const r = Math.hypot(x, y);
      if (r <= 1) {
        const z = Math.sqrt(1 - r * r);
        const lat = Math.asin(y);
        c.kind[i] = SPHERE;
        c.lon[i] = Math.atan2(x, z);
        c.depth[i] = z;
        c.mapRow[i] = Math.min(MAP_H - 1, Math.floor(((90 - lat / DEG) / 180) * MAP_H));
        const light = x * LIGHT[0] + y * LIGHT[1] + z * LIGHT[2];
        c.shade[i] = light > 0.58 ? 2 : light > 0.1 ? 1 : 0;
        band[i] = Math.floor(lat / GRID_STEP);
      } else if (r <= AIR) {
        c.kind[i] = RING;
        c.shade[i] = (x * LIGHT[0] + y * LIGHT[1]) / r > 0.2 ? 1 : 0;
      } else if (r <= RIM) {
        c.kind[i] = OUTLINE;
      }
    }
  }
  // a line of latitude runs along the cells whose band differs from the cell above
  for (let i = CELLS; i < n; i++) {
    if (c.kind[i] === SPHERE && c.kind[i - CELLS] === SPHERE && band[i] !== band[i - CELLS]) c.parallel[i] = 1;
  }
  return c;
}

/** Draws the globe turned by `turn` radians into a CELLS×CELLS canvas. */
export function createGlobe(canvas: HTMLCanvasElement) {
  canvas.width = CELLS;
  canvas.height = CELLS;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  const c = (cells ??= prepare());
  const image = ctx.createImageData(CELLS, CELLS);
  const px = image.data;

  return function draw(turn: number) {
    for (let i = 0; i < c.kind.length; i++) {
      const kind = c.kind[i];
      const o = i * 4;
      if (kind === NONE) {
        px[o + 3] = 0;
        continue;
      }
      let colour: Rgb;
      if (kind === OUTLINE) colour = RIM_COLOUR;
      else if (kind === RING) colour = AIR_COLOURS[c.shade[i]];
      else {
        let lon = c.lon[i] - turn;
        lon -= TAU * Math.floor((lon + Math.PI) / TAU);
        const col = Math.min(MAP_W - 1, Math.floor(((lon + Math.PI) / TAU) * MAP_W));
        const land = MAP[c.mapRow[i] * MAP_W + col] === 1;
        // a meridian runs between cells whose 30° band differs; left off near the edge,
        // where they would bunch into a solid stripe
        const meridian =
          c.depth[i] > 0.2 &&
          c.kind[i - 1] === SPHERE &&
          Math.floor((c.lon[i] - turn) / GRID_STEP) !== Math.floor((c.lon[i - 1] - turn) / GRID_STEP);
        const grid = meridian || c.parallel[i] === 1;
        colour = (land ? (grid ? LAND_GRID : LAND) : grid ? OCEAN_GRID : OCEAN)[c.shade[i]];
      }
      px[o] = colour[0];
      px[o + 1] = colour[1];
      px[o + 2] = colour[2];
      px[o + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
  };
}

/**
 * Where a point on the surface is with the globe turned by `turn`, in sphere radii from the
 * middle: x to the right, y up, z towards the viewer (below 0 it's round the back).
 */
export function place(lonDeg: number, latDeg: number, turn: number) {
  const lat = latDeg * DEG;
  const lon = lonDeg * DEG + turn;
  return { x: Math.cos(lat) * Math.sin(lon), y: Math.sin(lat), z: Math.cos(lat) * Math.cos(lon) };
}

/** The turn that puts a longitude in front, the nearest one to `near` (it has no end). */
export function facing(lonDeg: number, near = 0) {
  const turn = -lonDeg * DEG;
  return turn + TAU * Math.round((near - turn) / TAU);
}
