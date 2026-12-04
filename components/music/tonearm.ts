// The turntable's tonearm, in the record player's own pixels.
//
// record-player.png is pixel art, 64×48 cells of 8px, with no arm of its own: the arm is drawn on
// that same grid at whatever angle it's at, so it stays as crisp as the rest of the picture. The
// Music scene (scene.ts) redraws it as it swings, above the disc on the platter, and the page draws
// it at rest (TonearmAtRest.tsx), so it's there before the 3D is, and if the 3D can't run.
//
// It's longer than the Figma's arm (23 cells from the pivot rather than 16), so that the needle
// reaches across the record, and it hangs at the same angle.

export const GRID = { cols: 64, rows: 48 } as const;

type RGBA = readonly [number, number, number, number];
export type Cell = { x: number; y: number; rgba: RGBA };

// All in cells from the picture's top-left corner.
/** the middle of the yellow pivot */
export const PIVOT = { x: 52.5, y: 13.5 } as const;
// from the pivot to where the arm meets the headshell
const LENGTH = 23.2;
// The record on the platter (scene.ts's PLATTER, in cells), and the needle: under the middle of the
// headshell, 2.5 cells below where the arm meets it.
const RECORD = { x: 24.5, y: 25.5, r: 14.625 };
const NEEDLE_BELOW = 2.5;
// The song runs from the outermost groove in to the innermost (the grooves are 0.41–0.97 of the
// disc's radius).
const OUTER = RECORD.r * 0.95;
const INNER = RECORD.r * 0.47;

/** At rest: hanging down beside the yellow knob. Angles are clockwise from pointing right. */
export const REST = Math.atan2(22.5, 5.5);

// The needle goes round a circle: the arm's length round a point NEEDLE_BELOW under the pivot. The
// law of cosines gives the angle that puts it a given distance from the middle of the record.
const HUB = { x: PIVOT.x, y: PIVOT.y + NEEDLE_BELOW };
const SPAN = Math.hypot(RECORD.x - HUB.x, RECORD.y - HUB.y);
const TOWARDS = Math.atan2(RECORD.y - HUB.y, RECORD.x - HUB.x);
const clamp01 = (t: number) => Math.min(1, Math.max(0, t));

function angleForRadius(r: number) {
  const cos = (SPAN * SPAN + LENGTH * LENGTH - r * r) / (2 * SPAN * LENGTH);
  return TOWARDS - Math.acos(Math.min(1, Math.max(-1, cos)));
}

/** The angle that puts the needle `at` of the way through the song (0 the start, 1 the end). */
export function angleAt(at: number) {
  return angleForRadius(OUTER - (OUTER - INNER) * clamp01(at));
}

/** As far over as the arm goes: just past the last groove. */
export const FURTHEST = angleForRadius(INNER - 0.3);

/** How far through the song the needle is with the arm at `angle`, or null if it's off the record. */
export function songAt(angle: number): number | null {
  const r = Math.hypot(HUB.x + LENGTH * Math.cos(angle) - RECORD.x, HUB.y + LENGTH * Math.sin(angle) - RECORD.y);
  return r > RECORD.r ? null : clamp01((OUTER - r) / (OUTER - INNER));
}

// the record player's colours
const COLOURS = {
  W: [214, 214, 214, 255],
  Y: [255, 217, 59, 255],
  y: [255, 241, 160, 255],
  a: [222, 164, 24, 255],
  d: [72, 72, 78, 255],
  o: [168, 168, 168, 255],
} as const satisfies Record<string, RGBA>;
const SHADOW: RGBA = [0, 0, 0, 82];
// The Figma's headshell: yellow, lit along the top, with its dark side to the right and below. It
// hangs from the end of the arm by the middle of its top edge, and doesn't turn with it.
const HEADSHELL = ["yyyyo", "YYYYd", "YYYYd", "YYYYd", "aaaad", "ddddd", "ddddd"] as const;
const SHELL_W = 5;
const SHELL_H = HEADSHELL.length;

function shape(angle: number) {
  const ux = Math.cos(angle);
  const uy = Math.sin(angle);
  const ex = PIVOT.x + LENGTH * ux;
  const ey = PIVOT.y + LENGTH * uy;
  return { ux, uy, ex, ey, left: Math.round(ex - 2), top: Math.round(ey) };
}

// a line of single cells, each touching the last along a side or a corner (Bresenham's)
function line(x0: number, y0: number, x1: number, y1: number) {
  const out: [number, number][] = [];
  const dx = Math.abs(x1 - x0);
  const dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (let x = x0, y = y0; ; ) {
    out.push([x, y]);
    if (x === x1 && y === y1) return out;
    const e2 = 2 * err;
    if (e2 >= dy) {
      err += dy;
      x += sx;
    }
    if (e2 <= dx) {
      err += dx;
      y += sy;
    }
  }
}

/** The arm's cells at `angle`, in drawing order. Lifted (the needle's up), it casts a shadow. */
export function armCells(angle: number, lifted = false): Cell[] {
  const { ux, uy, ex, ey, left, top } = shape(angle);
  const cells: Cell[] = [];
  // the arm, from the edge of the pivot (it crosses the pivot's rim) to the headshell
  for (const [x, y] of line(Math.floor(PIVOT.x + 1.6 * ux), Math.floor(PIVOT.y + 1.6 * uy), Math.floor(ex), Math.floor(ey))) {
    cells.push({ x, y, rgba: COLOURS.W });
  }
  HEADSHELL.forEach((row, dy) => {
    for (let dx = 0; dx < row.length; dx++) cells.push({ x: left + dx, y: top + dy, rgba: COLOURS[row[dx] as keyof typeof COLOURS] });
  });
  if (!lifted) return cells;
  const seen = new Set<number>();
  const shadow: Cell[] = [];
  for (const { x, y } of cells) {
    const key = (y + 2) * 1000 + x + 2;
    if (seen.has(key)) continue;
    seen.add(key);
    shadow.push({ x: x + 2, y: y + 2, rgba: SHADOW });
  }
  return [...shadow, ...cells];
}

/** On the arm at `angle`, give or take `pad` (everything in cells). Not on the pivot: there's
 *  nothing to turn it by there. */
export function armHit(angle: number, x: number, y: number, pad: number) {
  const { ux, uy, left, top } = shape(angle);
  if (x > left - pad && x < left + SHELL_W + pad && y > top - pad && y < top + SHELL_H + pad) return true;
  const along = (x - PIVOT.x) * ux + (y - PIVOT.y) * uy;
  const across = Math.abs((y - PIVOT.y) * ux - (x - PIVOT.x) * uy);
  return along > 3 && along < LENGTH && across < 0.5 + pad;
}
