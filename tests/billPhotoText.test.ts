import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { PHOTO_ERRORS, PHOTO_TEXT } from "@/lib/billPhotoText";
import { DELETE_SCAN_TEXT } from "@/lib/deleteScanText";

/**
 * The bill photo steps say the same words on the web and in the iPhone app: every line of src/lib/billPhotoText.ts is
 * in ios/KindredSnap/KindredSnap/Sources/BillPhoto.swift word for word, and none uses a word the closed practice flow
 * keeps off caregiver screens (tests/practiceClosed.test.ts).
 */
const swift = readFileSync("ios/KindredSnap/KindredSnap/Sources/BillPhoto.swift", "utf8");
const lines = [...Object.values(PHOTO_TEXT).filter((l) => l !== PHOTO_TEXT.consentAgree), ...Object.values(PHOTO_ERRORS)];

describe("bill photo words", () => {
  it("the app has every line the web has, word for word", () => {
    for (const line of lines) expect(swift, line).toContain(`"${line}"`);
  });
  it("buttons and labels in sentence case, titles in Title Case, and no practice words", () => {
    expect(PHOTO_TEXT.consentTitle).toBe("Before We Read Your Photo");
    expect(PHOTO_TEXT.confirmTitle).toBe("Check What We Read");
    for (const line of [...Object.values(PHOTO_TEXT), ...Object.values(PHOTO_ERRORS)]) expect(line).not.toMatch(/demo|practice|preview|sample|synthetic|simulat/i);
  });
  it("promises no saving and names who reads the photo", () => {
    for (const line of [...Object.values(PHOTO_TEXT), ...Object.values(PHOTO_ERRORS)]) expect(line).not.toMatch(/save|lower your|guarantee/i);
    expect(PHOTO_TEXT.consentRead).toContain("Google's AI service, Gemini");
  });
});

/** "Delete this scan" says the same words on both sides (ios/.../DeleteScan.swift); "deleted" is the server's Account message. */
describe("delete this scan words", () => {
  const app = readFileSync("ios/KindredSnap/KindredSnap/Sources/DeleteScan.swift", "utf8");
  it("the app has every line the web shows on the case, word for word", () => {
    for (const [k, line] of Object.entries(DELETE_SCAN_TEXT)) if (k !== "deleted") expect(app, line).toContain(`"${line}"`);
  });
  it("no practice words, and the consent names deleting the scan", () => {
    for (const line of Object.values(DELETE_SCAN_TEXT)) expect(line).not.toMatch(/demo|practice|preview|sample|synthetic|simulat/i);
    expect(PHOTO_TEXT.consentKeep).toContain("until you delete the scan or your account");
  });
});
