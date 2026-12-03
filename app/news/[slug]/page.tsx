import type { Metadata } from "next";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense, ViewTransition } from "react";
import BackButton from "@/components/BackButton";
import PageHeader from "@/components/PageHeader";
import { sans } from "@/lib/fonts";
import { ARTICLES, findArticle } from "@/lib/news";
import { RELEASES } from "@/lib/releases";
import styles from "./article.module.css";

// Every article is built ahead of time; an address that isn't one of them is the not-found page.
export function generateStaticParams() {
  return ARTICLES.map((article) => ({ slug: article.slug }));
}

export async function generateMetadata({ params }: PageProps<"/news/[slug]">): Promise<Metadata> {
  const article = findArticle((await params).slug);
  return article ? { title: article.title, description: article.summary } : {};
}

/** "2026-02-25" → "25 February 2026" */
function longDate(iso: string) {
  return new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

// An article, opened from its card on /news: the card's box, grown to a page (the same named
// view transition), with the article in it, and BACK underneath, as on Events (back to the page
// you came from, or to the cards).
// The header is the same for every article; the article itself depends on the address, so it's
// read inside <Suspense> (the cards prefetch it, so it's there as soon as one is opened).
export default function ArticlePage({ params }: PageProps<"/news/[slug]">) {
  return (
    <main className={sans.variable}>
      <PageHeader title="News" mark="lem" />
      <Suspense>
        <Article params={params} />
      </Suspense>
    </main>
  );
}

async function Article({ params }: Pick<PageProps<"/news/[slug]">, "params">) {
  const article = findArticle((await params).slug);
  if (!article) notFound();
  const release = article.release && RELEASES.find((r) => r.slug === article.release?.slug);

  return (
    <div className={styles.page}>
      <ViewTransition name={`news-${article.slug}`} share={`news-open news-${article.tint}`} default="none">
        <article className={styles.article} data-tint={article.tint}>
          <p className={styles.meta}>
            <span>{article.topic}</span>
            {article.date && <time dateTime={article.date}>{longDate(article.date)}</time>}
            <span>From the team</span>
          </p>
          <h2 className={styles.title}>{article.title}</h2>

          {article.image && (
            <Image
              className={styles.image}
              src={article.image.src}
              alt={article.image.alt}
              width={article.image.width}
              height={article.image.height}
              sizes="(max-width: 960px) 100vw, 880px"
            />
          )}

          <p className={styles.lede}>{article.summary}</p>
          {article.body.map((paragraph) => (
            <p key={paragraph} className={styles.body}>
              {paragraph}
            </p>
          ))}

          <dl className={styles.facts}>
            {article.facts.map((fact) => (
              <div key={fact.label} className={styles.fact}>
                <dt>{fact.label}</dt>
                <dd>{fact.value}</dd>
              </div>
            ))}
          </dl>

          {article.release && release && (
            <aside className={styles.release} aria-label={article.release.heading}>
              <Image
                className={styles.cover}
                src={release.cover}
                alt={`${release.title} cover`}
                width={128}
                height={128}
                unoptimized
              />
              <div className={styles.about}>
                <h3 className={styles.releaseHeading}>{article.release.heading}</h3>
                <p className={styles.releaseTitle}>{release.title}</p>
                <p className={styles.releaseMeta}>
                  {release.artist} · {release.kind} · {release.tracks.length} tracks ·{" "}
                  <time dateTime={release.released}>{longDate(release.released)}</time>
                </p>
                <ol className={styles.tracks}>
                  {release.tracks.map((track) => (
                    <li key={track.title}>{track.title}</li>
                  ))}
                </ol>
                <Link href="/music" className={styles.listen}>
                  Hear it in the Music library&nbsp;&gt;
                </Link>
              </div>
            </aside>
          )}
        </article>
      </ViewTransition>

      <BackButton parent="/news" />
    </div>
  );
}
