import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { linesFor, type Blanks } from "@/lib/fastScan/lines";
import { PAY_LINES } from "@/lib/fastScan/payLines";
import { QUESTION_ERRORS } from "@/lib/server/screens";
import { STATE_NAMES } from "@/lib/states";

/**
 * A16, the web's half: Fast Scan's words in the iPhone app and on the web cannot drift apart. Both are checked against
 * one file, ios/KindredSnap/KindredSnapTests/FastScanLines.json. This test holds the web to it; the app's
 * FastScanLinesTests.swift holds the app to it. Change a line on either side and one of the two fails until the file,
 * and so the other side, follows. After an approved wording change on the web, `UPDATE_FAST_SCAN_LINES=1 npx vitest run
 * tests/fastScanAppLines.test.ts` rewrites the file's expected lines, error lines and state names from the web; the app's
 * test then fails until FastScanLines.swift says the same. The screen strings are kept by hand, each with its web file.
 */
const PATH = join(process.cwd(), "ios/KindredSnap/KindredSnapTests/FastScanLines.json");
const file = JSON.parse(readFileSync(PATH, "utf8")) as {
  answers: Array<{ name: string; answer: Parameters<typeof linesFor>[0]; hospital: string; blanks: Blanks; lines: unknown }>;
  strings: Record<string, { text: string; web: string }>;
  questionErrors: Record<string, string>;
  states: Record<string, string>;
};

if (process.env.UPDATE_FAST_SCAN_LINES === "1") {
  for (const a of file.answers) a.lines = linesFor(a.answer, a.hospital, a.blanks);
  Object.assign(file, { questionErrors: QUESTION_ERRORS, states: STATE_NAMES });
  writeFileSync(PATH, JSON.stringify(file, null, 2) + "\n");
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

describe("Fast Scan's shared words (A16)", () => {
  it("covers every answer key the web draws (6d is not built)", () => {
    expect(new Set(file.answers.map((a) => a.answer.key))).toEqual(new Set(["likely", "possible", "none", "silent", "cant", "unreachable", "qmb"]));
  });

  for (const a of file.answers) {
    it(`the web's lines for ${a.name} are the file's`, () => {
      expect(linesFor(a.answer, a.hospital, a.blanks)).toEqual(a.lines);
    });
  }

  it("each screen string is the web's, word for word, in the file that shows it", () => {
    for (const [key, s] of Object.entries(file.strings)) {
      // the whole of a string literal or of a JSX text, so a short word ("No", "Free") cannot match inside another
      const whole = new RegExp(`(["'\`]|>\\s*)${escape(s.text)}(["'\`]|\\s*<)`);
      expect(readFileSync(join(process.cwd(), s.web), "utf8"), `${key} in ${s.web}`).toMatch(whole);
    }
  });

  it("every pay-step line (PAY_LINES) is in the file, under its own key, so the app's pay screens are held to it too", () => {
    for (const [key, text] of Object.entries(PAY_LINES)) expect(file.strings[`pay.${key}`], key).toEqual({ text, web: "src/lib/fastScan/payLines.ts" });
  });

  it("the questions' error lines and the state names are the web's", () => {
    expect(file.questionErrors).toEqual(QUESTION_ERRORS);
    expect(file.states).toEqual(STATE_NAMES);
  });
});
