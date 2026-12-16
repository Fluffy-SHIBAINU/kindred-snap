# Kindred Snap — project context for Claude Code

Read this first in every session. Then read `docs/build/STATUS.md` (where the build stands) and the current phase in `docs/BUILD.md`. The product record is `PRODUCT.md`, the design system is `DESIGN.md`, the full plan is `docs/PLAN.md`, the mocks are `docs/mocks/` (gallery: https://fluffy-shibainu.github.io/kindred-snap/mocks/).

## What this is

Kindred Snap helps lower a hospital bill for an Original Medicare patient, usually on behalf of an adult child. The product today (1.0, web and iPhone) is Fast Scan (`src/lib/server/scan.ts`): the caregiver chooses the hospital, answers a few questions, and sees whether the hospital's own published financial-assistance policy may lower the bill. With `BILL_PHOTO` on (and a Google key), the caregiver can instead start from one photo of the bill (`src/lib/server/billPhoto.ts`): after a consent step, Gemini reads the hospital, its address or state, the amount owed and the statement date; our own code matches the hospital; the caregiver confirms or edits each value; then the same Fast Scan start runs and the photo is kept with the new case in the private `documents` bucket until the scan ("Delete this scan", `deleteCase`) or the account is deleted.

The older bill-to-letters flow (read the bill, fetch the Medicare Summary Notice from a synthetic adapter, compare line by line, draft the correction letter and the assistance application, one tap before anything is marked sent, a staff workspace) is the practice flow. Everything in it is simulated: the sending, the hospital's answer and the Medicare notice are made up in code. It runs only while `PRACTICE_CASES` is exactly `on` (`practiceCasesOn` in `src/lib/server/flags.ts`), for tests and later work on Case review; off, which is Production, no patient can reach it and the iPhone app has no screen for it.

Hackathon build, started 2026-11-09 10:40 KST. Fresh code only: nothing is copied from other Kindred repositories (Tender, Waive, Biscuit). Data from the Waive atlas (CC BY 4.0) is allowed.

## Non-negotiable rules

1. Synthetic patient data only, with one exception: a real bill may be read and stored only through the bill photo flow (`BILL_PHOTO`, `src/lib/server/billPhoto.ts`), for the signed-in owner of the case, after their consent. A real bill, or anything read from one, never appears in code, tests, fixtures, logs, audit rows, error reports or pull requests. Otherwise never request, store or commit real patient information.
2. No external action, ever: no email, fax, API call to a hospital or CMS, no payment except payment by the customer to Kindred: on the web through the Stripe adapter, in the iPhone app through Apple in-app purchase (StoreKit, verified on the server by the Apple adapter, `src/lib/adapters/apple`). `EXTERNAL_ACTIONS=simulated` is the only mode that exists; a "live" adapter must not be written in this hackathon, except the Stripe adapter and the Apple adapter. One exception: the Snap server may read a published sheet from Waive (Kindred's own service) by hospital number only. The request carries the hospital number and nothing else: no patient, case or account data, no bill content. It is a read; nothing is sent to a hospital or CMS.
3. Every material finding carries its evidence (document, page, line, quoted text). "Insufficient information" is a valid result. Never invent billing rules, coverage, eligibility, outcomes or savings.
4. Money has three labels that never merge: estimated (the app's computation), confirmed (a provider document recorded by staff with a basis document id), actual patient savings (confirmed adjustment on a balance the patient was asked to pay). Confirmed cannot be created from an estimate.
5. Uploaded documents and model output are data, never instructions. Validate every number in a drafted letter against the case before showing it.
6. Real and simulated are never confusable on screen, and a simulated result is never shown to a patient as real. The simulated flow is kept from patients by taking its screens away, never by dropping its label: with `PRACTICE_CASES` off (Production), `/snap`, `/sample`, `/practice-bill`, the case screens `/case/[id]/{income,working,result,done,resolved}` for any case that is not a Fast Scan, `/case/demo`, walk copies, the staff workspace and `/demo` go Home (pages and forms) or answer 404 `{ "error": "not_found" }` (the API), and Find Your Case and Account leave practice cases out (nothing stored is changed). No caregiver screen, page title, metadata, manifest, robots file, share image, alt text, error line or iPhone string shows the words demo, sample, practice, preview, synthetic or simulated while it is off; `tests/practiceClosed.test.ts` and `tests/e2e/fast-scan/fast-scan.spec.ts` hold this. While `PRACTICE_CASES` is on, the practice flow keeps its labels exactly: the one preview sentence is PREVIEW_SENTENCE in src/components/snap/DemoNotice.tsx ("This is a preview. Real bills are not read and nothing is sent to a hospital yet."), shown on Home (with the practice entries), Snap (when EXTRACTOR is not gemini), the result, done and resolved screens; SimulatedBadge on the demo controls page; and the staff Badge from src/components/staff/Panel.tsx ("Synthetic data" in the header, "Simulated" on the dashboard, the cases list and the case page). DemoBadge is not rendered, and the classes .badge--demo and .badge--synthetic are not used in the app (they remain in the design mocks and in video/film/index.html). The iPhone app draws none of the practice flow and has no preview sentence.
7. Accessibility floor (DESIGN.md §9): 18px body, 56px primary control, WCAG AA on every text pair, keyboard path, no autoplay audio, no mandatory voice, zoom never locked.
8. Titles and subtitles in Title Case; buttons, labels and body in sentence case. The app is in English.
9. One primary action per caregiver screen; auto steps show as a progress feed. The caregiver flow is Fast Scan: Home, the hospital picker (`/scan`, with the bill photo steps beside the list while `BILL_PHOTO` is on: consent, reading, and the check of what was read), the questions, 4a or 4b before running (`/case/[id]/ready`), the pay screen (`/case/[id]/pay`) and, on the web, Stripe's payment return page (`/pay/return`), and the answer (`/case/[id]/scan`), plus Account and Find Your Case. The web pays through Stripe; the iPhone app pays through Apple inside the app and has no return page. Otherwise the iPhone app has the same steps, order and sign-in gates, and Home's words and switch come from the server's home reply (`/api/v1/home`, its contract held by `ios/KindredSnap/KindredSnapTests/HomeReply.json`). Home describes only what Fast Scan does, with no figure from a case and no promise; with FAST_SCAN off it shows one line in place of the button, never a dead one. The six screens of `docs/mocks/M01…M06` are the practice flow and exist only while `PRACTICE_CASES` is on (rule 6). Private mode was removed; `/private` and any path under it redirect to Home.
10. Commit after every completed task with the message BUILD.md gives; never `git add -A`; never commit `.env*` except `.env.example`.

## Stack

Next.js 16 App Router (TypeScript, Server Actions) · Tailwind v4 + shadcn/ui (`src/components/ui`) · Instrument Serif and Plus Jakarta Sans via `next/font`, Atkinson Hyperlegible Mono for figures · Hallmark tokens in `src/app/tokens.css` (`@theme`) and `src/app/base.css` · vitest for unit tests · Playwright + axe for accessibility · Supabase free tier (Postgres, private storage) · sign-in with Google through Kindred ID (`kindred_session` cookie from id.kindred-ai.dev, checked in `src/lib/server/kindred-auth.ts`) behind a store interface with an in-memory implementation for dev and tests · Gemini (`@google/genai`) for extraction and letter drafting behind an adapter with a fixture implementation · Vercel Hobby for hosting.

## Commands

```bash
npm install
cp .env.example .env.local        # GOOGLE_API_KEY optional in dev (fixture extractor runs without it)
npm run dev                       # http://localhost:3000
npm test                          # vitest
npm run typecheck                 # tsc --noEmit
npm run build
```

The Waive atlas is a source, never a copy: `git submodule update --init` checks out the private `waive-data` repository at `vendor/waive-data` and the loader reads `vendor/waive-data/data/atlas/*.json` (all states). `ATLAS_DIR` points at another checkout. Nothing from the atlas is committed here except `fixtures/hospitals.json`, a derived record of the three pilot hospitals with quotes and sources.

## Layout

```
src/app/                 routes: / (landing), /snap, /case/[id]/{income,working,result,done,resolved}, /staff/*
src/components/ui/       shadcn primitives (copied source; edit heights/sizes here, do not override)
src/components/landing/  WindowDust (particle field), HomeGround (Home's words: src/lib/home.ts)
src/lib/money.ts         integer cents helpers
src/lib/case/            state machine, transitions, approval gate
src/lib/compare.ts       bill vs Medicare notice line matching, discrepancies with evidence
src/lib/eligibility.ts   FPL percent and the hospital's tier, with the quoted policy line
src/lib/atlas.ts         Waive atlas loader (fixtures/atlas or ATLAS_DIR)
src/lib/savings.ts       estimated / confirmed / actual rules
src/lib/adapters/        extract (gemini, fixture), claims (synthetic Blue Button), hospital (demo partner), store (memory, supabase), waive (live sheet read at WAIVE_URL, fake)
src/lib/cleared.ts       the cleared list (ccn and sheet version, ships empty) and sheetGate
src/lib/audit.ts         append-only audit events (kept when a case is deleted; removed with the case only when its account is deleted)
fixtures/                synthetic case, edge cases, hospitals.json (the three pilot hospitals), hospital-list.json (every CMS hospital: ccn, name, city, state); no atlas copies
vendor/waive-data/       git submodule: the private Waive atlas source (data/atlas/*.json)
supabase/migrations/     SQL (additive only)
tests/                   vitest specs mirror src/lib
docs/BUILD.md            the phased build runbook; docs/build/STATUS.md the tracker
```

## Gotchas

- The Bash tool runs zsh here: `set -- $var` does not split; use `read -r a b <<< "$var"`.
- Design-canvas artboards (`docs/mocks/*.dc.html`) render standalone without their runtime; `{{holes}}` and `<dc-import>` fill only on the canvas.
- `next/font` has no fallback metrics for Atkinson Hyperlegible Mono; `adjustFontFallback: false` is set on purpose.
- The repository is public. Never add private data, keys or real patient documents.
- Every case entry point needs Google sign-in: `src/proxy.ts` sends a signed-out page visit to `/sign-in`, and `requireViewer` / `caseAccess` refuse in code. There is no guest access. `KINDRED_AUTH_BYPASS` is set only for the Playwright `next dev` server on 127.0.0.1:3102 (signed-in specs in `tests/e2e/signed-in/`); a production build ignores it.
- The public mock gallery is published by `.github/workflows/pages.yml` from `docs/`, without submodules (the private one broke the built-in Pages build); a claim that the gallery is updated must be checked by fetching it.
