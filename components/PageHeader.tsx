import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import BackButton from "@/components/BackButton";
import Headphones from "@/components/sound/Headphones";
import styles from "./PageHeader.module.css";

// The bar along the top of the zone pages in the Figma (MUSIC LIBRARY): the INK logo back to the
// start on the left, the page's name in the middle, and a white rule underneath. The Events and
// News frames have the LEM. badge in the logo's place and no rule: that's mark="lem".
// The background music's switch (Home's headphones) sits at the right-hand end (it hides itself in the Music section).
// Give `back` (the page's parent) for a small BACK after the logo, on pages without a BACK of
// their own.
//   <PageHeader title="Music library" back="/world" />
//   <PageHeader title="Events" mark="lem" />
//   <PageHeader title="Events">{/* anything else for the right-hand end */}</PageHeader>
export default function PageHeader({
  title,
  mark = "ink",
  back,
  children,
}: {
  title: string;
  mark?: "ink" | "lem";
  back?: string;
  children?: ReactNode;
}) {
  const lem = mark === "lem";
  const classes = [styles.header, lem && styles.lem, back && styles.withBack].filter(Boolean).join(" ");
  return (
    <header className={classes}>
      <div className={styles.start}>
        <Link href="/" className={styles.home} aria-label={lem ? "LEM., back to the start" : "INK, back to the start"}>
          {/* the art's own size; CSS sets the drawn size, and `sizes` picks the file */}
          {lem ? (
            <Image src="/ui/lem-badge.png" alt="" width={80} height={80} preload />
          ) : (
            <Image src="/ui/ink-logo.png" alt="" width={2568} height={768} sizes="148px" preload />
          )}
        </Link>
        {back && <BackButton parent={back} look="corner" />}
      </div>
      <h1 className={styles.title}>{title}</h1>
      <div className={styles.end}>
        {children}
        <Headphones />
      </div>
    </header>
  );
}
