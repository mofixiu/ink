// The zones on the World globe ("Spin the world, pick a zone"). Each one has a landmark standing
// on the globe at its own longitude and latitude, and WARP TO ZONE takes you to its page.
// The first zone is the one the globe turns to on the first visit.

export type ZoneId = "news" | "archive" | "events" | "music";

export type Zone = {
  id: ZoneId;
  name: string;
  /** the line under the name on the zone banner */
  blurb: string;
  href: string;
  /** where its landmark stands, in degrees: east of Greenwich, north of the equator */
  lon: number;
  lat: number;
};

// A quarter-turn apart, in order going east, so a settled globe shows one zone in front and
// its two neighbours on the horizon, as on the Figma.
export const ZONES: Zone[] = [
  {
    id: "news",
    name: "News",
    blurb: "Latest updates and headlines from the team.",
    href: "/news",
    lon: 0,
    lat: -10,
  },
  {
    id: "archive",
    name: "Archive",
    blurb: "Past releases, old stories, everything saved.",
    href: "/archive",
    lon: 90,
    lat: 35,
  },
  {
    id: "events",
    name: "Events",
    blurb: "Live shows, meetups and drops. What is next.",
    href: "/events",
    lon: 180,
    lat: -5,
  },
  {
    id: "music",
    name: "Music",
    blurb: "Tracks, albums and sessions. Press play.",
    href: "/music",
    lon: -90,
    lat: 33,
  },
];
