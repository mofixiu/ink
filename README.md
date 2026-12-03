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

## Home and Music

- **Home** (`components/home/TitleScreen.tsx`) is the title screen. START, or Enter/Space anywhere, makes the prompt flicker and cuts to black, then goes to `/world`. The headphones open the Music library.
- **Music** (`components/music/`) is LEM.'s records over the Figma layout:
  - The page is a grid of cover buttons plus the turntable tile. `scene.ts` (three.js, loaded only on this page) draws a 3D record over each button, so the layout, keyboard and screen-reader behaviour all come from the plain page. If 3D can't run, the flat covers stay and everything still works.
  - Pull a record out and it flies to the left of the screen, turning over to show its printed back, and its disc slides out. Drag the disc onto the turntable (or press PLAY, or tap the turntable) and the preview plays while it spins, with a level meter on the tile.
  - "Put it back" leaves a playing record on the turntable. EJECT takes it off.
  - Keyboard: Tab to a cover, Enter to pull it out, ← → to step through, Esc to put it back.

## World

**World** (`components/world/`) is the globe hub that START leads to.

- **The zones** are in `lib/zones.ts`: each one's name, the line on its banner, its page, and the longitude and latitude its landmark stands at. Add a zone there and give it a landmark in `landmarks.ts`.
- **The globe** (`globe.ts`) is drawn on a 46×46 canvas, scaled up with crisp pixels. It's the Earth seen from straight ahead, lit from the upper left, with a 30° grid. The map is a list of coastlines, 5° to a cell.
- **The landmarks** (`landmarks.ts`) are pixel art made from a few boxes and circles in the site's greys and yellows, drawn as SVG. Each one is a button that follows its spot on the globe, and fades out round the back.
- **Spinning:** drag sideways anywhere around the globe, with a mouse or a finger. It follows the pointer, carries on with a fling, then settles with the nearest zone in front. That zone locks on and its banner comes up. Tap another landmark to turn to it, or the one in front to go there. Tab and Enter work too.
- **WARP TO ZONE** zooms in, cuts to black like START, and goes to the zone's page. Archive, Events and News show "This zone isn't open yet" until they're built.
- The globe keeps its place while you're in a zone, so Back finds it where you left it.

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
