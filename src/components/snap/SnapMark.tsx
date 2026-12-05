/** The header's viewfinder mark. No text, so a screen reader still says only the link's words. */
export function SnapMark() {
  return (
    <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-[10px] border border-[rgba(230,192,123,0.42)] bg-[rgba(230,192,123,0.14)] text-gold">
      <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 7V5a1 1 0 011-1h2M17 4h2a1 1 0 011 1v2M20 17v2a1 1 0 01-1 1h-2M7 20H5a1 1 0 01-1-1v-2" />
        <path d="M8 12h8" />
      </svg>
    </span>
  );
}

/** Dashed photo guide with the two corner marks from the v2 frame. */
export const PHOTO_FRAME =
  "relative flex min-h-[200px] flex-col items-center justify-center gap-3 rounded-card border-[1.5px] border-dashed border-[rgba(230,192,123,0.55)] bg-[linear-gradient(180deg,rgba(230,192,123,0.08),rgba(230,192,123,0.02))] p-6 text-center text-gold";

export function CornerMarks() {
  return (
    <>
      <span aria-hidden="true" className="pointer-events-none absolute top-4 left-4 size-[26px] rounded-tl-[10px] border-t-[3px] border-l-[3px] border-gold" />
      <span aria-hidden="true" className="pointer-events-none absolute right-4 bottom-4 size-[26px] rounded-br-[10px] border-r-[3px] border-b-[3px] border-gold" />
    </>
  );
}
