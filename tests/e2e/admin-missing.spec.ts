// Signed out, on the production build: /admin answers exactly as a path that does not exist (status and body).
import { expect, test } from "@playwright/test";

test("/admin/users, /admin/payments and /admin answer as a missing path, signed out", async ({ request }) => {
  const missing = await request.get("/no-such-page-0d9c");
  expect(missing.status()).toBe(404);
  const body = await missing.text();
  for (const path of ["/admin/users", "/admin/payments", "/admin", "/admin/users?x=1"]) {
    for (const method of ["get", "post"] as const) {
      const res = await request[method](path, { maxRedirects: 0 });
      expect(res.status(), `${method} ${path}`).toBe(404);
      expect(await res.text(), `${method} ${path}`).toBe(method === "get" ? body : await (await request.post("/no-such-page-0d9c", { maxRedirects: 0 })).text());
    }
  }
});
