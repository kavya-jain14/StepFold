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
