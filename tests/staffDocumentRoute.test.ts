import { existsSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/staff/documents/[id]/route";
import { MemoryStore, type Store } from "@/lib/adapters/store";
import type { Document } from "@/lib/types";

/**
 * The staff document image route. Only staff get a file, only a .png, and only one inside fixtures/documents;
 * every other request gets the same 404.
 */

vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection: async () => {} }));
// never a real Supabase client: the tests do not touch the network
vi.mock("@/lib/server/supabaseAuth", () => ({ supabaseSession: async () => null, getViewer: async () => null }));

let store: Store;
let savedBypass: string | undefined;

const get = (id: string) => GET(new Request("http://x"), { params: Promise.resolve({ id }) });

/** Stores a document with this file name and returns its id. */
async function doc(id: string, fileName: string): Promise<string> {
  const d: Document = { id, caseId: "c1", kind: "bill", fileName, pages: 1, fields: [], status: "readable", uploadedAt: "2026-11-09T05:00:00.000Z" };
  await store.documents.put(d);
  return id;
}

beforeEach(() => {
  savedBypass = process.env.STAFF_BYPASS;
  process.env.STAFF_BYPASS = "1";
  const g = globalThis as typeof globalThis & { __snapSeeded?: Promise<void> };
  store = new MemoryStore();
  g.__snapStore = store;
  g.__snapSeeded = Promise.resolve();
});

afterEach(() => {
  if (savedBypass === undefined) delete process.env.STAFF_BYPASS;
  else process.env.STAFF_BYPASS = savedBypass;
});

describe("GET /staff/documents/[id]", () => {
  it("is 404 for anyone who is not staff, even for a valid document", async () => {
    const id = await doc("d-valid", "bill-main.png");
    delete process.env.STAFF_BYPASS;
    expect((await get(id)).status).toBe(404);
  });

  it("is 404 for an unknown id", async () => {
    expect((await get("no-such-document")).status).toBe(404);
  });

  it("is 404 for a file that is not a .png, though it exists", async () => {
    expect(existsSync("fixtures/documents/bill-main-exif.jpg")).toBe(true);
    expect((await get(await doc("d-jpg", "bill-main-exif.jpg"))).status).toBe(404);
  });

  it("is 404 for a stored path that points outside fixtures/documents", async () => {
    const outside = "../../docs/mocks/png/L01-Landing.png";
    // the file is real: only the route's own check keeps it from being served
    expect(existsSync("fixtures/documents/" + outside)).toBe(true);
    expect((await get(await doc("d-outside", outside))).status).toBe(404);
  });

  it("is 404 for a .png that is not there", async () => {
    expect((await get(await doc("d-missing", "missing.png"))).status).toBe(404);
  });

  it("streams the fixture image to staff, uncached", async () => {
    const res = await get(await doc("d-valid", "bill-main.png"));
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("image/png");
    expect(res.headers.get("Cache-Control")).toBe("private, no-store");
    expect((await res.arrayBuffer()).byteLength).toBeGreaterThan(0);
  });
});
