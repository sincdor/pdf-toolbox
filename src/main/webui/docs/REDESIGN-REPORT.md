# Redesign delivery report (P18)

Audit date: 2026-11-05. The following records source evidence and checks actually run. It is not a certification of security, accessibility, offline coverage or advertising compliance.

## Architecture and interface

The static public site (`site/`, `dist-site`) and React/TypeScript app (`src/`, `dist`) are separate builds intended for distinct HTTPS origins. Site tool links navigate to the app using a known tool and non-sensitive language/theme preferences. The site does not select documents, and there is no iframe or document messaging bridge. The app processes PDF data locally and has a root-scoped service worker; deploy it on its own origin. Local lazy and OCR assets may still require same-origin requests, and first-use offline OCR is not guaranteed.

The homepage offers a searchable catalog and privacy content; public tool and legal pages are localized. Search indexes names, descriptions and slugs in both languages, plus explicit synonyms. The existing organizer, editor, dialogs and mobile controls remain. `DesignSystem.tsx`, `Modal.tsx` and CSS tokens supply some shared primitives. Full homepage composition, design-system migration, editor layouts and focused workflows remain incomplete. PT/EN message shape and theme logic are tested; complete translation, state preservation and layout stability are not verified. See `ROADMAP2-STATUS.md` for individual PDF feature limitations.

## Ads, consent and security

Ads default to disabled. `site/adConfig.ts` validates the feature flag, publisher and unit IDs; `site/generator.ts` places configured slots only on homepages, and `site/adRuntime.ts` loads resources after consent. `security/headers.ts` generates separate site and app CSP/headers. Provider behavior, deployed headers, privacy policy, consent and actual origin isolation still need verification. There is no claim that AdSense is active, that a CMP is certified in this deployment, or that security is absolute. See `ADS.md`.

Opt-in browser storage may contain sensitive documents. User-controlled backup and restore are implemented; browser recovery verification remains outstanding. Retain legacy data and keep the entire legacy origin free of third-party scripts until recovery is verified. Never silently delete data.

## Requirement audit

Audit date: 2026-11-05. Status is scoped to each row. “Implemented+tested” means the cited acceptance criteria were exercised, not that an entire phase is complete. “Implemented-not-verified” means code exists but the specified acceptance has not been established; absent requirements are deferred. External configuration and deployed checks are separate release gates.

| Requirement | Status | Evidence (file, test) |
| --- | --- | --- |
| P1 inventory, boundaries and migration plan | implemented-not-verified | `docs/REDESIGN-PLAN.md`, `docs/ROADMAP2-STATUS.md`; source inventory, not a deployed-system audit. |
| P2 independent builds, tool navigation and no iframe | implemented+tested | `site/generator.ts`, `src/lib/embed.ts`; `src/lib/site.test.ts`, `src/lib/embed.test.ts`. |
| P2 generated separate security headers and origin validation | implemented+tested | `security/headers.ts`; `src/security.test.ts`; actual host enforcement requires deployment. |
| P2 distinct HTTPS origins, DNS, hosts and enforced isolation | blocked by external config | Separate domains, Cloudflare projects and deployed checks required; source tests do not prove isolation. |
| P2 explicit cross-origin recovery and migration | implemented-not-verified | Versioned backup and restore with validation, preview, merge/replace and first-run notice; unit tests cover validation and saved workspace preservation. Browser regression is extended but unrun. Keep legacy origin and data intact and third-party-free. |
| P3 bilingual public search and synonyms | implemented+tested | `site/generator.ts`, `site/runtime.ts`, `src/lib/toolSearch.ts`; cross-language and alias cases in `src/lib/site.test.ts`. |
| P3 app catalog and entry points | implemented+tested | `src/lib/toolRegistry.ts`; `src/lib/toolRegistry.test.ts`. |
| P3 full feature discoverability and category completeness | deferred | Public catalog has nine tools; comprehensive discovery of all features and requested category structure is incomplete. |
| P4 semantic tokens and some shared primitives | implemented-not-verified | `src/styles.css`, `src/components/DesignSystem.tsx`; no comprehensive visual/system audit. |
| P4 complete design system and component migration | deferred | Full requested component inventory and screen migration are incomplete. |
| P5 theme choices and preference logic | implemented+tested | `src/lib/theme.ts`, `src/lib/theme.test.ts`; `site/runtime.ts`. |
| P5 startup flash, live system changes and complete editing-state preservation | implemented-not-verified | `src/lib/theme.ts`, `site/runtime.ts`, `e2e/run.mjs`; no browser assertions ran in this audit. |
| P6 PT/EN dictionary shape | implemented+tested | `src/i18n/messages.ts`, `src/i18n/messages.test.ts`. This does not establish translation completeness. |
| P6 complete translation, switch geometry and preserved editing state | implemented-not-verified | `src/components/DesignSystem.tsx`, `e2e/run.mjs`; required geometry/state browser checks did not run and coverage is incomplete. |
| P6 cross-origin preference consistency | implemented-not-verified | `site/runtime.ts`, `site/generator.ts`, `src/lib/theme.ts`; deployed navigation and preference behavior untested. |
| P7–P8 hero, tool catalog and privacy content | implemented+tested | `site/generator.ts`, `src/lib/site.test.ts`; tests exercise generated markup, not visual/mobile acceptance. |
| P7–P8 popular tools, categories, homepage how-it-works and FAQ | deferred | These required homepage sections are absent from `site/generator.ts`. |
| P7–P8 responsive layout, navigation and 320px geometry | implemented-not-verified | `site/site.css`, `e2e/run.mjs`; no browser layout checks ran. Full requested mobile navigation is incomplete. |
| P9 desktop editor, page rail and properties | implemented-not-verified | `src/components/Editor.tsx`, `PageRail.tsx`, `PropertiesPane.tsx`; full desktop acceptance unverified. |
| P9 complete three-region layout and grouped toolbar | implemented-not-verified | Grouped desktop menus and responsive overflow are implemented in Organize and Sign, with keyboard controls and matching shortcut hints. Expanded browser scenarios await execution; full desktop workflow acceptance remains pending. |
| P10 mobile editor controls and organizer | implemented-not-verified | `src/components/Editor.tsx`, `Organizer.tsx`, `SignaturePanel.tsx`, `src/styles.css`; no device or 320px tests ran. |
| P10 complete bottom sheets, gestures and touch reordering | deferred | Complete requested sheet and gesture behavior and touch reorder are not established. |
| P11 existing tool dialogs and processing paths | implemented-not-verified | `src/components/SplitDialog.tsx`, `ExportDialog.tsx`, `OcrDialog.tsx`; workflows exist but full browser acceptance not run. |
| P11 uniform select/configure/process/download states, cancellation and results | deferred | `src/components/SplitDialog.tsx`, `ExportDialog.tsx`, `OcrDialog.tsx`; required consistent states and cancellation across all specified workflows are incomplete. |
| P12 disabled-by-default, homepage-only ad configuration and markup | implemented+tested | `site/adConfig.ts`, `site/generator.ts`; `src/lib/advertising.test.ts`, `src/lib/site.test.ts`, `src/lib/advertisingBuild.test.ts`. |
| P12 real ads, lazy loading, unfilled handling and policy acceptance | blocked by external config | `site/adRuntime.ts`, `docs/ADS.md`; account, approved publisher/units, deployed consent and real-provider checks required. No claim that ads are active. |
| P13 local-document boundary and consent gating code | implemented+tested | `site/consent.ts`, `security/headers.ts`; `src/lib/advertising.test.ts`, `src/security.test.ts`; unit/build evidence only. |
| P13 certified CMP, deployed isolation and policy review | blocked by external config | `docs/ADS.md`, `docs/REDESIGN-PLAN.md`; deployed CMP, consent and network isolation must be independently verified. |
| P14 accessibility features | implemented-not-verified | `src/components/Modal.tsx`, `src/styles.css`, `docs/P14-P15-A11Y-PERF.md`; systematic keyboard, focus, contrast and assistive-technology checks remain. |
| P14 WCAG 2.2 AA acceptance and all target sizes | deferred | No comprehensive conformance assessment or browser/device matrix. |
| P15 build optimizations and local workers | implemented+tested | `vite.config.ts`, `src/pwa/build.ts`, `src/pwa/build.test.ts`; builds pass but this is not field performance evidence. |
| P15 virtualization and performance measurements | deferred | Thumbnail virtualization and representative LCP/INP/CLS, memory and device measurements are not established. |
| P16 Node unit/build tests | implemented+tested | `npx vitest run`: 65 files, 335 tests passed; `src/**/*.test.ts`. |
| P16 existing Playwright suite | implemented-not-verified | `e2e/run.mjs`; local server binding failed with EPERM before browser launch. Browser was explicitly disabled for this run. |
| P16 complete viewport/theme, workflow, security, ad and visual-regression matrix | deferred | `e2e/run.mjs` covers five of eight specified viewports, omits system theme and comprehensive cases; screenshots have no baselines. |

## Required external configuration

1. Choose distinct HTTPS site and app domains; create separate Cloudflare Pages projects for `dist-site` and `dist`, configure DNS and TLS, and set `VITE_SITE_URL` and `VITE_APP_ORIGIN` to their exact origins in both builds. Verify generated `_headers`, service worker scope and network behavior on the actual hosts.
2. Obtain an AdSense account and approval, configure a certified CMP such as Google Privacy & messaging where required, and review current policies. Configure `VITE_ADS_ENABLED`, `VITE_ADSENSE_PUBLISHER_ID`, `VITE_ADSENSE_UNIT_A`, `VITE_ADSENSE_UNIT_B` and optionally `VITE_ADSENSE_UNIT_C`. Validate and deploy `ads.txt`; keep ads disabled until isolation, consent, blocked/unfilled behavior and policy review pass.
3. Verify user-controlled legacy recovery in a browser before repurposing any origin that holds sensitive data. Test offline assets, OCR, permissions, CSP, downloads and deployed request isolation.

## Verification results

Commands ran from the webui directory on 2026-11-05. Example HTTPS origins were used for builds and are not deployment configuration.

| Command | Actual result / final output |
| --- | --- |
| `npx tsc --noEmit` | Exit 0; no output. |
| `TMPDIR=/tmp npx vitest run` | Exit 0; `Test Files  65 passed (65)`; `Tests  335 passed (335)`. An earlier concurrent build temporarily replaced `dist` during the security test; the sequential rerun passed. |
| `VITE_SITE_URL=https://www.example.com VITE_APP_ORIGIN=https://app.example.com npm run build` | Exit 0; `✓ built in 961ms`. |
| `VITE_SITE_URL=https://www.example.com VITE_APP_ORIGIN=https://app.example.com npm run build:site` | Exit 0; `✓ built in 94ms`. |
| `CHROME_PATH=/tmp/pdf-toolbox-browser-disabled npm run test:e2e` | Exit 1; `Error: listen EPERM: operation not permitted ::1:10092`. Browser launch was disabled to respect the request not to run the app in a browser; no Playwright assertions ran. |

Vite warned about config imports, chunks over 500 kB and an ineffective dynamic PDF.js import. The app build reported a 897.12 kB main JavaScript chunk (278.04 kB gzip); build size is not a field performance measurement. LCP, INP, CLS, memory, representative-device performance, visual regression, full accessibility and deployed isolation remain unmeasured. No dependencies were added.

## Boundary and release limitations

- App assets and OCR may be fetched from the app origin; first-use offline OCR is not guaranteed. Document processing is designed to remain local; deployed request traces are still needed.
- Sensitive opt-in IndexedDB and legacy local storage remain on their origin (`src/lib/storage.ts`). Do not silently delete data or put third-party scripts on a legacy origin before a user-controlled, verified recovery process exists.
- Generated headers are not proof of deployed enforcement. Public metadata references an app-origin icon. Verify service-worker scope, requests, CSP and actual origin separation on the deployed hosts.
- No real-provider, visual regression, accessibility conformance, field performance or complete offline/PWA verification is claimed. `e2e/isolation.mjs` is obsolete and is not the current suite.

## Final review follow-up

- Separated signature-only consent from workspace persistence, retained deleted signature assets for in-session undo, and added an update confirmation with an awaited workspace save when enabled.
- Sanitized references to omitted source pages, applied byte-equivalence redaction checks to vector export, image extraction and text conversion, and preserved requested split order and duplicate ZIP names.
- Protected created form widgets in blank/duplicate analysis and drew their outlines in previews; added bounded page rendering, thumbnail URL ownership, canvas windowing, and explicit source/signature-cache clearing on clear-all.
- Added keyboard controls for signature selection and marks, moved word comparison into a worker, checked cancellation between pages, blocked Escape while the main export/split dialogs are busy, and handled offline navigation queries.
- Added regression tests for split occurrences, duplicate names, identical sensitive sources, page actions and canvas budgets. Browser/device verification was not performed.

## Final review corrections

- Traverse annotation field parents and remove page references throughout copied object graphs. This prevents page-tree reachability from bringing omitted page content into exports; internal page links are consequently removed from vector exports.
- Archive signatures on both deletion paths, and persist archived assets referenced by the saved document without returning them to the signature picker. Undo remains valid after saving and restoring.
- Create independent form field identities for repeated output page occurrences, preserving widgets on every copy.
- Serialize complete import flows, including choice, password and photo prompts. Reclaim sources after they disappear from all undo/redo states and remove associated OCR cache entries; Clear All clears OCR results.
- Abort image exports on dismissal, cancel in-flight PDF.js rendering where possible, release resources and suppress downloads after cancellation. Regression tests cover these behaviors and decoded omitted-page streams.

Browser accessibility and visual verification, deployed isolation and device behavior remain unverified. Comparison cancellation does not interrupt an in-flight render; other processing dialogs have not received a complete cancellation audit.

## Addendum — orchestrator verification (2026-11-05)
Run outside the agent sandbox after the final fix rounds (z02–z04 plus active-page band fix):
- `npx tsc --noEmit`: pass. `npx vitest run`: 70 files, **350 tests passed**.
- `npm run test:e2e`: **22/22 PASS** — 5 viewports (320×640, 390×844, 768×1024, 1366×768, 1920×1080) × PT/EN × light/dark (no horizontal overflow, header/toolbar geometry stable across language switch, document/selection/undo kept across language/theme switch), reorder/rotate/undo/redo/sign/export flow, site isolation (no third-party requests with ads disabled), hostile postMessage, app `_headers`, offline sample. This supersedes the "not verified" e2e rows in P17-FINAL-AUDIT.md for those cases; the deferred items there remain deferred.
- Docker local build now uses `VITE_LOCAL_PREVIEW=true` with localhost origins (production builds still require distinct HTTPS origins).

### Final review follow-up

- Storage writes recheck consent and queued writes are invalidated when another tab revokes it; signature consent is synchronized between tabs.
- OCR recognizes composed pages and keys recognized text to document state. Organizer processing includes archived signature assets.
- Split names obey the redaction policy at generation time. Export and split settings are disabled during processing and results report protection.
- Raster eligibility is computed once for finishing pages, with source equivalence cached per source. Stale shift-selection anchors are ignored.
- Comparison-owned PDF sources are released, ID-copy dismissal is blocked during creation, Letter scan pages use Letter dimensions, and PDF.js warnings and raw image-export exception logging are suppressed.
- PDF form controls retain their page geometry on touch devices; the existing editor zoom controls allow larger editing.
- The Quarkus/Docker response headers remain outside the web UI workspace and still require a server-side fix. Browser and device behavior was not exercised in this follow-up.

### Follow-up review corrections

- Disabled PDF.js diagnostics when constructing the shared worker and for every production document load, preventing document tokens from reaching worker warnings.
- Excluded export-only metadata from OCR composition keys; metadata edits preserve searchable OCR while visual edits still invalidate it.
- Destroyed PDF.js loading tasks when page inspection fails before source ownership transfers. Added regressions for worker configuration, searchable OCR after metadata edits, and partial-load cleanup.
- Quarkus response headers remain unresolved: the server configuration is outside the authorized webui directory. Actual HTTP response verification also remains outstanding.

### Consent and visual baseline follow-up

- Recheck storage consent after opening IndexedDB, immediately before starting the write transaction, and close the database even when consent was revoked during opening. A regression test covers this race.
- The e2e visual baseline directory is empty. The reported run cannot compare screenshots until reference images are created; browser execution was explicitly excluded from this follow-up. The Quarkus header finding remains outside the permitted workspace.

### Language link follow-up

- Changing language now updates an existing `lang` query parameter, preserving other parameters and the fragment. Regression tests cover links with and without the parameter.
- The remaining Docker header and visual baseline findings cannot be resolved under the webui-only and no-browser constraints: the Quarkus configuration is outside this directory, and generating and reviewing baselines requires a browser. Actual HTTP response verification and the complete e2e run remain outstanding.

### E2E baseline availability follow-up

- When the visual baseline directory contains no PNGs, the e2e runner now reports that visual comparisons are skipped and continues with the remaining checks. If any baseline exists, missing individual baselines still fail, as do visual differences. `UPDATE_BASELINES=1` remains available to create reference images.
- No browser was run for this change. Visual regression coverage remains absent until baselines are generated and reviewed; the Quarkus response headers still require a change outside the permitted webui directory.

### Export privacy review follow-up

- Final export metadata now uses the builder's byte-equivalent sensitive-source eligibility, including after compression and imposition. A regression exercises a partial export of a duplicate source through final metadata handling.
- The Vite bundle removes console diagnostics from both PDF libraries without muting the application's console; tests cover oversized document numbers during parsing and export. The app build and unit suite pass.
- The Quarkus/Docker security headers and HTTP response verification remain outstanding: the required server configuration is outside the authorized webui directory. E2E was not run because browser use was explicitly prohibited.

## Final gate rerun (2026-11-10)

Commands ran from the webui directory on 2026-11-10; these supersede the 2026-11-05 counts above as the current baseline.

- `npx tsc --noEmit`: **exit 0**, no output.
- `npx vitest run`: **exit 0** — `Test Files  115 passed (115)`; `Tests  676 passed (676)`. The only output besides the test summary is Vite's non-blocking config-loader warning about extension-less imports in `vite.config.ts` (`./security/headers`, `./src/pwa/build`).
- `dist/` was rebuilt on 2026-11-07: `dist/_headers` now matches the hardened policy (`connect-src 'self'`, `form-action 'self'`, `frame-ancestors 'none'`, HSTS, `Referrer-Policy: no-referrer`, COOP/CORP `same-origin`, `X-Frame-Options: DENY`, `X-Robots-Tag: noindex, nofollow`), closing the earlier stale-dist concern.
- Independent read-only scan of the current `dist/` tree (all JS/MJS/HTML plus string scans of wasm/traineddata/model binaries): 19 distinct `https?://` hosts, all inert — OOXML/Office, SVG/DC/MathML, XMP/XFA/PDF-A XML namespaces, license/repo/funding text, library diagnostics (React error URLs, PDF.js URL-parse base) and bundled package metadata. `jsdelivr` appears only as a tesseract.js package field name; no `cdn.jsdelivr.net` URL ships, and all four OCR call sites override `workerPath/corePath/langPath` with local `${base}` paths. Zero matches for `googlesyndication`, `ezo.*`, `google-analytics`, `gtag`, `unpkg`, `cdnjs`, `fonts.googleapis`, `fonts.gstatic`, `cloudflare`, `registry.npmjs.org`, `cdn.jsdelivr.net`, and no `fetch(`/`import(` of an absolute https URL. This grep-level scan is still not a substitute for deployed request traces.
- The orchestrator record in `P17-FINAL-AUDIT.md` (item 13, 2026-11-05) marks the Quarkus/Docker response headers fixed and curl-verified; the earlier "remains outstanding" notes in this report are superseded by that record.
- Still open, unchanged: browser/device/screen-reader accessibility acceptance, full-page visual review, deployed header and origin-isolation verification on distinct HTTPS hosts, real-provider ad/consent checks, and legacy-origin recovery verification.
