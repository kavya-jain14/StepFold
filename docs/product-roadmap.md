# Product scope and roadmap

**Product direction locked (2026-12-18):** STEPFOLD is the working name for an independent, publicly deployed product. It may change before launch. Do not rename the repository, package, or product identifiers until the owner confirms the final name.

## Long-term vision

A privacy-first, local-first file automation platform for images, PDFs, audio, video, documents, presentations, spreadsheets and general files. The primary value is completing a multi-step task once instead of manually repeating disconnected utilities.

Differentiators, in release order:

| Capability | V1 commitment | Later evolution |
|---|---|---|
| Cross-category workflows | Sequential compatible collections, including images → PDF → ZIP | Add media and office adapters after launch; mixed-input branching only after a validated contract |
| Batch processing | Multi-file inputs and operations, reusable configurations, bounded memory | Larger workloads, adaptive concurrency when measured safe |
| Reusable/shareable workflows | Versioned JSON, local IndexedDB saves and curated templates (M5); no file embedding | Shared template links/catalog and moderation when genuine demand exists |
| Outcome-based optimization | Image compression with best-effort target size in M4; explicitly report unmet targets | Constraint-driven optimization across media; no unsupported guarantees or silent substitutions |
| Conditional operations | V1 remains deterministic sequential workflows | Consider safe declarative guards (e.g. skip optimization when already within target) in a later version; no arbitrary code or unrestricted graph execution |
| Privacy-first processing | Supported files remain in the browser; no mandatory account, uploads, paid API or DB | Explicit consent if an optional remote feature is ever proposed |

Classification for future artifact categories is not evidence of codec/tool support. Only fully implemented adapters are registered or advertised. An operation processes a collection and returns a collection; type compatibility is checked before execution. V1 does not route different kinds to separate branches. Version 1 definitions remain backwards compatible; conditional structures require a deliberately versioned schema and migration policy.

## V1 release plan

| Milestone | Scope and gate |
|---|---|
| M0 — Foundation | Completed; strict TypeScript, Node 24, lockfile, CI, production build, real worker verification. |
| M1 — Engine | Completed; typed registry, metadata/blob separation, versioned configuration validation, ordered execution, cancellation and cleanup. |
| M2 — First vertical slice | Completed; real static PNG/JPEG/WebP resize → conversion → ZIP, browser worker execution and actual exported bytes verified. |
| M3 — Workflow management | Dynamic operations, registry-derived defaults/configuration, stable IDs, dnd-kit reordering with keyboard alternative, reusable Zustand session and hooks, input reuse, lifecycle/validation and download integration. No production UI design. |
| M4 — V1 tools | Implemented within documented limits: image crop/compression/rotation/flip/metadata re-encoding; basic PDF merge/split/reorder/images-to-PDF; batch rename and ZIP. Real cross-category exports, errors/cancellation and one-at-a-time static image previews are verified. PDF and other file previews are not supported. Browser/memory release QA remains M6. |
| M5 — Local reuse and discoverability | Implemented: bounded IndexedDB configuration saves with revision conflict checks, validated JSON import/export, four declarative templates, searchable registry catalog and 12 functioning standalone routes with server-rendered metadata. Indexing remains disabled until launch. |
| M6 — Owner-supplied design and QA | Integrate owner design, verify keyboard/accessibility, responsiveness, Chromium/Firefox/WebKit where supported, capability detection, privacy, performance and memory behavior. Remove temporary harnesses and ensure no unsupported claims. |
| M7 — Public release | Deploy via Vercel, verify production pages, indexing policies, downloads and privacy, documentation, user-feedback channel and release checklist. Keep user-file processing local. |

V1 excludes audio/video and office document processors, branching/DAG engines, AI services, template marketplace, accounts/database, cloud file persistence and production visual design decisions until supplied by the owner. These are not required to validate whether users value the cross-tool workflow model.

## Release acceptance

- A real person can complete useful tasks through both workflows and individual tool entry points, batch files without repeat uploads, preview when supported, export and reuse definitions.
- Each advertised operation has real processing tests, explicit format and resource limits, meaningful errors/cancellation and no fake or simulated results.
- UI is replaceable without modifying tool adapters or the engine; workflow state never stores binary data.
- On incompatible or unsupported browser/file inputs, explain the limitation, do not silently substitute or upload.
- Unit, integration, E2E, lint, strict type-check and production build pass in CI. Cross-browser and accessibility checks are completed before broad public release.
- Public deployment and discoverability are verified. Seek real feedback on the highest-value workflows before expanding beyond V1.
