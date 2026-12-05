import type { Metadata, Viewport } from "next";
import { Atkinson_Hyperlegible_Mono, Instrument_Serif, Plus_Jakarta_Sans } from "next/font/google";
import "./globals.css";

// Display is Instrument Serif at 400 (italic only where the markup already emphasizes). Body is Plus Jakarta Sans.
// next/font self-hosts both at build, so the page does not call Google at runtime.
const display = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  variable: "--font-serif",
  display: "swap",
});

const sans = Plus_Jakarta_Sans({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  variable: "--font-sans",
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
    statusBarStyle: "black",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  // Never lock zoom: older adults pinch to read.
  maximumScale: 5,
  // Night ground, the same value as --color-night in tokens.css.
  themeColor: "#071410",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${hyperlegibleMono.variable}`}>
      <body className="min-h-dvh bg-background font-sans text-foreground antialiased">{children}</body>
    </html>
  );
}
