/**
 * Home's words, for the web page (src/app/page.tsx) and the iPhone app (GET /api/v1/home sends them), so the two never
 * drift. What Snap does today, Fast Scan, and nothing more: no figure, no promise. Lines already approved elsewhere are
 * reused (W28, the picker's lead, the questions' title and hint, 4a's lead, the answer's guarantee line).
 */
export const HOME = {
  title: "Check a Hospital Bill",
  titleAccent: "for Your Parent.",
  lead: "Choose the hospital and answer a few questions. Snap checks the hospital’s own published financial assistance policy against your answers.",
  guarantee: "This is not a guarantee. The hospital decides.",
  entry: "Check a hospital bill", // W28
  // FAST_SCAN off: a line in place of the button, never a dead one
  closed: "Hospital bill checks are not open yet.",
  stepsLabel: "How it works",
  steps: [
    { title: "Choose the Hospital", text: "To check this bill, choose the hospital that sent it." },
    { title: "Answer a Few Questions", text: "The patient’s household, income and home state. A close guess is fine." },
    { title: "See What the Policy Says", text: "Snap reads the hospital’s financial assistance policy and checks it against your answers." },
  ],
} as const;
