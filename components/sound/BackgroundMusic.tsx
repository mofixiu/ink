"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";

// The site's background music, for the whole visit: the root layout owns it, so it keeps playing
// (and keeps its place) from page to page. Every page except the Music section shows its one switch,
// Home's headphones (<Headphones />); the Music section holds it paused while you're in there, so it
// never plays over the records (<PauseBackgroundMusic />).
//
// It never ends: the intro plays once, then the song goes round its main part, from the drop (0:27)
// to where the outro would start (1:35), for as long as you're on the site. An <audio> element can
// only loop a whole file, and not without a gap, so the song is fetched and decoded whole and played
// with the Web Audio API, which can loop any stretch of it seamlessly.
//
// Browsers may refuse to play sound before the visitor has touched the page. Then the music waits:
// the headphones show it isn't playing, and it starts on the first tap, click or key press.

// The track: AWA DA, as AAC (what iPhones play natively, and the smaller file) and as MP3 for any
// browser without AAC. The ones this browser says it can play are tried in this order.
const SOURCES = [
  { src: "/audio/awa-da.m4a", type: 'audio/mp4; codecs="mp4a.40.2"' },
  { src: "/audio/awa-da.mp3", type: "audio/mpeg" },
];
function playableSources() {
  const probe = document.createElement("audio");
  const playable = SOURCES.filter(({ type }) => probe.canPlayType(type) !== "");
  return (playable.length > 0 ? playable : SOURCES.slice(-1)).map(({ src }) => src);
}
// Where it goes round. AWA DA is 140 BPM, and its main part is 40 bars: it goes back to just before
// the drop's first beat at the moment the outro would begin, so the beat carries straight on. The
// last 20 ms before the jump fade into the 20 ms before the drop (silence), so it doesn't click.
const BAR = (4 * 60) / 140;
const LOOP_START = 26.98;
const LOOP_END = LOOP_START + 40 * BAR; // 1:35.55
const SEAM = 0.02;
// AWA DA is mastered about 4 dB quieter than the chiptune it replaced (-16 LUFS against -12), so it
// plays at 0.65 where the chiptune played at 0.4, to come out about as loud.
const VOLUME = 0.65;
// the Music section (app/music), where it never plays
const MUSIC_SECTION = /^\/music(\/|$)/;
// the inputs that count as the visitor touching the page (what browsers wait for)
const UNLOCK_EVENTS = ["pointerdown", "pointerup", "keydown", "touchend"] as const;

// ---------- the visitor's choice ----------
// Kept in localStorage ("off" once muted), so a refresh or another tab keeps it. If storage is
// blocked, it lasts until the page is reloaded.
const PREFERENCE = "ink:background-music";
let fallback = true;
const subscribers = new Set<() => void>();

function musicWanted() {
  try {
    const saved = window.localStorage.getItem(PREFERENCE);
    return saved === null ? fallback : saved !== "off";
  } catch {
    return fallback;
  }
}

function setMusicWanted(on: boolean) {
  fallback = on;
  try {
    window.localStorage.setItem(PREFERENCE, on ? "on" : "off");
  } catch {
    // storage blocked: `fallback` has it
  }
  subscribers.forEach((notify) => notify());
}

function subscribe(notify: () => void) {
  subscribers.add(notify);
  // muting in another tab mutes this one too
  const onStorage = (event: StorageEvent) => {
    if (event.key === PREFERENCE) notify();
  };
  window.addEventListener("storage", onStorage);
  return () => {
    subscribers.delete(notify);
    window.removeEventListener("storage", onStorage);
  };
}

// ---------- the song ----------
// Sets the decoded song going from the top, into `out`, round its main part for good.
function playLooped(song: AudioBuffer, out: AudioNode) {
  const rate = song.sampleRate;
  const start = Math.round(LOOP_START * rate);
  const end = Math.round(LOOP_END * rate);
  const fade = Math.round(SEAM * rate);
  // the seam, written into the song: its end fades out as what comes before the start fades in
  for (let channel = 0; channel < song.numberOfChannels; channel++) {
    const data = song.getChannelData(channel);
    for (let i = 0; i < fade; i++) {
      const turn = ((i + 0.5) / fade) * (Math.PI / 2);
      data[end - fade + i] = data[end - fade + i] * Math.cos(turn) + data[start - fade + i] * Math.sin(turn);
    }
  }
  const source = out.context.createBufferSource();
  source.buffer = song;
  source.loop = true;
  source.loopStart = start / rate;
  source.loopEnd = end / rate;
  source.connect(out);
  source.start();
}

// ---------- the player ----------
/** playing, muted by the visitor, waiting to be allowed to play (or loading), or the file failed */
export type MusicStatus = "playing" | "muted" | "waiting" | "unavailable";

type BackgroundMusicValue = {
  status: MusicStatus;
  /** true while the Music section is open: the music is held paused and the toggle is hidden */
  away: boolean;
  /** mute if it's playing; otherwise turn it on and start it */
  toggle: () => void;
  hold: () => () => void;
};

// One audio context for the visit, made the first time the music is wanted. The song is set going
// in it as soon as it's decoded; suspending the context pauses the song where it is, and resuming
// it carries on from there. It's suspended until the browser allows sound, and while the music is
// muted or held.
type Player = { context: AudioContext; abort: AbortController };

const Context = createContext<BackgroundMusicValue | null>(null);

export function useBackgroundMusic() {
  const value = useContext(Context);
  if (!value) throw new Error("useBackgroundMusic needs <BackgroundMusic> around it (app/layout.tsx)");
  return value;
}

export default function BackgroundMusic({ children }: { children: ReactNode }) {
  const player = useRef<Player | null>(null);
  // the server doesn't know the choice, so the page is first drawn as "on", then it's read
  const wanted = useSyncExternalStore(subscribe, musicWanted, () => true);
  const [holds, setHolds] = useState(0);
  // the context is running (so it would be heard), and the song is decoded and going in it
  const [running, setRunning] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  // the Music section's holds this moment, for the listeners: counted as they're taken, so one
  // taken while the page is first drawn counts before the music is first started
  const held = useRef(0);
  const everHeld = useRef(false);

  const unlock = useRef<((event: Event) => void) | null>(null);
  const stopWaiting = useCallback(() => {
    const listener = unlock.current;
    if (!listener) return;
    for (const type of UNLOCK_EVENTS) window.removeEventListener(type, listener, true);
    unlock.current = null;
  }, []);

  // Wait for the visitor's next tap, click or key press, and start the music from inside it.
  const waitForTouch = useCallback(() => {
    if (unlock.current) return;
    const listener = (event: Event) => {
      // a press on the headphones is left to their click, which turns it on (starting it here as
      // well would have the click find it playing and mute it)
      if (event.target instanceof Element && event.target.closest("[data-music-switch]")) return;
      const context = player.current?.context;
      if (!context || !musicWanted() || held.current > 0) return;
      // called inside the visitor's input, which is what lets it play
      void context.resume().catch(() => {});
    };
    unlock.current = listener;
    for (const type of UNLOCK_EVENTS) window.addEventListener(type, listener, { capture: true, passive: true });
  }, []);

  // The context, made the first time it's needed, and the song fetched and decoded into it.
  const open = useCallback(() => {
    if (player.current) return player.current;
    let context: AudioContext;
    try {
      context = new AudioContext({ latencyHint: "playback" });
    } catch {
      setFailed(true); // no Web Audio
      return null;
    }
    // iPhones: play with the ringer switched off too, as an <audio> element (or a video) would
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session) session.type = "playback";
    const volume = context.createGain();
    volume.gain.value = VOLUME;
    volume.connect(context.destination);
    const mine: Player = { context, abort: new AbortController() };
    player.current = mine;

    context.addEventListener("statechange", () => {
      if (player.current !== mine) return;
      const on = context.state === "running";
      setRunning(on);
      if (on) stopWaiting();
      // the phone took the sound away (a call, say) while the music's wanted: carry on at the next touch
      else if (context.state !== "closed" && musicWanted() && held.current === 0) waitForTouch();
    });

    void (async () => {
      for (const src of playableSources()) {
        try {
          const response = await fetch(src, { signal: mine.abort.signal });
          if (!response.ok) continue;
          const song = await context.decodeAudioData(await response.arrayBuffer());
          if (player.current !== mine) return;
          playLooped(song, volume);
          setLoaded(true);
          return;
        } catch {
          if (player.current !== mine) return;
          // this one can't be fetched or decoded: try the next
        }
      }
      // None of them would play. It's kept as it is, closed, so it isn't fetched over and over;
      // pressing the headphones tries again.
      if (player.current !== mine) return;
      stopWaiting();
      void context.close().catch(() => {});
      setFailed(true);
    })();
    return mine;
  }, [stopWaiting, waitForTouch]);

  // Start the music if the visitor wants it and isn't in the Music section. If the browser says
  // not yet, wait for the visitor's first tap, click or key press and start it from inside that.
  const start = useCallback(() => {
    if (!musicWanted() || held.current > 0) return;
    // A visit that starts in the Music section: its hold can arrive a moment after the music is
    // first started (the section is drawn in its own step), so don't start it at all.
    if (!everHeld.current && MUSIC_SECTION.test(window.location.pathname)) return;
    const context = open()?.context;
    if (!context || context.state === "closed") return;
    // Before the visitor has touched the page, asking would only be refused. After that it can
    // start whenever (turned back on, or back from the Music section).
    if (navigator.userActivation?.hasBeenActive !== false) void context.resume().catch(() => {});
    if (context.state !== "running") waitForTouch();
  }, [open, waitForTouch]);

  // Coming back to the site with the browser's Back (or Forward) can bring back the page as it was
  // left, with its sound stopped by the browser, and so can coming back to it on a phone: carry on
  // if it's wanted. And leaving the site lets go of the context.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) start();
    };
    const onVisible = () => {
      if (document.visibilityState === "visible") start();
    };
    window.addEventListener("pageshow", onPageShow);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopWaiting();
      window.removeEventListener("pageshow", onPageShow);
      document.removeEventListener("visibilitychange", onVisible);
      const mine = player.current;
      player.current = null;
      mine?.abort.abort();
      void mine?.context.close().catch(() => {});
    };
  }, [start, stopWaiting]);

  // starting it, muting it, and going in and out of the Music section (pausing keeps its place)
  useEffect(() => {
    if (wanted && holds === 0) start();
    else {
      stopWaiting();
      void player.current?.context.suspend().catch(() => {});
    }
  }, [wanted, holds, start, stopWaiting]);

  const toggle = useCallback(() => {
    const mine = player.current;
    // playing (or about to, once it's loaded): mute it
    if (!failed && musicWanted() && mine?.context.state === "running") {
      setMusicWanted(false);
      void mine.context.suspend().catch(() => {});
      return;
    }
    // turning it on (or pressing it while it waits): play now, from inside this click
    setMusicWanted(true);
    if (failed) {
      // try again from scratch
      player.current = null;
      mine?.abort.abort();
      void mine?.context.close().catch(() => {});
      setRunning(false);
      setLoaded(false);
      setFailed(false);
    }
    start();
  }, [failed, start]);

  const hold = useCallback(() => {
    everHeld.current = true;
    held.current++;
    setHolds((n) => n + 1);
    return () => {
      held.current--;
      setHolds((n) => n - 1);
    };
  }, []);

  const status: MusicStatus = !wanted ? "muted" : failed ? "unavailable" : running && loaded ? "playing" : "waiting";

  return <Context value={{ status, away: holds > 0, toggle, hold }}>{children}</Context>;
}

// In the Music section's layout: holds the background music paused for as long as the section is
// open, and lets it carry on (if it was on) when you leave. A layout effect, so the toggle is gone
// before the section is first drawn.
export function PauseBackgroundMusic() {
  const { hold } = useBackgroundMusic();
  useLayoutEffect(() => hold(), [hold]);
  return null;
}
