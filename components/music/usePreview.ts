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
  const [state, setState] = useState<Preview>(IDLE);

  const element = useCallback(() => {
    if (audio.current) return audio.current;
    const a = new Audio();
    a.crossOrigin = "anonymous";
    a.preload = "none";
    const set = (patch: Partial<Preview>) => setState((s) => ({ ...s, ...patch }));
    a.addEventListener("playing", () => set({ playing: true, loading: false, failed: false }));
    a.addEventListener("pause", () => set({ playing: false }));
    a.addEventListener("waiting", () => set({ loading: true }));
    a.addEventListener("timeupdate", () =>
      setState((s) => ({ ...s, time: a.currentTime, duration: Number.isFinite(a.duration) && a.duration > 0 ? a.duration : s.duration })),
    );
    a.addEventListener("ended", () => setState((s) => ({ ...s, playing: false, loading: false, time: s.duration })));
    a.addEventListener("error", () => {
      if (a.getAttribute("src")) set({ playing: false, loading: false, failed: true });
    });
    audio.current = a;
    return a;
  }, []);

  // Browsers only allow audio graphs started from a click, which is where play() is called from.
  const connect = useCallback((a: HTMLAudioElement) => {
    if (graph.current) {
      if (graph.current.context.state === "suspended") void graph.current.context.resume();
      return;
    }
    try {
      const context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 64;
      analyser.smoothingTimeConstant = 0.72;
      context.createMediaElementSource(a).connect(analyser);
      analyser.connect(context.destination);
      graph.current = { context, analyser };
    } catch {
      // no meter, but the song still plays
    }
  }, []);

  const play = useCallback(
    (src: string) => {
      const a = element();
      connect(a);
      if (a.getAttribute("src") !== src) {
        a.src = src;
        setState((s) => ({ ...s, src, time: 0, duration: 30, failed: false }));
      } else if (a.ended) a.currentTime = 0;
      setState((s) => ({ ...s, loading: true }));
      a.play().catch(() => setState((s) => ({ ...s, playing: false, loading: false, failed: true })));
    },
    [element, connect],
  );

  const pause = useCallback(() => audio.current?.pause(), []);

  const stop = useCallback(() => {
    const a = audio.current;
    if (a) {
      a.pause();
      a.removeAttribute("src");
      a.load();
    }
    setState(IDLE);
  }, []);

  const analyser = useCallback(() => graph.current?.analyser ?? null, []);

  // Leaving the page (Next keeps it mounted but hidden) stops the music.
  useEffect(() => () => audio.current?.pause(), []);

  return { ...state, play, pause, stop, analyser };
}
