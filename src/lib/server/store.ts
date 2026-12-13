import { SyntheticBlueButton } from "@/lib/adapters/claims/synthetic";
import { getStore, seedDemo, type Store } from "@/lib/adapters/store/index";
import { defaultPolicyFor, runInvestigation } from "@/lib/pipeline";
import { fastScanE2e } from "./fastScanE2e";

type Globals = typeof globalThis & { __snapStore?: Store; __snapSeeded?: Promise<void> };

/**
 * One store per process, seeded from fixtures/cases on first use (synthetic patients only).
 * The demo case is investigated at seed time so /case/demo lands on the result screen for visitors.
 */
export async function getServerStore() {
  const g = globalThis as Globals;
  // getStore() caches on the same global, so another caller may have created the store first; seeding is tracked separately.
  const store = (g.__snapStore ??= getStore());
  await (g.__snapSeeded ??= seedAndPrepare(g, store));
  return store;
}

/** A failed seed is not kept: the next call seeds again, instead of every call failing until the instance is recycled. */
function seedAndPrepare(g: Globals, store: Store): Promise<void> {
  const p: Promise<void> = seedDemo(store)
    .then(() => prepareDemoCase(store))
    // the local Playwright server only (never a production build): a real bill case for the investigation lock's spec
    .then(() => fastScanE2e()?.seed(store))
    .catch((e) => {
      // only this attempt is cleared: a demo reset or a newer retry may have replaced it
      if (g.__snapSeeded === p) g.__snapSeeded = undefined;
      console.error("demo seed failed, will retry:", (e as Error).message);
      throw e;
    });
  return p;
}

/** Drops the store and its seed record, so the next getServerStore() builds and seeds a new one. */
export function resetServerStore(): void {
  const g = globalThis as Globals;
  g.__snapStore = undefined;
  g.__snapSeeded = undefined;
}

/**
 * The demo case must land on the result screen with the 75% tier. On a shared database a cold-start race can leave it
 * investigated without its income, so any demo case without income is reset to `created` and investigated again
 * (findings and actions carry deterministic ids and are overwritten).
 */
async function prepareDemoCase(store: Store) {
  const c = await store.cases.get("demo");
  if (!c || (c.income && c.state !== "created")) return;
  // Several serverless instances can cold-start together on one database; the last writer of this key prepares, the others leave it alone.
  const token = crypto.randomUUID();
  await store.meta.set("demo_prepare_lock", token);
  await new Promise((r) => setTimeout(r, 200));
  if ((await store.meta.get("demo_prepare_lock")) !== token) return;
  try {
    const fresh = await store.cases.get("demo");
    if (!fresh || (fresh.income && fresh.state !== "created")) return;
    const now = new Date().toISOString();
    const consent = { caseId: fresh.id, grantedAt: now, grantedBy: fresh.ownerId, role: "helper" as const, scope: "investigate_and_prepare" };
    await store.consents.put(consent);
    await store.cases.put({ ...fresh, state: "created", steps: [], eligibility: undefined, income: { annualCents: 3756000, householdSize: 1, source: "typed" }, consent, updatedAt: now });
    await runInvestigation(store, fresh.id, { claims: new SyntheticBlueButton(), policyFor: defaultPolicyFor, now: () => new Date().toISOString() });
  } catch (e) {
    // Another instance finished first, or the database hiccuped: the demo case is served as it is.
    console.error("demo case preparation skipped:", (e as Error).message);
  }
}
