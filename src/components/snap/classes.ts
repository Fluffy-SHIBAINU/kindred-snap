/**
 * Shared control classes. No "use client": a server page that imports a string from a client
 * module receives a client reference, and concatenating that reference drops the classes.
 */

/** Line button. `no-underline` is for a link that wears it. */
export const SECONDARY_CLASS =
  "flex min-h-14 w-full items-center justify-center gap-2.5 rounded-pill border border-transparent bg-line-fill px-5 font-semibold text-ink no-underline " +
  "motion-lift shadow-secondary";

/** A glass tray with an icon on the left. */
export const TILE_CLASS = "motion-lift flex min-h-24 w-full items-center gap-3.5 rounded-card border border-rule bg-glass p-[18px] text-left text-ink shadow-card backdrop-blur-[10px]";

/** Hides a pending label without `visibility: hidden`, which drops it from the accessibility tree.
 * The words stay in the flow, so the control's box does not change. */
export const PENDING_LABEL = "text-transparent [&_*]:text-transparent forced-color-adjust-none";
