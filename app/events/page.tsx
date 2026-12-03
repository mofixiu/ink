import type { Metadata } from "next";
import BackButton from "@/components/BackButton";
import PageHeader from "@/components/PageHeader";
import styles from "./events.module.css";

export const metadata: Metadata = {
  title: "Events",
  description: "LEM.'s live shows, meetups and drops. This zone is locked for now.",
};

// The Events frame: the zone is locked. A yellow padlock, LOCKED, and BACK (to the page you came
// from, or the globe).
export default function EventsPage() {
  return (
    <main>
      <PageHeader title="Events" mark="lem" />
      <section className={styles.locked}>
        {/* the padlock in the frame's pixels: a 16×13 shackle with a 6-wide hole, on a 24×20 body */}
        <svg className={styles.lock} viewBox="0 0 24 33" shapeRendering="crispEdges" aria-hidden="true">
          <path d="M4 0h16v13h-5V5H9v8H4z" />
          <rect x="0" y="13" width="24" height="20" />
        </svg>
        <p className={styles.state}>Locked</p>
        <BackButton parent="/world" />
      </section>
    </main>
  );
}
