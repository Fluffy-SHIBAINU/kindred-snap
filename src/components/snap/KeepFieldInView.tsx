"use client";

import { useEffect } from "react";
import { fieldScrollDelta } from "@/lib/field-scroll";

/** Scrolls the caregiver scroller so a focused text field and its label clear the sticky bar. */
export function KeepFieldInView() {
  useEffect(() => {
    const main = document.getElementById("main");
    if (!main) return;
    const place = () => {
      const el = document.activeElement;
      if (!(el instanceof HTMLInputElement)) return;
      if (el.type === "hidden" || el.type === "file") return;
      const bar = main.querySelector("[data-action-bar]");
      if (!bar) return;
      const label = el.labels?.[0] ?? el;
      const delta = fieldScrollDelta({
        mainTop: main.getBoundingClientRect().top,
        barTop: bar.getBoundingClientRect().top,
        labelTop: label.getBoundingClientRect().top,
        fieldBottom: el.getBoundingClientRect().bottom,
      });
      if (delta !== 0) main.scrollTop += delta;
    };
    main.addEventListener("focusin", place);
    const bar = main.querySelector("[data-action-bar]");
    const watcher = bar ? new ResizeObserver(place) : null;
    if (bar && watcher) watcher.observe(bar);
    return () => {
      main.removeEventListener("focusin", place);
      watcher?.disconnect();
    };
  }, []);
  return null;
}
