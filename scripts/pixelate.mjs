// Pixelates any image in the INK style (the look of the Figma's record covers):
//   npm run pixelate -- path/to/image.jpg                    writes path/to/image.pixel.png
//   npm run pixelate -- in.jpg out.png --cells 96 --dither 0.4 --no-grid
// Options: --cells (cells across, default 160), --cell (px per cell, default 7), --dither (0–1),
// --saturation, --contrast, --no-grid.
import { writeFileSync } from 'node:fs';
import { parse } from 'node:path';
import { parseArgs } from 'node:util';
import { pixelate, DEFAULTS } from './lib/pixelate.mjs';

const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
        cells: { type: 'string' },
        cell: { type: 'string' },
        dither: { type: 'string' },
        saturation: { type: 'string' },
        contrast: { type: 'string' },
        'no-grid': { type: 'boolean' },
    },
});

const [input, output] = positionals;
if (!input) {
    console.error('Usage: npm run pixelate -- <image> [out.png] [--cells 160] [--cell 7] [--dither 0.6] [--no-grid]');
    process.exit(1);
}

const number = (value, fallback) => (value === undefined ? fallback : Number(value));
const options = {
    cells: number(values.cells, DEFAULTS.cells),
    cell: number(values.cell, DEFAULTS.cell),
    dither: number(values.dither, DEFAULTS.dither),
    saturation: number(values.saturation, DEFAULTS.saturation),
    contrast: number(values.contrast, DEFAULTS.contrast),
    grid: !values['no-grid'],
};
const target = output ?? `${parse(input).dir || '.'}/${parse(input).name}.pixel.png`;
writeFileSync(target, await pixelate(input, options));
console.log(`Wrote ${target}`);
