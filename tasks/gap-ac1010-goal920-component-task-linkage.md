---
id: gap-ac1010-goal920-component-task-linkage
title: GOAL-920 七组件对应的四条 done 任务缺顶层 goal_ac：补 AC-1010 关联使判据可复核
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
goal_ac: AC-1010
---
## Proposal

**缺口读数（2026-12-20T04:09Z 实测，逐字）**

```
$ cd /data/home/yale/work/quay && node packages/quay/bin/quay.js goal gate AC-1010 --json
verdict: fail
UNMET: canonicalSectionContract: linked task gap-quay-semantic-section-contract-cache carries no top-level goal_ac — its landing is not tied to a GOAL-920 criterion | semanticCache: <同一任务，同一句> | dirtyMaintenance: linked task gap-quay-task-semantic-maintenance-routine carries no top-level goal_ac | frozenReportRun: linked task gap-quay-full-history-report-generation carries no top-level goal_ac | mapReduce: linked task gap-quay-report-claude-map-reduce-execution carries no top-level goal_ac | persistentRunState: <full-history-report-generation，同一句>
```

stderr 918 字符、6 条 bad，全部同一成因；`webUi` 不在其中（读数是 `fail` 而不是 `not-evaluated`：`goals/` 与七个产物都可读，缺的只是关联）。

**静态事实（同一时刻逐条核对）**

- 7 个组件 → 5 条任务：`gap-quay-semantic-section-contract-cache`（canonicalSectionContract + semanticCache）、`gap-quay-task-semantic-maintenance-routine`（dirtyMaintenance）、`gap-quay-full-history-report-generation`（frozenReportRun + persistentRunState）、`gap-quay-report-claude-map-reduce-execution`（mapReduce）、`gap-quay-report-webui-delivery`（webUi）。
- 五条 `status` 全是 `done`；判据点名的七个产物文件存在且非空（bytes 5317 / 19391 / 59376 / 85455 / 42074 / 38324 / 28107）。
- 只有 webUi 那条带顶层 `goal_ac: AC-989`（`goals/AC-989-…md` 的 `goal: GOAL-920`）；其余四条只写了嵌套的 `extra.goal: GOAL-920`，**没有顶层 `goal_ac`** ⇒ 6 条 UNMET（两个组件共用一条任务 ⇒ 4 条任务、6 条 bad）。

**这是补 ABI 可读的边，不是补断言**：判据三读（顶层 `goal_ac`、`goals/` 归属、产物存在性）全是既有对象——四条任务确实是 GOAL-920 的组件落地（嵌套 goal 字段 + 它们之间的关系边链正是 S1→S2→S3→S4 的落地顺序）。所以只把已有事实写成顶层字段：⛔ 不改判据、⛔ 不改任务体/AC/DoD/status、⛔ 不改 `goals/`。前身提案 `gap-goal920-exit-condition1-task-landing-linkage-uncovered`（superseded）的正文把这件事记为「纯记账面改动，归后续实现任务」，但没有任何任务承接它——本任务就是那一条。

**读面（决定 AC 写法的实测事实）**：`plugin/scripts/goal-driver.ts` 的 `readTaskFacts` 从 **merge-target ref（本仓 develop）** 取 `goalAc`，不是工作树盘（`task_get` 的 `readFrom` 也报 `merge-target:develop`）。而 `packages/quay-native/src/store.ts` 的 `commitTaskWrite` 把只含 `goal_ac` 的写判成 `self-only`：提交落在 `author`，**不即时** ff 到 develop，随后由每轮 `ready-pool-check` 的 `syncDocDevelopBidirectional` → `propagateDocBranchToDevelop` 传播。执行者可调用同一函数立即传播（⛔ 不手搓 `git push`；本轮实测该调用 exit 0）：

```
MAIN="$(cd "$(git rev-parse --git-common-dir)/.." && pwd)"
node --experimental-strip-types --input-type=module -e "const m=await import('$MAIN/plugin/scripts/driver-filters.ts');process.exit(m.propagateDocBranchToDevelop('$MAIN')?0:1)"
```

（`MAIN` 在工作树内也给出主检出。）

**写面与顺序**：四条各一次 Provider ABI `task_write`，参数 `{id, goal_ac:"AC-1010", expectedStatus:"done"}`（CAS 用写入前读到的 `status`；⛔ 不传 `body`，避免任务体被整段替换）。四条写完 → 传播 → 跑判据。**不写 webUi 那条**：它 `goal_ac: AC-989` 已过判据，动它只扩大面。

<!-- dedup-ref --> **去重与粒度**：`grep -l '^goal_ac: AC-1010' tasks/*.md` ⇒ 0（含任何状态），`grep -rl 'AC-1010' tasks/*.md` ⇒ 0 ⇒ 无同 AC 载体；`task-granularity-advice.ts` 对下面 Touches 返回 `peers: []` / `mentions: []` ⇒ 无合并候选。同症状的旧任务 `gap-goal920-exit-condition1-task-landing-linkage-uncovered` 已是 superseded（用户 2026-12-20 驳回其自报投影形态，本 AC-1010 为轻量重提），不构成在飞重复。

## AC

- [x] AC1｜四条目标任务的顶层 `goal_ac` 经 Provider ABI 写到主检出 HEAD：`MAIN="$(cd "$(git rev-parse --git-common-dir)/.." && pwd)"; for t in gap-quay-semantic-section-contract-cache gap-quay-task-semantic-maintenance-routine gap-quay-full-history-report-generation gap-quay-report-claude-map-reduce-execution; do git -C "$MAIN" show "HEAD:tasks/$t.md" | grep -qx 'goal_ac: AC-1010' || exit 1; done` ⇒ 退出 0（改动前实测在第一条即 exit 1）。
- [x] AC2｜同一关联已到 merge-target ref `develop`（`readTaskFacts` 的读面）：把 AC1 的 `HEAD:` 换成 `develop:` 后整条命令退出 0；传播走 Proposal 里的 `propagateDocBranchToDevelop`（或下一轮 `ready-pool-check` 的双向同步），⛔ 不手工 `git push`。
- [x] AC3｜AC-1010 判据本体现为 pass：`MAIN="$(cd "$(git rev-parse --git-common-dir)/.." && pwd)"; node "$MAIN/packages/quay/bin/quay.js" goal gate AC-1010 --root "$MAIN" --json | grep -q 'verdict.*pass'` ⇒ 退出 0（改动前实测 verdict 为 fail，6 条 UNMET）。
- [x] AC4｜只加关联、未动任务体：对四条各取 `git -C "$MAIN" log -1 --format=%H develop -- "tasks/$t.md"` 的 sha，该提交主题含 `task_write by`，且 `"$sha^:tasks/$t.md"` 与 `"develop:tasks/$t.md"` 在第二个 `---` 之后的 body 全文逐字节相等（`awk '/^---$/{n++;next} n>=2'` 取 body）；整条循环退出 0（改动前实测四条的最后提交主题都不是 `task_write` ⇒ 该臂为红）。

## DoD

- [x] 四条写入全部经 Provider ABI `task_write`（提交主题含 `task_write by`），没有任何对 `tasks/*.md` 的 `Edit`/`Write`/`sed`：贴四条 `git -C "$MAIN" log -1 --format=%s develop -- tasks/<id>.md`。
- [x] 四条 `status` 仍为 `done`、嵌套 `goal: GOAL-920` 仍在：`git -C "$MAIN" show "develop:tasks/$t.md" | grep -qx 'status: done'` 与 `grep -q 'goal: GOAL-920'` 四条全命中。
- [x] 未改判据与 goal 记录：四条 `task_write` 的 `git show --stat` 每条只列一个 `tasks/<id>.md`，不列 `goals/` 下任何文件（贴 stat）。
- [x] webUi 那条保持原样（最小面负控制）：`git -C "$MAIN" show develop:tasks/gap-quay-report-webui-delivery.md | grep -qx 'goal_ac: AC-989'` 命中，且其最后一次提交主题不含本轮 `task_write`。
- [x] 读数进载体：AC1–AC4 的命令与退出码、`quay goal gate AC-1010` 的完整 JSON 逐字贴进本任务 `## Evidence`；收尾时重跑一次判据仍为 pass。
- [x] 不是 fixture 读数：`goal gate` 输出的 `evaluationRoot` = `/data/home/yale/work/quay`、`treeSha` 为当轮 sha，判据读的是生产 `tasks/*.md` 与 `goals/`，没有注入测试数据。

## Evidence

**实测时间** 2026-12-20T04:29–04:31Z；工作区 `/data/home/yale/work/quay`（主检出，branch `author`，与 `develop` 同 tip）。

**写面（四条各一次 Provider ABI `task_write`，只带 `{id, goal_ac:"AC-1010", expectedStatus:"done"}`，未传 body）**

四条提交（`git -C "$MAIN" log --oneline -4`）：

```
3c3067491 tasks: gap-quay-report-claude-map-reduce-execution task_write by cli:1670894
4945c2dfe tasks: gap-quay-full-history-report-generation task_write by cli:1670894
599309d5d tasks: gap-quay-task-semantic-maintenance-routine task_write by cli:1670894
3e3581702 tasks: gap-quay-semantic-section-contract-cache task_write by cli:1670894
```

分类/传播来自 store 自己的载体：`.quay/store-commit-propagation.jsonl` 最后一条为
`{"id":"gap-quay-semantic-section-contract-cache","verb":"task_write","changeKind":"self-only","branchClass":"other","propagated":false}`
—— 与 Proposal 的预测一致（goal_ac 属 self-only 字段，不即时 ff）。随后按 Proposal 的正本机制传播：
`propagateDocBranchToDevelop("/data/home/yale/work/quay")` ⇒ **exit 0**；传播后
`author=3c3067491 develop=3c3067491`（同 tip）。⛔ 全程未手工 `git push`，未 `Edit`/`Write`/`sed` 任何 `tasks/*.md`。

**AC1**（主检出 HEAD）

```
$ MAIN="$(cd "$(git rev-parse --git-common-dir)/.." && pwd)"; for t in gap-quay-semantic-section-contract-cache gap-quay-task-semantic-maintenance-routine gap-quay-full-history-report-generation gap-quay-report-claude-map-reduce-execution; do git -C "$MAIN" show "HEAD:tasks/$t.md" | grep -qx 'goal_ac: AC-1010' || exit 1; done
MAIN=/data/home/yale/work/quay
gap-quay-semantic-section-contract-cache: OK
gap-quay-task-semantic-maintenance-routine: OK
gap-quay-full-history-report-generation: OK
gap-quay-report-claude-map-reduce-execution: OK
exit=0
```

**AC2**（merge-target ref `develop`，即将 AC1 的 `HEAD:` 换成 `develop:`）⇒ **exit 0**（四条 `grep -qx 'goal_ac: AC-1010'` 全命中）。

**AC3**（判据本体的收尾读数；完整 JSON 逐字如下）

```
$ MAIN="$(cd "$(git rev-parse --git-common-dir)/.." && pwd)"; node "$MAIN/packages/quay/bin/quay.js" goal gate AC-1010 --root "$MAIN" --json
exit=0
{
  "id": "AC-1010",
  "verdict": "pass",
  "cause": null,
  "reason": "acceptance passed (exit 0)",
  "capabilityCode": null,
  "capabilityBypass": null,
  "timeoutMs": 60000,
  "timestamp": "2026-12-20T04:31:00.032Z",
  "dryRun": false,
  "event": {
    "id": "46e8f35d-0693-4c16-9090-f87d927f6551",
    "item_id": "AC-1010",
    "pipeline_id": "AC-1010",
    "gate": "goal",
    "actor": "goal-cli",
    "verdict": "pass",
    "timestamp": "2026-12-20T04:31:00.032Z",
    "payload": {
      "reason": "acceptance passed (exit 0)",
      "evaluationRoot": "/data/home/yale/work/quay",
      "treeSha": "a71b7a87d4e59730fa1caa6f360b5fba6c225bd6"
    }
  }
}
```

改动前同一命令为 `verdict: fail`、6 条 UNMET（见 Proposal 的缺口读数）。

**AC4**（只加关联、未动任务体）

```
gap-quay-semantic-section-contract-cache sha=3e3581702 subj=tasks: gap-quay-semantic-section-contract-cache task_write by cli:1670894
  body: byte-identical
gap-quay-task-semantic-maintenance-routine sha=599309d5d subj=tasks: gap-quay-task-semantic-maintenance-routine task_write by cli:1670894
  body: byte-identical
gap-quay-full-history-report-generation sha=4945c2dfe subj=tasks: gap-quay-full-history-report-generation task_write by cli:1670894
  body: byte-identical
gap-quay-report-claude-map-reduce-execution sha=3c3067491 subj=tasks: gap-quay-report-claude-map-reduce-execution task_write by cli:1670894
  body: byte-identical
AC4 exit=0
```

比较口径：`git show "$sha^:tasks/$t.md"` 与 `git show "develop:tasks/$t.md"` 各自用
`awk '/^---$/{n++;next} n>=2'` 取第二个 `---` 之后的 body 全文逐字节 `diff` ⇒ 四条全等。

**DoD 读数**

- 四条 `status` 仍为 `done`、嵌套 `goal: GOAL-920` 仍在：四条全部 `done=OK` / `goal920=OK`。
- 未改判据与 goal 记录：四条 `git show --stat` 都只列一个 `tasks/<id>.md`，各 `1 file changed, 1 insertion(+)`，无 `goals/` 下任何文件。
- webUi 负控制：`git show develop:tasks/gap-quay-report-webui-delivery.md | grep -qx 'goal_ac: AC-989'` 命中；其最后提交为 `9eb3bf14a tasks: 翻 gap-quay-report-webui-delivery done（driver 机械 fan-in）`，不含本轮 `task_write`。
- 不是 fixture 读数：`goal gate` 的 `evaluationRoot=/data/home/yale/work/quay`、`treeSha=a71b7a87d4e59730fa1caa6f360b5fba6c225bd6`（当轮 develop tip `3c3067491` 的树），判据读的是生产 `tasks/*.md` 与 `goals/`，无注入数据。
- 收尾重跑一次判据：仍为 `verdict: pass`（即上面 AC3 的读数本身）。

**ADR-007 暗轴**

该轴仍暗,理由: 本任务只向四条已完成任务的 frontmatter 补一行 `goal_ac` 关联，无源码、依赖、模块边界或 import 图改动，L_D/L_G 结构性读数为空（唯一仪器读数是上面与判据相关的 treeSha）。

### 收尾复跑（全部写入落盘之后）

上面 AC3 的读数取自 tick 写入之前（`treeSha=a71b7a87…`）。DoD 要求「收尾时重跑一次判据仍为 pass」，因此在**四条 goal_ac 写入与本任务 AC/DoD 勾选全部落盘之后**复跑同一命令：

```
$ MAIN="$(cd "$(git rev-parse --git-common-dir)/.." && pwd)"; node "$MAIN/packages/quay/bin/quay.js" goal gate AC-1010 --root "$MAIN" --json
exit=0
{
  "id": "AC-1010",
  "verdict": "pass",
  "cause": null,
  "reason": "acceptance passed (exit 0)",
  "capabilityCode": null,
  "capabilityBypass": null,
  "timeoutMs": 60000,
  "timestamp": "2026-12-20T04:32:54.289Z",
  "dryRun": false,
  "event": {
    "id": "45965d16-be2e-41f6-9e66-c7a17c6e6150",
    "item_id": "AC-1010",
    "pipeline_id": "AC-1010",
    "gate": "goal",
    "actor": "goal-cli",
    "verdict": "pass",
    "timestamp": "2026-12-20T04:32:54.289Z",
    "payload": {
      "reason": "acceptance passed (exit 0)",
      "evaluationRoot": "/data/home/yale/work/quay",
      "treeSha": "a6c89a140056b4fae829a31c779f742e32e80a93"
    }
  }
}
```

两条读数 verdict 均为 `pass`。`treeSha` 由 `a71b7a87…` 变为上面这个，只因本任务自己的 tick/Evidence 提交改变了树；判据点名的四条任务与七个产物未变。

## Touches

- tasks/gap-quay-semantic-section-contract-cache.md
- tasks/gap-quay-task-semantic-maintenance-routine.md
- tasks/gap-quay-full-history-report-generation.md
- tasks/gap-quay-report-claude-map-reduce-execution.md
- tasks/gap-ac1010-goal920-component-task-linkage.md