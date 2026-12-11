import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import { GET, HEAD, POST } from "@/app/private/[[...rest]]/route";

/** Private mode is gone: /private and every path under it answer 303 to Home, never the flow and never a 404. */
describe("/private", () => {
  for (const path of ["/private", "/private/", "/private/result", "/private/a/b?x=1"]) {
    it(`${path} goes to Home`, async () => {
      for (const handler of [GET, HEAD, POST]) {
        const res = handler(new NextRequest("https://snap.kindred-ai.dev" + path, { method: handler === POST ? "POST" : "GET" }));
        expect(res.status).toBe(303);
        expect(res.headers.get("location")).toBe("https://snap.kindred-ai.dev/");
      }
    });
  }
});
