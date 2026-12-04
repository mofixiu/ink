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

// The site's background music: one <audio> for the whole visit, owned by the root layout, so it
// keeps playing (and keeps its place) from page to page. Every page except the Music section shows
// its one switch, Home's headphones (<Headphones />); the Music section holds it paused while you're in there, so
// it never plays over the records (<PauseBackgroundMusic />).
//
// Browsers may refuse to play sound before the visitor has touched the page. Then the music waits:
// the headphones show it isn't playing, and it starts on the first tap, click or key press.

// The track: AWA DA, as AAC (what iPhones play natively, and the smaller file) and as MP3 for any
// browser without AAC. The first one this browser says it can play is the one used.
const SOURCES = [
  { src: "/audio/awa-da.m4a", type: 'audio/mp4; codecs="mp4a.40.2"' },
  { src: "/audio/awa-da.mp3", type: "audio/mpeg" },
];
const pickSource = (a: HTMLAudioElement) => (SOURCES.find(({ type }) => a.canPlayType(type) !== "") ?? SOURCES[SOURCES.length - 1]).src;
// AWA DA is mastered about 4 dB quieter than the chiptune it replaced (-16 LUFS against -12), so it
// plays at 0.65 where the chiptune played at 0.4, to come out about as loud. (iPhones ignore an audio
// element's volume and always play it at full.)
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

const Context = createContext<BackgroundMusicValue | null>(null);

export function useBackgroundMusic() {
  const value = useContext(Context);
  if (!value) throw new Error("useBackgroundMusic needs <BackgroundMusic> around it (app/layout.tsx)");
  return value;
}

export default function BackgroundMusic({ children }: { children: ReactNode }) {
  const audio = useRef<HTMLAudioElement | null>(null);
  // the server doesn't know the choice, so the page is first drawn as "on", then it's read
  const wanted = useSyncExternalStore(subscribe, musicWanted, () => true);
  const [holds, setHolds] = useState(0);
  const [playing, setPlaying] = useState(false);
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

  // Start the music if the visitor wants it and isn't in the Music section. If the browser says
  // not yet, wait for the visitor's first tap, click or key press and try again from inside it.
  const start = useCallback(() => {
    const a = audio.current;
    if (!a || !musicWanted() || held.current > 0 || !a.paused) return;
    // A visit that starts in the Music section: its hold can arrive a moment after the music is
    // first started (the section is drawn in its own step), so don't start it at all.
    if (!everHeld.current && MUSIC_SECTION.test(window.location.pathname)) return;
    if (!a.getAttribute("src")) {
      a.src = pickSource(a); // only fetched once it's wanted
      setFailed(false);
    }
    a.play().catch((error: unknown) => {
      const name = error instanceof DOMException ? error.name : "";
      if (name === "NotAllowedError") {
        if (unlock.current) return;
        const listener = (event: Event) => {
          // a press on the headphones is left to their click, which turns it on (starting it
          // here as well would have the click find it playing and mute it)
          if (event.target instanceof Element && event.target.closest("[data-music-switch]")) return;
          const current = audio.current;
          if (!current || !musicWanted() || held.current > 0) return;
          // called inside the visitor's input, which is what lets it play
          void current.play().catch(() => {});
        };
        unlock.current = listener;
        for (const type of UNLOCK_EVENTS) window.addEventListener(type, listener, { capture: true, passive: true });
      } else if (name !== "AbortError") {
        // AbortError is a pause() or a new play() cutting this one short, not a failure
        setFailed(true);
      }
    });
  }, []);

  // one element for the whole visit
  useEffect(() => {
    const a = new Audio();
    a.loop = true;
    a.preload = "auto";
    a.volume = VOLUME;
    const onPlaying = () => {
      setPlaying(true);
      stopWaiting();
    };
    const onPause = () => setPlaying(false);
    const onError = () => {
      if (!a.getAttribute("src")) return;
      setPlaying(false);
      setFailed(true);
    };
    // Coming back to the site with the browser's Back (or Forward) can bring back the page as it
    // was left, with its music paused by the browser: carry on if it's wanted.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) start();
    };
    a.addEventListener("playing", onPlaying);
    a.addEventListener("pause", onPause);
    a.addEventListener("error", onError);
    window.addEventListener("pageshow", onPageShow);
    audio.current = a;
    return () => {
      stopWaiting();
      window.removeEventListener("pageshow", onPageShow);
      a.removeEventListener("playing", onPlaying);
      a.removeEventListener("pause", onPause);
      a.removeEventListener("error", onError);
      a.pause();
      a.removeAttribute("src");
      a.load();
      audio.current = null;
    };
  }, [start, stopWaiting]);

  // starting it, muting it, and going in and out of the Music section (pausing keeps its place)
  useEffect(() => {
    if (wanted && holds === 0) start();
    else {
      stopWaiting();
      audio.current?.pause();
    }
  }, [wanted, holds, start, stopWaiting]);

  const toggle = useCallback(() => {
    const a = audio.current;
    if (a && !a.paused) {
      setMusicWanted(false);
      a.pause();
      return;
    }
    // turning it on (or pressing it while it waits): play now, from inside this click
    setMusicWanted(true);
    if (failed && a) {
      a.removeAttribute("src");
      a.load();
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

  const status: MusicStatus = !wanted ? "muted" : failed ? "unavailable" : playing ? "playing" : "waiting";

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
