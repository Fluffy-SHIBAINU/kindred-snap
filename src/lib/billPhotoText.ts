/**
 * The bill photo way in (BILL_PHOTO): every line a person reads, on the web and in the iPhone app (FastScanText.photo in
 * ios/KindredSnap, held word for word by tests/billPhotoText.test.ts). Proposed 2026-12-16, for Shawn's approval. The
 * model writes none of these: a read only fills the hospital, amount and date the person then checks.
 */
export const PHOTO_TEXT = {
  offer: "Or read the hospital and amount from a photo of the bill.",
  offerButton: "Use a photo of the bill",
  consentTitle: "Before We Read Your Photo",
  consentRead:
    "To read the photo, Kindred Snap sends it to Google's AI service, Gemini. It reads four things: the hospital's name, its address or state, the amount owed, and the statement date. You check each one before anything else happens.",
  consentKeep:
    "If you start a scan with it, the photo is kept in your account, where only you can see it, until you delete your account. Google keeps it for a limited time to prevent misuse and does not use it to improve its products.",
  consentAgree: "Agree and choose a photo",
  takePhoto: "Take a photo",
  choosePhoto: "Choose from photos",
  useList: "Use the list instead",
  reading: "Reading the bill",
  confirmTitle: "Check What We Read",
  confirmLead: "Change anything that is wrong.",
  hospitalLabel: "Hospital",
  amountLabel: "Amount owed",
  dateLabel: "Statement date",
  confirmButton: "Continue",
  otherHospital: "Choose a different hospital",
  pickPrinted: "Choose the hospital that sent this bill. We filled in the name printed on it.",
  pickPlain: "Choose the hospital that sent this bill.",
  cameraDenied: "Kindred Snap can't use the camera. You can allow it in Settings, choose a photo instead, or choose the hospital from the list.",
  openSettings: "Open Settings",
} as const;

/** One line per refusal or failure; each leaves the list in place. */
export const PHOTO_ERRORS: Record<string, string> = {
  unreadable: "We couldn't read this photo. Try a clearer photo, or choose the hospital from the list.",
  failed: "Reading the photo didn't work just now. Choose the hospital from the list, or try again later.",
  limit: "You've read as many photos as we allow today. Choose the hospital from the list.",
  type: "This file isn't a photo we can read. Choose a photo, or choose the hospital from the list.",
  too_large: "This photo is too large. Try another photo, or choose the hospital from the list.",
  location: "This photo still holds where it was taken. Try again, or choose the hospital from the list.",
  open: "This photo could not be opened. Try another photo, or choose the hospital from the list.",
  amount: "Enter the amount like 1,234.56, or leave it empty.",
  date: "Enter the statement date, or leave it empty.",
  consent: "Reading the photo needs your yes first.",
};
