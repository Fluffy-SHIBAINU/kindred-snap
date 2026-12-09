import type { MetadataRoute } from "next";

/** Cream ground. Same value as `--color-paper` in tokens.css. */
const CREAM = "#fff6e4";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Kindred Snap",
    short_name: "Snap",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: CREAM,
    theme_color: CREAM,
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
