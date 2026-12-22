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

# M4 remaining tools and image previews — 2026-12-20

- Added percentage crop, clockwise quarter-turn rotation and output-axis flipping, source metadata stripping through re-encoding, bounded JPEG/WebP compression with honest target failures, literal-pattern batch rename and one-selected-output static image preview. No application dependencies added, no production visual design, no change to engine/state/serialization contracts.
- 91 Vitest unit/integration tests passed across 14 files. New cases cover crop geometry and invalid bounds, compression parameter validation/nonmonotonic sizes/bounded trials/unmet targets/no reduction/wrong output type, rename validation/collisions/Unicode limits/exact Blob identity/type preservation/compatibility/cancellation, and preview allocation/disposal/abort races/unsupported files.
- 21 Chromium E2E tests passed against the production build, retaining all 15 prior tests. Six new cases verify crop → rotate/flip → metadata strip → rename → ZIP with exact decoded PNG pixels; all quarter turns and both flip axes on a non-square image; genuine JPEG/WebP outputs below a feasible target plus an impossible-target error; real JPEG EXIF orientation and comment removal; image preview decoding, independent download URLs, revocation on close/edit and no external/non-GET traffic during that test; mixed-file rename → ZIP with exact original bytes and collision-safe names.
- The first browser run found that the crop worker adapter passed the operation discriminator into a strict config schema. The adapter now passes only configuration fields. The same end-to-end regression then passed with all assertions intact.
- Lint, strict TypeScript, production build and `git diff --check` passed. npm audit reported zero vulnerabilities. Local E2E used Chromium 158 via the existing executable override; GitHub Actions runs the suite using Playwright's managed browser.
- M4 processing/functional integration is complete within the documented limits. Compression is a bounded quality search, not a guaranteed optimum; unchanged dimensions and smaller output are required. Previews support static PNG/JPEG/WebP only; PDF/other formats remain downloadable without embedded preview. Raster encoding can alter color/quality and browser output differs. Cross-browser, performance/memory profiling, broad file fidelity, production accessibility and owner-designed UI remain M6 release gates.
- Next milestone: M5 local workflow persistence (configuration only), validated JSON import/export UI, templates and registry-backed standalone routes. No sensitive input files have been persisted or uploaded by these tools.

# M5 workflow reuse and standalone routes — 2026-12-22

- Implemented a native IndexedDB repository with versioned configuration-only envelopes, a 100-record bound, atomic revision checks for updates/deletes, commit-aware success reporting, connection cleanup and explicit unavailable/blocked/failure handling. No uploaded files/results are persisted. No new dependencies.
- Added reusable library actions and temporary save/load/update/delete/import/export/template controls. Invalid imports leave the draft/files intact; loading a valid configuration clears previous outputs through the existing session, retains current inputs and never auto-executes. JSON works without IndexedDB. Unreadable records remain preserved. A timestamp comparison regression checks equivalent ISO timestamps with differing fractional precision.
- Four trusted declarative templates are built from registry defaults. A searchable `/tools` catalog and 12 standalone `/tools/<tool-id>` routes use the same registry, execution session and workers. Shared functional configuration/preview components are presentation-only. React/Next lint rules now cover feature hooks and shared components as well as route files.
- 100 unit/integration tests passed across 15 files. New coverage includes configuration-only round trips, UTF-8/BOM/file limits, malformed/unknown versions and tools, compatibility/prototype/config rejection, saved-record validation, unavailable-storage fallback, fresh validated templates and registry-derived discovery/defaults.
- 30 Chromium E2E tests passed, including all 21 previous tests. New tests use real IndexedDB to verify reload/reuse without stored file bytes, explicit updates/deletes and stale-tab conflicts, preservation of unreadable records, transaction abort after request success, unavailable-storage JSON fallback and concurrent creation at the 100-save cap. All four templates produced actual exported artifacts. Standalone checks cover server HTML metadata for all 12 tools, noindex inheritance, 404s for unknown tools, catalog search and a real upload → resize → download/preview flow with no external/non-GET requests during processing.
- Lint, strict type-check, production build and `git diff --check` passed; npm audit reported zero vulnerabilities. Production build pre-renders all 12 tool pages and the catalog. Local E2E used Chromium 158 via the executable override; CI uses Playwright's managed browser. The final persistence cases were rerun against the rebuilt app after the timestamp comparison fix.
- Limitations: saves are origin/profile-local, can be cleared/evicted, are not cloud backups and do not synchronize automatically across tabs; refresh/reload explicitly. JSON definitions remain version 1; unknown versions are rejected, not migrated. Indexing is intentionally disabled until launch. The UI is temporary and unstyled. Owner design integration, broader accessibility/cross-browser/performance/memory QA (M6), canonical URLs/indexing/deployment (M7) remain pending.
