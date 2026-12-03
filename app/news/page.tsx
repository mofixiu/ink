import type { Metadata } from "next";
import Link from "next/link";
import { ViewTransition } from "react";
import PageHeader from "@/components/PageHeader";
import { sans } from "@/lib/fonts";
import { ARTICLES } from "@/lib/news";
import styles from "./news.module.css";

export const metadata: Metadata = {
  title: "News",
  description: "Latest updates and headlines from the team.",
};

// The News frame: a card for each article. A card opens into its article: the two are one
// named view transition, so the card grows into the article's page (and shrinks back again).
// Each card prefetches its whole article, so the article is ready to grow into on the click.
export default function NewsPage() {
  return (
    <main className={sans.variable}>
      <PageHeader title="News" mark="lem" back="/world" />
      <ul className={styles.grid}>
        {ARTICLES.map((article) => (
          <li key={article.slug}>
            <ViewTransition name={`news-${article.slug}`} share={`news-open news-${article.tint}`} default="none">
              <Link href={`/news/${article.slug}`} prefetch className={styles.card} data-tint={article.tint}>
                <h2 className={styles.title}>{article.title}</h2>
                <p className={styles.summary}>{article.summary}</p>
              </Link>
            </ViewTransition>
          </li>
        ))}
      </ul>
    </main>
  );
}
