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
