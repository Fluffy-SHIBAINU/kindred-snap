import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible_Mono, Caveat, Fraunces, Inter_Tight } from "next/font/google";
import { Springs } from "@/components/snap/Springs";
import "./globals.css";

// Headings are Fraunces. Body and controls are Inter Tight. Accent words are Caveat.
// Amounts stay on Atkinson Hyperlegible Mono. next/font self-hosts these, so the page does not call Google at runtime.
const display = Fraunces({
  subsets: ["latin"],
  weight: ["500", "700"],
  variable: "--font-serif",
  display: "swap",
});

const sans = Inter_Tight({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-sans",
  display: "swap",
});

const accent = Caveat({
  subsets: ["latin"],
  weight: ["600", "700"],
  variable: "--font-caveat",
  display: "swap",
});

const hyperlegibleMono = Atkinson_Hyperlegible_Mono({
  subsets: ["latin"],
  weight: ["400", "500"],
  variable: "--font-mono",
  display: "swap",
  // next/font has no fallback metrics for this family yet; skip the synthetic fallback instead of warning.
  adjustFontFallback: false,
});

export const metadata: Metadata = {
  title: "Kindred Snap",
  description:
    "Snap the bill once. Kindred investigates, prepares the right request, asks for one approval, and tracks the case to a documented resolution.",
  appleWebApp: {
    capable: true,
    title: "Snap",
    statusBarStyle: "default",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Never lock zoom: older adults pinch to read.
  maximumScale: 5,
  // Cream ground, the same value as --color-paper in tokens.css.
  themeColor: "#fff6e4",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${accent.variable} ${hyperlegibleMono.variable}`}>
      <body className="min-h-dvh bg-background font-sans text-foreground antialiased">
        {children}
        <Springs />
      </body>
    </html>
  );
}
