import type { NextConfig } from "next";
import { contentSecurityPolicy } from "./src/lib/csp";

const nextConfig: NextConfig = {
  // Playwright runs a second `next dev` (FAST_SCAN on, port 3104); Next allows one dev server per build folder
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  // development prints each Server Function call with its arguments; the upload action takes a bill photo
  logging: { serverFunctions: false },
  // one policy on every route (docs/features/snap-incognito.md §9)
  async headers() {
    return [
      // camera=(self) is written out because Snap's photo button needs it; clipboard-write and web-share are left unset because the letters page copies and shares
      { source: "/(.*)", headers: [{ key: "Content-Security-Policy", value: contentSecurityPolicy(process.env.NODE_ENV !== "production") }, { key: "X-Content-Type-Options", value: "nosniff" }, { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" }] },
    ];
  },
  /* config options here */
  cacheComponents: true,
  // fixtures are read at runtime (demo bill, fixture extractor); make sure the serverless bundle carries them
  outputFileTracingIncludes: { "/**": ["./fixtures/**/*"] },
  // uploads: a phone photo of a bill plus multipart overhead
  experimental: { serverActions: { bodySizeLimit: "8mb" } },
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
