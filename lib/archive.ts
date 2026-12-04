// The Archive's cards, exactly as the Figma's Archive frame has them for now: its placeholder
// entries (the real archive gets written later). A year at a time, newest first; each year's
// cards run four across.

export type ArchiveItem = {
  /** the small coloured tag: ALBUM in cyan, EVENT in red */
  kind: "album" | "event";
  title: string;
  /** the line or two under the title */
  lines: string[];
};

export type ArchiveYear = { year: number; items: ArchiveItem[] };

const ACT_2: ArchiveItem = { kind: "album", title: "ACT:2", lines: ["Oct 12", "10 tracks"] };
const GKPC_TOUR: ArchiveItem = { kind: "event", title: "GKPC Tour", lines: ["Mar 4"] };
const LEMAR: ArchiveItem = { kind: "album", title: "LEMAR", lines: ["Oct 12", "10 tracks"] };

export const ARCHIVE: ArchiveYear[] = [
  { year: 2026, items: [ACT_2, GKPC_TOUR, LEMAR, ACT_2, ACT_2, GKPC_TOUR] },
  { year: 2025, items: [ACT_2, GKPC_TOUR, LEMAR, ACT_2] },
];
