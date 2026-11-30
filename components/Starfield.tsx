"use client";

import { useEffect, useRef } from "react";
import { FIELD, STARS, STAR_COLOURS, STAR_SIZE } from "@/lib/stars";
import styles from "./Starfield.module.css";

// The Figma's starfield, drawn on a canvas so the four-pixel stars stay crisp at any size. The
// field repeats past 1440×900. Some stars twinkle in steps, like a sprite, and the whole field
// leans a few pixels away from the pointer (brighter stars are nearer, so they move more).
// With reduced motion it's drawn once and left still.

const FRAME_MS = 1000 / 30;

// A fixed random number per star, so the twinkling is the same on every visit.
function seeded(i: number) {
  const s = Math.sin(i * 12.9898 + 4.1414) * 43758.5453;
  return s - Math.floor(s);
}

const MOTION = STARS.map(([, , , opacity], i) => {
  const r = seeded(i);
  return {
    twinkles: r < 0.45,
    period: 1.8 + r * 5,
    phase: r * Math.PI * 2 * 7,
    depth: 0.3 + opacity * 0.7,
  };
});

export default function Starfield() {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let width = 0;
    let height = 0;
    let dpr = 1;
    let raf = 0;
    let last = 0;
    const lean = { x: 0, y: 0, toX: 0, toY: 0 };

    function draw(now: number) {
      if (!canvas || !ctx) return;
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const seconds = now / 1000;
      const size = Math.max(1, Math.round(STAR_SIZE * dpr));
      const cols = Math.ceil(width / FIELD.width);
      const rows = Math.ceil(height / FIELD.height);
      for (let i = 0; i < STARS.length; i++) {
        const [x, y, colour, opacity] = STARS[i];
        const motion = MOTION[i];
        let alpha = opacity;
        if (motion.twinkles && !reduced.matches) {
          // four steps of brightness rather than a smooth fade: it reads as pixel art
          const wave = Math.sin((seconds / motion.period) * Math.PI * 2 + motion.phase) * 0.5 + 0.5;
          alpha *= 0.4 + 0.6 * (Math.round(wave * 3) / 3);
        }
        ctx.globalAlpha = alpha;
        ctx.fillStyle = STAR_COLOURS[colour];
        const dx = lean.x * motion.depth;
        const dy = lean.y * motion.depth;
        for (let row = -1; row <= rows; row++) {
          for (let col = -1; col <= cols; col++) {
            const px = Math.round((col * FIELD.width + x + dx) * dpr);
            const py = Math.round((row * FIELD.height + y + dy) * dpr);
            if (px < -size || py < -size || px > canvas.width || py > canvas.height) continue;
            ctx.fillRect(px, py, size, size);
          }
        }
      }
      ctx.globalAlpha = 1;
    }

    function resize() {
      if (!canvas) return;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      draw(performance.now());
    }

    function tick(now: number) {
      raf = requestAnimationFrame(tick);
      if (now - last < FRAME_MS) return;
      last = now;
      lean.x += (lean.toX - lean.x) * 0.08;
      lean.y += (lean.toY - lean.y) * 0.08;
      draw(now);
    }

    function start() {
      cancelAnimationFrame(raf);
      if (reduced.matches || document.hidden) {
        draw(performance.now());
        return;
      }
      raf = requestAnimationFrame(tick);
    }

    function onPointer(event: PointerEvent) {
      if (event.pointerType !== "mouse") return;
      lean.toX = (event.clientX / Math.max(1, width) - 0.5) * -14;
      lean.toY = (event.clientY / Math.max(1, height) - 0.5) * -10;
    }

    resize();
    start();
    window.addEventListener("resize", resize);
    window.addEventListener("pointermove", onPointer, { passive: true });
    document.addEventListener("visibilitychange", start);
    reduced.addEventListener("change", start);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      window.removeEventListener("pointermove", onPointer);
      document.removeEventListener("visibilitychange", start);
      reduced.removeEventListener("change", start);
    };
  }, []);

  return <canvas ref={ref} className={styles.stars} aria-hidden="true" />;
}
