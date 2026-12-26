import type { Metadata, Viewport } from "next";
import { Mukta, Rozha_One } from "next/font/google";
import type { ReactNode } from "react";
import { VoiceAgent } from "./voice/VoiceAgent";
import "./globals.css";

// Two Indian type families that hold Latin and Devanagari together: signboard letters for titles, a quiet one for text. Next.js serves both from our own site.
const display = Rozha_One({ weight: "400", subsets: ["latin", "devanagari"], variable: "--display" });
const text = Mukta({ weight: ["400", "500", "600", "700"], subsets: ["latin", "devanagari"], variable: "--text" });

export const metadata: Metadata = {
  title: "Twiggy Genie: order food by just saying it",
  description: "Say what you feel like eating. Genie finds dishes that fit your diet, allergies and budget, and orders only when you say yes.",
};
export const viewport: Viewport = { themeColor: "#3a0a22" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${text.variable}`}>
      <body>{children}<VoiceAgent /></body>
    </html>
  );
}
