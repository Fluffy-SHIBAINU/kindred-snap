# Screenshots for the Apple design pull request

Before is main at 853b1fc; after is the pull request's head. Synthetic sample case and the test sign-in only.

- `before/`, `after/`: `ios-*` iPhone 17 simulator (iOS 27.2), `web-*` Chromium at 390 x 844. Variants: `default`, `reduce-motion` (iPhone: the setting was written to the simulator and read back as on; still pictures look the same as default, because Reduce Motion changes only movement), `large-text` (iPhone: text size XXXL; web: text at 150%), `more-contrast` (Increase Contrast / prefers-contrast: more), and on the web `reduce-transparency`. `-scrolled` is after one swipe up.
- `recordings/`: the result screen scrolled down and back, before and after (`ios-bars-*.mp4` runs Snap, Result and Account; `web-bars-*.webm` the web result screen). `safari-tap-*.mp4`: a tap on the Account link in iOS Safari on the simulator, with main's CSS and with a transparent tap highlight; neither shows a grey box, so that change was dropped.
- Both sides are light only, so there is no dark set.
- `AUDIT.md`: the audit table.

A simulator cannot show haptics or 120 Hz, and the iPhone Reduce Transparency setting has no simulator switch, so the solid bar under it is checked in code only. No iOS 18 runtime is installed, so the iOS 18 look was not checked on a simulator; the code uses only iOS 18 APIs.
