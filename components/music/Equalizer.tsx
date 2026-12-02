"use client";

import { useEffect, useRef } from "react";

// A pixel level meter for the turntable: nine bars of six cells, driven by the song's frequencies
// while it plays, falling away when it stops.
const BARS = 9;
const LEVELS = 6;
const CELL = 4;
const GAP = 1;

export default function Equalizer({
  analyser,
  playing,
  className,
}: {
  analyser: () => AnalyserNode | null;
  playing: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const g = canvas?.getContext("2d");
    if (!canvas || !g) return;
    canvas.width = BARS * (CELL + GAP) - GAP;
    canvas.height = LEVELS * (CELL + GAP) - GAP;
    const levels = new Array<number>(BARS).fill(0);
    const data = new Uint8Array(32);
    let raf = 0;
    let last = 0;
    let quiet = 0;

    function draw(now: number) {
      raf = requestAnimationFrame(draw);
      if (now - last < 55 || !g || !canvas) return;
      last = now;
      const node = analyser();
      if (playing && node) node.getByteFrequencyData(data);
      for (let i = 0; i < BARS; i++) {
        let v = 0;
        if (playing) v = node ? data[1 + i * 2] / 255 : 0.25 + Math.random() * 0.55;
        levels[i] = Math.max(v * LEVELS, levels[i] - 0.7);
      }
      g.clearRect(0, 0, canvas.width, canvas.height);
      for (let i = 0; i < BARS; i++) {
        const lit = Math.round(levels[i]);
        for (let level = 0; level < LEVELS; level++) {
          g.fillStyle = level < lit ? "#181410" : "rgba(24, 20, 16, 0.16)";
          g.fillRect(i * (CELL + GAP), canvas.height - (level + 1) * (CELL + GAP) + GAP, CELL, CELL);
        }
      }
      // once everything has fallen, stop drawing until the next song
      quiet = levels.every((l) => l < 0.05) && !playing ? quiet + 1 : 0;
      if (quiet > 2) cancelAnimationFrame(raf);
    }

    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [analyser, playing]);

  return <canvas ref={ref} className={className} aria-hidden="true" />;
}
