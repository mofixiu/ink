"use client";

import { useRouter } from "next/navigation";
import type { MouseEvent } from "react";
import PixelButton from "@/components/PixelButton";
import styles from "./BackButton.module.css";

// BACK: the yellow pixel button from the Events and News frames. It goes back to the page you
// were really on before, through the browser's history, so that page is just as you left it (the
// globe where you turned it, the News cards…). If you didn't come from another page of the site
// (you opened this one from a link, a bookmark or a new tab), it goes up to `parent` instead, so
// it never leaves the site.
//   <BackButton parent="/world" />                       the big BACK under a page (Events, articles)
//   <BackButton parent="/" look="corner" />              the small one in a header or corner
//
// "Did you come from another page of the site" is the Navigation API's canGoBack: there's an
// earlier history entry from this site. Browsers without it go up to `parent`.

type NavigationLike = { canGoBack?: boolean };

function cameFromThisSite() {
  const navigation = (window as Window & { navigation?: NavigationLike }).navigation;
  return navigation?.canGoBack === true;
}

export default function BackButton({
  parent,
  look = "page",
  className,
}: {
  /** where BACK goes when there's no earlier page of the site to go back to */
  parent: string;
  look?: "page" | "corner";
  className?: string;
}) {
  const router = useRouter();

  function onClick(event: MouseEvent<HTMLAnchorElement>) {
    // Cmd/Ctrl-click still opens the parent page in a new tab
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    if (!cameFromThisSite()) return; // the link goes up to `parent`
    event.preventDefault();
    router.back();
  }

  const classes = [look === "corner" ? styles.corner : styles.page, className].filter(Boolean).join(" ");
  return (
    <PixelButton href={parent} size={look === "corner" ? "sm" : "md"} className={classes} onClick={onClick}>
      {look === "corner" ? (
        <>
          <span className={styles.arrow} aria-hidden="true">
            &lt;
          </span>
          <span className={styles.word}>Back</span>
        </>
      ) : (
        "Back"
      )}
    </PixelButton>
  );
}
