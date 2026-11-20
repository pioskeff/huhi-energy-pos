import type { Metadata, Viewport } from "next";
import { LaunchIntro } from "@/components/launch-intro";
import "./globals.css";

export const metadata: Metadata = {
  title: "HUHI Energy | Smart POS",
  description: "HUHI Energy point of sale, cylinder inventory and reporting.",
  applicationName: "HUHI Energy POS",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "HUHI Energy",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  themeColor: "#e31e24",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}<LaunchIntro /></body></html>;
}
