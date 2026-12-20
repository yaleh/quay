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

- [ ] AC1｜四条目标任务的顶层 `goal_ac` 经 Provider ABI 写到主检出 HEAD：`MAIN="$(cd "$(git rev-parse --git-common-dir)/.." && pwd)"; for t in gap-quay-semantic-section-contract-cache gap-quay-task-semantic-maintenance-routine gap-quay-full-history-report-generation gap-quay-report-claude-map-reduce-execution; do git -C "$MAIN" show "HEAD:tasks/$t.md" | grep -qx 'goal_ac: AC-1010' || exit 1; done` ⇒ 退出 0（改动前实测在第一条即 exit 1）。
- [ ] AC2｜同一关联已到 merge-target ref `develop`（`readTaskFacts` 的读面）：把 AC1 的 `HEAD:` 换成 `develop:` 后整条命令退出 0；传播走 Proposal 里的 `propagateDocBranchToDevelop`（或下一轮 `ready-pool-check` 的双向同步），⛔ 不手工 `git push`。
- [ ] AC3｜AC-1010 判据本体现为 pass：`MAIN="$(cd "$(git rev-parse --git-common-dir)/.." && pwd)"; node "$MAIN/packages/quay/bin/quay.js" goal gate AC-1010 --root "$MAIN" --json | grep -q 'verdict.*pass'` ⇒ 退出 0（改动前实测 verdict 为 fail，6 条 UNMET）。
- [ ] AC4｜只加关联、未动任务体：对四条各取 `git -C "$MAIN" log -1 --format=%H develop -- "tasks/$t.md"` 的 sha，该提交主题含 `task_write by`，且 `"$sha^:tasks/$t.md"` 与 `"develop:tasks/$t.md"` 在第二个 `---` 之后的 body 全文逐字节相等（`awk '/^---$/{n++;next} n>=2'` 取 body）；整条循环退出 0（改动前实测四条的最后提交主题都不是 `task_write` ⇒ 该臂为红）。

## DoD

- [ ] 四条写入全部经 Provider ABI `task_write`（提交主题含 `task_write by`），没有任何对 `tasks/*.md` 的 `Edit`/`Write`/`sed`：贴四条 `git -C "$MAIN" log -1 --format=%s develop -- tasks/<id>.md`。
- [ ] 四条 `status` 仍为 `done`、嵌套 `goal: GOAL-920` 仍在：`git -C "$MAIN" show "develop:tasks/$t.md" | grep -qx 'status: done'` 与 `grep -q 'goal: GOAL-920'` 四条全命中。
- [ ] 未改判据与 goal 记录：四条 `task_write` 的 `git show --stat` 每条只列一个 `tasks/<id>.md`，不列 `goals/` 下任何文件（贴 stat）。
- [ ] webUi 那条保持原样（最小面负控制）：`git -C "$MAIN" show develop:tasks/gap-quay-report-webui-delivery.md | grep -qx 'goal_ac: AC-989'` 命中，且其最后一次提交主题不含本轮 `task_write`。
- [ ] 读数进载体：AC1–AC4 的命令与退出码、`quay goal gate AC-1010` 的完整 JSON 逐字贴进本任务 `## Evidence`；收尾时重跑一次判据仍为 pass。
- [ ] 不是 fixture 读数：`goal gate` 输出的 `evaluationRoot` = `/data/home/yale/work/quay`、`treeSha` 为当轮 sha，判据读的是生产 `tasks/*.md` 与 `goals/`，没有注入测试数据。

## Touches

- tasks/gap-quay-semantic-section-contract-cache.md
- tasks/gap-quay-task-semantic-maintenance-routine.md
- tasks/gap-quay-full-history-report-generation.md
- tasks/gap-quay-report-claude-map-reduce-execution.md
- tasks/gap-ac1010-goal920-component-task-linkage.md