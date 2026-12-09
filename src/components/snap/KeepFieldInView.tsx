"use client";

import { useEffect } from "react";
import { fieldScrollDelta, footerRingDelta, scrollsForFocus } from "@/lib/field-scroll";

/** The visible control for a focused element. A file input is the 1px screen-reader control; its label is what a person sees. */
function focusTarget(el: HTMLElement): HTMLElement {
  if (el instanceof HTMLInputElement && el.type === "file") return el.closest("label") ?? el;
  return el;
}

/** A typed field, as against a button, a file input or a choice. A tap focuses it without always matching :focus-visible. */
function isTextField(el: HTMLElement): boolean {
  if (el instanceof HTMLTextAreaElement) return true;
  if (!(el instanceof HTMLInputElement)) return false;
  return !["button", "submit", "reset", "checkbox", "radio", "file", "hidden", "image", "range", "color"].includes(el.type);
}

/** Outline sits outside the border box, so the clearance has to include it. */
function ringExtra(el: HTMLElement): number {
  const style = getComputedStyle(el);
  if (style.outlineStyle === "none") return 0;
  const width = Number.parseFloat(style.outlineWidth);
  const offset = Number.parseFloat(style.outlineOffset);
  if (Number.isNaN(width)) return 0;
  return width + (Number.isNaN(offset) ? 0 : Math.max(0, offset));
}

/** Scrolls the caregiver scroller so a focused control, and a field's label, clear the sticky bar. */
export function KeepFieldInView() {
  useEffect(() => {
    const main = document.getElementById("main");
    if (!main) return;
    const place = () => {
      const el = document.activeElement;
      if (!(el instanceof HTMLElement) || !main.contains(el)) return;
      // A mouse or touch press focuses a button without :focus-visible. Scrolling then moves it out from under the pointer.
      if (!scrollsForFocus(el.matches(":focus-visible"), isTextField(el))) return;
      if (el instanceof HTMLInputElement && el.type === "hidden") return;
      const bar = [...main.querySelectorAll<HTMLElement>("[data-action-bar]")].find((node) => node.getBoundingClientRect().height > 20);
      if (!bar || bar.contains(el)) return;
      const target = focusTarget(el);
      if (bar.contains(target)) return;
      const rect = target.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return;
      const extra = ringExtra(target);
      const top = rect.top - extra;
      const bottom = rect.bottom + extra;
      const barBox = bar.getBoundingClientRect();
      const mainBox = main.getBoundingClientRect();
      // A footer link sits below the bar once the bar has scrolled up with the page. Its ring still has to clear the screen.
      if (target.closest("footer")) {
        const past = footerRingDelta(bottom, mainBox.bottom);
        const covered = bottom > barBox.top && top < barBox.bottom;
        const delta = covered ? Math.max(past, bottom - (barBox.top - 8)) : past;
        if (delta > 0) main.scrollTop += delta;
        return;
      }
      if (top >= barBox.bottom) return;
      const label = target instanceof HTMLInputElement ? (target.labels?.[0] ?? target) : target;
      const labelExtra = label === target ? extra : ringExtra(label);
      const labelTop = label.getBoundingClientRect().top - labelExtra;
      // The field can be clear of the bar while its label is still above the scroller.
      if (bottom <= barBox.top && labelTop >= mainBox.top + 8) return;
      const delta = fieldScrollDelta({
        mainTop: mainBox.top,
        barTop: barBox.top,
        labelTop,
        fieldTop: top,
        fieldBottom: bottom,
      });
      if (delta !== 0) main.scrollTop += delta;
    };
    // After the browser's own focus scroll, which aligns a control with the foot and leaves it under the bar.
    const schedule = () => requestAnimationFrame(place);
    main.addEventListener("focusin", schedule);
    const bar = [...main.querySelectorAll<HTMLElement>("[data-action-bar]")].find((node) => node.getBoundingClientRect().height > 20);
    const watcher = bar ? new ResizeObserver(schedule) : null;
    if (bar && watcher) watcher.observe(bar);
    return () => {
      main.removeEventListener("focusin", schedule);
      watcher?.disconnect();
    };
  }, []);
  return null;
}
