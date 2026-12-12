---
id: gap-doc-develop-discard-patch-recovery-handle
title: take-develop 丢弃含 tasks/ 或 goals/ 的 author 独有提交时无恢复产物：reset 前写 patch 到
  .quay/doc-develop-sync-archive/<ts>.patch 并在事件中引用（不含板写入的丢弃不生成）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**问题（2026-12-12 人裁定 = 选项 A + 恢复把手）**：`plugin/scripts/driver-filters.ts` 的 `takeDevelopDiscardingDoc` 在 author↔develop 终局解时，若丢弃集合只碰 `DOC_SURFACES`（当前含 `tasks/`、`goals/`）且 develop 的 `tasks/` 非空，会 `git reset --hard develop`。事件 `doc-develop-sync-semantic-resolved` 只记 50 条 oneline（`discarded`），**没有可重建的 patch**。历史读数：4 次 take-develop 中 2 次非空（2026-09-07 丢 14 条 `goals:` 写盘、2026-09-15 丢 1 条 `tasks:` promotion），恢复只能靠 reflog（90 天）或外部备份。

**裁定（人 2026-12-12）**：保留「取 develop 永远是有效解 ⇒ 语义同步必成功、永不卡死」的不变式（⛔ 不改成拒绝），但增加一个**条件性恢复产物**：当丢弃集合含 `tasks/` 或 `goals/` 提交时，reset 前把这些提交的 patch 写进 `.quay/doc-develop-sync-archive/<ts>.patch`，并在事件里引用该文件（如 `archivePatch` 字段）。不含 `tasks/`/`goals/` 的丢弃**不生成** patch（不变式：常态路径零新增成本）。裁定载体 = `gap-meta-call-author-develop-tasks-goals-author-doc`。

## Contract

measure archive-patch = `node --test plugin/test/driver-filters.test.mjs` 的 fixture 输出，取事件字段 `archivePatch` 与该 patch 文件的 diff 行数
band archive-patch = 含 tasks/ 或 goals/ 的丢弃 ⇒ `archivePatch` 非 null 且文件存在；不含 ⇒ `archivePatch === null` 且无文件
invariant board-discard-recoverable = patch 文件含被丢提交对 `tasks/`、`goals/` 的 diff，且事件仍写 discardedCount/discarded
invoke `node --test plugin/test/driver-filters.test.mjs`
control 从实现里删掉 patch 写入那一步 ⇒ 正控臂必须红（archivePatch 缺失 / 文件不存在）；恢复后转绿
resume n/a: 本任务不改变 driver 生命周期或轮次续跑状态；失败按 fan-in 常规路径重派

## AC

- [ ] AC1（正控）fixture：author 有一条只改 `tasks/<id>.md` 的独有提交、develop 有任务板 ⇒ `takeDevelopDiscardingDoc` 返回 true；`.quay/doc-develop-sync-archive/<ts>.patch` 存在且含该文件的 diff；事件带 `archivePatch` 指向该文件（贴文件名、diff 行数、事件字段）。
- [ ] AC2（负控：成本是条件性的）fixture：丢弃集合只碰非板 doc（如 `docs/x.md`）⇒ 返回 true 但 `archivePatch === null`，且 archive 目录不新增文件。
- [ ] AC3（回归：非 doc 路径仍拒绝）fixture：丢弃集合含 `plugin/scripts/x.ts` ⇒ 返回 false、事件 `...-take-develop-refused` reason=`non-doc-paths`（现有行为不变）。
- [ ] AC4（回归）`node --test plugin/test/driver-filters.test.mjs` exit 0；贴 `tests/pass/fail`。
- [ ] AC5（真实运行，非 in-process mock）在**一次性克隆**（真实 git、真实事件 writer）上构造 author 独有 `tasks/` 提交并调用同一入口：patch 文件与事件字段在真实 `.quay/` 载体上出现；贴路径与事件行。

## DoD

- AC1–AC5 全绿；`bash scripts/test.sh --for-task gap-doc-develop-discard-patch-recovery-handle --allow-thin` exit 0；全量 suite 由机械 fan-in 验证。
- 改动只落在 Touches 三个文件：`git diff --name-only` 逐字贴出。
- 真实读数来自 AC5 的一次性克隆（真实 git + 真实事件 writer），⛔ 不是 in-process mock 回显。
- 不改 `DOC_SURFACES`、不把终局解改成拒绝（裁定明确保留 A）、不改工作树守卫。

## Touches

- plugin/scripts/driver-filters.ts
- plugin/test/driver-filters.test.mjs
- tasks/gap-doc-develop-discard-patch-recovery-handle.md

## Dark Axis

该轴仍暗,理由:本次只改 driver-filters 的终局解旁路产物（写 patch + 事件字段），不新增依赖边、模块或并发行为，无 L_D / L_G 读数可采。