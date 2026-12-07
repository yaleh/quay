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

- [x] **AC1 重锚前读数**：`--check <artifact> --size-ceiling --json` 对 develop 构建的 artifact 返回 `size.over=["files","shLines"]`、exit 1；逐字贴出 `totals` 与 `baseline.shipped` 两个对象。
- [x] **AC2 重锚已提交且取真**：`git show HEAD:plugin/shipped-set-baseline.json` 的 `shipped` 等于 AC1 那个 artifact 的 `totals`；`_reanchorLog` 末条含 before/after 与归因；同一 artifact 上 `--check --size-ceiling` ⇒ exit 0、`size.over=[]`。
- [x] **AC3 判据能取假**：对同一 artifact，换用重锚**前**的 baseline（`git show <parent>:plugin/shipped-set-baseline.json`）重跑 `--check --size-ceiling` ⇒ 仍 exit 1 且 `size.over` 非空。两条对照读数同轮贴出。
- [x] **AC4 生产判定面不再拒绝**：`bash plugin/scripts/release-cut.sh <version> --dry-run --base <本分支 sha>` 的输出里**没有** `CAUSE=release-cut-shipped-set-ceiling-exceeded`；若出现别的 preflight CAUSE，逐字说明为何与本条无关。

## Evidence

**artifact 来源（AC1/AC2/AC3 共用同一 artifact）**：`publish-dist-branch.sh --branch release/cut-preflight-artifact-3634668`（⛔ 无 `--push`）跑在一个 **release 形状分支**（`release/preflight-v0.32.0-3634668`）的 linked worktree 上，该 worktree 的 HEAD 就是 develop `1571bfcbf406871ca9f446c6401d730497eeab52`（与当时 `git rev-parse develop` 一致）；随后 `git archive release/cut-preflight-artifact-3634668 | tar -x` 到 artifact 目录。用 release 形状是因为 detached head 会让 `resolve-version.ts --mode build` 返回 NOT-EVALUATED，从而 `&&` 链静默跳过 `.sh` prune（见 `release-cut.mjs` 的 NOT-EVALUATED 注）。scratch orphan 分支与 probe 分支均已删除（`git for-each-ref refs/heads/release/*` 为空）。

**AC1（重锚前，exit 1）** — `node --no-warnings --experimental-strip-types plugin/scripts/shipped-set-rules.ts --check <artifact> --size-ceiling --json`：

```json
"totals": {"files": 323, "bytes": 80902520, "shLines": 8177}
"baseline": {"shipped": {"files": 311, "bytes": 71435341, "shLines": 7489}}
"size": {"ok": false, "over": ["files", "shLines"], "bytesDelta": 9467179}
```

stderr 逐字：`shipped-set-rules: FAIL — the artifact's size exceeds the recorded clean reading — files 323 > ceiling 311 (exceeds by 12); shLines 8177 > ceiling 7489 (exceeds by 688) (bytes 80902520, +9467179 vs the recorded 71435341: reported, not gated — see SIZE_GATED_AXES)`；exit=1。

**AC2（重锚已提交 + 同一 artifact 变绿）** — commit `062c866d1`：

```text
$ git show HEAD:plugin/shipped-set-baseline.json | … .shipped
{"files":323,"bytes":80902520,"shLines":8177}      # == AC1 的 totals
```

`_reanchorLog` 末条（`when` 2026-12-07T08:06:43.962Z）：`from.shipped={"files":311,"bytes":71435341,"shLines":7489}` → `shipped={"files":323,"bytes":80902520,"shLines":8177}`，`why` 逐字含 "BEFORE -> AFTER: files 311 -> 323 (+12), shLines 7489 -> 8177 (+688)" 与归因（artifact 由 canonical publisher 在 release 形状 worktree 上构建，three dev-only ratchet axes 保持 0/0/0）。同一 artifact 重跑 `--check --size-ceiling --json` ⇒ `size.over=[]`、`size.ok=true`、`verdict.over=[]`、`baselineRaised=[]`、`violations=0`，exit=0。

**AC3（判据能取假，同轮对照）** — 把 `git show HEAD~1:plugin/shipped-set-baseline.json`（`shipped={"files":311,"bytes":71435341,"shLines":7489}`）落到临时文件后用 `--baseline` 重跑同一 artifact：

```text
EXIT=1
shipped-set-rules: FAIL — … files 323 > ceiling 311 (exceeds by 12); shLines 8177 > ceiling 7489 (exceeds by 688) …
"size_over": ["files","shLines"], "ceiling_from_old_baseline": {"files":311,"bytes":71435341,"shLines":7489}
```

即：**同一 artifact** 在旧 baseline 下红（exit 1、`size.over` 非空），在新 baseline 下绿（exit 0、`size.over=[]`）——判据能取到假值，不是恒绿。

**AC4（生产判定面，exit 0，无 ceiling CAUSE）** — `bash plugin/scripts/release-cut.sh 0.32.0 --dry-run --base 062c866d1e650bc73a14577e56c3a2cde1678c35`：

```text
preflight: shipped-set size ceiling: files 323 / ceiling 323 · .sh lines 8177 / ceiling 8177 — within (built from '062c866d1e650bc73a14577e56c3a2cde1678c35' by plugin/scripts/publish-dist-branch.sh; source: plugin/shipped-set-baseline.json)
dry-run: preflight PASSED — nothing was created and no ref was touched
EXIT=0
```

输出中无 `CAUSE=release-cut-shipped-set-ceiling-exceeded`，也没有任何其他 `CAUSE=`。build 走的是 `release-cut.mjs` 自己的 probe（`release/preflight-v0.32.0-<pid>` + `release/cut-preflight-artifact-<pid>`，finally 删除），因此读到的就是生产判定面对同一棵树给出的判定。

## Definition of Done

develop 的 `plugin/shipped-set-baseline.json` 的 `shipped` ≥ 从 develop 自身构建的 artifact 的真实 totals，
且 `release-cut.sh --dry-run` 对 develop 不再报 `CAUSE=release-cut-shipped-set-ceiling-exceeded` —— 下一个切版动作
（`gap-ac270` 的 v0.32.0 恢复）因此可执行。

## ADR-007 dark-axis record

该轴仍暗,理由:本条只重锚一个基线数值,无包边界或依赖方向变化,L_D/L_G 无可测结构量。

## Touches

- `plugin/shipped-set-baseline.json`
- `tasks/gap-develop-shipped-set-ceiling-stale-2026-12-07.md`
