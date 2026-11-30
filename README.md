# INK

The website for INK (Ink Lab Inc.), LEM.'s label. It's built from page 4 of the Figma file and plays like a game: a title screen, a globe you spin to pick a zone, and a page for each zone.

| Part | Route | Who |
| --- | --- | --- |
| Title screen (INK, START) | `/` | Mofi |
| Globe hub ("Spin the world, pick a zone") | `/world` | partner |
| Archive, Events, News | `/archive`, `/events`, `/news` | partner |
| Music library (records and turntable) | `/music` | Mofi |

Any route that isn't built yet shows the "This zone isn't open yet" page (`app/not-found.tsx`).

## Running it

```bash
npm install
npm run dev          # http://localhost:3000
npm run build        # production build
npm run lint
npm run typecheck
```

Next.js 16 (App Router with Cache Components), TypeScript, CSS Modules, and three.js on the Music page. Next 16 changed a lot, so read `node_modules/next/dist/docs/` before reaching for an API from memory (see `AGENTS.md`).

## The shared look

- **Colours and spacing** are CSS variables in `app/globals.css`: the yellow button's five yellows, the record player's greys, the star colours, and `--gutter` and `--header-height`.
- **Type** is Silkscreen, loaded once in `app/layout.tsx` as `var(--font-pixel)`. Every element gets it by default.
- **`<Starfield />`** is the Figma's starfield, drawn behind every page from the root layout. Don't add another one.
- **`<PixelButton>`** is the yellow pixel button. Give it `href` for a link or `onClick` for a button, and `size="lg" | "md" | "sm"`.
- **`<PageHeader title="…">`** is the zone-page bar: INK logo home, the title, and the white rule. Anything passed as children sits at the right-hand end.
- Figma art lives in `public/ui/` (logo, LEM. badge, yellow button, headphones, record player).

## Releases and the pixelator

The Music page's records come from `data/releases.json`. Don't edit that file by hand. Instead:

1. Add the release to `data/release-list.json`: its Apple Music album id, its Spotify album id, and optionally `"play"`, the song to preview.
2. Run `npm run releases`. It looks the release up on Apple (tracklist and a 30-second preview, played from Apple's servers) and writes `data/releases.json`.

Each release gets a cover at `public/covers/<slug>.png`:

- If there's a hand-made cover at `art/covers/<slug>.png`, that one is used. The four from the Figma are there.
- Otherwise the official artwork goes through the **pixelator** (`scripts/lib/pixelate.mjs`), which copies how the Figma covers were made:
  - 160 cells across, each snapped to the 16-colour PICO-8 palette with dithering
  - drawn 7px a cell, with the same faint cell grid

To pixelate any other image in the same style:

```bash
npm run pixelate -- path/to/image.jpg
```

```bash
npm run pixelate -- in.jpg out.png --cells 96 --dither 0.4 --no-grid
```

`npm run releases -- --covers` remakes the generated covers, for example after tuning the pixelator.
