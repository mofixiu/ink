"use client";

import Image from "next/image";
import { useBackgroundMusic, type MusicStatus } from "./BackgroundMusic";
import styles from "./Headphones.module.css";

// Home's headphones tile, as the background music's on/off switch. The site has this one music
// control: the same tile on every page, hidden in the Music section, where the music is paused.
// Marks drawn over the art, on its own 32×32 pixel grid, show what's really happening:
//   playing      sound waves beside the ear cups
//   muted        a slash through the headphones (also when the file couldn't load)
//   waiting      the plain headphones: the browser is waiting for a first tap before it allows sound
//   <Headphones className={styles.music} />   (the page places it, and can set --size)

const TITLES: Record<MusicStatus, string> = {
  playing: "Background music is on. Press to mute it.",
  muted: "Background music is muted. Press to play it.",
  waiting: "Background music starts when you tap or press a key. Press to play it now.",
  unavailable: "Background music couldn't load. Press to try again.",
};

// the art: the headband is rows 8–12, the ear cups columns 8–11 and 20–23 on rows 15–20
const rects = (cells: [x: number, y: number, w: number, h: number][]) =>
  cells.map(([x, y, w, h]) => `M${x} ${y}h${w}v${h}h${-w}z`).join("");
const mirror = (cells: [number, number, number, number][]) =>
  cells.map(([x, y, w, h]): [number, number, number, number] => [32 - x - w, y, w, h]);

const NEAR: [number, number, number, number][] = [[6, 15, 1, 1], [5, 16, 1, 4], [6, 20, 1, 1]];
const FAR: [number, number, number, number][] = [[4, 14, 1, 1], [3, 15, 1, 6], [4, 21, 1, 1]];
const WAVES_NEAR = rects([...NEAR, ...mirror(NEAR)]);
const WAVES_FAR = rects([...FAR, ...mirror(FAR)]);

// the slash: two-pixel steps from above the left of the headband to below the right ear cup,
// with a one-pixel line of the tile's yellow along each side so it reads where it crosses the black
const STEPS = Array.from({ length: 17 }, (_, i) => i);
const SLASH = rects(STEPS.map((i): [number, number, number, number] => [7 + i, 5 + i, 2, 2]));
const SLASH_EDGE = rects(
  STEPS.flatMap((i): [number, number, number, number][] => [
    [7 + i, 7 + i, 1, 1],
    [9 + i, 5 + i, 1, 1],
  ]),
);

export default function Headphones({ className }: { className?: string }) {
  const { status, away, toggle } = useBackgroundMusic();
  if (away) return null;
  const off = status === "muted" || status === "unavailable";

  return (
    <button
      type="button"
      className={[styles.headphones, className].filter(Boolean).join(" ")}
      role="switch"
      aria-checked={status === "playing"}
      aria-label="Background music"
      title={TITLES[status]}
      data-status={status}
      data-music-switch=""
      onClick={toggle}
    >
      <Image src="/ui/headphones.png" alt="" width={62} height={62} />
      <svg className={styles.marks} viewBox="0 0 32 32" shapeRendering="crispEdges" aria-hidden="true">
        {status === "playing" && (
          <>
            <path className={styles.near} d={WAVES_NEAR} />
            <path className={styles.far} d={WAVES_FAR} />
          </>
        )}
        {off && (
          <>
            <path className={styles.edge} d={SLASH_EDGE} />
            <path d={SLASH} />
          </>
        )}
      </svg>
    </button>
  );
}
