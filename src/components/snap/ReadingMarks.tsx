/** Scan line and pairing chip. Mount this only while a bill photo is being read. No words. */
export function ReadingMarks() {
  return (
    <div aria-hidden="true" className="reading-marks" data-reading-marks="">
      <span className="scan-line" />
      <span className="pair-chip">
        <span className="pair-dot" />
        <span className="pair-bar" />
        <span className="pair-dot" />
      </span>
    </div>
  );
}
