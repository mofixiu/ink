import Image from "next/image";

// Placeholder until the title screen lands (it's on the home-and-music branch).
export default function Home() {
  return (
    <main style={{ display: "grid", placeItems: "center", minHeight: "100dvh", padding: 16 }}>
      <Image src="/ui/ink-logo.png" alt="INK" width={684} height={205} preload style={{ width: "min(684px, 86vw)", height: "auto" }} />
    </main>
  );
}
