import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "HUHI Energy | Smart POS",
  description: "HUHI Energy point of sale, cylinder inventory and reporting.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return <html lang="en"><body>{children}</body></html>;
}
