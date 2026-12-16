import { GoogleGenAI } from "@google/genai";
import { FixtureExtractor } from "./fixture";
import { GeminiExtractor, type GeminiClient } from "./gemini";
import { GeminiHeaderReader, type BillHeaderReader, type HeaderClient } from "./billHeader";
import type { Extractor } from "./types";

export type { ExtractInput, ExtractKind, ExtractionOk, ExtractionResult, Extractor } from "./types";
export { FixtureExtractor, UNKNOWN_BYTES } from "./fixture";
export { GeminiExtractor, GEMINI_MODEL, DEFAULT_GEMINI_MODEL, geminiModel, buildRequest } from "./gemini";
export { GeminiHeaderReader, parseHeader, type BillHeader, type BillHeaderReader, type BillHeaderResult } from "./billHeader";
export { validateExtraction } from "./validate";

/** Fixture unless EXTRACTOR=gemini and a key is set; the fixture adapter is the only one that reads nothing from the network. */
export function selectExtractor(env: Record<string, string | undefined> = process.env): Extractor {
  if (env.EXTRACTOR === "gemini" && env.GOOGLE_API_KEY) {
    // 30 s per request keeps a slow Gemini call inside the page's 60 s maxDuration.
    return new GeminiExtractor(new GoogleGenAI({ apiKey: env.GOOGLE_API_KEY, httpOptions: { timeout: 30_000 } }) as unknown as GeminiClient);
  }
  return new FixtureExtractor();
}

/**
 * The bill photo reader: Gemini, only with a key. There is no fixture fallback: a caller asks billPhotoOn first, and with
 * no key this answers null, so a made-up read can never reach a patient.
 */
export function selectHeaderReader(env: Record<string, string | undefined> = process.env): BillHeaderReader | null {
  if (!env.GOOGLE_API_KEY) return null;
  return new GeminiHeaderReader(new GoogleGenAI({ apiKey: env.GOOGLE_API_KEY, httpOptions: { timeout: 30_000 } }) as unknown as HeaderClient, env);
}
