import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import manifest from "@/app/manifest";

it("describes the home-screen app", () => {
  expect(manifest()).toEqual({
    name: "Kindred Snap",
    short_name: "Snap",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#fff6e4",
    theme_color: "#fff6e4",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
    ],
  });
});

/** Width, height and colour type from the PNG IHDR. Colour type 2 is opaque RGB. */
function pngHeader(relative: string) {
  const buf = readFileSync(join(process.cwd(), relative));
  expect(buf.subarray(0, 8).toString("hex")).toBe("89504e470d0a1a0a");
  expect(buf.toString("ascii", 12, 16)).toBe("IHDR");
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20), colorType: buf[25] };
}

it("ships the three home-screen PNGs at the stated sizes", () => {
  expect(pngHeader("src/app/apple-icon.png")).toEqual({ width: 180, height: 180, colorType: 2 });
  expect(pngHeader("public/icon-192.png")).toEqual({ width: 192, height: 192, colorType: 2 });
  expect(pngHeader("public/icon-512.png")).toEqual({ width: 512, height: 512, colorType: 2 });
});
