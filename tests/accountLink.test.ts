import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AccountLink } from "@/components/snap/AccountLink";

/** The header control: "Sign in" back to this page, "Sign out" to Kindred ID's confirm page, nothing in private mode. */

const nav = vi.hoisted(() => ({ path: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.path }));

const html = (signedIn: boolean) => renderToStaticMarkup(createElement(AccountLink, { signedIn }));

beforeEach(() => {
  nav.path = "/";
});

describe("AccountLink", () => {
  it("signed out: Sign in, coming back to this page", () => {
    nav.path = "/case/abc/result";
    expect(html(false)).toMatch(/href="\/sign-in\?next=%2Fcase%2Fabc%2Fresult"[^>]*>Sign in<\/a>/);
  });

  it("signed in: Sign out at the Issuer, back to Snap", () => {
    expect(html(true)).toMatch(/href="https:\/\/id\.kindred-ai\.dev\/logout\?return_to=https%3A%2F%2Fsnap\.kindred-ai\.dev%2F"[^>]*>Sign out<\/a>/);
  });

  it("private mode: neither", () => {
    nav.path = "/private";
    expect(html(false)).toBe("");
    expect(html(true)).toBe("");
  });
});
