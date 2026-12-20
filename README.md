# STEPFOLD

Local-first, browser-based visual automation for everyday file tasks.

**Development status:** M0–M4 implemented within the documented format/resource limits. A real local resize → convert → ZIP pipeline and dynamic workflow session are available through temporary, gated development harnesses. The registry includes image resize/crop/compression/conversion/rotation/flipping/metadata re-encoding, basic PDF operations, batch rename and ZIP. Static image outputs can be previewed locally. Working name; no public processing interface yet.

## Local development

Requirements: Node.js 24.x and npm.

```sh
nvm use
npm ci
npm run dev
```

Open http://localhost:3000. The shell intentionally has no production styling.

## Verification

```sh
npm run lint
npm run typecheck
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

The E2E suite starts the built app and enables the development-only worker probe and pipeline harness. To test the image workflow locally, run `STEPFOLD_PIPELINE_SMOKE=1 npm run dev` then open `http://localhost:3000/dev/pipeline`. Supported input formats are static PNG, JPEG and WebP (50 files maximum). To inspect it manually, run `STEPFOLD_WORKER_SMOKE=1 npm run dev` and open `/dev/worker`. The probe calculates a real SHA-256 digest in a module worker with a transferred buffer; this is an integration check, not a user-facing tool.

To exercise dynamic operations, run `STEPFOLD_WORKFLOW_SMOKE=1 npm run dev` then open `http://localhost:3000/dev/workflow`. Add supported operations, configure and reorder them, attach a batch, execute and download outputs. The temporary route and production-facing shell are intentionally unstyled.

See [architecture](docs/architecture.md) for boundaries and milestone decisions, and [product roadmap](docs/product-roadmap.md) for the locked V1 scope and long-term direction.

For a preinstalled Chromium, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to its executable path when running the E2E tests. See [verification and scope](docs/verification.md).

PDF tools support basic, unencrypted documents without interactive forms. Split creates consecutive page groups; reorder accepts `reverse` or a complete page permutation such as `3,1,2`. See [PDF processing limits](docs/architecture.md#m4-pdf-processing-slice) before testing important documents. Persistence, public tool pages, production UI and deployment remain pending (M5–M7).

Image crop uses percentages after orientation correction. Compression tries up to nine JPEG/WebP quality levels; a target of zero chooses the smallest tested result. A nonzero target must be met and the output must be smaller than the original, otherwise the step fails with the observed byte size. It never silently resizes. Batch rename supports `{name}` and `{n}` placeholders; output names are sanitized and deduplicated. Preview supports static PNG/JPEG/WebP only, one selected output at a time.
