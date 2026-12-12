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

- [x] AC1（正控）fixture：author 有一条只改 `tasks/<id>.md` 的独有提交、develop 有任务板 ⇒ `takeDevelopDiscardingDoc` 返回 true；`.quay/doc-develop-sync-archive/<ts>.patch` 存在且含该文件的 diff；事件带 `archivePatch` 指向该文件（贴文件名、diff 行数、事件字段）。→ 绿：`node --test --test-name-pattern "丢弃含 tasks/ 的 author 独有提交" plugin/test/driver-filters.test.mjs` 通过；fixture 断言 patch 头 `diff --git a/tasks/gap-a.md b/tasks/gap-a.md` 且含 `+status: done`（⛔ 只有路径）。真实载体读数（AC5 克隆，同一入口/同一代码路径）：文件名 `.quay/doc-develop-sync-archive/2026-12-12T12-52-50-811Z.patch`，diff 行数 **14**，事件字段 `archivePatch`=`.quay/doc-develop-sync-archive/2026-12-12T12-52-50-811Z.patch`、`archivePatchDiffLines`=14、`archivePatchPaths`=`["tasks/ac5-probe.md"]`。
- [x] AC2（负控：成本是条件性的）fixture：丢弃集合只碰非板 doc（如 `docs/x.md`）⇒ 返回 true 但 `archivePatch === null`，且 archive 目录不新增文件。→ 绿：fixture 返回 true；事件 `archivePatch: null` 且**无** `archivePatchError`（「无需归档」与「归档失败」不同形）；`archiveFiles(root)` = `[]`（目录里 0 个 `.patch`）。
- [x] AC3（回归：非 doc 路径仍拒绝）fixture：丢弃集合含 `plugin/scripts/x.ts` ⇒ 返回 false、事件 `...-take-develop-refused` reason=`non-doc-paths`（现有行为不变）。→ 绿：返回 false；事件 `doc-develop-sync-semantic-take-develop-refused` reason=`non-doc-paths`，`offendingPaths` 含 `plugin/scripts/x.ts`；archive 目录 0 文件（reset 未执行 ⇒ 无东西被丢）；HEAD ≠ develop（工作树原样不动）。同族既有用例（AC3②、工作树守卫组）全绿。
- [x] AC4（回归）`node --test plugin/test/driver-filters.test.mjs` exit 0；贴 `tests/pass/fail`。→ 绿：`tests 103 / pass 103 / fail 0`（exit 0）。scoped 门 `bash scripts/test.sh --for-task gap-doc-develop-discard-patch-recovery-handle --allow-thin` **exit 0**（同一读数：103/103）。
- [x] AC5（真实运行，非 in-process mock）在**一次性克隆**（真实 git、真实事件 writer）上构造 author 独有 `tasks/` 提交并调用同一入口：patch 文件与事件字段在真实 `.quay/` 载体上出现；贴路径与事件行。→ 绿：一次性克隆 `/tmp/ac5-clone`（`git clone` 任务分支；`author` = develop + 2 条 `tasks/ac5-probe.md` 独有提交），调用 `takeDevelopDiscardingDoc(clone, "author")` ⇒ 返回 true；真实事件行（`.quay/doc-develop-sync.jsonl`）：`{"event":"doc-develop-sync-semantic-resolved","phase":"take-develop","branch":"author","resolution":"discarded-doc-commits","discardedCount":2,"discarded":[...],"archivePatch":".quay/doc-develop-sync-archive/2026-12-12T12-52-50-811Z.patch","archivePatchDiffLines":14,"archivePatchPaths":["tasks/ac5-probe.md"]}`；文件 `/tmp/ac5-clone/.quay/doc-develop-sync-archive/2026-12-12T12-52-50-811Z.patch` 存在（219 bytes，首行 `diff --git a/tasks/ac5-probe.md b/tasks/ac5-probe.md`）；reset 后 HEAD = develop = `6b1441dea`。

## DoD

- AC1–AC5 全绿；`bash scripts/test.sh --for-task gap-doc-develop-discard-patch-recovery-handle --allow-thin` exit 0；全量 suite 由机械 fan-in 验证。→ 已贴：scoped 门 exit 0（develop=`6b1441dea`）；全量 suite 留给机械 fan-in（本 worker 不跑）。Contract 的 control 臂：副本 `/tmp/ac5-mut` 里把归档那一步删掉（换成 `needed:false` 的桩）⇒ AC1 红，报 `事件必须引用 patch 文件，got archivePatch=null`（`'object' !== 'string'`）；换回真实实现 ⇒ 绿（5/5）。
- 改动只落在 Touches 三个文件：`git diff --name-only` 逐字贴出。→ 合并 develop 后逐字：`plugin/scripts/driver-filters.ts`、`plugin/test/driver-filters.test.mjs`（任务文件经 Provider ABI 写面，不在 branch diff 内）；`ANTI-DRIFT OK: 2 actual file(s), all within declared Touches (3 glob(s))`。
- 真实读数来自 AC5 的一次性克隆（真实 git + 真实事件 writer），⛔ 不是 in-process mock 回显。
- 不改 `DOC_SURFACES`、不把终局解改成拒绝（裁定明确保留 A）、不改工作树守卫。

## Touches

- plugin/scripts/driver-filters.ts
- plugin/test/driver-filters.test.mjs
- tasks/gap-doc-develop-discard-patch-recovery-handle.md

## Dark Axis

该轴仍暗,理由:本次只改 driver-filters 的终局解旁路产物（写 patch + 事件字段），不新增依赖边、模块或并发行为，无 L_D / L_G 读数可采。