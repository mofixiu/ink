import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import styles from "./PageHeader.module.css";

// The bar along the top of the zone pages in the Figma (MUSIC LIBRARY): the INK logo back to the
// start on the left, the page's name in the middle, and a white rule underneath.
//   <PageHeader title="Music library" />
//   <PageHeader title="Events">{/* anything for the right-hand end */}</PageHeader>
export default function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className={styles.header}>
      <Link href="/" className={styles.home} aria-label="INK, back to the start">
        {/* the art's own size; CSS sets the drawn size, and `sizes` picks the file */}
        <Image src="/ui/ink-logo.png" alt="" width={2568} height={768} sizes="148px" preload />
      </Link>
      <h1 className={styles.title}>{title}</h1>
      <div className={styles.end}>{children}</div>
    </header>
  );
}
