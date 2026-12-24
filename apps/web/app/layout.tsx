import type { Metadata, Viewport } from "next";
import { Anek_Latin, Shrikhand } from "next/font/google";
import type { ReactNode } from "react";
import "./globals.css";

// Both are Indian type designs. Next.js serves them from our own site.
const display = Shrikhand({ weight: "400", subsets: ["latin"], variable: "--display" });
const text = Anek_Latin({ subsets: ["latin"], variable: "--text" });

export const metadata: Metadata = {
  title: "Twiggy Genie: open the dabba, make a wish",
  description: "Say what you feel like eating. Genie finds it, respects your diet, allergies and budget, and orders only when you say yes.",
};
export const viewport: Viewport = { themeColor: "#ffb612" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${text.variable}`}>
      <body>{children}</body>
    </html>
  );
}
