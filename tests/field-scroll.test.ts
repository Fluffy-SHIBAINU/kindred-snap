import { expect, it } from "vitest";
import { fieldScrollDelta } from "@/lib/field-scroll";

it("scrolls a covered field up until it clears the bar", () => {
  expect(fieldScrollDelta({ mainTop: 65, barTop: 553, labelTop: 500, fieldBottom: 639 })).toBe(639 - (553 - 8));
});

it("leaves a field that already clears the bar", () => {
  expect(fieldScrollDelta({ mainTop: 65, barTop: 700, labelTop: 200, fieldBottom: 280 })).toBe(0);
});

it("will not scroll the label above the scroller", () => {
  const delta = fieldScrollDelta({ mainTop: 65, barTop: 200, labelTop: 70, fieldBottom: 400 });
  expect(70 - delta).toBeGreaterThanOrEqual(65 + 8);
});
