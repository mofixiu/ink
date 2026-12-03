import Image from "next/image";
import PixelButton from "@/components/PixelButton";
import Headphones from "@/components/sound/Headphones";
import styles from "./not-found.module.css";

// Any address that isn't built yet (or never will be) lands here.
export default function NotFound() {
  return (
    <main className={styles.page}>
      <Headphones className={styles.music} />
      <Image src="/ui/ink-logo.png" alt="INK" width={2568} height={768} sizes="296px" className={styles.logo} preload />
      <h1 className={styles.title}>This zone isn&rsquo;t open yet</h1>
      <p className={styles.note}>Head back to the start and pick another.</p>
      <PixelButton href="/" size="md">
        Back to start
      </PixelButton>
    </main>
  );
}
