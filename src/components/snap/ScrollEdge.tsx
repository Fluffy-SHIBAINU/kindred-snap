"use client";

import { useEffect } from "react";

/**
 * Marks the caregiver scroller (`data-scroll-edge`) with `data-scrolled` once its page has moved, so motion.css can fade
 * the page out under the header there. A passive scroll listener; nothing animates, and without JavaScript the edge
 * stays plain.
 */
export function ScrollEdge() {
  useEffect(() => {
    const main = document.querySelector<HTMLElement>("[data-scroll-edge]");
    if (!main) return;
    const mark = () => main.toggleAttribute("data-scrolled", main.scrollTop > 0);
    mark();
    main.addEventListener("scroll", mark, { passive: true });
    return () => main.removeEventListener("scroll", mark);
  }, []);
  return null;
}
