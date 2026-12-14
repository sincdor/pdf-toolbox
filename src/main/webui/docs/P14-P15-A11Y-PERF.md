# P14–P15: accessibility and performance

Status: implemented from code inspection on 2026-11-05. The master spec file was not reachable for this change; scope follows [REDESIGN-PLAN.md](REDESIGN-PLAN.md)'s audit of the shared modal (accessible name, focus restoration), keyboard operation of the help menu and tours, error/loading announcements, unvirtualized page grids and thumbnail/canvas memory. Nothing was exercised in a browser; the claims below are from source review plus node tests.

## P14 changes (accessibility)

- **Shared modal focus restoration** ([Modal.tsx](../src/components/Modal.tsx)): `document.activeElement` is captured before `showModal()` and focus returns to the opener when the dialog unmounts, including after Escape (`onCancel`) and after a self-initiated `close()`. Native `showModal()` already traps Tab; the restored focus was the missing half.
- **Help menu keyboard operation** ([HelpMenu.tsx](../src/components/HelpMenu.tsx)): the `role="menu"` now supports ArrowDown/ArrowUp (skipping disabled items), Home/End and Escape (capture phase, focus returns to the trigger button, Escape propagation is stopped). The first enabled item receives focus on open, and choosing an item restores focus to the trigger. The trigger button gains `aria-label`.
- **Tour step dots** ([Tour.tsx](../src/components/Tour.tsx), styles.css): the clickable `<i>` elements are now real `<button type="button">` elements with `aria-label` (`t.common.goToStep`, PT/EN) and `aria-current="step"`; CSS reproduces the previous dot appearance and keeps the global focus-visible outline.
- **Announcements**: the loading overlay in [App.tsx](../src/App.tsx) is `role="status"`. Errors in dialogs already use `role="alert"`.
- **Accessible names for icon-only buttons**: header undo/redo, organizer toolbar and per-card rotate/delete, editor zoom −/+, placement delete "✕" (all previously carried only `title`, which disappears from the accessibility tree on some narrower widths where `.lbl-text` is hidden — here there is no visible label at all).

## P15 changes (performance)

- **Incremental page grid** ([Organizer.tsx](../src/components/Organizer.tsx), new [gridWindow.ts](../src/lib/gridWindow.ts)): the grid renders the first 60 page cards, then grows by 48 while an IntersectionObserver sentinel inside the scrolled grid is near the viewport; a keyboard-reachable "Show more pages" button is also available, and the selection/undo work on the whole document either way. This caps the initial DOM/canvas observer count for large documents without layout-window arithmetic (which changes geometry and was deliberately not used).
- **Thumbnail cache bound to an LRU** (new [lru.ts](../src/lib/lru.ts), used in [render.ts](../src/lib/render.ts)): the object-URL cache no longer grows without limit in a long session; it now caps at 500 entries. Eviction simply drops the cache entry (the promise a consumer already holds stays valid; the URL is not revoked, so rendered thumbnails never break). `releaseThumbs()` revokes the cached URLs and is called when the document is closed or everything is cleared — the only moments when no thumbnail `<img>` is mounted, so a reload regenerates on demand (undo included).
- **`Thumb` is memoized** ([Thumb.tsx](../src/components/Thumb.tsx)): selection changes re-render cards but skip the unchanged thumbnail subtree.

## Review notes and limits

- Windowed rendering means drop targets do not exist for pages that have not been rendered yet; a drop past the rendered window still commits through `movePages`, which clamps to the end of the document, the same as dropping after the last card today.
- The `IntersectionObserver` callback checks `entries.some(isIntersecting)` instead of destructuring the first entry, so an empty callback cannot throw.
- The focus restoration keeps a stale element reference if the opener is later removed from the DOM; `focus()` then silently does nothing and focus lands on `body` — acceptable for a dialog opened by a stable header/toolbar control.
- Not done (deferred, needs browser measurement per the plan): contrast measurement, target-size audit, virtual windowing with absolute positioning, thumbnail `content-visibility`, and the full viewport × language × theme matrix. No new dependencies were added.
- Tests: [gridWindow.test.ts](../src/lib/gridWindow.test.ts), [lru.test.ts](../src/lib/lru.test.ts) (including the regression test that `set` refreshes recency) and [render.test.ts](../src/lib/render.test.ts) cover the cache keys (rotation and crop participate) and the batch growth in node.


## P15/P16 follow-up (2026-11-05)

The organizer now mounts a row-aligned window with overscan, and editor canvases are aborted and released when pages leave the window. PDF.js rendering in comparison, receipt OCR, smart rename and prepare-send uses the existing page pixel/dimension limit. Node tests cover row calculations and the canvas scale limit. The rail still mounts every thumbnail; other image and canvas workflows require a complete budget audit. Thumbnail URL revocation remains unverified in a browser.

The e2e script now includes all eight viewport sizes and system preference, a 200-page organizer scroll check, homepage LCP/CLS observers (CLS threshold 0.1), and app initial JS Resource Timing transfer reporting. These additions were not run because browser execution was prohibited. Consequently no LCP, CLS, JS transfer, large-document, or visual-regression results are claimed. Baseline screenshots and pixel comparison are still missing. No dependencies were added.


## Review follow-up (2026-11-05)

Organizer and rail touch capture now belongs to their stable scrolling containers; rail rows are windowed with overscan. Imported JPEGs, recompression, page rendering, image export and raw embedded-image extraction use shared 8192-side / 16-megapixel limits. The e2e harness now checks editor and rail bounds and URL revocation, measures JavaScript in a fresh context through network idle, and compares PNG screenshots in a canvas with a tolerance and `UPDATE_BASELINES=1` mode.

Browser execution was explicitly prohibited. No baseline screenshots or browser measurements were generated, and these scenarios remain unverified; the visual suite requires baseline generation before its normal mode can pass. Node tests and TypeScript were run locally. No dependencies were added.

The subsequent external e2e run failed at its first visual comparison because the baseline directory was empty. The existing screenshots cover only five viewport sizes and two themes and have not been verified against the current capture sequence. A browser run with `UPDATE_BASELINES=1 npm run test:e2e` is needed to generate and review the complete baseline set, followed by a normal run; no later performance or large-document results can be inferred from that failure.


## Review fixes (2026-11-05)

Organizer virtual rows now reserve room for touch controls, including coarse-pointer desktop layouts. Editor placement canvases are mounted only near the viewport, except for an active text edit. PNG dimensions are checked from the IHDR before decoding; imports exceeding the shared area or side limits are rejected with localized feedback. Unit tests cover the PNG limits and malformed headers. The browser suite now checks card content bounds and scrolls a 200-page document after repeating a signature, asserting that visible marks render and placement canvases remain bounded.

`npx tsc --noEmit` passed; `npx vitest run` passed 76 files and 372 tests. Browser execution was prohibited, so screenshots were not generated or reviewed and the new browser assertions and performance measurements remain unverified. The previous external run stopped at the missing first baseline; a baseline update and normal external rerun are still required.


### Review follow-up

JPEG, PNG, GIF and WebP dimensions are checked against the shared raster budget before decoding in imports, photo scan and ID copy. Images with unrecognized headers are rejected because their dimensions cannot be verified safely. The Pages sheet uses a numeric destination field, so each mounted rail row has constant DOM size; the large-document scenario now checks this explicitly. Unit tests cover JPEG, GIF and WebP header limits and malformed JPEG data.

TypeScript passed and Vitest passed 76 files / 374 tests. The user prohibited running the app in a browser, so baselines could not be generated or reviewed and neither baseline mode nor the normal e2e run was executed. The prior external run still fails on the missing baseline; no performance or URL lifecycle measurements are claimed.


## Browser audit and measurements (2026-11-07)

Both suites now run in `npm run test:e2e` (`e2e/a11y-perf.mjs`, wired from `e2e/run.mjs`).

### P14: WCAG 2.2 AA

The full per-criterion table, the list of audited states and the violations found and fixed are in [WCAG-AUDIT.md](WCAG-AUDIT.md). Summary: 544 axe-core 4.14.0 scans (home, organizer, every toolbar and "More" action and the dialog it opens, export, sign editor and every sign tool, forms, tours, password, HEIC, personal data, signature verification, settings, shortcuts, site home and tool pages) in PT/EN x light/dark x 1366/390 px; the run fails on any serious or critical violation. Violations found and fixed: nested interactive roles (page cards and marks), one contrast failure, two label-in-name mismatches, one unfocusable scroll region, plus three issues found by the explicit keyboard checks (invisible focused card actions, a phone pane that covered the focused mark, no non-drag page reorder on desktop). No rules are excluded.

### P15: interaction latency and memory

Method: `PerformanceObserver` of type `event` (`durationThreshold: 16`, interaction entries only) records the longest interaction (input to next paint, 8 ms resolution) for each action driven with real input. Profiles: desktop 1366x800; desktop with CDP `Emulation.setCPUThrottlingRate` 4x; phone (390x844, touch, DPR 3, `isMobile`) with 4x CPU throttling. Document: a generated 200-page PDF. Heap: `Performance.getMetrics` `JSHeapUsedSize` after two forced `HeapProfiler.collectGarbage` calls (`measureUserAgentSpecificMemory` needs cross-origin isolation, which the app deliberately does not enable).

Budgets, enforced by the e2e: INP-like latency under 200 ms on desktop and under 500 ms with 4x CPU throttling (also on the phone profile); heap after closing the 200-page document within 30 MB of the empty-app baseline; heap growth of at most 12 MB between the second and third open/close cycle (a leak that survives garbage collection would grow each cycle).

Results of the final run (ms, longest interaction per action):

| Action | Desktop | Desktop 4x CPU | Phone 4x CPU |
| --- | --- | --- | --- |
| Open file (choose-files click) | 32 | 16 | 24 |
| Open sign editor | 48 | 64 | 40 |
| Add signature (use sample) | 56 | 168 | 168 |
| Place signature | 32 | 72 | 56 |
| Zoom (in, in, out; worst) | 32 | 56 | 64 |
| Open export dialog | 48 | 88 | 72 |
| Start export | 48 | 56 | 40 |
| Informational: click to first card of the 200-page file | 68 | 125 | 118 |

Heap (MB): baseline 4.4; with 200 pages loaded 7.5 desktop / 6.6 phone; after closing 8.9; after repeated cycles 2 and 3: 9.3-9.4 and 9.2-9.5. The residual 4.5 MB over the baseline is the one-time cost of the PDF.js worker and lazy chunks, and it does not grow across cycles (about +0.1 MB), so there is no leak at this scale. All numbers are within budget; the worst case (168 ms for "add signature" under 4x throttling and phone emulation) is the closest to a limit but is well under 500 ms. No performance regressions were found, so no performance code changes were needed.

Limits: a generated blank-page PDF is cheap to render, so these numbers do not represent image-heavy scans; the export measured is the vector export. The first-card figure is not an interaction metric and is not budgeted. Headless Chromium with CPU throttling approximates, but does not replace, measurement on a real mid-range phone, which remains a manual note.
