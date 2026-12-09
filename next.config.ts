import type { NextConfig } from "next";
import { contentSecurityPolicy } from "./src/lib/csp";

const nextConfig: NextConfig = {
  // development prints each Server Function call with its arguments; private mode's one action takes the dropped pages
  logging: { serverFunctions: false },
  // one policy on every route (docs/features/snap-incognito.md §9); the private route also sends no referrer and is never cached
  async headers() {
    return [
      // camera=(self) is written out because Snap's photo button needs it; clipboard-write and web-share are left unset because the letters page copies and shares
      { source: "/(.*)", headers: [{ key: "Content-Security-Policy", value: contentSecurityPolicy(process.env.NODE_ENV !== "production") }, { key: "X-Content-Type-Options", value: "nosniff" }, { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" }] },
      { source: "/private", headers: [{ key: "Referrer-Policy", value: "no-referrer" }, { key: "Cache-Control", value: "no-store" }] },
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
