// Signed in, on the 3102 dev server with the stand-in session, which is not an admin (SNAP_ADMIN_EMAILS is not set
// there): /admin answers exactly as a path that does not exist. An admin's view is in vitest (tests/admin.test.ts).
import { expect, test } from "@playwright/test";

// `next dev` writes a per-request id and the requested path's segments into every page, so two different missing paths
// differ there too. Both are blanked here. The production build serves one prerendered not-found page with neither, and
// tests/e2e/admin-missing.spec.ts compares it byte for byte.
const sameExceptRequestId = (html: string) =>
  html.replace(/self\.__next_r="[^"]*"/g, 'self.__next_r=""').replace(/(\\*"c\\*":\[\\*"\\*",\\*")[\w-]+(\\*")/g, "$1$2");

test.describe.configure({ timeout: 120_000 }); // `next dev` compiles each route on first use

for (const path of ["/admin/users", "/admin/payments"]) {
  test(`${path} answers as a missing path for a signed-in account not on the list`, async ({ request }) => {
    await request.get("/no-such-page-0d9c"); // compile the not-found page first
    const missing = await request.get("/no-such-page-0d9c");
    const admin = await request.get(path, { maxRedirects: 0 });
    expect(missing.status()).toBe(404);
    expect(admin.status()).toBe(missing.status());
    expect(sameExceptRequestId(await admin.text())).toBe(sameExceptRequestId(await missing.text()));
  });
}
