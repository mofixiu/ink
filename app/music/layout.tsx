import type { ReactNode } from "react";
import { PauseBackgroundMusic } from "@/components/sound/BackgroundMusic";

// The Music section plays its own records, so the site's background music is held paused for as
// long as any page in here is open, and carries on (if it was on) once you leave.
export default function MusicLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <PauseBackgroundMusic />
      {children}
    </>
  );
}
