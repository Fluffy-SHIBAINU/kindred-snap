/** DESIGN.md §6 badges: both appear wherever hospital or Medicare data is on screen. */
export function DemoBadge({ children = "Demo partner · synthetic data" }: { children?: string }) {
  return (
    <span className="inline-flex min-h-7 w-max max-w-full items-center rounded-pill border border-[rgba(230,192,123,0.5)] bg-[rgba(230,192,123,0.1)] px-2.5 text-sm font-medium text-[#F3D9A0]">
      {children}
    </span>
  );
}

export function SimulatedBadge() {
  return (
    <span className="inline-flex min-h-7 w-max items-center rounded-pill border border-[rgba(230,192,123,0.5)] bg-[rgba(230,192,123,0.1)] px-2.5 text-sm font-medium text-[#F3D9A0]">
      Simulated
    </span>
  );
}
