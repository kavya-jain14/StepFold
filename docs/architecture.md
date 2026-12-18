# Architecture and milestone boundaries

STEPFOLD is a single Next.js application; the core is independent of Next.js, React and client state. Browser-only adapters are called by client entry points, never server routes.

## Boundaries

- `src/app/`: routing and presentation, including future searchable standalone tool pages. The current shell has no styling or branding system.
- `src/core/`: domain types, artifact storage, validated versioned workflow definitions, registry and execution engine.
- `src/workers/`: browser worker adapters and message contracts. M0 includes a real digest smoke test, not a product tool.
- `src/tools/`: concrete tools and their schemas registered through core contracts (M2/M4).
- `src/features/pipeline/`: temporary fixed-workflow definition (M2). `src/features/workflow/`: Zustand session, reusable commands/hooks and execution integration (M3).
- Future `src/persistence/`: IndexedDB definitions, templates, JSON serialization (M5).

Dependency direction: presentation → application integration → core; tool adapters implement the core contract; core never imports UI or workers. Store blobs separately from serializable state; state refers to immutable metadata/identifiers. Heavy libraries will be installed when first used and loaded on demand. No accounts, database, APIs for file upload or server processing.

## Decisions

- Node 24, strict TypeScript, npm lockfile; npm scripts and GitHub Actions run the build, lint, types, unit and E2E checks.
- Explicit Webpack build and development mode for initial module-worker integration; verify alternatives before switching bundlers.
- Development shell blocks indexing while no public tool pages are available. The gated worker, pipeline and dynamic workflow routes are temporary and must be removed before public launch.
- M0/M1 established the empty core registry factory; M2 added the browser composition root with verified tools. Test tools exist only in test code.
- V1 is an ordered sequence, not a graph. Each operation consumes the entire current artifact collection and emits a collection. Tools can implement per-file or batch processing; engine does not assume equal cardinality.
- Persistence stores only versioned definitions and validated configuration, never user files.
- Future worker adapters must use bounded allocations and terminate on abort; do not transfer an artifact's only copy or retain decoded representations longer than needed.

## Core execution contract (M1)

1. Caller inserts input Blobs into `MemoryArtifactStore.addMany`, then passes IDs to `WorkflowEngine.execute`.
2. Workflow schema is version 1: `{ version, name, steps: [{ id, toolId, config }] }`. Up to 50 steps, unique step IDs, strict fields, JSON-only configurations, bounded depth and import size. Empty drafts can be serialized but not run.
3. A trusted tool registers metadata, an input-kind declaration (or wildcard), an output-kind declaration (or preserve), a Zod configuration schema, and an async collection-to-collection executor. Registry preparation parses configuration and binds the typed executor; untrusted workflow JSON cannot register executors.
4. Engine validates all step configs and conservative kind compatibility before processing. Each step receives only current input metadata, the ability to read those IDs, an AbortSignal and a monotonic step progress reporter. Tool output is Blob drafts; the engine checks declared output kind and inserts them atomically into storage.
5. Errors include stable codes and step IDs when applicable. Events provide start/progress/complete and terminal completed/failed/cancelled states; observer exceptions are isolated.
6. The caller owns original uploads throughout the run and owns final output IDs on success. The engine deletes previous generated intermediates as soon as the next step completes, and deletes all generated artifacts on failure/cancellation. The caller deletes final/input artifacts when resetting or disposing of a workflow. Do not delete active inputs while a run is in flight.
7. Cancellation is cooperative: the engine checks before and after each step, and adapters must check during work. A worker adapter must terminate when aborted. An arbitrary non-cooperative asynchronous adapter cannot be forcibly interrupted by the core.

### Resource policy and limitations

Default logical storage budget: 64 MiB per artifact, 256 MiB total, 200 artifacts, including original inputs and intermediate/final outputs. These are initial configurable limits, not a measurement of live heap utilization. Limit checking is atomic when artifacts enter storage, not a hard cap on decoder/encoder allocations. Browser adapters must bound file signatures, supported MIME types, pixel counts, PDF page counts, decompression and transient allocations before processing. Artifact MIME classification alone does not establish file authenticity. The core currently validates MIME syntax and filenames (no path separators/control characters). M1 deferred preview object URLs, worker disposal and file download adapters; M2 introduces worker disposal and ZIP download URL cleanup in the temporary harness.

For M2, use a real browser pipeline and tests; no registry entry until its implementation can execute and report honest results.

## M2: real browser processing adapters

The browser composition root is `src/tools/registry.ts`. It registers only `image-resize`, `image-convert` and `create-zip`. The core factory remains an empty registry for framework-independent composition and testing. The temporary fixed workflow lives in `src/features/pipeline/image-zip.ts`; it uses the existing versioned schema and engine. The gated `/dev/pipeline` route is a disposable functional test harness, not the production interface.

- Resize uses an aspect-ratio-preserving bounding box (1–4096 pixels per dimension), defaults to no upscaling, and retains the original encoded format. Convert takes an explicit PNG/JPEG/WebP format. Both run in a dedicated module worker using browser `createImageBitmap` and `OffscreenCanvas`. Images are re-encoded, so original metadata is not retained; JPEG composites transparency on white, PNG/WebP retain alpha. Quality is a browser encoder hint for JPEG/WebP, not an exact target. A resized lossy image can be re-encoded twice in a resize → convert pipeline.
- Static PNG, JPEG and WebP only. Before decode, adapters cap bytes and inspect signatures/dimensions, require declared MIME to match, and reject animated PNG/WebP. Header inspection is not a full codec validator; malformed content may still fail at browser decode. SVG, GIF, HEIC, AVIF and other formats are not supported in M2. A browser without required worker/canvas or encoder support returns an error rather than silently substituting formats.
- Each image task processes one file at a time, closes its bitmap, releases canvas storage and terminates its worker. Worker requests use structured-cloned immutable Blobs. Cancellation and task timeout (60 seconds per task) terminate workers immediately. Progress is meaningful per processed image and per ZIP entry read, and engine terminal events determine completion/failure.
- Per processing stage: at most 50 images, 32 MiB per image, 96 MiB input total, 48 MiB encoded output total, 8192px side and 16 × 1024 × 1024 raster pixels per image. ZIP caps 50 entries, 48 MiB input, 64 MiB archive. Engine storage limits still apply. These caps bound expected allocations, not exact browser heap usage.
- ZIP runs in a separate worker bundled/loaded only when needed, with fflate's store method (level 0, no deflate). This creates a standards-compliant archive without spending CPU re-compressing images. Entry names are sanitized, UTF-8 bounded, flattened and case-insensitively deduplicated; contents are retained. The harness exposes a browser object URL and revokes it on reset, rerun, input change or unmount; store references are cleared after execution. No user-file requests, backend processing or persistence.
- M2 does not implement the remaining tools, reusable workflow editor/state, preview, persistence, production UI, SEO routes or deployment. Chromium verifies the vertical slice; cross-browser QA remains M6.

## M3: workflow application session

See [product roadmap](product-roadmap.md) for the revised V1 scope and later expansion. Classification is centralized in `ARTIFACT_KINDS` and `classifyMime` (image, PDF, ZIP, audio, video, document, presentation, spreadsheet, generic file). This merely identifies common MIME categories; the registry still exposes only the three implemented tools. New adapters declare accepted and produced kinds via the existing execution contract. Future MIME-specific validation remains adapter-owned.

- `src/features/workflow/session.ts` composes the injected registry, artifact store and unchanged framework-independent engine. `createWorkflowSession` creates one vanilla Zustand store per editor. The public store interface is read-only; commands are the only intended mutation path. The public snapshot contains a bounded JSON draft, inputs/outputs metadata, preflight issue and ordered step execution status. Blobs, AbortControllers and object URLs are private session resources, not state.
- Registry definitions declare valid initial configs; the registry validates and snapshots defaults on registration. Tool Zod schemas (including descriptions) remain the source of truth. Invalid JSON-compatible draft edits are allowed, but the run and validated workflow export are blocked until validation succeeds. Safe config cloning and draft freezing prevent caller/view mutation. The generic development config controls derive supported scalar fields from Zod JSON Schema; custom refinements are still enforced by Zod, not the form.
- Commands: set workflow name; add, configure, remove and move steps by persistent IDs; load/return validated definitions; add/remove/clear input metadata and data; run/cancel/clear outputs/reset; read an owned artifact Blob or acquire/release its object URL. No persistence or import/export UI in M3; M5 can use existing validated definition APIs without storing input files. Reordering does not change step IDs/config.
- Editing or changing inputs invalidates previous outputs, revokes associated object URLs and resets execution status. Reruns use existing input Blobs and replace previous outputs. Edits and concurrent runs are blocked while running/cancelling. Cancellation keeps original inputs available; reset aborts active work and prevents stale completion from modifying the new session. Engine owns intermediate cleanup; session owns original inputs and completed outputs. A consumer retaining a Blob from the read API is responsible for releasing its reference.
- `src/features/workflow/hooks.ts` provides session lifecycle, selector-based state subscriptions and derived execution controls. Cleanup resets the session. The gated `/dev/workflow` test harness uses dnd-kit pointer and keyboard sensors, plus explicit Up/Down/Remove controls, and generic schema-driven form fields. Its inline drag transform is functional only; no production design system, layout strategy, branding, styling or animations have been created.
- M3 validates compatibility at the existing category level; tool adapters validate exact formats and limits. Mixed input collections work with tools that declare support for all those kinds (e.g. ZIP). A separate launch-quality preview UI, remaining processing tools, local persistence, standalone routes, conditional operations and deployment are not implemented here.
