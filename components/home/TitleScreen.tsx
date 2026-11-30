"use client";

import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useEffectEvent, useRef, type MouseEvent } from "react";
import PixelButton from "@/components/PixelButton";
import styles from "./TitleScreen.module.css";

// Where START goes: the globe hub ("Spin the world, pick a zone").
const START_HREF = "/world";

// How long the prompt blinks fast after START before the globe loads, like an arcade cabinet.
const START_DELAY_MS = 520;

export default function TitleScreen() {
  const router = useRouter();
  const screen = useRef<HTMLElement>(null);
  const timer = useRef<number | undefined>(undefined);

  function start() {
    const el = screen.current;
    if (!el || el.dataset.starting) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      router.push(START_HREF);
      return;
    }
    el.dataset.starting = "true";
    timer.current = window.setTimeout(() => router.push(START_HREF), START_DELAY_MS);
  }

  function onStartClick(event: MouseEvent<HTMLAnchorElement>) {
    // Cmd/Ctrl-click still opens the globe in a new tab.
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return;
    event.preventDefault();
    start();
  }

  // Enter or Space anywhere on the title screen presses START, unless a link or button has focus.
  const onKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
    if (event.key !== "Enter" && event.key !== " ") return;
    const target = event.target as HTMLElement | null;
    if (target?.closest?.("a, button, input, textarea, select, [contenteditable]")) return;
    event.preventDefault();
    start();
  });

  useEffect(() => {
    const el = screen.current;
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.clearTimeout(timer.current);
      // The page stays mounted (hidden) after leaving, so coming back starts it fresh.
      if (el) delete el.dataset.starting;
    };
  }, []);

  return (
    <main ref={screen} className={styles.screen}>
      <Image className={styles.badge} src="/ui/lem-badge.png" alt="LEM." width={80} height={80} preload />

      <Link href="/music" className={styles.headphones} aria-label="Music library" title="Music library">
        <Image src="/ui/headphones.png" alt="" width={62} height={62} />
      </Link>

      <div className={styles.centre}>
        <h1 className={styles.logo}>
          <span className="visually-hidden">INK</span>
          {/* the art has transparent margins: the Figma shows it 128.8% wide, nudged left, in a 684×263 box */}
          <Image src="/ui/ink-logo.png" alt="" width={2568} height={768} sizes="(max-width: 760px) 115vw, 881px" preload />
        </h1>

        <PixelButton href={START_HREF} size="lg" className={styles.start} onClick={onStartClick}>
          Start
        </PixelButton>

        <p className={styles.prompt} aria-hidden="true">
          Press start to continue
        </p>
      </div>
    </main>
  );
}
