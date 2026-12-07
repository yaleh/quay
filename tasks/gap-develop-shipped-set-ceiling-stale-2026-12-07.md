---
id: gap-develop-shipped-set-ceiling-stale-2026-12-07
title: develop 的 shipped-set 尺寸天花板（311/7489）低于自身 artifact（323/8177）⇒ 任何
  release-cut 被 preflight 拒绝
status: ready
labels:
  - gap
  - release
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**缺口｜2026-12-07T07:50Z 实测：从 develop 切任何一版都会被 preflight 拒绝，与具体版本无关。**

```text
$ bash plugin/scripts/release-cut.sh 0.32.0 --root /data/home/yale/work/quay --dry-run
preflight: the run will be governed by '.github/workflows/release.yml' at v0.32.0 ...
CAUSE=release-cut-shipped-set-ceiling-exceeded — the artifact built from 'develop' exceeds the
  shipped-set size ceiling: files 323 > ceiling 311 (exceeds by 12); shLines 8177 > ceiling 7489
  (exceeds by 688). release.yml's shipped-set-clean would FAIL on the tag this cut is about to
  push, and that verdict cannot be repaired afterwards ...
exit=2
```

`plugin/shipped-set-baseline.json` 在 develop 上记的是 `shipped={"files":311,"bytes":71435341,"shLines":7489}`
（AC-188 的读数）。develop 此后增长到 **323 files / 8177 .sh lines**，天花板没有跟着重锚。

**为什么这不是「某个版本切不了」而是「任何版本都切不了」**：`release-cut.sh` 是 SPEC §4 的唯一切版入口，
它的 shipped-set preflight 读的是**将要被打 tag 的那棵树**。天花板低于该树的实际产物 ⇒ 每一版都被拒，
且 `--allow-shipped-set-ceiling` **不解阻塞**——它只是把同一判定推迟到 `release.yml` 的 `shipped-set-clean`，
而那一步跑在 tag 树上（必红）、之后 `advance-master` 永不执行，判定不可事后修复。

**谁在等它**：`tasks/gap-ac270-master-moved-to-untagged-workflow-commits.md` 的 AC1/AC2/AC3 需要一次
全绿的 Release run 才能把 master 前向恢复到某个 tag。该任务 2026-12-07T07:05Z 轮的 Evidence 已记录同一条
ceiling 拒绝，但把它记成「需要人在 develop 上做的一步」，没有独立立案。本条把这一步变成可经正常
worker → fan-in 路径落地的任务。

## Plan

1. 在 develop 的一个干净 checkout 上构建 artifact：`bash plugin/scripts/publish-dist-branch.sh --branch <非 release 形状的 scratch 名>`（⛔ 不加 `--push`），再 `git archive <scratch> | tar -x -C <dir>` 取出。
2. `node --experimental-strip-types plugin/scripts/shipped-set-rules.ts --check <dir> --size-ceiling --json` 取重锚前读数（应 `size.over=["files","shLines"]`、exit 1）。
3. `node --experimental-strip-types plugin/scripts/shipped-set-rules.ts --reanchor <dir> --why "<实测读数 + 归因>"`，然后 `git add plugin/shipped-set-baseline.json && git commit`（数字不得手写；baseline 只允许以提交形式抬升）。
4. 同一 artifact 上重跑 `--check --size-ceiling`，必须 exit 0 且 `size.over=[]`。
5. 用 `release-cut.sh <version> --dry-run --base <本分支 sha>` 取一次生产判定面的读数。
6. 删掉 scratch orphan 分支（⛔ 不留 ref：AC-271 枚举该命名空间）。

## Acceptance Criteria

- [ ] **AC1 重锚前读数**：`--check <artifact> --size-ceiling --json` 对 develop 构建的 artifact 返回 `size.over=["files","shLines"]`、exit 1；逐字贴出 `totals` 与 `baseline.shipped` 两个对象。
- [ ] **AC2 重锚已提交且取真**：`git show HEAD:plugin/shipped-set-baseline.json` 的 `shipped` 等于 AC1 那个 artifact 的 `totals`；`_reanchorLog` 末条含 before/after 与归因；同一 artifact 上 `--check --size-ceiling` ⇒ exit 0、`size.over=[]`。
- [ ] **AC3 判据能取假**：对同一 artifact，换用重锚**前**的 baseline（`git show <parent>:plugin/shipped-set-baseline.json`）重跑 `--check --size-ceiling` ⇒ 仍 exit 1 且 `size.over` 非空。两条对照读数同轮贴出。
- [ ] **AC4 生产判定面不再拒绝**：`bash plugin/scripts/release-cut.sh <version> --dry-run --base <本分支 sha>` 的输出里**没有** `CAUSE=release-cut-shipped-set-ceiling-exceeded`；若出现别的 preflight CAUSE，逐字说明为何与本条无关。

## Definition of Done

develop 的 `plugin/shipped-set-baseline.json` 的 `shipped` ≥ 从 develop 自身构建的 artifact 的真实 totals，
且 `release-cut.sh --dry-run` 对 develop 不再报 `CAUSE=release-cut-shipped-set-ceiling-exceeded` —— 下一个切版动作
（`gap-ac270` 的 v0.32.0 恢复）因此可执行。

## ADR-007 dark-axis record

该轴仍暗,理由:本条只重锚一个基线数值,无包边界或依赖方向变化,L_D/L_G 无可测结构量。

## Touches

- `plugin/shipped-set-baseline.json`
- `tasks/gap-develop-shipped-set-ceiling-stale-2026-12-07.md`