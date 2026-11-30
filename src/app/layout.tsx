import type { Metadata, Viewport } from "next";
import { AndroidInstallProvider } from "@/components/android-install";
import { ConnectionNotice } from "@/components/connection-notice";
import { LaunchIntro } from "@/components/launch-intro";
import "./globals.css";
import "./workspace.css";

export const metadata: Metadata = {
  title: "HUHI Energy | Smart POS",
  description: "HUHI Energy point of sale, cylinder inventory and reporting.",
  applicationName: "HUHI Energy POS",
  manifest: "/manifest.webmanifest",
};

export const viewport: Viewport = {
  themeColor: "#e31e24",
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body><AndroidInstallProvider><ConnectionNotice />{children}</AndroidInstallProvider><LaunchIntro /></body></html>;
}
