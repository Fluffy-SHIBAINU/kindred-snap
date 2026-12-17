# Snap: Apple design audit (WWDC fluid-interface guidance, sections 1 to 16)

Main at 853b1fc. iPhone app (SwiftUI, iOS 18.0 minimum) and web (Next.js). Both are light only (`preferredColorScheme(.light)` in KindredSnapApp.swift:13, `color-scheme: light` in tokens.css), so there is no dark set. PR 48 (springs, press, gestures, haptics) and PR 49 (Back) are taken as done and are not redone. Line numbers are main's.

## Shared pieces (every patient screen uses them)

| Area | Now (main) | The guidance asks | Fix or leave | Why |
|---|---|---|---|---|
| §1 Press, iPhone | `Press` scales .97 on `isPressed`, press and release springs (Components.swift:9-22); `ChoicePill` and the picker rows use it (Screens.swift:1225-1255, 950) | feedback on touch-down | leave | already on touch-down (PR 48) |
| §1 Press, web | Springs.tsx presses on `pointerdown` for `button, a[href], label.motion-lift, summary` (Springs.tsx:6, 24-29, 58); CSS `:active` until it loads (motion.css:241-248); every pressable `<label>` carries `motion-lift` (classes.ts, PrimaryAction.tsx:6-8, QuestionsForm.tsx:36-38) | feedback on pointer-down | leave | already on pointer-down |
| §1 Safari tap box, web | no `-webkit-tap-highlight-color` set | one press feedback, nothing laid over it | leave | recorded in iOS 27.2 Safari on the simulator, tapping the Account link: no grey box with main's CSS (`recordings/safari-tap-before.mp4`), so there is nothing to remove there. Not checked on Android Chrome |
| §1 Latency, iPhone | timers only for polling the server (Screens.swift:275, 1578), search 250 ms after typing (Screens.swift:1012), Fast Scan running steps (Screens.swift:1515, 1523) | no artificial waits on the input path | leave | each waits on the server or is a product step; typed text echoes at once |
| §1 Latency, web | same set (Poller.tsx:18, HospitalPicker.tsx:54, RunFastScan.tsx:74, 94) | same | leave | same reason |
| §1 Press inside a scroll view, iPhone | buttons inside the page's `ScrollView` (tiles, text links) may get UIScrollView's short delay before `isPressed` | feedback on touch-down | leave, not measured | not recorded; a change would be a global `delaysContentTouches = false`, which affects every scroll start on a control, so it needs its own look |
| §3 Interruptibility | every move is a SwiftUI spring (Motion.swift:27) or a Motion spring on the web; a second tap carries on (Springs.tsx:43-56) | interruptible, from the current value | leave | already so |
| §4 Springs | press 0.12/0.1, release 0.24/0.15, settle 0.32/0.12, reveal 0.5/0.1 (Motion.swift:15-18, src/lib/springs.ts) | damping 1.0 (bounce 0) for UI no flick started | leave, **open question** | the owner capped bounce at 0.15 on 2026-12-11 (DESIGN.md §7); the overshoot is under 1%. Bounce 0 on settle and reveal is the owner's call |
| §5, §6, §9 Velocity, projection, rubber-band | edge swipe back is the system pop (SwipeBack.swift:57-62); sheets are system sheets (Loader.swift:204, HomeView.swift:19); scrolling is native | release velocity, projection, rubber-band | leave | the system carries velocity, projects and rubber-bands; there is no custom drag |
| §7 Same path in and out, iPhone disclosures | `if open` with `Motion.appear` both ways (Components.swift:532-541; Screens.swift:439, 616, 746) | leave the way it came | leave | symmetric |
| §7 Same path, web disclosures | `<details>` content rises in on open (motion.css:191) and closes at once | symmetric | leave | an animated close needs `::details-content` and `interpolate-size`, which not every browser the app supports has; an instant close is a change, not a motion that leaves another way |
| §7 Case tile into its case, web | View Transition named per case (CaseTile.tsx:15, 44) | out by the path it came in | leave | checked: Back runs the same named group (`::view-transition-group(case-…)`), so the case shrinks back into its tile |
| §12 Bars, iPhone | header and action bar are solid paper; the page is cut off hard at both; the bar always has a hairline, the header never (Components.swift:120-121, 224) | translucent bars the content scrolls under; a hairline only where content meets the bar | **fix** | `BarGround` (Bars.swift): paper at 82% over `.ultraThinMaterial`; hairline only while content is under that edge (`onScrollGeometryChange`, iOS 18) |
| §12 Bars, web action bar | solid `bg-paper` with `border-t` (ActionBar.tsx:10) | translucent, content under it | **fix** | paper at 85% with a blur; hairline kept (the web cannot cheaply tell when content is under it) |
| §12 Scroll edge, web header | the header sits above the scroller; the page is cut off hard under it ((caregiver)/layout.tsx:35) | a soft edge, not a hard cut, once content meets the bar | **fix** | `ScrollEdge.tsx` sets `data-scrolled` from a passive scroll listener; motion.css fades the scroller's top 20 px then. No fade at rest, none while a control has keyboard focus (so a focus ring is never faded), and nothing animates |
| §12 Sign-in sheet, iPhone | system sheet, solid paper (Loader.swift:204-206) | material | leave | the sign-in buttons' own brand rules; drag and velocity are the system's |
| §14 Reduce Motion | handled everywhere: `Motion.animation(reduce:)`, loops still (Components.swift, HomeView.swift:215-247); web `prefers-reduced-motion` (motion.css:258, base.css:24) | gentle or no motion | leave | already complete; the new scroll edge is not motion and looks the same |
| §14 Reduce Transparency | nothing was translucent | solid when asked | **fix, with the bars** | the new bars are solid paper under it (iOS `accessibilityReduceTransparency`, web `prefers-reduced-transparency`; checked in the browser: background `rgb(255 246 228)`, `backdrop-filter: none`) |
| §14 Increase Contrast | not handled; hairlines #EADFC6 on white are about 1.3:1 | near-solid surfaces, defined borders | **fix** | `Palette.rule` #857C68 (about 4:1), `ink2` and `muted` #403F52 under Increase Contrast (Theme.swift); the same under `prefers-contrast: more` (tokens.css; this also reaches the staff and admin pages, which use the same tokens); the bars go solid |
| §15 Type sizes | every face scales with Dynamic Type through `UIFontMetrics` (Theme.swift:94-106); the header is capped at xxxLarge with the large content viewer (Components.swift:226); the bar goes inline at accessibility sizes (Components.swift:138) | Dynamic Type, layout scales with text | leave | already so |
| §15 Tracking | display -0.018em (Theme.swift:153-155, base.css h1-h3); body 0 | tighten large, body near 0 | leave | already so |
| §15 Leading | body 1.55 (base.css), `bodyLeading` (Theme.swift:131) tighter at accessibility sizes; headings 1.05-1.15 | tight headings, looser body | leave | already so |
| §15 Fixed-size text | Google button label `.system(size: 22)` (Loader.swift:191) | Dynamic Type | leave | Google's brand button, out of scope |
| §13 Haptics | result, letters sent, errors; selection on disclosures and choices (Components.swift:24-32, Screens.swift:451, 535, 1257, 1619) | causal, same frame, only where earned | leave | already so |
| §16 Wayfinding | Back on every screen but Home, edge swipe, wordmark goes Home | where am I, how do I get out | leave | already so |

## Screens

| Screen | iPhone | Web | What it uses | Fix or leave | Why |
|---|---|---|---|---|---|
| Home | HomeView.swift:3 | src/app/page.tsx | own top row, no bar; sun and clouds drift on 7 s and 70-95 s periods, still under Reduce Motion | leave | no bar to change; the drift is far from 0.2 Hz |
| Sign in | Loader.swift:180 (sign-in sheet) | /sign-in (route.ts, a redirect to Kindred ID) | system sheet; the web hands over to Kindred ID | leave | brand buttons; nothing of Snap's to draw |
| Snap | Screens.swift:82 | (caregiver)/snap/page.tsx | Shell / caregiver layout, action bar | fix (shared bars, edge, contrast) | gets the shared fixes |
| Income | Screens.swift:186 | case/[id]/income/page.tsx | Shell, choice tiles, action bar | fix (shared) | same |
| Working | Screens.swift:263 | case/[id]/working/page.tsx | Shell, step feed, action bar | fix (shared) | same |
| Result | Screens.swift:402 | case/[id]/result/page.tsx | Shell, clippings, money block, disclosure, action bar | fix (shared) | same; the long page shows the bars best |
| Done | Screens.swift:522 | case/[id]/done/page.tsx | Shell, action bar | fix (shared) | same |
| Resolved | Screens.swift:564 | case/[id]/resolved/page.tsx | Shell, disclosure, action bar | fix (shared) | same |
| Account | Screens.swift:639 | (caregiver)/account/page.tsx | Shell, case tiles, field, disclosure | fix (shared) | same |
| Find your case | Screens.swift:753 | (caregiver)/resume/page.tsx | Shell, field, action bar | fix (shared) | same |
| Hospital picker | Screens.swift:886, 901 | (caregiver)/scan/page.tsx, HospitalPicker.tsx | Shell, search field, rows rise in on the settle spring (Screens.swift:950-954) | fix (shared) | same; the rows' spring is unchanged |
| Questions | Screens.swift:1063 | case/[id]/questions/page.tsx, QuestionsForm.tsx | Shell, `ChoicePill` (Screens.swift:1215), action bar | fix (shared) | same |
| Ready | Screens.swift:1331 | case/[id]/ready/page.tsx | Shell, action bar | fix (shared) | same |
| Running | Screens.swift:1481 | RunFastScan.tsx | Shell, step feed | fix (shared) | same |
| Pay | Screens.swift:1538 | case/[id]/pay/page.tsx, pay/return/page.tsx | Shell, action bar; web return page | fix (shared) | same |
| Scan answer | Screens.swift:1606, 1654 | FastScanAnswer.tsx, ScanAnswerBar.tsx | Shell, action bar | fix (shared) | same |

Staff, admin and demo pages are not patient screens. The shadcn `Sheet` and `Dialog` are not used by any patient page: leave.
