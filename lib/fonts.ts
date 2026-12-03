import { Space_Grotesk } from "next/font/google";

// The plain type in the Figma: the line under a zone's name on the World banner, and the words on
// the News cards and articles. Everything else is Silkscreen (app/layout.tsx). Put `sans.variable`
// on a page's <main> and use var(--font-sans) inside it.
export const sans = Space_Grotesk({
  weight: ["400"],
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});
