import type { Metadata, Viewport } from "next";
import { Anek_Latin } from "next/font/google";
import type { ReactNode } from "react";
import { VoiceAgent } from "./voice/VoiceAgent";
import "./globals.css";

// An Indian type family with a width axis: wide for titles, normal for text. Next.js serves it from our own site.
const text = Anek_Latin({ subsets: ["latin"], axes: ["wdth"], variable: "--text" });

export const metadata: Metadata = {
  title: "Twiggy Genie: food that follows your rules",
  description: "Say what you feel like eating. Genie finds dishes that fit your diet, allergies and budget, and orders only when you say yes.",
};
export const viewport: Viewport = { themeColor: "#ffffff" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={text.variable} data-scroll-behavior="smooth">
      <body>{children}<VoiceAgent /></body>
    </html>
  );
}
