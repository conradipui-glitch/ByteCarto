# ByteCarto — архитектура v0.1 / ADR-001

Статус: **принято как рабочая гипотеза**, проверяем на реальных тестовых деревьях. Windows 10/11 first. Код UX preview уже существует; архитектура ниже — план ядра, а не утверждение о готовой реализации.

## 1. Пользовательская вертикаль
Выбранная область → metadata-only скан → снапшот → durable history → повторный скан → сопоставление → объяснение с основаниями → карта/таблица/инспектор → редактированный отчёт. Первый запуск не выдумывает прошлое. Никакого удаления в MVP.

## 2. Синтез сравнительных реализаций

| Донор идеи | Что переносим на уровне решений | Что сознательно не переносим |
|---|---|---|
| Fable 5.2 High (Architecture First A) | Узкий FsProvider, независимое детерминированное TS-ядро; preorder columns + O(n) reverse index, единая схема результата | path-first matching, path-only scope, непроверенный импорт, обход root junction, числовая дельта partial |
| Opus 5.5 Max №1 | Математические инварианты, apparent / unique / allocated / shared, общий владелец hardlinks на LCA | Ложная точность физического/освобождаемого |
| GPT-6.2 Astra №2 | Strict schema, scope/version/policy, отказ incomplete, Windows reparse/offline/recall guards | Малый лимит как единственная стратегия масштабирования |
| Astra №3 | Retention, ограниченные ресурсы, атомарные записи | Только агрегаты как единственный режим |
| Fable 5.1 Max / Qwen | Доказательные правила, наследование, confidence, понятные причины, redacted reports | Безусловное наследование вывода об удалении |
| Agent Mode | Долговечное SQLite-хранилище, индекс метаданных событий | Серверная БД в локальном MVP |
| Neon 2 / Sol dark horse / Opus | Топография+treemap, тёмный/светлый режим, сдержанный инспектор, композиция/дельта | Изображение как ложная карта реальных данных |
| P0 Python | Тест-фикстуры, read-only, ограниченный scan и защитные проверки | Перенос всего прототипа в финальную программу |

Не копируем экспорт целиком: заново реализуем компоненты по проверенным идеям; лицензии и provenance проверяем до переноса любого стороннего кода.

## 3. Слои и границы

```
desktop UI / CLI / Agent adapter (MCP/skill позднее)
            | AnalysisView / Report
            v
  core: classify -> analyze <- diff <- validate
            | SnapshotV1 (typed columns + provenance)
            v
  collector port     snapshot repository port
      |                       |
 Windows native metadata   SQLite (позже); JSON/gzip atomic в P1
      |                       |
 filesystem read-only     только каталог приложения
```

**Решение о стеке.** P1: TypeScript (Node 22+), no-deps CLI, тесты node:test; измерять производительность перед Rust. P2: Windows adapter с native Win32 metadata и file ID, сначала контролируемый прототип с атрибутами и без повышения привилегий; выбрать Rust/Tauri лишь после сравнительного замера, не ради моды. P3: SQLite с миграциями, транзакциями и общей квотой; UI-компоненты можно перенести в Tauri/React, сохранив AnalysisView. Нет PostgreSQL, обязательной сети, фонового демона или LLM в первой вертикали.

## 4. Контракт: не путать цифры
- **ApparentBytes** — сумма логических размеров имён. Hardlink по каждому пути.
- **UniqueLogicalBytes** — сумма известных физических идентичностей по одному разу, с явной полнотой идентификации.
- **AllocatedBytes** — фактически выделенные байты только при достоверном API; неизвестное = null. Не смешивать с apparent. Directory metadata/ADS пока вне охвата.
- **SharedBytes / ExternalLinks** — отдельные, не приписывать произвольной первой ссылке; общий объём группе LCA при известной связи. Никакой гарантии освобождения.
- **ReclaimableBytes** — null до строго подтверждённой модели восстановления/внешних ссылок; не выводить из имени папки.
- **Scope**: opaque ID, физическая identity тома и корня, fingerprint coverage/policy, schema version. Замена корня = новая область; браузер file-list только observed partial. 
- **Snapshot**: время, scan state `complete|partial|cancelled|failed`, guards, capability flags, counts + reasons, per-entry parent/name/kind/size/mtime/id/nlink/allocated/flags. Typed columns и optional bounded details. Root is record zero, parent precedes child, DFS intervals consistent, unique sibling names, admissible kinds and safe integer bytes, name is one segment.
- **Delta**: only comparable complete snapshots with compatible scope+policy+schema+metrics; otherwise totals delta=null, no fake removed/growth; separate observed lower-bound if explicitly labelled. Global unambiguous ID matching first, then paths for unmatched; uncertain signatures clearly probable; sum signed changes and category shifts equals global net.
- **Classification**: declarative segment/marker rules, evidence and uncertainty; unknown != junk; no inferred process attribution.
- **Agent**: safe summary schema, paths redacted by default, untrusted fields explicit. Local optional AI interprets bounded reports, never decides deletion or fabricates metrics. No tokens/credentials in report.

## 5. Safety / privacy
Metadata-only, no traversal of reparse points, cloud offline/recall skipped by Windows flags, including root & each ancestor. No drive root in initial CLI until tested. No symlink follow, no elevation, no network by default. Race/denied/limit/cancel = partial or failed; no replacement of last good baseline. Scope must not contain history directory. Atomic write temporary file + rename, bounded retained history and total byte quota, corruption does not destroy prior good snapshots. Imports strictly validate before allocating/analysing; cap decompressed size/count/depth/path length; reject malformed paths, duplicates and invalid tree. Filesystem strings are data, not HTML/instructions. Test on owned fixtures; live scans only chosen by user.
 
## 6. UI contract
Composition/growth/shrink maps use real byte-weight, never decorative image; separate geometric brand animation. Header answers what changed, metrics admit notMeasured; table reconciles with map, selected item controls inspector. History comparison explicitly chooses baseline. Theme and responsive layout. No cleanup buttons until a separate reviewed workflow. Preview currently has synthetic fixture + one-shot browser metadata mode; future native adapter emits AnalysisView, UI does not calculate authoritative physical metrics.

## 7. Engineering process
One milestone at a time: specify invariant → implement → unit tests → native fixture → UI integration → record result → commit. Regression suite contains all failures found in Arena: root junction/ancestor, root reuse, partial/abort, duplicate/hardlink aliases, move+grow, reused path, type replacement, inconsistent imported DFS/size/name, category/net reconciliation, budget. Failure blocks next milestone. Benchmark semantics equal, cache/order and RSS measured, no comparison from one timing.

Versioning: main stays runnable; scoped commits, then feature branches for integration. v0.1.0 = UX preview, v0.2.0 = verified local read-only vertical, v0.3.0 = native/desktop experiment. Version tags only on verified releases. Public repository never holds private scan data or Arena dumps.

## ADR-002 — P1.2, deterministic accounting
- Compare validates complete snapshots, matching schema, scope identity, root identity, collection policy/source/case mode/capabilities and chronology; inconsistent duplicate file identities block comparison. All delta fields null on refusal; on incomplete snapshots only observed apparent is exposed, not physical.
- Global unique native ID matches before paths. Relative child merge only in paired directory objects; different known IDs at the same path are replacement. If no stable unique ID, do not infer cross-directory movement from a signature. Ambiguous hardlink aliases use path-only matching or add/remove. Case-only path change without ID is explicitly labelled path observation. Child changes caused solely by parent relocation are not duplicate moves.
- Allocation groups at the LCA of in-scope alias parents, single path at that file. Direct attribution vectors and reverse subtree rollup; referenced allocation, shared allocation, and external-linked allocation are separate. Shared/external subsets can overlap. Internal-only does not mean reclaimable. Missing ID or inconsistent observations suppress unique/physical; missing allocation suppresses allocated; missing link count suppresses external/internal-only, never invent a zero.
- Per-entry signed apparent changes reconcile exactly; directory changes contribute zero so children counted once. Top detail rows bounded (default 2000, configurable <=50000) by min-heap; exact global counts, changeSum and omittedDelta independent of limit. No repeated full-path strings in core; lazy path generation for selected records.
- Complexity: O(n+m) indexed matching plus O(n*depth) worst-case LCA and O(changes log detail-cap), bounded by validated snapshot budgets. RSS/large-catalog benchmarks deferred to P2. IDs including reuse-resistant generation and native allocated/links are supplied by trustworthy adapter in P1.4, not authenticated by imported schema. JS lowercase not validated as NTFS collation.
- P1.2 interactive lab (`demo/p1.2.html`) generated deterministically from the real engine + synthetic fixtures, offline only. Main UI retained until P1.6. Category-level conservation is tested separately in P1.3.


## ADR-003 — P1.3, evidence-based classification
- Independently consumes the existing validated SnapshotV1 (no new filesystem or UI engine). DFS walk with inherited marker state and local Int32 ordinal-to-group index; no full path expansion. Fixed directory rule registry, filename/extension markers and explicit purpose/owner conflicts.
- Protected scope markers and sensitive names override candidate classification. No rule is proof of safe deletion or verified application identity. Age means modification, not usage. Unknown is an explicit result, not junk.
- Aggregate report version and ruleset independent of snapshot/delta schema. Groups preserve observed apparent bytes and file counts; age buckets conserve them too. Omitted raw paths, IDs, ordinals and exact times; no external model or transport. Groups may disclose broad storage conventions; export is not proof of anonymization.
- P1.3 uses only observed metadata and directory segments below the selected root. Suffixes/metadata outside the selected root are not available; never infer context from opaque IDs. Verified manifest/app maintenance, root context and physical allocation policy require subsequent stages.

## ADR-004 — P1.4, native NTFS metadata adapter
- A dedicated Windows helper emits bounded private observations; Node validates/normalizes into the existing SnapshotV1 contract. Scope is explicit local fixed NTFS directory; no UI fork or disk persistence. Handle-relative opens and directory enumeration; guarded root, ancestors and children; no data-stream reads or elevation.
- Native identity (volume + 128-bit ID + creation timestamp), standard size/link/allocation and sparse/compression information; incomplete observations block authoritative comparison. No VSS, direct cloud-provider proof or reclaim estimate. [Collector contract, limitations and test procedure](WINDOWS_COLLECTOR.md).
- P1.5 atomic snapshot history now consumes this adapter independently; P1.6 integration is next.

## ADR-005 — P1.5, durable bounded local history
- Immutable versioned gzip envelopes and SHA-256 record IDs. Reconstruct catalog from independent validated records; no fragile central index. Full private metadata remains local; public reports are aggregate only.
- OS local IPC lock, exclusive flushed staging write, atomic publication before retention, bounded decompression and quota with reserved staging capacity. Retain latest complete record per exact compatibility group; partial never baseline. Crash recovery and corrupt record isolation are tested.
- Dedicated store outside scanned scope; no background capture, deletion of scanned files, encryption or hostile directory race guarantee. Whole-disk scope that contains history needs explicit exclusion-aware policy before production. Windows process crash tested; power-loss durability not established. P2 handles scale/indexing. [Contract and limits](SNAPSHOT_HISTORY.md).
