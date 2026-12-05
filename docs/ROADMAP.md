# Roadmap — ByteCarto

## R0 — UX skeleton (готово / preview)
- [x] Согласованная визуальная метафора, dark/light, компактная навигация.
- [x] Реально работающий интерактивный demo: карта, таблица, инспектор, фильтр, история; redacted export.
- [x] Ограниченный browser folder snapshot, без ложной истории.
- [x] UI smoke: пропорциональность, сумма, состояния, light/dark, mobile, folder fixture, экспорт без имён. Windows Edge: 11/11 PASS, включая реальную тестовую папку; 0 JS errors, 0 внешних запросов.

## R0b — Minimum Lovable Product (UX preview)
- [x] Сценарий от задачи: выбор → проверка с действительным прогрессом просмотра метаданных → результат → ручной план разбора.
- [x] Картограф и Енот, палитры, зимняя шапка отдельным слоем, light/dark, reduced motion.
- [x] Раскрываемые группы, объём выбора, причины и рекомендации по эвристикам; real folder fixture, без удаления и чтения содержимого.
- [x] Windows Edge: 11/11 новых UI checks; 0 JS errors, 0 внешних запросов. Старые лаборатории остаются отдельно.
- [ ] После P1.3–P1.6 подключить вычислительное ядро, native scan, сохранение истории и проверенные рекомендации. Не выдавать preview за production analyzer.

## R0c — локальная проверка UX (Windows preview)
- [x] Обратная связь от пользователя: сбор при выборе папки, новый источник не заменяется запоздавшим старым, счётчик на этапе сбора, помощник, отмена, реальный локальный выбор места и открытие в Проводнике.
- [x] Worker / локальный loopback API с сессионным токеном; индикатор неопределённого прогресса, ограниченные ресурсы; постранично, переиспользуемый снимок в памяти. 2/2 API/worker и 6/6 native UI, 11/11 file UI.
- [x] P1.4 standalone Windows NTFS adapter: handle-relative reparse/offline/recall guards, native IDs, real NTFS sparse/hardlinks and bounded metadata collection. Real provider hydration verification, large 10k/100k/500k benchmarks and production packaging remain separate later gates. Не считать локальный preview готовым production-сканером.
- [ ] P2: Windows Search SystemIndex seed + provenance/coverage, SQLite metadata catalog, local optional semantic embeddings; USN/watcher incremental service with opt-in, quotas, resume, stop; see [LOCAL_PREVIEW](LOCAL_PREVIEW.md).

## R0d — явный выбор области (Windows preview)
- [x] Нет источника и сканирования по умолчанию. Встроенный навигатор вместо фонового системного диалога: просмотр → галочки → подтверждение; отмена диалога не запускает сбор и не блокирует повторный выбор.
- [x] Диски, все локальные диски, профиль пользователя, AppData Local/Roaming, временные папки; независимые папки выбираются одновременно, родитель поглощает вложенные. Worker последовательно обходит нормализованные корни; Explorer проверяет принадлежность соответствующему корню.
- [x] 2/2 API/worker и 8/8 native UI, включая пустой старт, повторное открытие, выбор/отмену, два корня, отсутствие двойного подсчёта и повторный сбор. Не сканировать диск автоматически.
- [ ] Карта пространства: отдельные переключаемые виды (treemap, компактный граф кластеров и сезонное дерево/ёлка), только поверх настоящего агрегированного снимка. Нагрузка ограничена, раскрытие по уровням, подписанные узлы, размер/число папок, видимая неполнота. Не подменять основной сценарий очистки визуализацией.

## R0e–R0f — удобство и действия по группе (Windows preview)
- [x] Исправлено модальное окно выбора, живые реакции помощников, глобальная сортировка; план на основе выбранных метаданных по категориям и папкам.
- [x] Встроенный анимированный гид, пауза, главы, повтор, reduced motion; существующая область не изменяется.
- [x] Наблюдаемую группу можно открыть в Проводнике или проанализировать по метаданным: возраст изменения, типы файлов, возможный владелец по маркеру пути. Не ИИ, не оценка безопасного удаления.
- [ ] Следующий существенный gate: P1.6 (P1.5 уже отдельно протестирован). Не расширять R0 в параллельное production-ядро. [Интеллектуальный слой и очистка — критерии](INTELLIGENCE_AND_CLEANUP.md).

## P1 — контракт и вычисления (в работе)
1. [x] P1.1 SnapshotV1 (25/25 PASS, tsc exit 0): strict typed schema, limits, validated DFS index, coverage, scope identity, fixture. Unit tests: malformed schema, root/order/duplicate, negative/fractional size, traversal, missing capability, max entries.
2. [x] P1.2 deterministic diff: 28 новых core tests + 1 native owned fixture PASS, 54/54 всего, tsc exit 0; 7/7 delta demo UI, 11/11 main UI. Complete compatible only, ID-first, hardlinks and shared allocation, move+grow, path reuse, type replacement, exact reconciliation. Native +98304 на общей fixture совпадает с прежними независимо зафиксированными измерениями; Opus/P0 не перезапускались как часть этой проверки.
3. [x] P1.3 rules + report: 23 new core tests, 77/77 core overall, strict tsc PASS. Fixed owner/purpose markers, protected override, evidence + confidence, exact observed bytes/count and mtime buckets, explicit ambiguity/unknown and redacted JSON. No model or deletion assessment. Actual app identity, documented maintenance and active versions remain unverified; P1.6 integration pending.
4. [x] P1.4 local CLI adapter: 20/20 applicable new tests (13 protocol + 7 actual Windows NTFS; 1 non-Windows test skipped on Windows), 142/142 applicable checks overall, tsc PASS. Guarded relative handle enumeration, native identity and allocation, hardlink/sparse, root/ancestor/child junction, denied/abort/cap, concurrent independent scans, observed root replacement. No elevation or file-data reads by collector; real provider hydration test remains pending. [Contract and limitations](WINDOWS_COLLECTOR.md).
5. [x] P1.5 history: atomic versioned gzip snapshot store, SHA-256, quota/retention with previous complete baselines protected, partial never baseline, 14/14 new Windows tests, 156/156 applicable checks overall, tsc PASS, including actual subprocess interruption, competing writer and independent NTFS captures. Separate app-owned store, no auto-capture. [Contract and limitations](SNAPSHOT_HISTORY.md).
6. P1.6 connect AnalysisView to UI; first run, history selection, explain, actual map. Native run from own test folder first. Gate: all core + Windows regressions, UI smoke, 0 file-content reads, 0 user-file writes, 0 external requests. Release v0.2.0.

## P2 — scale and packaging
Equal-semantics benchmarks 10k/100k/500k files (time, peak RSS, store size, cancellation latency); deep/wide trees, Unicode. Decide native Rust helper and SQLite based on measurements. Separate process/worker for scan; throttle by budget. SQLite schema + migration + transactional tests. Desktop packaging Tauri only after security review. No admin service by default.

## P3 — optional intelligent layer and demand validation
One-off audit of test user with permissions, structured feedback and validated price. Local rules first; optional selected local/API model consumes minimal redacted report. Skills/MCP read-only adapter, voice optional. USN background incremental snapshots only after P2 (bounded log and full rescan on journal rollover). Marketing: compare before/after short clips, mini landing/waitlist; no promises of deletion/reclaim, no paid commitments before tested product.

**Definition of done each stage:** reproducible fixture, passing automated acceptance, documented limitations, good error states, no regressions, commit with scope. If gate fails do not proceed blindly.
