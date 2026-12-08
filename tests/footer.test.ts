import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { SiteFooter } from "@/components/snap/SiteFooter";

describe("SiteFooter", () => {
  const html = renderToStaticMarkup(createElement(SiteFooter));
  it("carries the disclaimer, the Kindred AI link and the atlas credit", () => {
    expect(html).toContain("Not legal or medical advice. The hospital or the program decides.");
    expect(html).toContain('href="https://kindred-ai.dev/"');
    expect(html).toContain('href="https://kindred-ai.dev/#contact"');
    expect(html).toContain("Policy data: Waive atlas, CC BY 4.0.");
  });
  it("no longer links the staff workspace", () => {
    expect(html).not.toContain("Staff workspace");
    expect(html).not.toContain("/staff");
  });
});

describe("home hero sample label", () => {
  it("no longer badges the preview, and keeps the real-case promise", async () => {
    const { default: ResultPreview } = await import("@/components/landing/ResultPreview");
    const html = renderToStaticMarkup(createElement(ResultPreview));
    expect(html).not.toContain("Sample case");
    expect(html).not.toContain("Simulated");
    expect(html).not.toContain("demo data");
    expect(html).toContain("In a real case, one tap sends both letters to");
  });
});
