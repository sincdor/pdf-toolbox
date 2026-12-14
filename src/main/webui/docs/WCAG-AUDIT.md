# WCAG 2.2 A/AA audit

Date: 2026-11-07. Scope: the app (`src/`) and the public site (`site/`), Portuguese and English, light and dark theme, desktop (1366x800) and phone (390x844). Method: axe-core 4.14.0 (`node_modules/axe-core/axe.min.js`, injected with `page.addScriptTag`) driven from `e2e/a11y-perf.mjs` (`a11yAudit`, part of `npm run test:e2e`), plus explicit keyboard assertions in the same file. Real assistive technology (NVDA, VoiceOver, TalkBack) was not available in this environment; the screen-reader column below means "accessible name, role and state exposed to the accessibility tree, verified by axe rules", not a listening test. A manual screen-reader pass remains a recommended follow-up.

## Automated coverage

axe runs with the tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa`, `wcag22aa` (which includes `target-size`, 2.5.8). The e2e fails on any `serious` or `critical` violation, and on a scenario step that cannot be performed. Result of the final run: **544 axe scans, 0 serious/critical violations** across the eight language/theme/viewport combinations. No axe rule is disabled and nothing is excluded.

States scanned in every combination (the list is also written to `e2e/screenshots/a11y-report.json` by each run):

- App: empty home; settings and privacy dialog; help menu; shortcuts dialog (desktop); merge and compare dialogs; organizer; organizer with a selected page; every action of every toolbar menu on desktop (open menu plus the dialog or inline state each action opens: batch, compress, split, images, crop, interleave, numbering, duplicates, blank pages, OCR, receipts, smart rename, PDF to Excel, PDF to text, translate, embedded images, personal data, redact, export, properties, bookmarks/outline, signature verification, ID copy and so on); the same actions through the phone "More" sheet; export dialog and its finished state; sign editor with a placed signature; phone tools sheet; every sign tool panel (every tool in the picker, plus form creation) and a form widget; the organize and sign tours, every step; password prompt; HEIC collection dialog; personal-data results; signature verification.
- Site: home, a tool page (organize) and the batch page.

## Violations found and fixed

| Rule (criterion) | Where | Fix |
| --- | --- | --- |
| `nested-interactive` (4.1.2) | Organizer page cards were `role="button"` containing rotate/delete buttons; editor placements were `role="button"` containing a delete button and a text area | Card is now `role="group"` with a real `<button class="card-select" aria-pressed>` for selection (Enter/Space handled there); placement is `role="group"` |
| `color-contrast` (1.4.3) | Source file name in the footer of a selected card, 3.92:1 in light theme | `.card.selected .card-foot` uses `--text` |
| `label-content-name-mismatch` (2.5.3) | Brand button (aria-label "Home" while showing the app name); toolbar menu items whose visible text included the keyboard shortcut | Brand label is "App name: Home"; the shortcut is CSS generated content (`data-shortcut`) so the name equals the label |
| `scrollable-region-focusable` (2.1.1) | Editor page scroller with no focusable content | `tabIndex=0`, `role="region"`, accessible name |
| Found by the manual checks, not by axe: 2.4.7/2.4.11 | Page-card actions (rotate, delete) stayed at `opacity: 0; pointer-events: none` when focused by keyboard, so a focused control was invisible | `.card:focus-within .card-actions` is shown |
| Found by the manual checks: 2.5.7 | Desktop page order could only be changed by dragging | Toolbar actions Move left/right and Alt+Arrow on the focused page card (new shortcut listed in the shortcuts dialog, PT/EN) |
| Found by the manual checks: 2.4.11 | On phones the floating properties pane fully covered a focused mark near the bottom of the page | `scroll-padding-bottom` on the page scroller keeps focus clear of the pane |

## Per success criterion

Status: Pass, N.A. (not applicable, reason given). Evidence: **axe** = automated rule(s) listed, 0 violations in 544 scans; **e2e-kbd** = assertion in `manualCriteria` of `e2e/a11y-perf.mjs`; **review** = code/design inspection, no automated or live check.

### Perceivable

| SC | Level | Status | Evidence |
| --- | --- | --- | --- |
| 1.1.1 Non-text content | A | Pass | axe `image-alt`, `input-image-alt`, `role-img-alt`, `svg-img-alt`, `area-alt`. Decorative icons are `aria-hidden` (lucide default); page thumbnails are decorative inside a labelled card |
| 1.2.1, 1.2.2, 1.2.3, 1.2.4, 1.2.5 Time-based media | A/AA | N.A. | The app and site contain no audio or video |
| 1.3.1 Info and relationships | A | Pass | axe `aria-required-children`, `aria-required-parent`, `list`, `listitem`, `definition-list`, `dlitem`, `th-has-data-cells`, `td-headers-attr`, `label`, `form-field-multiple-labels`, `scope-attr-valid` |
| 1.3.2 Meaningful sequence | A | Pass | review: DOM order equals visual order in dialogs, toolbar and sidebar; axe `tabindex` |
| 1.3.3 Sensory characteristics | A | Pass | review: instructions name controls by label, not shape or colour |
| 1.3.4 Orientation | AA | Pass | review: no orientation lock; layout layout matrix covers portrait phone and landscape desktop sizes only (landscape phone not separately verified) |
| 1.3.5 Identify input purpose | AA | Pass | axe `autocomplete-valid`; the PDF password field uses `autocomplete="current-password"`; no other personal-data fields collect user identity |
| 1.4.1 Use of colour | A | Pass | axe `link-in-text-block`; selected state also uses a border and `aria-pressed` |
| 1.4.2 Audio control | A | N.A. | No audio |
| 1.4.3 Contrast (minimum) | AA | Pass | axe `color-contrast` in light and dark, all states above, after the card footer fix |
| 1.4.4 Resize text | AA | Pass | axe `meta-viewport` (zoom not disabled); the layout uses relative units and wraps; the 320px matrix has no horizontal overflow |
| 1.4.5 Images of text | AA | Pass | review: only the signature/stamp preview rasterises text, and that is the user's own content |
| 1.4.10 Reflow | AA | Pass | e2e `noOverflow` at 320x640 and 390x844 in the layout matrix (no horizontal scrolling) |
| 1.4.11 Non-text contrast | AA | Pass | axe cannot test this fully; focus ring and control borders use `--accent`/`--border` tokens checked in `src/lib/contrast.test.ts` |
| 1.4.12 Text spacing | AA | Pass | review: no fixed-height text containers; line-height/spacing are not forced with `!important` |
| 1.4.13 Content on hover or focus | AA | Pass | review: card actions and toolbar menus are dismissible (Escape), hoverable and persistent; tooltips use native `title` |

### Operable

| SC | Level | Status | Evidence |
| --- | --- | --- | --- |
| 2.1.1 Keyboard | A | Pass | axe `scrollable-region-focusable`, `nested-interactive`; e2e: toolbar arrow/Home/End/typeahead, help menu, tours, arrow-key placement movement, Tab traversal of organizer and editor |
| 2.1.2 No keyboard trap | A | Pass | e2e-kbd: 60 Tab presses in organizer and in editor on both viewports never stall; dialogs close with Escape; native `<dialog>` modal focus loop |
| 2.1.4 Character key shortcuts | A | Pass | review: single-key shortcuts (`?`, Delete) only act when focus is not in a form field or dialog |
| 2.2.1 Timing adjustable, 2.2.2 Pause, stop, hide | A | Pass | review: no time limits; toasts with Undo stay long enough and the Undo action is also in the header; loading animations are not auto-playing content |
| 2.3.1 Three flashes | A | Pass | review: no flashing content |
| 2.4.1 Bypass blocks | A | Pass | axe `bypass`, `landmark-*`, `region` not violated; header/main landmarks; the single-page app has no repeated page blocks to skip |
| 2.4.2 Page titled | A | Pass | axe `document-title` on app and site pages |
| 2.4.3 Focus order | A | Pass | e2e: focus returns to the opener after dialogs; menus return focus to their trigger; axe `tabindex` |
| 2.4.4 Link purpose | A | Pass | axe `link-name`, `identical-links-same-purpose` |
| 2.4.5 Multiple ways | AA | N.A. / Pass | The app is a single tool surface; the site has navigation, search and a tools index |
| 2.4.6 Headings and labels | AA | Pass | axe `empty-heading`, `heading-order` (best practice, not failing), `label` |
| 2.4.7 Focus visible | AA | Pass | global `:focus-visible` outline; the card actions are revealed on `:focus-within` (previously invisible, fixed) |
| **2.4.11 Focus not obscured (minimum)** | AA | Pass | e2e-kbd: 60 Tab stops each in the organizer and in the editor at 1366 and 390 px, for every stop the focused element is not completely covered (`elementFromPoint` at five points). This found the properties pane overlap on phones, fixed with `scroll-padding-bottom`. Sticky header and bottom navigation do not cover focus |
| 2.5.1 Pointer gestures | A | Pass | review: pinch/zoom has the +/- buttons; reordering has buttons; no path-based gestures |
| 2.5.2 Pointer cancellation | A | Pass | review: actions fire on click (up event); long-press drag on touch is optional |
| 2.5.3 Label in name | A | Pass | axe `label-content-name-mismatch` (two findings fixed) |
| 2.5.4 Motion actuation | A | N.A. | No device-motion features |
| **2.5.7 Dragging movements** | AA | Pass | e2e-kbd: mark placement works by click plus arrow keys and the "Add with keyboard" button; pages reorder without dragging on desktop (toolbar Pages > Move left / Move right, and Alt+Left/Right on a focused page card; the e2e asserts the resulting order) and on phones (Move left/right buttons and a "Move to position" selector; e2e clicks Move right). This audit found that desktop had no non-drag reorder; the toolbar items and Alt+Arrow were added |
| **2.5.8 Target size (minimum)** | AA | Pass | axe `target-size` (wcag22aa) in all scans: 0 violations. Phone controls are at least 44px (`.card-actions button { min-width: 44px }`); desktop icon buttons are at least 24px |

### Understandable

| SC | Level | Status | Evidence |
| --- | --- | --- | --- |
| 3.1.1 Language of page | A | Pass | axe `html-has-lang`, `html-lang-valid`; e2e asserts `documentElement.lang` follows the language switch |
| 3.1.2 Language of parts | AA | Pass | language buttons carry `lang`; the interface is shown in one language at a time |
| 3.2.1 On focus, 3.2.2 On input | A | Pass | review: no context change on focus; selects change only the field value (except the explicit language/theme controls, which are buttons) |
| 3.2.3 Consistent navigation, 3.2.4 Consistent identification | AA | Pass | review: header, toolbar groups and dialog footers use the same components and labels |
| 3.2.6 Consistent help | A | Pass | The Help menu is in the same header position on every state (desktop header, compact menu, phone More menu) |
| 3.3.1 Error identification, 3.3.3 Error suggestion | A/AA | Pass | errors use `role="alert"` text through `errorText()`; invalid password shows a message in the dialog |
| 3.3.2 Labels or instructions | A | Pass | axe `label`, `aria-input-field-name`; every field has a visible label |
| 3.3.4 Error prevention | AA | Pass | destructive actions are undoable (Undo/Redo, toast Undo) and close/clear asks for confirmation |
| 3.3.7 Redundant entry | A | Pass | review: the password for protecting is asked once; saved signatures and date settings are reused |
| **3.3.8 Accessible authentication (minimum)** | AA | Pass | The only authentication-like field is the password of an encrypted PDF. e2e-kbd asserts `autocomplete="current-password"` and that a `paste` event is not default-prevented. There is no CAPTCHA, puzzle, transcription or memory test, and no account system |
| 4.1.1 Parsing | A | N.A. | Obsolete in WCAG 2.2 |
| 4.1.2 Name, role, value | A | Pass | axe `aria-allowed-attr`, `aria-allowed-role`, `aria-valid-attr(-value)`, `aria-roles`, `button-name`, `input-button-name`, `select-name`, `nested-interactive`, `aria-required-children`, `aria-hidden-focus`; four classes of violation fixed (table above) |
| 4.1.3 Status messages | AA | Pass | the loading overlay is `role="status"`; toasts are live regions; dialog errors use `role="alert"`; axe `aria-live` rules clean |

(WCAG 2.2 removed 4.1.1 and added 2.4.11, 2.4.12 (AAA, not claimed), 2.4.13 (AAA, not claimed), 2.5.7, 2.5.8, 3.2.6, 3.3.7, 3.3.8, 3.3.9 (AAA, not claimed).)

## Limits and remaining manual work

- axe covers roughly 30-40% of success criteria automatically; the table marks the rest as review. A manual screen-reader and switch-access pass on real devices is still recommended before claiming conformance.
- Contrast is measured on the states listed above only; canvas content (PDF pages, signatures) is user content and not evaluated.
- Reduced-motion and high-contrast (forced colours) modes were not audited.
- Arbitrary text-spacing overrides (1.4.12) were reviewed, not injected.
- The `region` and other best-practice axe rules are not part of the failing set.

## Running the audit

`npm run test:e2e` runs the whole suite including `a11yAudit` and `perfAudit`. For a single run: `E2E_ONLY=a11yAudit node e2e/run.mjs`; `A11Y_COMBO=pt/dark/390` limits to one combination and `A11Y_VERBOSE=1` prints each finding as it occurs; `A11Y_ONLY_MANUAL=1` runs only the keyboard criteria.
