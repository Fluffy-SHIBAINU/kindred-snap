import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
vi.mock("next/cache", () => ({ refresh: () => {} }));
vi.mock("next/navigation", () => ({
  redirect: () => { throw new Error("NEXT_REDIRECT"); },
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
}));

import { resetDemoAction } from "@/app/demo/actions";
import { MemoryStore } from "@/lib/adapters/store/index";
import { getServerStore } from "@/lib/server/store";

const g = globalThis as typeof globalThis & { __snapStore?: unknown; __snapSeeded?: unknown };
const demoControls = process.env.DEMO_CONTROLS;

beforeEach(() => {
  g.__snapStore = undefined;
  g.__snapSeeded = undefined;
});

afterEach(() => {
  vi.restoreAllMocks();
  if (demoControls === undefined) delete process.env.DEMO_CONTROLS;
  else process.env.DEMO_CONTROLS = demoControls;
});

describe("the server store's demo seed", () => {
  it("is tried again after a failure instead of failing every later call", async () => {
    const store = new MemoryStore();
    g.__snapStore = store;
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(store.cases, "get").mockRejectedValueOnce(new Error("boom"));

    await expect(getServerStore()).rejects.toThrow("boom");

    expect(await getServerStore()).toBe(store);
    expect((await store.cases.get("demo"))?.state).toBe("ready_to_send");
  });

  it("runs again on the new store after a demo reset", async () => {
    process.env.DEMO_CONTROLS = "1";
    const before = await getServerStore();

    await resetDemoAction();

    expect(g.__snapStore).toBeDefined();
    expect(g.__snapStore).not.toBe(before);
    expect((await (g.__snapStore as MemoryStore).cases.get("demo"))?.state).toBe("ready_to_send");
  });
});
