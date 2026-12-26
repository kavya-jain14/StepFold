import type { Metadata } from "next";
import type { ReactNode } from "react";
import localFont from "next/font/local";
import "./globals.css";

const bodyFont = localFont({ src: [
  { path: "./fonts/bricolage-regular.ttf", weight: "400" },
  { path: "./fonts/bricolage-bold.ttf", weight: "700" },
], variable: "--font-body", display: "swap" });
const displayFont = localFont({ src: "./fonts/fraunces-bold.ttf", weight: "700", variable: "--font-display", display: "swap" });

export const metadata: Metadata = {
  title: "STEPFOLD",
  description: "Local-first workflow automation.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return <html lang="en" className={`${bodyFont.variable} ${displayFont.variable}`}><body>{children}</body></html>;
}
