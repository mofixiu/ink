import type { ZoneId } from "@/lib/zones";

// The zones' landmarks, drawn as pixel art in the INK palette (the record player's greys and the
// yellow button's yellows, outlined in its near-black). Each one is built from a few shapes on a
// grid and handed to the page as runs of same-coloured pixels, which it draws as an SVG, so the
// pixels stay square at any size. The sign's word is set in the page's pixel type on top.

const K = "#181410"; // outline
const W = "#ffffff";
const L = "#d6d6d6"; // greys, light to dark
const G = "#a8a8a8";
const M = "#707074";
const D = "#48484e";
const YL = "#fff1a0"; // yellows, light to deep
const Y = "#ffd93b";
const YD = "#dea418";

export type LandmarkArt = {
  /** size in art pixels */
  w: number;
  h: number;
  /** rows of pixels: x, y, length, colour */
  runs: ReadonlyArray<readonly [number, number, number, string]>;
  /** where the zone's name is printed, and in what colour */
  sign: { x: number; y: number; w: number; h: number; ink: string; size: number };
};

class Pixels {
  readonly px: (string | undefined)[];

  constructor(
    readonly w: number,
    readonly h: number,
  ) {
    this.px = new Array(w * h);
  }

  dot(x: number, y: number, colour: string) {
    if (x >= 0 && y >= 0 && x < this.w && y < this.h) this.px[y * this.w + x] = colour;
  }

  rect(x: number, y: number, w: number, h: number, colour: string) {
    for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) this.dot(i, j, colour);
  }

  /** a box with an outline; `hi` lights its top and left edge inside, `lo` shades the bottom and right */
  box(x: number, y: number, w: number, h: number, face: string, hi?: string, lo?: string) {
    this.rect(x, y, w, h, K);
    this.rect(x + 1, y + 1, w - 2, h - 2, face);
    if (lo) {
      this.rect(x + 1, y + h - 2, w - 2, 1, lo);
      this.rect(x + w - 2, y + 1, 1, h - 2, lo);
    }
    if (hi) {
      this.rect(x + 1, y + 1, w - 2, 1, hi);
      this.rect(x + 1, y + 1, 1, h - 2, hi);
    }
  }

  /** a filled ellipse centred on (cx, cy), in art-pixel coordinates (a pixel's middle is +0.5) */
  oval(cx: number, cy: number, rx: number, ry: number, colour: string) {
    for (let j = 0; j < this.h; j++) {
      for (let i = 0; i < this.w; i++) {
        const dx = (i + 0.5 - cx) / rx;
        const dy = (j + 0.5 - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.dot(i, j, colour);
      }
    }
  }

  disc(cx: number, cy: number, r: number, colour: string) {
    this.oval(cx, cy, r, r, colour);
  }

  runs() {
    const runs: [number, number, number, string][] = [];
    for (let y = 0; y < this.h; y++) {
      let x = 0;
      while (x < this.w) {
        const colour = this.px[y * this.w + x];
        let end = x + 1;
        while (end < this.w && this.px[y * this.w + end] === colour) end++;
        if (colour) runs.push([x, y, end - x, colour]);
        x = end;
      }
    }
    return runs;
  }
}

/** a window, lit or dark */
function pane(p: Pixels, x: number, y: number, lit: boolean, w = 2, h = 2) {
  p.rect(x, y, w, h, lit ? Y : K);
  if (lit) p.rect(x, y + h - 1, w, 1, YD);
}

/** a yellow double door, `w` wide including its outline (odd: one seam; even: two) */
function door(p: Pixels, x: number, y: number, w: number, h: number) {
  p.box(x, y, w, h, Y, YL, YD);
  const seam = w % 2 ? 1 : 2;
  p.rect(x + (w - seam) / 2, y + 1, seam, h - 1, YD);
}

// NEWS: a grey office tower with lit windows, a beacon on a mast and a dish on the roof, and a
// lower wing either side.
function news(): LandmarkArt {
  const p = new Pixels(41, 37);
  // the mast and its beacon
  p.box(11, 0, 4, 4, Y, YL);
  p.rect(12, 4, 1, 5, K);
  p.rect(13, 4, 1, 5, M);
  // the dish, tipped towards the sky
  p.rect(26, 6, 2, 3, K);
  p.oval(27, 4.2, 5, 2.7, K);
  p.oval(27, 4, 3.8, 1.7, L);
  p.rect(25, 4, 4, 1, G);
  p.dot(27, 1, K);
  p.dot(27, 2, K);
  // wings
  for (const x of [1, 30]) {
    p.box(x, 20, 10, 17, G, L, M);
    p.rect(x, 20, 10, 1, K);
    for (const [i, wx] of [x + 2, x + 6].entries()) {
      for (const [j, wy] of [23, 27, 31].entries()) pane(p, wx, wy, (i + j + x) % 3 !== 0);
    }
  }
  // the tower, its cornice and the sign
  p.box(10, 9, 21, 28, G, L, M);
  p.box(9, 8, 23, 3, L, W, G);
  p.box(13, 11, 15, 7, Y, YL, YD);
  const lit = [
    [1, 0, 1, 1],
    [0, 1, 1, 0],
    [1, 1, 0, 1],
  ];
  lit.forEach((row, j) => row.forEach((on, i) => pane(p, 12 + i * 5, 20 + j * 4, on === 1, 2, 2)));
  door(p, 17, 31, 7, 6);
  return { w: p.w, h: p.h, runs: p.runs(), sign: { x: 14, y: 12, w: 13, h: 5, ink: K, size: 4 } };
}

// ARCHIVE: a temple of four columns under a pediment with a gold boss, a yellow door between the
// middle columns, on two steps.
function archive(): LandmarkArt {
  const p = new Pixels(44, 35);
  const cx = 22;
  // the gold boss on the apex
  p.disc(cx, 3, 3, K);
  p.disc(cx, 3, 2, Y);
  p.dot(cx - 1, 2, YL);
  // the pediment, a stepped triangle
  for (let j = 0; j < 6; j++) {
    const half = 4 + j * 3.4;
    const from = Math.round(cx - half);
    const to = Math.round(cx + half);
    p.rect(from, 5 + j, to - from, 1, K);
    if (j > 0) p.rect(from + 2, 5 + j, to - from - 4, 1, j === 1 ? L : G);
  }
  // the frieze with the sign
  p.box(2, 11, 40, 7, L, W, G);
  p.box(8, 12, 28, 5, D, M);
  // the dark hall behind the columns
  p.rect(4, 17, 36, 13, D);
  p.rect(4, 17, 36, 1, K);
  door(p, 18, 20, 8, 10);
  for (const x of [5, 12, 27, 34]) {
    p.box(x - 1, 17, 7, 2, L, W, G);
    p.box(x, 18, 5, 11, L, W, G);
    p.rect(x + 2, 19, 1, 9, G);
    p.box(x - 1, 28, 7, 2, L, W, G);
  }
  // the steps
  p.box(2, 29, 40, 3, L, W, G);
  p.box(0, 31, 44, 4, G, L, M);
  return { w: p.w, h: p.h, runs: p.runs(), sign: { x: 9, y: 13, w: 26, h: 3, ink: Y, size: 3.5 } };
}

// EVENTS: a venue with a marquee of bulbs and two lamps, a striped awning, a poster either side
// and a yellow door.
function events(): LandmarkArt {
  const p = new Pixels(40, 38);
  // lamps on the marquee
  for (const x of [3, 33]) {
    p.box(x, 0, 4, 3, Y, YL);
    p.rect(x + 1, 3, 2, 2, K);
  }
  // the marquee and its bulbs
  p.box(1, 4, 38, 10, Y, YL, YD);
  for (let x = 3; x < 37; x += 2) {
    p.dot(x, 5, K);
    p.dot(x, 12, K);
  }
  for (let y = 7; y < 12; y += 2) {
    p.dot(2, y, K);
    p.dot(37, y, K);
  }
  // the body
  p.box(3, 18, 34, 20, G, L, M);
  // the awning: yellow and white stripes, scalloped underneath
  p.rect(2, 14, 36, 5, K);
  for (let x = 3; x < 37; x++) {
    const stripe = Math.floor((x - 3) / 3) % 2 === 0 ? W : Y;
    p.rect(x, 14, 1, 4, stripe);
    if ((x - 3) % 3 !== 2) p.dot(x, 18, stripe);
  }
  // posters
  for (const x of [6, 27]) {
    p.box(x, 22, 7, 10, W, W, L);
    p.rect(x + 2, 24, 3, 1, D);
    p.rect(x + 2, 26, 3, 1, M);
    p.rect(x + 2, 28, 2, 1, M);
  }
  door(p, 15, 25, 10, 13);
  p.dot(18, 31, K);
  p.dot(21, 31, K);
  return { w: p.w, h: p.h, runs: p.runs(), sign: { x: 4, y: 6, w: 32, h: 6, ink: K, size: 4 } };
}

/** a yellow quaver, head at the bottom left */
function note(p: Pixels, x: number, y: number) {
  p.rect(x, y + 6, 3, 2, Y);
  p.rect(x + 2, y, 1, 6, Y);
  p.rect(x + 3, y, 2, 1, Y);
  p.rect(x + 4, y + 1, 1, 2, Y);
}

// MUSIC: a box of a building with a record in the middle, a speaker either side, a sign on top
// and notes floating off it.
function music(): LandmarkArt {
  const p = new Pixels(44, 36);
  note(p, 1, 4);
  note(p, 38, 2);
  p.box(12, 0, 20, 7, Y, YL, YD);
  p.box(6, 9, 32, 27, G, L, M);
  p.box(5, 7, 34, 3, L, W, G);
  // speakers
  for (const x of [8, 28]) {
    p.box(x, 12, 8, 17, D, M, K);
    for (const y of [16.5, 24.5]) {
      p.disc(x + 4, y, 3, K);
      p.disc(x + 4, y, 2, M);
      p.disc(x + 4, y, 1, K);
    }
  }
  // the record
  p.disc(22, 19, 5.6, K);
  p.disc(22, 19, 4.5, D);
  p.disc(22, 19, 3.5, K);
  p.disc(22, 19, 2.3, Y);
  p.rect(21, 18, 2, 2, K);
  door(p, 18, 28, 8, 8);
  return { w: p.w, h: p.h, runs: p.runs(), sign: { x: 13, y: 1, w: 18, h: 5, ink: K, size: 4 } };
}

export const LANDMARKS: Record<ZoneId, LandmarkArt> = {
  news: news(),
  archive: archive(),
  events: events(),
  music: music(),
};
