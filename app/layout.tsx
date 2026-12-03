import type { Metadata, Viewport } from "next";
import { Silkscreen } from "next/font/google";
import Starfield from "@/components/Starfield";
import BackgroundMusic from "@/components/sound/BackgroundMusic";
import "./globals.css";

// The pixel type on every Figma frame.
const pixel = Silkscreen({
  weight: ["400", "700"],
  subsets: ["latin"],
  variable: "--font-pixel",
  display: "swap",
});

export const metadata: Metadata = {
  title: { default: "INK", template: "%s · INK" },
  description: "INK, from Ink Lab Inc.: LEM.'s music, events, news and archive. Press start.",
  applicationName: "INK",
};

export const viewport: Viewport = {
  themeColor: "#000000",
  colorScheme: "dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={pixel.variable}>
      {/* Browser extensions (ColorZilla, Grammarly…) add attributes to <body> before React loads;
          this stops React flagging them. It only covers <body>'s own attributes. */}
      <body suppressHydrationWarning>
        {/* The stars sit behind every page, so they carry on across navigation. */}
        <Starfield />
        {/* So does the background music: one player for the whole visit. */}
        <BackgroundMusic>{children}</BackgroundMusic>
      </body>
    </html>
  );
}
