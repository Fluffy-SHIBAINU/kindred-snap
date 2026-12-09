/** How far to scroll so a focused field stays in the band above a sticky bar.
 * The label stays with the field when the band can hold both. When it cannot, the field wins
 * and the label keeps whatever room is left. When the field itself does not fit, its top lines up
 * with the scroller. The scroll never leaves less of the field visible than before. */
export function fieldScrollDelta(box: {
  mainTop: number;
  barTop: number;
  labelTop: number;
  fieldTop: number;
  fieldBottom: number;
  pad?: number;
}): number {
  const pad = box.pad ?? 8;
  const bandTop = box.mainTop + pad;
  const limit = box.barTop - pad;
  const band = limit - bandTop;
  const cover = box.fieldBottom - limit;
  const both = box.fieldBottom - box.labelTop;
  const field = box.fieldBottom - box.fieldTop;
  let delta = 0;
  if (both <= band) {
    delta = cover > 0 ? cover : 0;
    const above = bandTop - (box.labelTop - delta);
    if (above > 0) delta -= above;
  } else if (field <= band) {
    delta = cover > 0 ? cover : 0;
  } else {
    delta = box.fieldTop - box.mainTop;
  }
  const seen = (top: number, bottom: number) => Math.max(0, Math.min(bottom, box.barTop) - Math.max(top, box.mainTop));
  if (seen(box.fieldTop - delta, box.fieldBottom - delta) < seen(box.fieldTop, box.fieldBottom)) return 0;
  return delta;
}

/** A pointer press focuses a button, link or summary without :focus-visible, so that press must not scroll.
 * A text field scrolls on a tap as well as on the keyboard. The keyboard matches :focus-visible for every control. */
export function scrollsForFocus(focusVisible: boolean, textField: boolean): boolean {
  return focusVisible || textField;
}

/** How far a footer link's focus ring hangs past the scroller. The ring is drawn outside the border box. */
export function footerRingDelta(ringBottom: number, mainBottom: number): number {
  return Math.max(0, ringBottom - mainBottom);
}
