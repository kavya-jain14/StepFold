# STEPFOLD

Local-first, browser-based visual automation for everyday file tasks.

**Development status:** M0–M2 implemented. The real resize → convert → ZIP pipeline is accessible through a temporary, gated development harness. No public processing interface yet.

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

See [architecture](docs/architecture.md) for boundaries and milestone decisions.

For a preinstalled Chromium, set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to its executable path when running the E2E tests. See [verification and scope](docs/verification.md).
