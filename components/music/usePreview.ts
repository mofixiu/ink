"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// Plays the 30-second Apple previews: one <audio> for the page, wired through an analyser so the
// turntable's level meter moves with the actual song. Apple's preview server allows cross-origin
// reads, so the analyser hears the audio rather than silence.

export type Preview = {
  src: string | null;
  playing: boolean;
  loading: boolean;
  failed: boolean;
  time: number;
  duration: number;
};

const IDLE: Preview = { src: null, playing: false, loading: false, failed: false, time: 0, duration: 30 };

export function usePreview() {
  const audio = useRef<HTMLAudioElement | null>(null);
  const graph = useRef<{ context: AudioContext; analyser: AnalyserNode } | null>(null);
  // Bumped by every play(), so an older play() that fails late can't mark a newer one as failed.
  const attempt = useRef(0);
  const [state, setState] = useState<Preview>(IDLE);

  const element = useCallback(() => {
    if (audio.current) return audio.current;
    const a = new Audio();
    a.crossOrigin = "anonymous";
    a.preload = "none";
    // events from an element that's since been let go of (the page was left) are ignored
    const current = () => audio.current === a;
    const set = (patch: Partial<Preview>) => {
      if (current()) setState((s) => ({ ...s, ...patch }));
    };
    a.addEventListener("playing", () => set({ playing: true, loading: false, failed: false }));
    a.addEventListener("pause", () => set({ playing: false, loading: false }));
    a.addEventListener("waiting", () => set({ loading: true }));
    a.addEventListener("canplay", () => {
      if (a.paused) set({ loading: false });
    });
    a.addEventListener("timeupdate", () => {
      if (!current()) return;
      setState((s) => ({ ...s, time: a.currentTime, duration: Number.isFinite(a.duration) && a.duration > 0 ? a.duration : s.duration }));
    });
    a.addEventListener("ended", () => {
      if (current()) setState((s) => ({ ...s, playing: false, loading: false, time: s.duration }));
    });
    a.addEventListener("error", () => {
      if (a.getAttribute("src")) set({ playing: false, loading: false, failed: true });
    });
    audio.current = a;
    return a;
  }, []);

  // Browsers only allow audio graphs started from a click, which is where play() is called from.
  const connect = useCallback((a: HTMLAudioElement) => {
    const existing = graph.current;
    if (existing) {
      // "suspended" after the page was hidden; "interrupted" after a call or Siri on an iPhone
      if (existing.context.state !== "running") void existing.context.resume();
      return;
    }
    try {
      const context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.72;
      context.createMediaElementSource(a).connect(analyser);
      analyser.connect(context.destination);
      if (context.state !== "running") void context.resume();
      // If the phone takes the audio away mid-song (a call), pause rather than spin in silence.
      // Pressing play picks it up again.
      context.addEventListener("statechange", () => {
        if (context.state !== "running" && !a.paused) a.pause();
      });
      graph.current = { context, analyser };
    } catch {
      // no meter, but the song still plays
    }
  }, []);

  // `from`: where in the song to start, as a share of it (where the turntable's needle was put down)
  const play = useCallback(
    (src: string, from?: number) => {
      const a = element();
      connect(a);
      const mine = ++attempt.current;
      if (a.getAttribute("src") !== src) {
        a.src = src;
        setState((s) => ({ ...s, src, time: 0, duration: IDLE.duration }));
      } else if (a.ended && from === undefined) a.currentTime = 0;
      if (from !== undefined) {
        // before the song has loaded its length isn't known yet: the previews are all 30 seconds
        const length = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : IDLE.duration;
        const time = Math.min(Math.max(0, from), 0.995) * length;
        try {
          a.currentTime = time;
        } catch {
          // a browser that can't be told where to start before the song loads: it starts at the top
        }
        setState((s) => ({ ...s, time }));
      }
      setState((s) => ({ ...s, loading: true, failed: false }));
      a.play().catch((error: unknown) => {
        // A newer play(), a pause or another song cut this one short: that isn't a failure.
        const interrupted = error instanceof DOMException && error.name === "AbortError";
        if (mine !== attempt.current || interrupted) return;
        setState((s) => ({ ...s, playing: false, loading: false, failed: true }));
      });
    },
    [element, connect],
  );

  const pause = useCallback(() => audio.current?.pause(), []);

  const stop = useCallback(() => {
    attempt.current++;
    const a = audio.current;
    if (a) {
      a.pause();
      a.removeAttribute("src");
      a.load();
    }
    setState(IDLE);
  }, []);

  const analyser = useCallback(() => graph.current?.analyser ?? null, []);

  // Leaving the page (Next keeps it mounted but hidden) stops the music and lets go of the audio
  // element and its graph; the next play() makes fresh ones. They go together because an element
  // can only ever feed one audio graph. What was on the turntable is kept, so it can play again.
  useEffect(
    () => () => {
      attempt.current++;
      const a = audio.current;
      audio.current = null;
      if (a) {
        a.pause();
        a.removeAttribute("src");
        a.load();
      }
      void graph.current?.context.close();
      graph.current = null;
      setState((s) => ({ ...s, playing: false, loading: false }));
    },
    [],
  );

  return { ...state, play, pause, stop, analyser };
}
