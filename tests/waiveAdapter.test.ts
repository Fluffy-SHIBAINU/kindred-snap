import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CCN as CCN_FORMAT, FakeWaive, getWaive, LiveWaive, readSheet, syntheticHeld, syntheticSheet } from "@/lib/adapters/waive";
import { readSheet as readRulesSheet } from "@/lib/fastScan/sheet";

// Synthetic sheets only: a fictional hospital, no real policy figures.
const CCN = "990001";

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const live = (res: Response | Error) => {
  const fetchFn = vi.fn(async () => {
    if (res instanceof Error) throw res;
    return res;
  });
  return { waive: new LiveWaive("https://waive.example.test/", fetchFn as unknown as typeof fetch), fetchFn };
};

describe("readSheet", () => {
  it("reads a published sheet: ccn, state, version, second check, and the eligibility body untouched", () => {
    const body = syntheticSheet(CCN, 3, "MA", { kind: "person" });
    const got = readSheet(CCN, body);
    expect(got).toEqual({
      ok: true,
      sheet: { ccn: CCN, state: "MA", version: 3, held: false, secondCheck: { kind: "person", publishedVersion: 3 }, eligibility: body.eligibility },
    });
  });

  it("a sheet with no second_check (Waive's release line serves none) reads null", () => {
    const got = readSheet(CCN, syntheticSheet(CCN, 1, "MA"));
    expect(got.ok && got.sheet.secondCheck).toBeNull();
  });

  it("reads a held sheet: no version, no figures", () => {
    expect(readSheet(CCN, syntheticHeld(CCN, "MA"))).toEqual({
      ok: true,
      sheet: { ccn: CCN, state: "MA", version: null, held: true, secondCheck: null, eligibility: null },
    });
  });

  it("refuses anything else as an error: another hospital's sheet, no version, a draft, not an object", () => {
    expect(readSheet(CCN, syntheticSheet("990002", 1, "MA"))).toEqual({ ok: false, reason: "error" });
    expect(readSheet(CCN, syntheticHeld("990002", "MA"))).toEqual({ ok: false, reason: "error" });
    expect(readSheet(CCN, { ...syntheticSheet(CCN, 1, "MA"), version: "1" })).toEqual({ ok: false, reason: "error" });
    expect(readSheet(CCN, { ...syntheticSheet(CCN, 1, "MA"), version: 0 })).toEqual({ ok: false, reason: "error" });
    expect(readSheet(CCN, { ...syntheticSheet(CCN, 1, "MA"), status: "draft" })).toEqual({ ok: false, reason: "error" });
    expect(readSheet(CCN, null)).toEqual({ ok: false, reason: "error" });
    expect(readSheet(CCN, [])).toEqual({ ok: false, reason: "error" });
  });
});

describe("LiveWaive", () => {
  it("reads GET <base>/atlas/<ccn>.json with no cache and no redirect followed", async () => {
    const { waive, fetchFn } = live(json(syntheticSheet(CCN, 2, "TX")));
    const got = await waive.fetchSheet(CCN);
    expect(got.ok && got.sheet.version).toBe(2);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    const [url, init] = fetchFn.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://waive.example.test/atlas/${CCN}.json`);
    expect(init).toMatchObject({ cache: "no-store", redirect: "manual" });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("a 404 is missing", async () => {
    expect(await live(new Response("<html>Not found</html>", { status: 404 })).waive.fetchSheet(CCN)).toEqual({ ok: false, reason: "missing" });
  });

  it("a thrown fetch (network, timeout) and a 5xx are unreachable", async () => {
    expect(await live(new TypeError("fetch failed")).waive.fetchSheet(CCN)).toEqual({ ok: false, reason: "unreachable" });
    expect(await live(new DOMException("timed out", "TimeoutError")).waive.fetchSheet(CCN)).toEqual({ ok: false, reason: "unreachable" });
    expect(await live(new Response("", { status: 503 })).waive.fetchSheet(CCN)).toEqual({ ok: false, reason: "unreachable" });
  });

  it("a sign-in wall (redirect, 401, 403) or a page that is not JSON is an error, never a sheet", async () => {
    expect(await live(new Response(null, { status: 302, headers: { location: "https://id.example.test/" } })).waive.fetchSheet(CCN)).toEqual({ ok: false, reason: "error" });
    expect(await live(new Response("", { status: 401 })).waive.fetchSheet(CCN)).toEqual({ ok: false, reason: "error" });
    expect(await live(new Response("", { status: 403 })).waive.fetchSheet(CCN)).toEqual({ ok: false, reason: "error" });
    expect(await live(new Response("<html>Sign in</html>", { status: 200 })).waive.fetchSheet(CCN)).toEqual({ ok: false, reason: "error" });
  });

  it("checks the ccn before it goes into the URL", async () => {
    const { waive, fetchFn } = live(json(syntheticSheet(CCN, 1, "TX")));
    expect(await waive.fetchSheet("../admin")).toEqual({ ok: false, reason: "error" });
    expect(await waive.fetchSheet("99000")).toEqual({ ok: false, reason: "error" });
    expect(fetchFn).not.toHaveBeenCalled();
  });

  it("with no base URL every read is unreachable and nothing is fetched", async () => {
    const fetchFn = vi.fn();
    expect(await new LiveWaive(undefined, fetchFn as unknown as typeof fetch).fetchSheet(CCN)).toEqual({ ok: false, reason: "unreachable" });
    expect(await new LiveWaive("", fetchFn as unknown as typeof fetch).fetchSheet(CCN)).toEqual({ ok: false, reason: "unreachable" });
    expect(fetchFn).not.toHaveBeenCalled();
  });
});

describe("FakeWaive", () => {
  it("serves synthetic bodies through the same reader, and a hospital it does not hold is missing", async () => {
    const fake = new FakeWaive({ [CCN]: { body: syntheticSheet(CCN, 4, "TX") }, "990003": "unreachable" });
    const got = await fake.fetchSheet(CCN);
    expect(got.ok && got.sheet.version).toBe(4);
    expect(await fake.fetchSheet("990003")).toEqual({ ok: false, reason: "unreachable" });
    expect(await fake.fetchSheet("990009")).toEqual({ ok: false, reason: "missing" });
    expect(fake.asked).toEqual([CCN, "990003", "990009"]);
  });
});

describe("getWaive", () => {
  afterEach(() => {
    globalThis.__snapWaive = undefined;
  });

  it("is the live adapter on WAIVE_URL, and the test override when one is set", () => {
    expect(getWaive({ WAIVE_URL: "https://waive.example.test" })).toBeInstanceOf(LiveWaive);
    const fake = new FakeWaive();
    globalThis.__snapWaive = fake;
    expect(getWaive({ WAIVE_URL: "https://waive.example.test" })).toBe(fake);
  });
});

describe("fixtures/hospital-list.json", () => {
  it("names its source and date, and every hospital's number passes the adapter's check, once", () => {
    const list = JSON.parse(readFileSync("fixtures/hospital-list.json", "utf8")) as { source: string; retrieved: string; count: number; hospitals: Array<Record<string, string>> };
    expect(list.source).toContain("https://data.cms.gov/");
    expect(list.retrieved).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(list.hospitals).toHaveLength(list.count);
    for (const h of list.hospitals) {
      expect(Object.keys(h).sort()).toEqual(["ccn", "city", "name", "state"]);
      expect(h.ccn).toMatch(CCN_FORMAT);
      expect(h.state).toMatch(/^[A-Z]{2}$/);
    }
    expect(new Set(list.hospitals.map((h) => h.ccn)).size).toBe(list.count);
  });
});

describe("the programs section passes through for the rules engine", () => {
  const PROGRAMS = { presumptive: { value: ["Synthetic Food Program"], quote: "Members of the Synthetic Food Program qualify.", source_id: "s1", checked_on: "2026-12-01" } };
  const withPrograms = () => ({ ...syntheticSheet(CCN, 2, "TX"), programs: PROGRAMS });

  it("a published sheet with programs.presumptive comes out with that section intact, live and fake alike", async () => {
    const got = readSheet(CCN, withPrograms());
    expect(got.ok && got.sheet.programs).toEqual(PROGRAMS);
    const fromLive = await live(json(withPrograms())).waive.fetchSheet(CCN);
    expect(fromLive.ok && fromLive.sheet.programs).toEqual(PROGRAMS);
    const fromFake = await new FakeWaive({ [CCN]: { body: withPrograms() } }).fetchSheet(CCN);
    expect(fromFake.ok && fromFake.sheet.programs).toEqual(PROGRAMS);
  });

  it("a sheet without programs comes out with no programs key", () => {
    const got = readSheet(CCN, syntheticSheet(CCN, 2, "TX"));
    expect(got.ok).toBe(true);
    expect(got.ok && "programs" in got.sheet).toBe(false);
  });

  it("the adapter's sheet goes straight into fastScan's readSheet, presumptive program present", () => {
    const got = readSheet(CCN, withPrograms());
    if (!got.ok) throw new Error("expected a sheet");
    const sheet = readRulesSheet(got.sheet);
    expect(sheet.programs?.presumptive?.value).toEqual(["Synthetic Food Program"]);
    expect(sheet.eligibility).toEqual(withPrograms().eligibility);
  });
});
