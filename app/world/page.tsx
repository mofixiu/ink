import type { Metadata } from "next";
import { Space_Grotesk } from "next/font/google";
import WorldPicker from "@/components/world/WorldPicker";
import { ZONES } from "@/lib/zones";

// The plain type under each zone's name on the World banner. Everything else is Silkscreen.
const sans = Space_Grotesk({
  weight: ["400"],
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

export const metadata: Metadata = {
  title: "World",
  description: "Spin the world and pick a zone: LEM.'s music, news, events and archive.",
};

export default function WorldPage() {
  return (
    <main className={sans.variable}>
      <WorldPicker zones={ZONES} />
    </main>
  );
}
