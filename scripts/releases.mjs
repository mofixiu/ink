// Builds the Music page's records from data/release-list.json:
//   npm run releases            look everything up again and make any covers that are missing
//   npm run releases -- --covers   also remake the pixel covers that were made before
//
// For each release it asks Apple's iTunes API (free, no key) for the tracklist and 30-second
// previews, and writes data/releases.json for the site. Previews play from Apple's servers, so the
// site never stores audio; Apple asks that each one links back to the song, so the link is kept.
//
// The cover is public/covers/<slug>.png. A hand-made one in art/covers/<slug>.png wins (the four
// from the Figma live there); anything else is the official artwork run through the pixelator
// (scripts/lib/pixelate.mjs), so a new release only needs a line in release-list.json.
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { pixelate, PICO8 } from './lib/pixelate.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const LIST = join(ROOT, 'data/release-list.json');
const OUT = join(ROOT, 'data/releases.json');
const HANDMADE = join(ROOT, 'art/covers');
const COVERS = join(ROOT, 'public/covers');
const CACHE = join(ROOT, '.cache/artwork');
const STORES = ['ng', 'us', 'gb'];
const remakeCovers = process.argv.includes('--covers');

async function json(url) {
    for (let attempt = 0; attempt < 3; attempt++) {
        const response = await fetch(url, { headers: { 'user-agent': 'ink-site-build' } });
        if (response.ok) return response.json();
        await new Promise((resolve) => setTimeout(resolve, 1500 * (attempt + 1)));
    }
    throw new Error(`Could not fetch ${url}`);
}

// "Act: 1 [Œ] - EP" → { title: "Act: 1 [Œ]", kind: "EP" }
function splitKind(name, trackCount) {
    const match = name.match(/^(.*?)\s+-\s+(Single|EP)$/);
    if (match) return { title: match[1], kind: match[2] };
    return { title: name, kind: trackCount > 1 ? 'Album' : 'Single' };
}

// Apple's links carry a tracking parameter; the plain link is the one to keep.
function tidy(link) {
    const url = new URL(link);
    url.searchParams.delete('uo');
    return url.toString();
}

// "LEM., PRO., Mutay & Jessé" stays as Apple writes it; "(feat. …)" in a title moves to the artists.
function cleanTitle(title) {
    return title.replace(/[​-‍⁠﻿]/g, '').trim();
}

async function lookUp(release) {
    for (const store of STORES) {
        const params = new URLSearchParams({ id: String(release.apple), entity: 'song', country: store, limit: '200' });
        const results = (await json(`https://itunes.apple.com/lookup?${params}`))?.results ?? [];
        const album = results.find((r) => r.wrapperType === 'collection');
        if (!album) continue;
        const tracks = results
            .filter((r) => r.wrapperType === 'track')
            .sort((a, b) => (a.discNumber - b.discNumber) || (a.trackNumber - b.trackNumber));
        return { store, album, tracks };
    }
    throw new Error(`Apple has no album ${release.apple} (${release.slug}) in ${STORES.join(', ')}`);
}

async function artwork(release, album) {
    mkdirSync(CACHE, { recursive: true });
    const file = join(CACHE, `${release.slug}.jpg`);
    if (!existsSync(file)) {
        const url = album.artworkUrl100.replace(/\/\d+x\d+bb\.(jpg|png)$/, '/1200x1200bb.jpg');
        const response = await fetch(url);
        if (!response.ok) throw new Error(`No artwork for ${release.slug}`);
        writeFileSync(file, Buffer.from(await response.arrayBuffer()));
    }
    return file;
}

async function cover(release, album) {
    mkdirSync(COVERS, { recursive: true });
    const out = join(COVERS, `${release.slug}.png`);
    const handmade = join(HANDMADE, `${release.slug}.png`);
    if (existsSync(handmade)) {
        copyFileSync(handmade, out);
        return { file: out, from: 'hand-made (art/covers)' };
    }
    if (existsSync(out) && !remakeCovers) return { file: out, from: 'pixelated earlier' };
    writeFileSync(out, await pixelate(await artwork(release, album)));
    return { file: out, from: 'pixelated now' };
}

// The cover's loudest colour: the most-used palette colour that isn't paper, ink or grey.
// The record's label and the turntable's glow pick it up.
async function accent(file) {
    // Read the middle of each 7px cell, where the colour is the palette colour itself (the cell
    // edges are shaded darker).
    const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const quiet = new Set(['#000000', '#fff1e8', '#c2c3c7', '#5f574f', '#1d2b53', '#83769c']);
    const counts = new Map();
    let cells = 0;
    for (let y = 3; y < info.height; y += 7) {
        for (let x = 3; x < info.width; x += 7) {
            const i = (y * info.width + x) * info.channels;
            const hex = '#' + [0, 1, 2].map((k) => data[i + k].toString(16).padStart(2, '0')).join('');
            cells++;
            if (PICO8.includes(hex) && !quiet.has(hex)) counts.set(hex, (counts.get(hex) ?? 0) + 1);
        }
    }
    const [top] = [...counts.entries()].sort((a, b) => b[1] - a[1]);
    // A colour has to cover at least 3% of the cover to count as its accent.
    return top && top[1] > cells * 0.03 ? top[0] : '#ffd93b';
}

async function main() {
    const list = JSON.parse(readFileSync(LIST, 'utf8'));
    const releases = [];
    for (const release of list.releases) {
        const { store, album, tracks } = await lookUp(release);
        const { title, kind } = splitKind(album.collectionName, album.trackCount);
        const made = await cover(release, album);
        const wanted = release.play?.toLowerCase();
        const playIndex = Math.max(0, tracks.findIndex((t) => t.previewUrl && (!wanted || t.trackName.toLowerCase() === wanted)));
        if (wanted && tracks[playIndex]?.trackName.toLowerCase() !== wanted) console.warn(`  ${release.slug}: no "${release.play}", playing ${tracks[playIndex]?.trackName}`);
        releases.push({
            slug: release.slug,
            title: cleanTitle(title),
            kind,
            artist: album.artistName,
            year: Number(album.releaseDate.slice(0, 4)),
            released: album.releaseDate.slice(0, 10),
            label: (album.copyright ?? '').replace(/^℗\s*\d{4}\s*/, '').trim(),
            genre: album.primaryGenreName,
            cover: `/covers/${release.slug}.png`,
            accent: await accent(made.file),
            play: playIndex,
            tracks: tracks.map((t) => ({
                title: cleanTitle(t.trackName),
                artists: t.artistName,
                seconds: Math.round((t.trackTimeMillis ?? 0) / 1000),
                explicit: t.trackExplicitness === 'explicit',
                preview: t.previewUrl ?? null,
                apple: t.trackViewUrl ? tidy(t.trackViewUrl) : null,
            })),
            links: {
                apple: tidy(album.collectionViewUrl),
                spotify: release.spotify ? `https://open.spotify.com/album/${release.spotify}` : null,
            },
        });
        console.log(`✓ ${release.slug.padEnd(10)} ${title} · ${kind} · ${tracks.length} track${tracks.length === 1 ? '' : 's'} · ${store.toUpperCase()} · cover ${made.from}`);
    }
    const data = {
        artist: {
            name: list.artist.name,
            apple: `https://music.apple.com/artist/${list.artist.apple}`,
            spotify: `https://open.spotify.com/artist/${list.artist.spotify}`,
        },
        releases,
    };
    writeFileSync(OUT, JSON.stringify(data, null, 2) + '\n');
    console.log(`Wrote ${releases.length} releases to data/releases.json`);
}

main().catch((error) => {
    console.error(error);
    process.exit(1);
});
