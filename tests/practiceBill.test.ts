import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { GET } from "@/app/practice-bill/route";

// signed out: the download is public (owner, 2026-12-10); starting a case with it still needs sign-in
vi.mock("@/lib/server/supabaseAuth", () => ({ getViewer: async () => null }));

describe("practice bill", () => {
  it("returns the fixture bill as a download to a signed-out visitor", async () => {
    const bytes = readFileSync(join(process.cwd(), "fixtures", "documents", "bill-main.png"));
    const res = await GET();
    expect(Buffer.from(await res.arrayBuffer()).equals(bytes)).toBe(true);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="kindred-snap-practice-bill.png"');
    expect(res.headers.get("Cache-Control")).toBe("private, max-age=3600");
  });
});
