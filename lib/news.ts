// The News zone's articles. Each one is a card on /news and a page at /news/<slug>.
//
// The titles, the card lines and the card colours are the News frame's. Everything else says
// only what those lines say, or what's already true elsewhere in the project (the releases in
// data/releases.json): no dates, names or quotes that weren't given. Give an article a date, a
// picture or more paragraphs here once there's something real to put in them.

export type Tint = "green" | "navy" | "maroon";

export type Article = {
  slug: string;
  title: string;
  /** the line on its card, and the opening line of the article */
  summary: string;
  /** the card's colour in the frame */
  tint: Tint;
  /** a word or two over the title */
  topic: string;
  /** what the article adds after its opening line */
  body: string[];
  /** the article's facts in brief, as label and value */
  facts: { label: string; value: string }[];
  /** a published date, YYYY-MM-DD */
  date?: string;
  /** a picture under the title, from /public */
  image?: { src: string; width: number; height: number; alt: string };
  /** a release in the Music library it goes with (its slug in data/releases.json) */
  release?: { slug: string; heading: string };
};

export const ARTICLES: Article[] = [
  {
    slug: "the-map-just-got-bigger",
    title: "The map just got bigger",
    summary: "A new district unlocked south of the Studio. Go take a look.",
    tint: "green",
    topic: "The map",
    body: ["There's more map than there was: the new district is open now, on the Studio's south side."],
    facts: [
      { label: "What", value: "A new district" },
      { label: "Where", value: "South of the Studio" },
      { label: "Status", value: "Unlocked" },
    ],
  },
  {
    slug: "mixing-act-2-track-4",
    title: "Mixing Act:2, Track 4",
    summary: "Three versions of the same bridge, one danfo horn sample, no sleep.",
    tint: "navy",
    topic: "In the studio",
    body: [
      "Act: 2 is being mixed, and Track 4 is the one on the desk. Its bridge has been done three different ways so far.",
      "A danfo is one of the yellow minibuses that run all over Lagos. The sample in this mix is one of their horns.",
    ],
    facts: [
      { label: "Track", value: "4" },
      { label: "Bridge", value: "Three versions" },
      { label: "Sample", value: "One danfo horn" },
      { label: "Sleep", value: "None" },
    ],
    release: { slug: "act-1", heading: "The first act" },
  },
  {
    slug: "photos-from-the-last-all-nighter",
    title: "Photos from the last all-nighter",
    summary: "Contact sheet from the session that became “Midnight Danfo.”",
    tint: "maroon",
    topic: "Photos",
    body: [
      "“Midnight Danfo” came out of an all-night session, and the contact sheet is that night on camera.",
      "A contact sheet is every frame of a shoot printed small on one page, in the order they were taken, so the whole session reads from the first shot to the last.",
    ],
    facts: [
      { label: "Session", value: "The last all-nighter" },
      { label: "Became", value: "“Midnight Danfo”" },
      { label: "Format", value: "Contact sheet" },
    ],
  },
];

export function findArticle(slug: string) {
  return ARTICLES.find((article) => article.slug === slug);
}
