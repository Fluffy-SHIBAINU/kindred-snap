# Kindred Snap — Design System (locked)

This file is the design source of truth for Kindred Snap. Hallmark, Impeccable, UI/UX Pro Max and the mock restyle pass all read it. Change it deliberately; do not deviate in code without updating it.

## 1. The world

**Night ground.** The screen is the night ground: green-black `#071410`, cream type `#F4EEE0`, and gold `#E6C07B` for a heading word the markup already italicizes, for large amounts, and for the primary button. Cards are glass. It stays exact and unhurried. It is not a clinical blue portal, not a wellness pastel, not an alarm.

Theme lineage: Hallmark deal `Dose` (1/3, seed `kindred-snap-phone-app-deb4·6ae2ed86·2026-11-09·r0`), genre modern-minimal, posture committed, ground **night**. The landing page has no ground card (removed 2026-12-11): it showed design-system words, not product words, and its day tokens went with it. The theme lends palette, radii and surfaces, never layout.

**Signature — the clipping.** Every material finding shows the exact line it rests on: a strip of the actual document (bill line or Medicare Summary Notice line) set as a paper clipping, the amount marked with a mint highlighter stroke, and a one-line source caption ("Bill, page 1, line 3"). Two clippings side by side are the discrepancy. The clipping is the Kindred standard made visible: every value carries its quote.

## 2. Surfaces and modes

| Surface | Mode | Lead skill | What it is |
|---|---|---|---|
| Landing `/` | Persuade | taste (hero), frontend-design (editorial), algorithmic-art (field), theme-factory (palette) | One screen hero: the real phone UI in an app frame, headline naming category and buyer, one hard fact, two actions. Below: an editorial "how a case moves" section built on clippings; the particle field drifts behind the hero like dust in window light. |
| Caregiver app `/case/*` | Operate | hallmark (floor), ui-ux-pro-max (a11y rules) | One primary action per screen, a progress feed of auto steps, clippings for evidence, 56px controls. Minimal, simple, clear. |
| Staff workspace `/staff/*` | Operate | impeccable (operate.md), ui-ux-pro-max (palette + charts) | Top bar + tabs, tables before cards, four states per region, two charts (cases by state; estimated vs confirmed savings). |
| Poster | Experience | canvas-design | One printable key visual: the clipping at monumental scale. Used as the video's opening and closing card. |
| Demo video | — | huashu-motion | 90 seconds, the real UI rebuilt in code, Gemini TTS voice-over, ends on the brand. |

The app is in English. Minimal always wins: when a flourish and clarity conflict, clarity stays.

## 3. Tokens

All colour and type go through tokens. No literal colour or `font-family` outside the token block (`src/app/tokens.css` for the app, `docs/design/kit.css` for the mocks).

| Token | Value | Use |
|---|---|---|
| `--color-paper` | `#071410` | page ground |
| `--color-paper-2` | `#0C241C` | second neutral: bars, panels, waiting steps |
| `--color-paper-3` | `#102B22` | sunken trays, table head |
| `--color-ink` | `#F4EEE0` | text, icons |
| `--color-ink-2` | `rgb(244 238 224 / 0.78)` | secondary text |
| `--color-muted` | `rgb(244 238 224 / 0.62)` | captions, helper text |
| `--color-rule` | `rgb(255 255 255 / 0.1)` | hairlines, card borders |
| `--color-glass` | `rgb(11 33 27 / 0.72)` | cards and fields |
| `--color-line` | `rgb(255 255 255 / 0.2)` | secondary button rim |
| `--color-line-fill` | `rgb(255 255 255 / 0.03)` | secondary button fill |
| `--color-gold` | `#E6C07B` | large amounts, italic heading word |
| `--color-gold-hi` / `--color-gold-lo` | `#FBF1D6` / `#EBCB86` | primary button gradient |
| `--color-on-gold` | `#13181E` | label on the primary button |
| `--color-accent` | `#E6C07B` | confirmed stamp, done icon, chart bar |
| `--color-accent-soft` | `rgb(230 192 123 / 0.18)` | done row, highlighter |
| `--color-accent-ink` | `#13181E` | text on an accent fill |
| `--color-focus` | `#E6C07B` | focus ring, 3px, offset 2px |

Small text stays cream. Gold is the heading emphasis, the large amount, and the primary button, not captions. Printed letters force white paper and `#13181E` ink so a night token does not print blank.

Status is never colour alone: done = gold wash + check icon + the word; active = gold ring + "Working"; waiting = paper-2 + "Next"; needs you = the primary button. Late or missed is muted ink, never red. Destructive actions (delete the case) are ink outline buttons behind a confirmation.

## 4. Type

Headings: **Instrument Serif** 400, loaded with `next/font/google` (self-hosted at build). Italic only where the markup already has emphasis; that word is gold. Body: **Plus Jakarta Sans** 400/500/600/700/800, same loader. **Atkinson Hyperlegible Mono** 400/500 stays for amounts, codes, dates and account numbers, with tabular figures. No tracked capitals; no eyebrows; labels are the body face a step smaller, sentence case.

Fixed rem scale, ratio 1.2, base 18px (`html` at 112.5%): `--text-sm` 16 · `--text-md` 18 · `--text-lg` 22 · `--text-xl` 26 · `--text-2xl` 32 · `--text-3xl` 38 · `--text-display` 46 (landing only). Line-height 1.5 body, 1.15 headings. Phone h1 is 32px. Body measure 60–70ch on desktop. Weights: 400 body and headings, 500 labels and buttons. Headings do not go bold: Instrument Serif is 400 only.

## 5. Space, radius, depth

Spacing scale (spacious, density dial 2): 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64. Phone padding 24px. Groups tight, sections generous; more space above a heading than below it.

Radius: fields 10px, cards 26px, primary and secondary buttons are pills, phone screen 28px. Staff controls keep the 10px field radius.

Depth: `--shadow-card: 0 40px 80px -48px rgb(0 0 0 / 0.9)`. Cards are glass at about 72% with a 1px white hairline. The primary button is the one gradient: `#FBF1D6` to `#EBCB86`, label `#13181E`.

## 6. Components

- **Primary button** `.btn-primary`: 56px tall, pill, gradient `#FBF1D6` to `#EBCB86`, label `#13181E` at 18px/500. Full width on phone. One per screen. Staff primaries use the same gradient and label and keep the 10px radius.
- **Secondary** `.btn-secondary`: same size, pill, line fill, cream text, line rim. **Text link** `.btn-text`: 48px hit target, cream, underline. Hover stays cream.
- **Step row** `.step` with `--done`, `--active`, `--waiting`, `--needs-you`: a glass or paper-2 tray with a 24px icon, a one-line summary, and an optional "Show evidence" disclosure. Done rows are a gold wash with a check; the active row has a gold ring; the needs-you row carries the primary button beneath it.
- **Clipping** `.clip`: glass strip, 10px radius, `--shadow-card`, the document line in Mono, the amount marked with `.hl` (a padded span with accent-soft background; the figure stays cream), the source caption in muted 16px beneath. Two clippings stacked = `.evidence`.
- **Money block** `.money` with `.badge--estimated` (dashed rule, ink-2 text, "Estimated"), `.badge--confirmed` (gold stamp, dark label, "Confirmed by the hospital"), `.money--actual` (glass band, cream text, gold amount, "Actual savings"). The large figure is gold in every kind. Small notes stay cream.
- **Badges**: On caregiver screens the one preview sentence replaces the two badges. The sentence is PREVIEW_SENTENCE in src/components/snap/DemoNotice.tsx: "This is a preview. Real bills are not read and nothing is sent to a hospital yet." Home, the result, done and resolved screens show it; Snap shows it when EXTRACTOR is not gemini. DemoNotice may take its own wording. Private mode does not use DemoNotice; with the practice reader it shows S8 from src/lib/private/copy.ts ("This is a preview. Only the practice files are read. Any other file stays on this phone."). Real and simulated are never confusable on screen. `.badge--demo` "Demo partner · synthetic data" (paper-3 with ink text) and `.badge--synthetic` "Simulated" (rule outline) are not applied in the app; they remain in the design mocks and in video/film/index.html. `DemoBadge` is not rendered. `SimulatedBadge` still renders on the demo controls page (`src/app/demo/page.tsx`). Staff screens render the staff `Badge` (`src/components/staff/Panel.tsx`): "Synthetic data" in the header (`src/app/staff/layout.tsx`) and "Simulated" on the dashboard (`src/app/staff/page.tsx`), the cases list (`src/app/staff/cases/page.tsx`) and the case page (`src/app/staff/cases/[id]/page.tsx`).
- **Alert** `.alert` (paper-2, ink) and `.alert--warn` (paper-3, ink, a calendar or info icon): dates and what happens to them. Never red.
- **Field**: 56px input, 10px radius, glass fill, 1px rule border, visible label above (18px/500), helper text in muted; errors in ink next to the field with the fix.
- **Choice tiles**: two large tappable tiles (min 96px tall), mint when selected with a check.
- **Tables** (staff): 40px rows, head in paper-3, Mono for amounts, `overflow-x: auto` wrapper.
- **Charts** (staff): ink, accent, accent-soft, paper-3 only; direct labels plus a legend; patterns or labels so meaning never rides on colour alone; tooltips on hover and focus; sequential scales are accent lightness steps.
- **Source chips** `.chip-src` (private mode): 28px pill, 16px/500, one per block, naming where the block comes from; none where the caption already names the source. Plain (glass, rule rim, ink-2 text): "Read from your file", "We worked this out", "Demo files". `--assumed` (dashed ink outline, ink text): "Assumed". `--quoted` (paper-3, ink text): "Quoted", the hospital's published policy words. Money is not chipped; it keeps `.badge--estimated`. On paper a chip is the size of the sentence it labels.
- **Ruled blank** `.blank` (private letters): a value left for a pen (name, account number, household size, signature) is a rule to write on, never a field: 1.5px ink underline, 1.15em tall, 150px wide at least, 230px for a name (`--wide`). A named blank carries its label in muted beneath; in the signature block the rule runs the full width. A screen reader hears "blank" or "blank for" and the label.
- **Printed tick boxes** `.tick` (private letters): a choice the app will not make for the reader is a set of 18px squares to tick with a pen (1.5px ink outline, 3px radius, white fill), each with its label; never a checkbox input. Stacked on a phone, in a row on paper. A screen reader hears "Tick box:" before each label.
- **Disclosure row** `.disclosure` (`Disclosure.tsx`): a native `<details>`, closed by default: a paper-2 tray, 14px radius, a 48px summary at 500 with a chevron at the right that turns over when open, the body in ink-2 16px. It opens in place and needs no script. Used for "What is private mode?", "What happens to my files", "How we worked this out", "What we assumed (n)" and each document of the letters packet. Whatever decides whether a figure may show stays outside a closed row. Printing opens every row; on paper a row is a plain block, no tray and no chevron.
- **Household table** `.hh-table` (private result): two columns, "People at home" and "The policy lists"; 16px, head in paper-3 at 500, a rule hairline under each row. Consecutive household sizes with the same tier share a row ("2 to 4"). The assumed row (one person) is mint at 500 with the Assumed chip beside the number, only where another household size would get something else. With no income read, the second column is the free-care income ceiling in Mono.

## 7. Motion

One set of values, the same on both sides: `src/lib/springs.ts` and `--motion-*` / `--spring-*` in `src/app/tokens.css` on the web, `Motion` in `ios/KindredSnap/KindredSnap/Sources/Motion.swift` in the app. Interactive motion moves on springs, so it follows the finger and a new tap picks a running move up where it is, at its speed. A spring is two numbers, read the same on both sides: how long the move looks, and its bounce. Bounce is 0.15 at most (owner, 2026-12-11): a move may pass its end by under 1% and settle, never wobble. Nothing else overshoots, and no curve is ever applied to a bill, an amount or an eligibility result itself: a result's lines rise and fade into place, and no figure counts up or bounces on its own.

| Spring | Looks | Bounce | Use |
| --- | --- | --- | --- |
| press | 120ms | 0.10 | a press going in (scale .97) |
| release | 240ms | 0.15 | a press letting go |
| settle | 320ms | 0.12 | a disclosure and its chevron, a step's check, the current-step pill, a screen's content arriving, the Confirmed stamp, a case tile opening into its case |
| reveal | 500ms | 0.10 | a result arriving, the one place weight helps |

| Token | Time | Use |
| --- | --- | --- |
| quick | 160ms | hover, colour |
| base | 240ms | a status or error line fading in, a step's colour changing, the skeleton fading in |
| stagger | 60ms | between a list's items; the fourth item on arrives with the third |

The fades and waiting loops keep the exponential-out curve (`cubic-bezier(.16,1,.3,1)`); the sun and clouds behind Home keep the slow ambient curve.

On the web, CSS carries each spring as a `linear()` curve (`--spring-*-time`, `--spring-*-curve`, generated from `springs.ts` and held to it by `tests/springs.test.ts`), so entrances, checks, the pill, disclosures and the stamp run without JavaScript. The Motion library (`motion`) does only what CSS cannot: the press and release, and the chevron, which a second tap picks up mid-way (`Springs.tsx`, one listener on the document; it loads when the page is idle and the CSS press stands in until then). A case tile on Find Your Case or Account grows into the case it opens (View Transitions); a browser without them simply shows the case. In the app every spring is SwiftUI's own `.spring(duration:bounce:)`, which keeps a move's speed when it is interrupted.

Rules. Nothing makes a person wait: the action bar never animates in, and a press works during any animation. A control that starts server work shows it in the first frame after the tap (its spinner, and it ignores a second press) until the answer comes; no progress bar or step is ever made up. Entrances run once, when a screen's content first appears, never on scroll and never on a refresh in place. On the web, movement and entrances use `transform`, `scale`, `rotate` and `opacity` only; a hover may also cross-fade colour. Focus rings appear at once, never faded in. The "Confirmed" stamp lands once (scale 1.06 → 1, settle). The flagged bill line's dot pulses three times, then stays still. In the app, a slow screen shows a still skeleton in its shape after 150ms. The step the person is on lights up as its screen arrives (scale .85 → 1, settle). Loops exist only while the app works (the reading scan line, the step spinner) and behind Home (the sun and clouds, long periods on the slow ambient curve); no other decoration loops. On the landing page the particle field drifts and pauses off screen.

Gestures (app). A swipe from the left edge goes back one screen, to the screen the web's Back button shows: an action's answer is a new screen on both sides, a redirect replaces the screen. The share sheet closes with a drag down.

Haptics (app): a result arriving, letters sent, and an action that failed; a light selection tick when a disclosure opens or closes. No haptic on an ordinary press.

Bars. The page scrolls under the header and the action bar. In the app both are paper at 82% over the system's thin material, with a hairline only while content is under that edge (`BarGround`, `Bars.swift`); on the web the action bar is paper at 85% over a blur and keeps its hairline, and the top of the page fades out under the header once it has scrolled (`data-scroll-edge`, marked by `ScrollEdge.tsx`; no fade at rest, nothing animates, and without JavaScript the edge stays plain). Under Reduce Transparency (`prefers-reduced-transparency`) or Increase Contrast (`prefers-contrast: more`) the bars are solid paper. Increase Contrast also turns `rule` and `line` to #857C68 and `ink-2` and `muted` to #403F52, the same on both sides. Safari's grey tap box is off: every control shows its own press.

Reduce Motion (`prefers-reduced-motion` on the web, `accessibilityReduceMotion` in the app): every change is instant, or a short plain fade where something appears in the app; loops, drift and the particle field stand still. Springs, the press, the chevron and the case tile's growth do not move. The swipe back still works and goes back without the slide. No scroll-jacked reveals.

## 8. Copy

Plain, grade-6 reading level, active voice, sentence case. Controls name the action and its object ("Approve and send to the hospital", "Take the photo again"). Errors name the problem and the fix. The hospital's and Medicare's own words appear only inside clippings, quoted exactly. Money is always labelled estimated, confirmed or actual. Never "0 users", never invented figures, never a promise about outcomes.

## 9. Accessibility floor

Body 18px minimum on every device; headings one level at a time; controls ≥48px (primary 56px); every control a real `<button>`, `<a href>`, `<input>` + `<label>`; `aria-label` on icon-only controls; decorative SVG `aria-hidden`; `:focus-visible` ring 3px `--color-focus` offset 2px, instant; status announced with `role="status"` once per change; zoom never locked; `overflow-x: clip` on html and body; keyboard path through the whole caregiver journey; skip link first. Checked with axe (Playwright) and a manual walkthrough recorded in `docs/a11y-walkthrough.md`.

## 10. Floor and bans (merged from Hallmark, Impeccable, taste, UI/UX Pro Max)

Never: literal colours outside tokens · `transition: all` · animating width/height/top/left · eyebrows or tracked-caps labels · middle-dot meta strings (the demo badge uses a plain " · " only inside its own fixed label) · purple-to-blue gradients · gradient text · card in card · emoji as icons · fake status bars · decorative status dots · coloured left borders · hard offset shadows · invented metrics, testimonials or logos · a modal where inline disclosure works · red or amber for lateness · placeholder-only labels · colour as the only carrier of meaning · "0 users".

## 11. Stamp (first lines of the app stylesheet)

```
/* Hallmark · shape: app screen · genre: modern-minimal · theme: Dose (deal 1/3, seed kindred-snap-phone-app-deb4·6ae2ed86·2026-11-09·r0)
 * nav: top bar, one wordmark, Sign in or Sign out, and the Account icon; Back on the iPhone · signature: the clipping · states: loading, empty, error, full · dose: white
 * axes: light/grotesk-sans/chromatic-green · posture: committed · contrast: pass · v2.0.0 */
```
