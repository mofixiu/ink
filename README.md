# INK

The website for INK (Ink Lab Inc.), LEM.'s label. It's built from page 4 of the Figma file and plays like a game: a title screen, a globe you spin to pick a zone, and a page for each zone.

| Part | Route | Who |
| --- | --- | --- |
| Title screen (INK, START) | `/` | Mofi |
| Globe hub ("Spin the world, pick a zone") | `/world` | partner |
| Events (locked for now) | `/events` | partner |
| News, and a page for each article | `/news`, `/news/<slug>` | partner |
| Archive (the Figma's placeholder cards for now) | `/archive` | Mofi |
| Music library (a 3D records corner: crates and a turntable) | `/music` | Mofi |

Any route that isn't built yet shows the "This zone isn't open yet" page (`app/not-found.tsx`).

To open the dev server on a phone, join the same Wi-Fi and go to `http://<this computer's address>:3000` (on a Mac, `ipconfig getifaddr en0` prints the address). `allowedDevOrigins` in `next.config.ts` lets home-network addresses (`192.168.x.x`) load the dev scripts.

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
- **`<PageHeader title="…">`** is the zone-page bar: INK logo home, the title, the white rule, and the background music's headphones at the right-hand end (anything passed as children goes just before it). `back="/parent"` adds a small BACK after the logo.
- **`<BackButton parent="…">`** is BACK. It goes to the page you were really on before (the browser's history, so that page is as you left it). If there's no earlier page of the site in this tab (the page was opened from a link, a bookmark or a new tab), it goes up to `parent` instead. `look="corner"` is the small one for headers and corners; the default is the big one under Events and articles. Each page has one BACK at most:

  | Page | BACK | Up to, when opened directly |
  | --- | --- | --- |
  | Title screen | none (it's the start) | |
  | World | top-left corner | `/` |
  | Events | under the padlock | `/world` |
  | News | in the header | `/world` |
  | An article | under the article | `/news` |
  | Music | in the header | `/world` |
  | Archive | in the header | `/world` |

- **Background music** (`components/sound/`) plays across the site from the root layout, so it keeps its place from page to page. The track is AWA DA, in `public/audio/` twice: `awa-da.m4a` (AAC, what iPhones play natively) and `awa-da.mp3`; the browser plays the first one it can.
  - It never ends: the intro plays once, then the song goes round its main part, 0:27 to 1:35 (40 bars at 140 BPM), so the beat carries straight on and the outro never comes. An `<audio>` element can only loop a whole file, and not without a gap, so the song is played with the Web Audio API instead: the whole file is downloaded and decoded first, then looped from memory. The loop points are `LOOP_START` and `LOOP_END` in `BackgroundMusic.tsx`.
  - `<Headphones />` (`components/sound/Headphones.tsx`) is its one on/off switch: Home's headphones tile, on every page but Music. It shows sound waves beside the ear cups only while the music is really playing, a slash through the headphones when it's muted (or couldn't load), and the plain headphones while the browser waits for a first tap before it allows sound. It doesn't go anywhere: the Music library is reached from the World. Muting is remembered (localStorage), across pages, reloads and tabs.
  - Browsers may not allow sound until the visitor taps, clicks or presses a key; the music starts then.
  - The Music section (`app/music/layout.tsx`) holds it paused while you're in there, and hides the toggle. Leaving carries on from where it was, unless it was muted.
- Figma art lives in `public/ui/` (logo, LEM. badge, yellow button, headphones).

## Home and Music

- **Home** (`components/home/TitleScreen.tsx`) is the title screen. START, or Enter/Space anywhere, makes the prompt flicker and cuts to black, then goes to `/world`. The headphones turn the background music on and off (the Music library is the Music zone in the World).
- **Music** (`components/music/`) is LEM.'s records in a 3D records corner, laid out like the one in Mofi's 3D room (shelf.mofiyinebo.com), in INK's look:
  - `scene.ts` (three.js, loaded only on this page) draws the corner: two crates on the floor, the four singles in one and Act: 1 in the other, in front of a sideboard with a turntable on it. Hover flips through a crate (on a phone, tap a record); click one to pull it out. It comes to the left of the window, turning over on the way, with INK's card for it on the right, and its disc slides out of the sleeve. On a window taller than it's wide (a phone held upright), the camera comes up to the turntable and the record sits beside it at the top, with the card under them.
  - Drag the record, or just its disc, onto the turntable (or press PLAY, or tap the turntable) and the camera moves over: the disc spins on the platter, the sleeve stands on the sideboard, and the preview plays, with "Now playing" and a level meter over the turntable. Tap the turntable to pause it.
  - "Put it back" stops it and sends the record home to its crate. Lifting the disc off the turntable pauses the song: put it back down on the turntable and it plays on; let go anywhere else and it goes back in its sleeve.
  - The arm can be dragged too. Where the needle sits on the record is where you are in the preview: the arm swings over by itself when a record starts, creeps in towards the label as it plays, and goes back to its rest when it stops. Lifting the arm pauses the song; put the needle down nearer the label to skip ahead, or nearer the edge to go back; put the arm back on its rest to stop.
  - Under the 3D there's a plain button for each record, for the keyboard and screen readers: Tab to one (it shows itself in its crate), Enter to pull it out, ← → to step through, Esc to put it back. If 3D can't run, those buttons are the page, as flat covers, and everything still works.

## World

**World** (`components/world/`) is the globe hub that START leads to.

- **The zones** are in `lib/zones.ts`: each one's name, the line on its banner, its page, and the longitude and latitude its landmark stands at. Add a zone there and give it a landmark in `landmarks.ts`.
- **The globe** (`globe.ts`) is drawn on a 46×46 canvas, scaled up with crisp pixels. It's the Earth seen from straight ahead, lit from the upper left, with a 30° grid. The map is a list of coastlines, 5° to a cell.
- **The landmarks** (`landmarks.ts`) are pixel art made from a few boxes and circles in the site's greys and yellows, drawn as SVG. Each one is a button that follows its spot on the globe, and fades out round the back.
- **Spinning:** drag sideways anywhere around the globe, with a mouse or a finger. It follows the pointer, carries on with a fling, then settles with the nearest zone in front. That zone locks on and its banner comes up. Tap another landmark to turn to it, or the one in front to go there. Tab and Enter work too.
- **WARP TO ZONE** zooms in, cuts to black like START, and goes to the zone's page.
- The globe keeps its place while you're in a zone, so Back finds it where you left it.

## Events and News

Both use the zone header: `<PageHeader mark="lem">` puts the LEM. badge where the INK logo goes, with no rule, as on their frames. Their words are Space Grotesk (`lib/fonts.ts`), like the World banner.

- **Events** (`app/events/`) is locked, as on its frame: the padlock, LOCKED, and BACK.
- **News** (`app/news/`) is a card for each article in `lib/news.ts`. Each article has a page at `/news/<slug>`, built ahead of time; any other slug is the not-found page.
  - Opening a card grows the card's box into the article's page. It's one named React `<ViewTransition>` on both pages, drawn in `app/globals.css`. Going back through the browser's history (BACK, or the browser's Back) doesn't animate; browsers without view transitions just change page.
  - An article has its card line, its facts in brief, and the release it goes with if there is one. A date, a picture and more paragraphs show up when they're filled in. Only write what's true: there's no filler.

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
