import type { Metadata } from "next";
import BackButton from "@/components/BackButton";
import Headphones from "@/components/sound/Headphones";
import WorldPicker from "@/components/world/WorldPicker";
import { sans } from "@/lib/fonts";
import { ZONES } from "@/lib/zones";
import styles from "./world.module.css";

export const metadata: Metadata = {
  title: "World",
  description: "Spin the world and pick a zone: LEM.'s music, news, events and archive.",
};

export default function WorldPage() {
  return (
    <main className={sans.variable}>
      {/* the World has no header: BACK and the music's headphones sit in its top corners */}
      <nav className={styles.corners} aria-label="Page">
        <BackButton parent="/" look="corner" />
        <Headphones />
      </nav>
      <WorldPicker zones={ZONES} />
    </main>
  );
}
