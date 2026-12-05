import type { MetadataRoute } from "next";

/** Night ground. Same value as `--color-night` and `--color-paper` in tokens.css. */
const NIGHT = "#071410";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Kindred Snap",
    short_name: "Snap",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: NIGHT,
    theme_color: NIGHT,
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  };
}
