import data from "@/data/releases.json";

// LEM.'s releases, as written by `npm run releases` (see data/release-list.json).

export type Track = {
  title: string;
  artists: string;
  seconds: number;
  explicit: boolean;
  /** 30-second preview on Apple's servers */
  preview: string | null;
  /** the song on Apple Music (Apple asks that previews link back to it) */
  apple: string | null;
};

export type Release = {
  slug: string;
  title: string;
  kind: string;
  artist: string;
  year: number;
  released: string;
  label: string;
  genre: string;
  /** the INK pixel cover, under /public */
  cover: string;
  /** the cover's loudest PICO-8 colour */
  accent: string;
  /** which track plays when the record goes on the turntable */
  play: number;
  tracks: Track[];
  links: { apple: string; spotify: string | null };
};

export const ARTIST: { name: string; apple: string; spotify: string } = data.artist;

export const RELEASES: Release[] = data.releases;

/** 148 → "2:28" */
export function clock(seconds: number) {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}
