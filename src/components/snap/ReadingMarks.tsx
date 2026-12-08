/** Scan line and pairing chip. Mount this only while a bill photo is being read. No words.
 * `beside` keeps the marks in a fixed cluster so they sit next to a status line and never cross it. */
export function ReadingMarks({ beside = false }: { beside?: boolean }) {
  return (
    <div aria-hidden="true" className={beside ? "reading-marks reading-marks-beside" : "reading-marks"} data-reading-marks="">
      <span className="scan-line" />
      <span className="pair-chip">
        <span className="pair-dot" />
        <span className="pair-bar" />
        <span className="pair-dot" />
      </span>
    </div>
  );
}
