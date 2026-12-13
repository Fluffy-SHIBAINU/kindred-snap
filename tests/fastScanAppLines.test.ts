import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { linesFor, type Blanks } from "@/lib/fastScan/lines";
import { QUESTION_ERRORS } from "@/lib/server/screens";
import { STATE_NAMES } from "@/lib/states";

/**
 * A16, the web's half: Fast Scan's words in the iPhone app and on the web cannot drift apart. Both are checked against
 * one file, ios/KindredSnap/KindredSnapTests/FastScanLines.json. This test holds the web to it; the app's
 * FastScanLinesTests.swift holds the app to it. Change a line on either side and one of the two fails until the file,
 * and so the other side, follows.
 */
const file = JSON.parse(readFileSync(join(process.cwd(), "ios/KindredSnap/KindredSnapTests/FastScanLines.json"), "utf8")) as {
  answers: Array<{ name: string; answer: Parameters<typeof linesFor>[0]; hospital: string; blanks: Blanks; lines: unknown }>;
  strings: Record<string, { text: string; web: string }>;
  questionErrors: Record<string, string>;
  states: Record<string, string>;
};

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
      expect(readFileSync(join(process.cwd(), s.web), "utf8"), `${key} in ${s.web}`).toContain(s.text);
    }
  });

  it("the questions' error lines and the state names are the web's", () => {
    expect(file.questionErrors).toEqual(QUESTION_ERRORS);
    expect(file.states).toEqual(STATE_NAMES);
  });
});
