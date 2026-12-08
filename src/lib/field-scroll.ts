/** How far to scroll so a focused field and its label sit in the band above a sticky bar. */
export function fieldScrollDelta(box: {
  mainTop: number;
  barTop: number;
  labelTop: number;
  fieldBottom: number;
  pad?: number;
}): number {
  const pad = box.pad ?? 8;
  const cover = box.fieldBottom - (box.barTop - pad);
  let delta = cover > 0 ? cover : 0;
  const labelTopAfter = box.labelTop - delta;
  const above = box.mainTop + pad - labelTopAfter;
  if (above > 0) delta -= above;
  return delta;
}
