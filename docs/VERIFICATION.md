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

## P1.3 — evidence-based classification (2026-12-06)

Windows REACHMAN Node 24.14.0: **77/77 core tests** (54 prior + 23 new); strict TypeScript noEmit exit 0. Linux scratch Node 24.22.3: 77/77 core. The first isolated run lacked the existing delta fixture helper and a synthetic age produced a negative epoch; restored the helper from the baseline commit and corrected the fictional clock, then reran successfully. New tests include exact segment/case rules, conflicting owners/purposes, protected sessions/credentials/Git/system directories, model cache vs ordinary cache, offline content, version/dependency candidates, no inferred scope ancestors, unknown, non-file exclusions, coverage, age boundaries, shared alias apparent accounting, privacy, immutability and deterministic seeded replay (25 trees × 80 files). All groups and age buckets conserve observed logical bytes and file counts. Example: 14 synthetic files, 17,475,000 apparent bytes, no claim of physical reclamation.

Windows regressions: **2/2** local API/worker; **12/12** native UI; **13/13** MLP browser UI; **11/11** main UI; **7/7** delta UI. **122 checks total** on Windows. All six commands exited 0; git diff --check exit 0 (normal LF/CRLF warning). Browser regressions report no JS errors or remote requests. No new dependencies, no contents read by the classifier, no personal file inventory committed. The rule registry is a conservative convention-based baseline, not vendor-verified app identity or safe-cleanup policy. The report excludes raw paths, names, local ordinals, exact dates and identities; disclosure of aggregate storage conventions remains possible. Classifier not yet wired into the live UI or a durable collector. No model selected, no cleanup executor, no physical reclaim estimate. Group cardinality and large-catalog RSS benchmarks remain P2.

## P1.4 — native Windows metadata collector (2026-12-06)

Windows REACHMAN, x64 Windows PowerShell 5.1.22621.4391, Node 24.14.0, local NTFS. New standalone acceptance: **20/20 applicable tests**, 1 Linux-only test intentionally skipped (13 protocol tests + 7 real NTFS suites). Full core run: **97/97 applicable** (previous 77 + 20), 1 platform skip; strict TypeScript noEmit exit 0. Linux scratch: 91/91 applicable, 7 actual NTFS suites intentionally skipped. Test fixtures are owned, randomly named temporary trees, not a scan of personal data. No package installation, execution-policy changes or privilege elevation.

Real NTFS measurement (bytes), independently checked with Node stat blocks for regular and sparse files:

| Metric | Observed |
|---|---:|
| Apparent size | 8,421,376 |
| Unique logical size | 8,404,992 |
| Allocated bytes | 81,920 |
| Sparse file apparent | 8,388,608 |
| Sparse file allocated | 65,536 |
| External-linked allocation | 16,384 |

Two independent helper processes produced equal root/file IDs for a stable tree; P1.2 observed rename+growth and correct delta. Child junction outside scope excluded, root/ancestor junction refused, ACL-denied subtree partial, entry/depth limits partial and exact-fit allowed, cooperative abort cannot publish a complete snapshot, actual root rename during 1,200-file collection prevents a trusted baseline. Report redaction and strict private protocol validated independently; offline/recall handling tested as guard/protocol, **not** with a real cloud provider. No physical *reclaimable* estimate. See [collector contract](WINDOWS_COLLECTOR.md).

During development the PowerShell compiler's direct source-path mode failed with access denied; normal bundled-source compilation via its TypeDefinition API worked (no policy or AV changes). C# 5 required an explicit signed/unsigned cast. On this Win build a directory-only create option combined with no-recall and ReOpenFile list call returned invalid parameter; final type-neutral attribute-only relative opens and empty-relative-name listing on a checked directory kept no-follow/no-recall guards and passed the native suite. Initial failures were not counted as passes. Remaining limitations: no VSS atomic snapshot, provider-specific cloud behavior and Win10/other builds not verified, JS lowercase is not full NTFS collation, no 500k resource benchmark yet. No integration into current UI until P1.6.

Full Windows regression: **2/2** local preview API/worker; **12/12** native UI; **13/13** MLP browser UI; **11/11** main UI; **7/7** delta UI — **142 applicable checks passed** overall, no failures, one platform-only skip. All commands (core, tsc, local, four UI/regression suites, git diff --check) exited 0; existing LF/CRLF conversion warning only. No UI source changes; browser checks observed no JS exceptions or external page requests.

## P1.5 — durable local snapshot history (2026-12-06)

Windows REACHMAN Node 24.14.0: **14/14 new history tests PASS** (standalone
`npm run test:history`, 5.39 s). Two separate real NTFS CLI captures in an
owned temporary tree persist through process exit, compare a rename and +4096
apparent bytes, then exclude a deliberately entry-limited observation as a
baseline. Record roundtrip, deduplication, independent compatibility groups,
retention and byte budget, gzip/digest/format/inflate failure, directory
containment, junction/replaced root, hardlinked/unknown store entries and native
provenance all pass. Forced process exit after staging and after publication
leave prior good observations accessible; next save restores retention.
Independent cooperating process holding the store lock causes busy refusal;
lock is available after exit. All fixtures removed by their owning tests.
No user-file inventory, no production history or automatic background capture.

Full Windows regression: **111/111 applicable core tests** (112 total, one
non-Windows skip); **tsc --noEmit exit 0**; **2/2** local API/worker,
**12/12** native UI, **13/13** MLP browser UI, **11/11** main UI, **7/7** delta UI.
**156/156 applicable checks total**, all seven test/typecheck commands exited
zero (full regression 42.52 s); git diff --check exit 0, normal LF/CRLF warning.
UI suites report zero JS errors and remote page requests. Linux scratch
existing core: 91/91 applicable, 7 actual NTFS skips; its local IPC is denied,
so no claim that history IPC tests passed there. Windows actual lock and crash
tests passed. No new dependencies.

Scope guard currently refuses any overlap with the store (including same-volume
whole-disk ancestor); P1.6 must make this constraint visible and resolve the
whole-disk case before production support. Private records are not encrypted;
existing app-data permissions, deliberate local-only use, no raw export.
Power-failure durability, adversarial concurrent directory replacement, and
large catalog resource behavior are not established. See [history contract and
limits](SNAPSHOT_HISTORY.md). P1.6 integrates the actual engine and history into
the UI; P2 benchmarks and designs the incremental catalog.
