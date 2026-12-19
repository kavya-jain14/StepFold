# M0 / M1 verification

## Scope

- Foundation: Next.js App Router, TypeScript strict, npm lockfile, Node 24, lint/typecheck/build/test scripts, GitHub Actions, documentation.
- Core: typed registry, JSON workflow validation/serialization, memory artifact store, sequential engine, progress, cancellation and cleanup.
- No product tool implementations, user upload controls, workflow UI, persistent blob storage, standalone tool pages, or Vercel deployment yet.
- The tests use real text-byte transforms as test fixtures only; the production registry contains no tools.

## Tested locally

- Node 24.24.0.
- Next.js production build; Next Webpack worker bundle.
- Browser worker smoke test against the production server: transfers bytes and computes the known SHA-256 digest for abc; no simulated processing.
- Playwright normal browser download was blocked by the execution network. A separately installed Chromium 158 executable was used via `PLAYWRIGHT_CHROMIUM_EXECUTABLE`; default CI uses the browser matching Playwright.
- Full M0/M1 unit, integration, lint and type checks are recorded in the milestone report/CI, not inferred from the code.

## Next milestones

M2 is the first actual image resize → format conversion → ZIP vertical pipeline, including upload-to-export E2E coverage and browser memory/format limits. M3 introduces Zustand and dnd-kit. M4 adds the remaining tested tools. M5 adds IndexedDB, templates and standalone routes. M6 integrates the separately supplied design. M7 deploys publicly.

Final local verification (2026-12-18): lint passed (ESLint 10), strict typecheck passed, Vitest passed 35 tests across 3 files, production build passed, and both Playwright tests passed against the built server using local Chromium. GitHub Actions verifies the same commands on a clean installation.


# M2 verification — 2026-12-18

- Added real local-worker resize, format conversion, ZIP generation, typed browser registry, and a gated temporary upload-to-download harness.
- Unit and integration coverage: 51 tests across 7 files, including format header/dimension validation, registry compatibility, filename collision handling, worker cancellation and timeout.
- Chromium E2E: 7 tests total, including actual batch upload → resizing → conversion → ZIP export, unpacking the downloaded archive and decoding each image, checking dimensions and pixels, JPEG white-matte compositing, PNG/WebP alpha handling, filename collisions, default no-upscale behavior, invalid/oversized image rejection and cancellation followed by a fresh run.
- No external or non-GET HTTP requests observed during the tested pipeline.
- Clean npm installation, lint, strict typecheck and production build passed locally; npm audit reported zero vulnerabilities. The local Playwright suite used Chromium 158 through the existing executable override; CI uses its standard managed browser.
- Scope: M2 only. No production UI, general editor, local persistence, standalone public pages, deployment or additional tools. Browser codec support may vary; require cross-browser verification before public release.

# M3 verification — 2026-12-18

- Implemented the vanilla Zustand workflow session, registry-derived validated defaults, JSON-safe draft configuration, stable ID-based operations, input/result lifecycle, execution hooks and a gated dnd-kit development editor. Extended MIME categories for future adapter registration without changing the execution engine or advertising those processors.
- 66 Vitest tests passed across 9 files. New tests include config transforms and defaults, invalid drafts, preflight incompatibility, metadata-only state, input retention, failure/cancellation cleanup, output URL revocation, concurrent-run/edit locking, and stale asynchronous completion after reset.
- 11 Chromium E2E tests passed, including the 7 previous M0–M2 tests and 4 new M3 tests: dynamic configuration and keyboard reordering then a real image ZIP download; pointer drag and accessible Up/Down/Remove controls; mixed-category image/CSV ZIP with exact original bytes; cancellation with retained inputs and a subsequent successful run.
- Clean dependency install, lint, strict type-check, production build, local Chromium regression suite and npm audit (zero reported vulnerabilities) passed. CI runs the same verification using the managed Playwright browser.
- The M3 route is for development verification only. No production UI, PDF processing, remaining image/file tools, workflow persistence/import-export UI, conditional execution, public tool pages or deployment. See [product roadmap](product-roadmap.md) for the expanded long-term vision and locked V1 scope.

# M4 PDF slice verification — 2026-12-20

- Four real tools added: images-to-PDF, merge, consecutive-page-group split and page reordering. All execute in a dedicated worker with lazy-loaded pdf-lib, shared image normalization, progress, cancellation/timeout and bounded input/output policies. No production UI or engine/state redesign.
- 78 Vitest tests passed across 11 files. PDF cases cover configuration, MIME/header/size checks, exact page streams and geometry, batch ordering, filename collisions, invalid permutations, page/output limits, corrupt/empty/form documents, encrypted-document refusal and cooperative cancellation. The encrypted test is a marker-only fixture exercising refusal, not an encryption/decryption implementation or full encrypted-file interoperability test.
- 15 Chromium E2E tests passed against the production build, including all 11 prior cases. Four new cases verify real PNG/JPEG/WebP → resize → PDF → split → merge → reverse → ZIP; uploaded PDFs → merge → explicit reorder → split → ZIP; invalid PDF error and corrected rerun; PDF-worker cancellation, retained inputs and a successful rerun. The tested image/PDF chain made no external or non-GET requests. Downloads were unpacked and parsed, not inferred from UI status.
- Independently opened the downloaded outputs with PyMuPDF 1.26.6: all four PDFs rendered; image-page pixel checks verified red image content and preserved transparency on PNG/WebP pages; text extraction verified the three reordered/split vector-text pages. This is a fixture-level correctness check, not a broad document fidelity audit.
- Node 24.24.0; lint, strict type-check, production build and `git diff --check` passed. npm audit reported zero vulnerabilities. Local E2E used separately installed Chromium 158 via `PLAYWRIGHT_CHROMIUM_EXECUTABLE=/tmp/chromium`; CI uses its managed Playwright browser.
- Supported PDF scope and memory caveats are documented in [architecture](architecture.md#m4-pdf-processing-slice). Encrypted/interactive forms are rejected; document navigation/metadata and advanced PDF features have no fidelity guarantee. Cross-browser testing and hostile/parser memory profiling remain launch gates.
- M4 remains in progress: remaining image operations, batch rename and preview integration are not complete. M5 persistence/discoverability, M6 owner design/QA and M7 deployment remain pending.

CI follow-up: the first M4 run passed all PDF tests but exposed a timing issue in the existing pointer-reorder test. The test clicked Up within dnd-kit PointerSensor's intentional 50 ms post-drop click suppression. It now allows that guard to detach before the next button action; no processing code or assertions were weakened.
