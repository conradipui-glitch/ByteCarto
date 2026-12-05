# ByteCarto — intelligence and cleanup acceptance gates (ADR-003 draft, 2026-12-06)

User feedback: a large group of cache files must lead to understanding and a usable decision, not a demand to inspect tens of thousands of files individually. Keep the existing SnapshotV1 / deterministic diff architecture. The current native UI is an R0 read-only interaction preview, not P1.6 integration.

## Capability inventory

| Layer | Current state | Acceptance target |
|---|---|---|
| UX, scope selection, collection, paging, sorting, group plan, guide | Working R0 preview, metadata-only ephemeral worker | Keep this simple UX and replace preview data adapter with validated AnalysisView |
| SnapshotV1 and deterministic diff | P1.1–P1.2 implemented and tested independently, including ID-first matching, hardlink accounting and refusal of partial comparisons | Exercise on trustworthy metadata adapter and wire into product |
| Classification | R0 simple categorical path/size heuristics; folder facts include age distribution, extension counts, tentative path marker, not verified application identity | P1.3 core implemented; validated snapshot -> candidate classifications, evidence, uncertainty, protected classes, redacted reports; official app-specific maintenance policies still need verification |
| Native metadata | P1.4 standalone NTFS collector tested (native identity, allocation, hardlink, sparse, guarded scope and observed race); not wired to R0 UI | P1.6 adapter integration; real cloud-provider proof and scale tests later; reclaimable remains unknown |
| Durable snapshots and history | Not connected; technical laboratory uses synthetic scenarios | P1.5 atomic versioned history, P1.6 actual comparisons in UI |
| SQLite, Windows Search, incremental background collection | Planned, not implemented | P2 metadata catalog, Windows Search seed and coverage; USN/watcher with explicit opt-in, quota/stop/resume |
| Semantic/vector retrieval and model | No model, embeddings or inference currently connected or selected as dependency | P3 measured comparison of compact local decision/ranking models, rules-only baseline, optional local LLM/API for explanations |
| Actual cleanup | Not implemented | Dedicated reviewed later gate; never infer delete eligibility from category name, date or LLM alone |

Arena donors remain recorded in ARCHITECTURE.md (Fable, Opus, Astra, Qwen, Agent Mode, Neon, Sol). The discussed small non-LLM/decision-model idea (in conversation, JEFF-like) is not an adopted dependency; exact name/version/source for the reported small implementation has not been verified. Do not select or download one by resemblance alone.

## P1.3 — evidence before intelligence (core implemented; integration pending)

- Define a typed application/storage rule registry: exact marker/path segments and platform constraints, possible owner, evidence and confidence, storage purpose (regenerable cache, offline content, user documents, configuration, session data, model artifacts, shared dependencies, installed version, unknown), impact and uncertainty. Unknown does not mean unnecessary. Avoid declaring all AppData or cache folders disposable.
- For example: an AppData group bearing a Yandex Music or Perplexity marker is only a possible match. Identify the actual application/version and a documented cache location/maintenance method independently; distinguish offline downloads and preferences. If evidence is insufficient, report unknown, not invented facts.
- Date distribution by modification time helps investigate, not prove last access or safe deletion. Add observed change history before estimating stale data. Files in current use, shared dependencies, partial coverage or unknown identity block automatic decisions.
- Produce a compact group report: bytes with metric and coverage, counts, application evidence, purpose, age distribution, risks, source/reference, suggested action and confidence. Preserve exact deterministic numbers outside the model. Test classification conservation, mixed/ambiguous path segments, unknown, protection, and redaction.

### Implemented contract
- `classifySnapshot(validatedSnapshot)` returns a local ordinal-to-group column and `bytecarto.classification/1` aggregate report. Each file contributes exactly once; directories, skipped links and other records are counted separately. Logical apparent bytes only, including aliases; physically reclaimable bytes remain null.
- Fixed rule IDs (`bytecarto.path-conventions/1`), contiguous directory segments with declared case mode, conservative case-insensitive protection, fixed filename/extension/version-like patterns. Root name and external ancestors are not in SnapshotV1; no ownership inferred from opaque scope ID. Possible owners are not authenticated applications.
- Confidence is qualitative evidence strength, not a probability or confirmation: convention / tentative / unknown / conflicting. Protection takes precedence. Several owners or incompatible purposes produce ambiguity; the HF hub model-context rule distinguishes a model store from its containing cache convention. Plain Downloads is not app offline content. Version-like directory names do not prove installation, current use, or duplicate content.
- Four modification-age buckets per group (under 30 days, 30–89, 90+, unknown/future); no last-access or stale-data inference. Coverage and scan status propagated, partial groups are observed only. Group recommendations are fixed non-destructive review categories; no delete command or eligibility. App identification and maintenance rules here are **unverified path conventions**, not vendor-confirmed policies.
- `exportClassification` omits names, paths, IDs, local ordinals, exact dates and scope details. Fixed owner labels and evidence IDs, aggregate counts/bytes only; this is data minimization, not a guarantee of anonymity. Sending any report externally remains opt-in.
- `npm run demo:classify` generates a deterministic report for a synthetic 14-file example. No external dependencies, content reads, scan, network calls or inference. P1.6 will replace the preview heuristics with this core; P1.4 now supplies guarded standalone observations and P2/P3 evaluate catalog scale, app policies and models.

## Versions and duplicates (after P1.4–P2)

- Group installed apps, runtimes, model snapshots and package artifacts by trustworthy manifests/metadata; parse semantic versions with platform/app policy. Older versions can be active, rollback, independently installed, or referenced by other projects. Do not delete merely because a version is older.
- Duplicate filenames or sizes are only candidates. Exact content duplication requires separately opt-in, bounded hashing, no cloud hydration, same-file/allocated/link accounting; record uncertainty and dependencies. Keep a user-chosen canonical copy. Never scan file contents by default.
- Identify safe supported maintenance commands/actions via a curated allowlist of app-specific adapters. Prefer application's own documented cleanup/uninstall method where applicable. No arbitrary shell instructions from model output or filesystem strings.

## Intelligence adapter (P3)

1. Benchmark compact local classifier/reranker/decision models for the actual group-classification corpus, compare with rules-only and optional explanation model. Required metrics: unknown rejection, unsafe recommendation rate, precision/recall, latency/RAM, offline support, license and provenance. Small model is not a requirement unless measurably helpful.
2. Use deterministic SQL/typed metadata for bytes, dates, version groups, filters and exact stats; embeddings for semantic retrieval over consolidated groups, not per-file duplicated vectors. Local-only default, bounded quota.
3. For unknown app names, optional user-enabled redacted research (only necessary program/feature/version, no personal path/file names) from official documentation. Treat network content as untrusted evidence. Source citation, explicit confidence, no automatic execution. No transmission by default.
4. An LLM can explain a structured report and rank proposed actions, not invent facts or authorize deletion. Separate inference from action evaluator.

## Cleanup transaction (separate acceptance gate; not the current preview)

- Preview exact selected cohort and effect; show keep/exclude controls, reasons and fallback if uncertain. No selection by default, no silent writes. Show estimated apparent vs physically reclaimable separately; unknown stays unknown.
- Dry-run on owned fixture, identity/root/ancestor/reparse and race revalidation immediately before mutation, active-use and dependencies guards, permission/locked file feedback. Reject unsafe paths. Explicit final confirmation; prefer recoverable quarantine/trash and audited undo; no permanent background deletion.
- Only a reviewed action executor, not an LLM, accepts typed operations with validated constraints; tests for partial failures, rollback and stale plans. Enable only after passing safety and correctness gate.

R0 interaction readiness is not permission to skip P1.3–P1.6. P1.3 classification and report contract is now implemented and tested independently. P1.4 guarded Windows metadata collector is also independently tested. P1.5 durable local history is independently verified; next substantial milestone is P1.6 integration. History is evidence for changes, not a safe-cleanup verdict; no background capture or user-file mutation. The guide and read-only group inspector explain useful current capabilities without promising unimplemented ones.
