# P1.5 — local snapshot history

## Contract

`src/history/snapshot-history.mjs` persists validated SnapshotV1 observations under
an existing, explicitly supplied app-data parent in `history-v1/`. It is independent
of the preview UI, classification and native collector. A small ownership marker
identifies this version's dedicated store; an unowned nonempty folder is refused.
Each immutable `snap-<SHA256>.json.gz` is a gzip-compressed JSON envelope
(`bytecarto.history/1`): validated snapshot, local root path, collector provenance
for native observations. Hash refers to the uncompressed encoded bytes and detects
accidental corruption, not authenticity. The catalog is reconstructed from separate
records (no single mutable index). The list exposes aggregate counts, sizes,
hashed scope key, capture time, source/status, record ID and diagnostic codes, not
raw names, paths, original scope IDs or native identity strings. Internal load
returns the full observation; do not serialize it to a public response.

`openHistory(parent, limits?)`, `list()`, `load(id)`,
`baselineFor(current)`, `save(snapshot, {rootPath,provenance})` are internal
engineering APIs. Complete observations with root identity are eligible only in
the exact same schema/scope/root identity/policy/source/case semantics/capability
group and strictly earlier in time. Native provenance must match snapshot finish
time, policy and observed issues. Partial, cancelled, failed and unidentified
observations are never treated as comparison baselines. Corrupt records are
reported separately, not silently accepted or erased. A reopened process can
compare using the same P1.2 engine without rescanning the older tree.

## Atomic publication, retention, recovery

A private local OS IPC name per verified directory identity serializes cooperating
operations (Windows named pipe, Linux abstract Unix socket; no Internet listener,
no command protocol). Busy/unavailable fails closed; no stale PID lock to override.
Write exclusively to a randomly named staging file, flush the file, validate
directory/identity/stage again, then rename to a previously absent digest name.
Only after publication can obsolete committed records be removed. Linux also
syncs the directory; on Windows Node has no portable directory-flush API. Tests
cover process termination before and after the rename, not sudden power loss or
malicious concurrent writers. Next save removes abandoned stage files and restores
pending retention. Equal envelope bytes deduplicate. Earlier good records survive
a failed prepublication write.

Default policy:
- max managed compressed record/marker/stage bytes: 128 MiB;
- max compressed record: 32 MiB; reserve one full record for safe staging
  (normal retained target <=96 MiB); decompressed envelope cap 96 MiB;
- max 30 committed records (temporary excess possible immediately after publication);
- prefer eviction of incomplete older observations, then older complete ones;
  **never evict the latest complete baseline for each exact scope group or incoming
  record**. If these cannot fit, refuse the new save; no automatic deletion of corrupt
  or unknown files. Corrupt records count against the budget. A tighter limit or
  externally introduced file can leave retention pending. Bytes are file lengths,
  not a guarantee of filesystem allocation; unrecognized/unsafe entries block
  mutation and are not represented as managed bytes. A catalog of excessive
  cardinality fails closed. Limits apply to cooperative calls with configured limits;
  external edits are not controlled.

The store is app-owned local metadata, not a backup of file contents. No user
files are written or deleted; retention touches only recognized history records
and abandoned stages. Existing directory ancestors are checked using lstat,
realpath and identity; symlink/junction aliases, hardlinked records and unexpected
entries are refused. Scanned root must be separate from the store in both
directions (check before capture as well as before publication). This is not a
hostile-directory race-proof sandbox: do not use a directory writable by untrusted
writers; Win32 native handle-relative storage and dedicated ACL provisioning are
future hardening. In particular P1.5 refuses an ancestor such as a whole disk
containing its own history; a later exclusion-aware scan policy or separate
volume must resolve this before whole-disk production history. No automatic
capture, background service, user's filesystem cleanup or external transmission.
No encryption at rest; the private names/paths remain local under the app-data
directory's existing access controls. Never commit or export the raw records.

## Explicit engineering CLI

Windows, Node >=22.18, existing app-data parent and explicit separate eligible NTFS directory:

```powershell
npm run history:windows -- capture "C:\path\to\app-data" "C:\path\to\owned-fixture"
npm run history:windows -- list "C:\path\to\app-data"
npm run test:history
```

Capture prints a redacted aggregate result, compares with earlier compatible complete
record if possible, and stores the observation. Exit 0 complete, 3 observed incomplete,
2 refusal/failure. List does not scan the filesystem outside the store. No default
scope or implicit selection. The preview UI continues to operate as before until P1.6.

## Verification and further work

Fourteen fixture tests: schema roundtrip, dedup and reopen, strict compatibility,
incomplete baseline protection, retention and byte reserve, corruption/digest/format
and inflate cap, overlap, unowned store and junction/replacement, hardlink and
unknown entry, provenance, forced process termination at both publication boundaries,
competing process, and actual independent Windows NTFS CLI captures with rename/growth
and later partial observation. All test paths are temporary owned fixtures. Linux
unit tests require OS abstract sockets; the restricted scratch environment denies
local IPC, so the history gate is verified on actual Windows. No power-failure or
large catalog performance claims. The current bounded gzip store parses records in
sequence and is not the final high-scale persistent metadata/vector index:
measure 10k/100k/500k in P2, then evaluate indexed storage, incremental updates
and background idle service; keep retention and compatibility semantics.
