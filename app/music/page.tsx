import type { Metadata } from "next";
import PageHeader from "@/components/PageHeader";
import MusicLibrary from "@/components/music/MusicLibrary";
import { RELEASES } from "@/lib/releases";

export const metadata: Metadata = {
  title: "Music library",
  description: "LEM.'s records. Pull one out and put it on the turntable.",
};

export default function MusicPage() {
  return (
    <main>
      <PageHeader title="Music library" back="/world" />
      <MusicLibrary releases={RELEASES} />
    </main>
  );
}
