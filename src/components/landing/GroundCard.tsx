"use client";

import { useState } from "react";

/**
 * The ground card (Theme Factory as an interactive card): one screen, three Dose grounds.
 * Pressing the button cycles white paper → green ground → night. Tokens only; the grounds are
 * the three named in DESIGN.md §3. Children render inside the card and inherit its colours.
 */
const GROUNDS = [
  { name: "White paper", bg: "var(--color-day)", ink: "var(--color-day-ink)", btnBg: "var(--color-day-accent)", btnInk: "var(--color-day-on)" },
  { name: "Green ground", bg: "var(--color-green-ground)", ink: "var(--color-day-on)", btnBg: "var(--color-day-on)", btnInk: "var(--color-green-ground)" },
  { name: "Night", bg: "var(--color-night)", ink: "var(--color-ink)", btnBg: "var(--color-gold-lo)", btnInk: "var(--color-on-gold)" },
] as const;

export default function GroundCard({ children }: { children: React.ReactNode }) {
  const [i, setI] = useState(0);
  const g = GROUNDS[i];
  return (
    <div className="grid gap-16 lg:grid-cols-2 lg:items-center">
      <div className="flex flex-col gap-4">
        <h2 id="ground-h" className="text-3xl">One System, Three Grounds</h2>
        <p>The same screen on white paper, the green ground and night. Press to change.</p>
        <button
          type="button"
          onClick={() => setI((i + 1) % GROUNDS.length)}
          className="motion-lift h-14 w-fit min-w-52 rounded-pill border border-line bg-line-fill px-5 font-medium text-ink focus-visible:outline-[3px] focus-visible:outline-offset-2 focus-visible:outline-focus transition-colors duration-[120ms] hover:bg-white/10"
        >
          Change the ground
        </button>
        <p role="status" aria-atomic="true" className="text-muted">Ground: {g.name}</p>
      </div>
      <div
        className="rounded-card p-6 shadow-card ring-1 ring-current/25 transition-colors duration-[220ms]"
        style={{ background: g.bg, color: g.ink, ["--card-btn-bg" as string]: g.btnBg, ["--card-btn-ink" as string]: g.btnInk }}
      >
        {children}
      </div>
    </div>
  );
}
