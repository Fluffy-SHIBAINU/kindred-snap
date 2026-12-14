// The iPhone app's payment return on the production build, signed out (as Safari is): every address, valid or not,
// answers a real 303 to kindredsnap://paid, never a page, and needs no sign-in (A12). The address grants nothing.
import { expect, test } from "@playwright/test";

test("the app's payment return hands back to the app for any address, and shows nothing", async ({ request }) => {
  for (const q of ["session_id=cs_test_unknown&client=app", "purchase=nope&client=app", "client=app"]) {
    const r = await request.get(`/pay/return?${q}`, { maxRedirects: 0 });
    expect(r.status(), q).toBe(303);
    expect(r.headers()["location"]).toBe("kindredsnap://paid");
    expect(await r.text()).toBe("");
  }
  // the web's return still asks for sign-in
  const web = await request.get("/pay/return?session_id=cs_test_unknown", { maxRedirects: 0 });
  expect(web.status()).toBe(303);
  expect(web.headers()["location"]).toContain("/sign-in?next=");
});
