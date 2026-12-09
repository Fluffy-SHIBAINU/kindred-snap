import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { GET } from "@/app/practice-bill/route";

describe("practice bill", () => {
  it("returns the fixture bill as a download", async () => {
    const bytes = readFileSync(join(process.cwd(), "fixtures", "documents", "bill-main.png"));
    const res = await GET();
    expect(Buffer.from(await res.arrayBuffer()).equals(bytes)).toBe(true);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(res.headers.get("Content-Disposition")).toBe('attachment; filename="kindred-snap-practice-bill.png"');
    expect(res.headers.get("Cache-Control")).toBe("public, max-age=3600");
  });
});
