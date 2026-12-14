# P6: i18n and geometric stability

Status: implemented from code inspection on 2026-11-05. The master spec phase list was not reachable for this change; the scope is taken from [REDESIGN-PLAN.md](REDESIGN-PLAN.md) ("theme and i18n stability", "compare geometry and editing state before/after language/theme changes"). Nothing was measured in a browser; the geometric verification below is from source review plus node tests, not a layout audit.

## What already existed and is preserved

- Language and theme are React state in shared context/provider hooks ([i18n/index.tsx](../src/i18n/index.tsx), [theme.ts](../src/lib/theme.ts)). No component keys on `lang`/`theme`, so switching them re-renders instead of remounting: the document, undo/redo history, mode, view, zoom, selection, dialogs, tour step and unsaved inputs survive a language or theme change.
- Placements and crops are stored in display points ([types.ts](../src/lib/types.ts)); geometry conversions depend only on page geometry and rotation, never on the interface language or theme. Date and text marks keep the text and box they had when placed; a language switch never re-measures or re-fits existing marks (only new marks use the current language and a fresh measurement).
- Toolbar labels that sit next to geometry-bearing rows use `StableText`, which reserves the larger of the PT/EN widths, and the toolbars hide labels instead of letting them clip.
- Language/theme are preferences only: they are not part of the saved session ([storage.ts](../src/lib/storage.ts) stores document, sources, signatures and settings), so restoring a session cannot ulteriorly mute imported document data into the wrong language.

## Changes in P6

- The privacy badge in the main toolbar and the selection/status text in the organizer toolbar are now also width-stable across PT/EN (`StableText`). Both toolbars are `flex-wrap: wrap` containers directly above the page grid: an unresolved width change could re-wrap a toolbar and move the page canvas, so these were the two remaining translatable labels that could shift geometry on a language change.
- New pure helper `migrateStampDefault` ([marks.ts](../src/lib/marks.ts)): when the language changes while the editor is open, only the stamp text that the user has not chosen yet follows the new language (preset 0), matching how the date and default text are recomputed for new marks. A chosen preset or typed text is preserved; preset chips simply stop highlighting, as before.
- Tests: [marks.test.ts](../src/lib/marks.test.ts) covers the stamp-default migration and the text-layout determinism/input-only dependence that keeps on-disk mark geometry language-free.

## Review fixes (2026-11-05)

The first review of this phase found three regressions, fixed here:

- Unconditional `.toolbar.main, .toolbar.sub { flex-wrap: nowrap; overflow-x: auto }` turned the headers into scroll containers, which also computed `overflow-y: auto` and clipped the help menu opening below the header, and it overrode the ≤760px "wrap into two rows" layout of the main toolbar. The nowrap rules are now `@media (min-width: 761px)` only, without `overflow-x`; the mobile blocks (wrapped main toolbar, scrolled sub toolbar, `position: fixed` menus) keep their own layout.
- `.modal-footer` as an equal-column grid assumed button-only footers: the export and image-creation dialogs put a one-line summary `<span class="grow">` in the footer, which became a narrow wrapping column. The footer is flex again, with only the buttons equalized by `flex: 1 1 0` and the summary span restored to `flex: 0 1 auto`.
- A visit via a `?theme=` link (the site's app CTA adds `?theme=<current>`) persisted the forced theme into localStorage, wiping the stored preference without explicit action. Now the URL only forces the theme for that visit: `storageChange` skipped while a URL theme is active, and any explicit user change (`apply`) resumes persisting. `parseTheme` and `storageChange` are exported and covered in [theme.test.ts](../src/lib/theme.test.ts).

The outstanding limits below are unchanged.

## Limits and deferred verification

- That a language change cannot re-wrap the toolbars at any viewport width is argued from reserved label widths and hidden-label CSS, not measured; `sel-info` reserves the larger PT/EN wording for single/double digit counts only.
- Placement geometry stability across a language switch rests on there being no re-fit path for stored marks; a browser comparison of geometry and editing state before/after language and theme changes, per the plan's verification matrix (viewport × language × theme), remains outstanding.
- The stamp-default migration deliberately leaves a user-chosen preset from the other language unhighlighted; that is state preservation by design, not a bug to fix.
