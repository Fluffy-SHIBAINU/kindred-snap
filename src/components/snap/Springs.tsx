"use client";

import { useEffect } from "react";
import { SPRINGS } from "@/lib/springs";

const PRESSABLE = "button, a[href], label.motion-lift, summary";
const REDUCE = "(prefers-reduced-motion: reduce)";

type Animate = typeof import("./springAnimate").animate;

/**
 * The springs CSS cannot do: a press and its release, and a disclosure's chevron, each picked up mid-way by the next
 * tap with its speed kept. One listener on the document for every control, so no button changes. Motion loads when the
 * page is idle; until then, without JavaScript, and under Reduce Motion the CSS in motion.css applies (data-springs is
 * what switches it over). Under Reduce Motion nothing here moves.
 */
export function Springs() {
  useEffect(() => {
    let animate: Animate | null = null;
    let pressed: HTMLElement | null = null;
    let live = true;
    const still = () => !animate || matchMedia(REDUCE).matches;

    const press = (target: EventTarget | null) => {
      const el = target instanceof Element ? target.closest<HTMLElement>(PRESSABLE) : null;
      if (!el || el.matches(":disabled, :has(:disabled)") || still()) return;
      pressed = el;
      animate!(el, { "--press": 0.97 }, { type: "spring", ...SPRINGS.press });
    };
    const release = () => {
      if (!pressed) return;
      const el = pressed;
      pressed = null;
      if (still()) el.style.removeProperty("--press");
      else animate!(el, { "--press": 1 }, { type: "spring", ...SPRINGS.release });
    };
    const keyDown = (e: KeyboardEvent) => {
      if (!e.repeat && (e.key === "Enter" || e.key === " ")) press(e.target);
    };
    const keyUp = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === " ") release();
    };
    // Runs before the summary's default action toggles its details, so the chevron starts from where it is now.
    const turn = (e: MouseEvent) => {
      const summary = e.target instanceof Element ? e.target.closest("summary") : null;
      const chevron = summary?.querySelector<HTMLElement>(".disclosure-chevron");
      const details = summary?.parentElement;
      if (!chevron || !(details instanceof HTMLDetailsElement) || summary !== details.querySelector(":scope > summary")) return;
      const to = details.open ? 0 : 1;
      if (still()) {
        chevron.style.removeProperty("--turn");
        return;
      }
      const from = chevron.style.getPropertyValue("--turn") || String(1 - to);
      chevron.style.setProperty("--turn", from);
      animate!(chevron, { "--turn": to }, { type: "spring", ...SPRINGS.settle });
    };

    const down = (e: PointerEvent) => press(e.target);
    document.addEventListener("pointerdown", down, true);
    document.addEventListener("pointerup", release, true);
    document.addEventListener("pointercancel", release, true);
    document.addEventListener("keydown", keyDown, true);
    document.addEventListener("keyup", keyUp, true);
    document.addEventListener("click", turn, true);

    const load = () =>
      import("./springAnimate").then((m) => {
        if (!live) return;
        animate = m.animate;
        document.documentElement.dataset.springs = "";
      });
    const idle = window.requestIdleCallback ? window.requestIdleCallback(load, { timeout: 1500 }) : window.setTimeout(load, 200);

    return () => {
      live = false;
      if (window.cancelIdleCallback) window.cancelIdleCallback(idle);
      else window.clearTimeout(idle);
      delete document.documentElement.dataset.springs;
      document.removeEventListener("pointerdown", down, true);
      document.removeEventListener("pointerup", release, true);
      document.removeEventListener("pointercancel", release, true);
      document.removeEventListener("keydown", keyDown, true);
      document.removeEventListener("keyup", keyUp, true);
      document.removeEventListener("click", turn, true);
    };
  }, []);
  return null;
}
