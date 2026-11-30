// Turns any image into INK pixel art, the way the covers on the Figma's Music page were made:
// the picture shrunk to a grid of cells (160 across), each cell snapped to the 16-colour PICO-8
// palette with error-diffusion dithering, then drawn back up 7px a cell with the faint grid the
// Figma covers have (the top row of each cell 18% darker, the left column 8% darker).
import sharp from 'sharp';

// The PICO-8 palette. Every colour on the Figma covers is one of these.
export const PICO8 = [
    '#000000', '#1d2b53', '#7e2553', '#008751', '#ab5236', '#5f574f', '#c2c3c7', '#fff1e8',
    '#ff004d', '#ffa300', '#ffec27', '#00e436', '#29adff', '#83769c', '#ff77a8', '#ffccaa',
];

export const DEFAULTS = {
    cells: 160, // cells across the longer side
    cell: 7, // output pixels per cell
    dither: 0.6, // how much of each cell's colour error is pushed onto its neighbours (0 = none, 1 = full Floyd–Steinberg)
    saturation: 1.3, // the Figma covers are punchier than the artwork they came from
    contrast: 1.15, // stretched around mid-grey, so paper goes clean cream and shadows go navy
    grid: true, // shade the cell edges like the Figma covers
    palette: PICO8,
};

const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

// "Redmean" distance: a cheap weighting of RGB that tracks how different two colours look.
function nearest(palette, r, g, b) {
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i < palette.length; i++) {
        const [pr, pg, pb] = palette[i];
        const rm = (r + pr) / 2;
        const dr = r - pr, dg = g - pg, db = b - pb;
        const d = (2 + rm / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rm) / 256) * db * db;
        if (d < bestD) { bestD = d; best = i; }
    }
    return best;
}

/**
 * Pixelates an image (a path or a Buffer) and returns a PNG Buffer.
 * @param {string | Buffer} input
 * @param {Partial<typeof DEFAULTS>} options
 */
export async function pixelate(input, options = {}) {
    const { cells, cell, dither, grid, saturation, contrast, palette: hexes } = { ...DEFAULTS, ...options };
    const palette = hexes.map(hexToRgb);
    const meta = await sharp(input).metadata();
    const landscape = (meta.width ?? 1) >= (meta.height ?? 1);
    const cw = landscape ? cells : Math.max(1, Math.round((cells * (meta.width ?? 1)) / (meta.height ?? 1)));
    const ch = landscape ? Math.max(1, Math.round((cells * (meta.height ?? 1)) / (meta.width ?? 1))) : cells;

    // Shrink by averaging, so each cell is the mean of the pixels it covers.
    const { data } = await sharp(input)
        .removeAlpha()
        .resize(cw, ch, { fit: 'fill', kernel: 'mitchell' })
        .modulate({ saturation })
        .linear(contrast, 128 * (1 - contrast))
        .raw()
        .toBuffer({ resolveWithObject: true });

    // Floyd–Steinberg, scanning in a serpentine so the error doesn't streak one way.
    const work = Float32Array.from(data);
    const index = new Uint8Array(cw * ch);
    const push = (x, y, er, eg, eb, k) => {
        if (x < 0 || x >= cw || y >= ch) return;
        const j = (y * cw + x) * 3;
        work[j] += er * k;
        work[j + 1] += eg * k;
        work[j + 2] += eb * k;
    };
    for (let y = 0; y < ch; y++) {
        const ltr = y % 2 === 0;
        for (let step = 0; step < cw; step++) {
            const x = ltr ? step : cw - 1 - step;
            const j = (y * cw + x) * 3;
            const r = Math.min(255, Math.max(0, work[j]));
            const g = Math.min(255, Math.max(0, work[j + 1]));
            const b = Math.min(255, Math.max(0, work[j + 2]));
            const p = nearest(palette, r, g, b);
            index[y * cw + x] = p;
            if (!dither) continue;
            const [pr, pg, pb] = palette[p];
            const er = (r - pr) * dither, eg = (g - pg) * dither, eb = (b - pb) * dither;
            const dir = ltr ? 1 : -1;
            push(x + dir, y, er, eg, eb, 7 / 16);
            push(x - dir, y + 1, er, eg, eb, 3 / 16);
            push(x, y + 1, er, eg, eb, 5 / 16);
            push(x + dir, y + 1, er, eg, eb, 1 / 16);
        }
    }

    // Back up to full size, one cell at a time, with the edges shaded.
    const W = cw * cell, H = ch * cell;
    const out = Buffer.alloc(W * H * 3);
    for (let cy = 0; cy < ch; cy++) {
        for (let cx = 0; cx < cw; cx++) {
            const [r, g, b] = palette[index[cy * cw + cx]];
            for (let py = 0; py < cell; py++) {
                for (let px = 0; px < cell; px++) {
                    let k = 1;
                    if (grid && py === 0) k *= 0.815;
                    if (grid && px === 0) k *= 0.916;
                    const o = ((cy * cell + py) * W + (cx * cell + px)) * 3;
                    out[o] = Math.round(r * k);
                    out[o + 1] = Math.round(g * k);
                    out[o + 2] = Math.round(b * k);
                }
            }
        }
    }
    return sharp(out, { raw: { width: W, height: H, channels: 3 } }).png({ compressionLevel: 9, palette: true, colours: 256 }).toBuffer();
}
