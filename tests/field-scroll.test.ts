import { expect, it } from "vitest";
import { fieldScrollDelta, footerRingDelta, scrollsForFocus } from "@/lib/field-scroll";

it("scrolls a covered field up until it clears the bar", () => {
  expect(fieldScrollDelta({ mainTop: 65, barTop: 553, labelTop: 500, fieldTop: 560, fieldBottom: 639 })).toBe(639 - (553 - 8));
});

it("leaves a field that already clears the bar", () => {
  expect(fieldScrollDelta({ mainTop: 65, barTop: 700, labelTop: 200, fieldTop: 210, fieldBottom: 280 })).toBe(0);
});

it("shows the field when the label and the field do not both fit", () => {
  const box = { mainTop: 65, barTop: 200, labelTop: 70, fieldTop: 327, fieldBottom: 400 };
  const delta = fieldScrollDelta(box);
  expect(box.fieldBottom - delta).toBeLessThanOrEqual(box.barTop - 8);
  expect(box.fieldTop - delta).toBeGreaterThanOrEqual(box.mainTop + 8);
  expect(box.labelTop - delta).toBeLessThan(box.mainTop + 8);
});

it("lines the field up with the scroller when the field itself does not fit", () => {
  const delta = fieldScrollDelta({ mainTop: 65, barTop: 200, labelTop: 40, fieldTop: 80, fieldBottom: 400 });
  expect(delta).toBe(80 - 65);
});

it("does not leave less of the field visible than before the scroll", () => {
  expect(fieldScrollDelta({ mainTop: 65, barTop: 200, labelTop: 0, fieldTop: 65, fieldBottom: 400 })).toBe(0);
});

it("pulls a clipped label back when the field already clears the bar", () => {
  const box = { mainTop: 65.5, barTop: 437, labelTop: 40, fieldTop: 110, fieldBottom: 183 };
  const delta = fieldScrollDelta(box);
  expect(box.labelTop - delta).toBeGreaterThanOrEqual(box.mainTop + 8);
  expect(box.fieldBottom - delta).toBeLessThanOrEqual(box.barTop - 8);
});

it("scrolls a keyboard focus and a text field, and leaves a pointer press on a button where it is", () => {
  expect(scrollsForFocus(true, false)).toBe(true);
  expect(scrollsForFocus(false, true)).toBe(true);
  expect(scrollsForFocus(false, false)).toBe(false);
});

it("scrolls a footer ring that hangs past the scroller back onto the screen", () => {
  expect(footerRingDelta(572.7, 568)).toBeCloseTo(4.7);
  expect(footerRingDelta(560, 568)).toBe(0);
});
