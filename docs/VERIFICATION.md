# Verification — v0.1.0

2026-12-05, Windows, Node 24.14.0, installed Microsoft Edge, isolated temporary browser profile. `node tests/ui-smoke.mjs`: **11/11 PASS**.

- Synthetic label, eight calculated map tiles and rows.
- Demo net = sum of differences.
- Tile selection controls inspector.
- Growth/shrink map counts and growth filtering/search.
- History contains two demo snapshots.
- Light/dark and narrow viewport without horizontal overflow.
- JSON export hides names/paths.
- A real owned test directory with two files (1024 + 2048 bytes): 3072 observed logical bytes, no baseline, unknown coverage, one snapshot in current session.
- No page JavaScript errors, no external HTTP requests.

The test does not assert native file IDs/allocated bytes, true recursive coverage, persistence, full-scale performance or data recovery. Those are P1/P2 gates. No actual user file names or snapshots were collected in this test. Temporary profile and fixture removed after the run. The screenshot is a synthetic illustration, not user disk data.

## P1.1 — strict SnapshotV1 (2026-12-05)
Windows Node 24.14.0: **25/25 PASS**, TypeScript strict noEmit exit 0 using an existing local compiler (no dependency installation). Typed columns and O(n) subtree index; JSON roundtrip preserves unknown allocation; malformed version, negative/fractional/unsafe/overflow bytes, traversal/separator, invalid kind, non-directory parent, noncontiguous DFS, sibling collision (including case-folded), column mismatch, native scope without ID, false complete, invalid capability/link coverage and entry/depth/text/JSON limits rejected. Partial accepted explicitly as partial. Initial Node strip-types parameter-property syntax error fixed before final run. UI regression rerun after compact tile adjustment: 11/11 PASS. No native scan or snapshot persistence implemented yet. Root identity must be supplied by a trustworthy collector in P1.4; import validation checks representation, not authenticity. Case-mode folding uses JS lowercase, not a fully validated NTFS collation. Typed arrays are trusted internal mutable data; validate all external input before use. P1.2 must enforce comparability and distinct physical/shared allocation semantics.

## P1.2 — deterministic comparison and allocation (2026-12-05)
Windows Node 24.14.0, installed TypeScript compiler and Edge, no new dependencies. **54/54 core tests** (25 P1.1 + 28 P1.2 + 1 native owned-fixture); **tsc strict noEmit exit 0** (enabled allowImportingTsExtensions for the no-build TS entry points). 120 seeded fixture pairs independently check apparent and allocated totals; tests include refusal, move+grow, reused path, type/ID replacement, ambiguous aliases, conflicting observations, LCA cross-folder/within-folder, external links, unknown identity/allocation/links, bounded details, case-only rename, skipped link. Native test creates only its own mkdtemp tree: +98304 (49152→147456), move+reuse +5120, hardlink apparent +17408 / unique +0 / allocated +0, external-linked allocation 20480 B observed via Node blocks*512, replacement root refused. Expected values from actual fixture writes and earlier common fixture reference, not a new Opus/P0 replay. Physical allocation from Node is not independent Win32 cluster verification; no production collector, cloud/ACL/race treatment yet; native test helper scans only its owned fixture and removes it. No user paths in generated/public artifacts. Main UI regression 11/11 PASS. Interactive core lab regenerated from seven synthetic fixture pairs and tested with isolated Edge: 7/7 PASS (positive deltas, movement, alias/LCA, reuse/external, incomplete and replaced-root refuse, theme/mobile, zero JS errors/external HTTP requests). No P1.6 integration yet. Total tests: 54 core + 18 browser checks.
