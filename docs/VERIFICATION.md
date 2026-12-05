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
