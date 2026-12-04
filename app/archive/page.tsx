import type { Metadata } from "next";
import PageHeader from "@/components/PageHeader";
import { ARCHIVE } from "@/lib/archive";
import { sans } from "@/lib/fonts";
import styles from "./archive.module.css";

export const metadata: Metadata = {
  title: "The Archive",
  description: "Past releases, old stories, everything saved.",
};

// The Archive frame: a year at a time (its number big and yellow, a rule running on after it),
// then that year's cards: a picture, a small tag (ALBUM or EVENT), the title, and a line or two.
export default function ArchivePage() {
  return (
    <main className={`${sans.variable} ${styles.page}`}>
      <PageHeader title="The Archive" mark="lem" back="/world" />
      {ARCHIVE.map(({ year, items }) => (
        <section key={year} className={styles.year} aria-labelledby={`archive-${year}`}>
          <h2 id={`archive-${year}`} className={styles.yearTitle}>
            {year}
          </h2>
          <ul className={styles.grid}>
            {items.map((item, i) => (
              <li key={`${item.title}-${i}`} className={styles.card} data-kind={item.kind}>
                {/* the picture: a grey placeholder in the Figma, for now */}
                <div className={styles.picture} aria-hidden="true" />
                <div className={styles.words}>
                  <p className={styles.tag}>{item.kind}</p>
                  <h3 className={styles.title}>{item.title}</h3>
                  {item.lines.map((line) => (
                    <p key={line} className={styles.line}>
                      {line}
                    </p>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
