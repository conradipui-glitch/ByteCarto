# P1.4 — native Windows metadata collector

## Contract and scope

The existing R0 preview remains unchanged. This adapter implements the next vertical component and emits validated SnapshotV1 for P1.2 comparison and P1.3 evidence-based classification; P1.6 will connect it to the UI.

- Windows-first, local fixed **NTFS** volume, explicit fully-qualified single folder. Drive root, UNC, device namespace, relative path, ADS, empty/dot components and ambiguous trailing-dot/space inputs are refused. No default scan, no escalation, no filesystem mutations by the collector, no data-stream read operations and no network.
- Node 22.18+ starts a bundled Windows PowerShell 5.1 helper (no shell interpolation of the chosen path, no execution policy change), which compiles the bundled C# source in its ordinary temporary compiler workspace. The helper is deliberately separate from the preview worker. Build/packaging/signing and compilation amortization are future work.
- The volume mount manager resolves the drive to a volume GUID. Starting at that NTFS volume root, each component is opened relative to the verified parent handle with one validated literal segment, `NtCreateFile`, `OBJ_DONT_REPARSE`, `FILE_OPEN_REPARSE_POINT`, `FILE_OPEN_NO_RECALL`, attribute-only rights and normal sharing. No full-path recursive walk. Parent-directory listing uses an empty relative name on the checked directory handle, requests list rights on that directory only and rechecks its identity; no fallback to following path-based links. This empty-name behavior was verified on the test NTFS build, not assumed portable. Reparse/offline/recall/device/virtual flags fail closed, including root and intermediate path. Child guard attributes are inspected in directory enumeration *before* opening. A known skipped junction is a zero-byte link record, not its target. Guarded, inaccessible or changed entries make the snapshot partial. Unsupported filesystem, unopenable root or invalid protocol fails without a usable snapshot.
- Directory enumeration uses `GetFileInformationByHandleEx(FileIdExtdDirectoryInfo)`, bounded 64 KiB buffers, checked record offsets and length. Child handle ID/type/volume must agree with the enumerated entry. File size, count of hard links, allocated bytes and times come from native handle information classes. Sparse/compressed allocation uses `FileCompressionInfo`; ordinary uses `FileStandardInfo`. No reading unnamed or alternate-data-stream contents. Scope does not include ADS, directory metadata, volume metadata or bytes behind excluded entries. No reclaim estimate.
- Identity = native volume serial + 128-bit file ID + observed creation FILETIME; root identity included. Creation time is an imperfect reuse discriminator (mutable), not an authenticated permanent generation. Directory case-sensitive flag must be off; JS lowercase canonical sibling sort is not a full NTFS collation implementation, collisions fail validation.
- Root re-open and directory metadata before/after, per-handle basic-information consistency, enumerated/opened IDs and duplicate-alias consistency catch observed changes. This is **not** a VSS atomic snapshot and cannot prove an unchanged filesystem for every interleaving, nor promise absence of side effects from third-party filters. Real OneDrive/cloud provider hydration behavior requires a separate controlled test; no user cloud data used. Do not equate complete under this policy with global filesystem completeness.
- Default max 250,000 records, depth 64, SnapshotV1 text and safe-integer limits; progress reports only count and observed apparent bytes. Cancel sends a cooperative stdin message; after a bounded grace period, kill only the helper process and return an explicit no-snapshot error. Timeout or malformed/truncated protocol does not emit a complete snapshot.
- Private helper stream is bounded and validated again in Node. Sibling order normalized using the existing canonical snapshot contract, so no additional inventory schema in the product. Invalid status/count/reason/identity/row/coverage rejected. Contradictory samples of same identity mark coverage partial. CLI emits a redacted aggregate report (no raw folder/file names, scope IDs, exact timestamps or identity strings); internal snapshot remains in process memory, no automatic persistence/transmission.

## Run

```powershell
npm run scan:windows -- "C:\path\to\explicit-owned-folder"
npm run test:windows-native
npm test
```

CLI exit 0 = complete under policy; 3 = observed partial/cancelled; 2 = refused/error (including timeout or cancelled without snapshot). A partial result cannot be used as authoritative physical accounting or history baseline. Use the existing UI preview for interactive work until P1.6; this CLI is an engineering gate.

## Test strategy

Native tests create fresh `bytecarto-p14-owned-*` directories in system temp, no personal files. Regular/sparse/linked data, two concurrent independent scans, rename/growth, child/root/ancestor junction, explicitly denied ACL on owned fixture (restored before cleanup), entry/depth limits and cooperative cancel, actual root rename mid-capture. Tests remove only their own temporary fixture. Protocol unit tests run on Linux as well; native tests skip off Windows. No claim of provider-specific hydration testing, Unicode collation equivalence, atomic snapshots or 500k-scale support. Measure time/RSS/cancellation at 10k/100k/500k in P2; this collector currently refuses beyond its budget.

## API references (Microsoft)

- [NtCreateFile](https://learn.microsoft.com/en-us/windows/win32/api/winternl/nf-winternl-ntcreatefile), [NT create options](https://learn.microsoft.com/en-us/windows-hardware/drivers/ddi/ntifs/nf-ntifs-ntcreatefile), [OBJECT_ATTRIBUTES](https://learn.microsoft.com/en-us/windows/win32/api/ntdef/ns-ntdef-_object_attributes).
- [GetFileInformationByHandleEx](https://learn.microsoft.com/en-us/windows/win32/api/winbase/nf-winbase-getfileinformationbyhandleex), [FILE_ID_EXTD_DIR_INFO](https://learn.microsoft.com/en-us/windows/win32/api/winbase/ns-winbase-file_id_extd_dir_info), [FILE_ID_INFO](https://learn.microsoft.com/en-us/windows/win32/api/winbase/ns-winbase-file_id_info).
- [FILE_STANDARD_INFO](https://learn.microsoft.com/en-us/windows/win32/api/winbase/ns-winbase-file_standard_info), [FILE_COMPRESSION_INFO](https://learn.microsoft.com/en-us/windows/win32/api/winbase/ns-winbase-file_compression_info), [file attribute constants](https://learn.microsoft.com/en-us/windows/win32/fileio/file-attribute-constants).
