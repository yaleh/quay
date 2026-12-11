---
id: gap-goal-driver-accarriergate-done-literal-canonicalization
title: AC-343 护栏回归：goal-driver.ts acCarrierGate 的裸 "done" 字面量迁移到 TASK_STATUS.DONE
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-343
---
**type:** execution

## Proposal

**现象（本轮直接复跑 AC-343 的 criterion，不是台账尾读数）**：在仓库根执行 AC-343 的判据，exit 1，`CAUSE=done-literal-count-changed — want 0, got 1`。判据在 done 计数这一条上短路；其余护栏逐条单独核过均成立——needs-human 裸字面量计数为 1、被排除的 goal-AC status 行逐字节不变、`task-status.ts` import 存在、todo/ready 计数为 2/2、无 `goal/GOAL-030` 专属引用（`kernel/task-transition|branch-selfhost-probe`）、无第二套 kernel 正本（`packages/quay/src/kernel/task-status.ts` 不存在）。

**根因（按位置判定，非关键词）**：`plugin/scripts/goal-driver.ts:929` 的 `acCarrierGate` 有一处裸 done 比较：

```ts
if (linked.some((t) => t.status === "done")) return { ac: acId, state: "backed", tasks };
```

它是后续无关特性 AC-967（GOAL-918「achieved 必须由 done 载体任务背书」）的产物，由提交 `b07480254`（2026-12-11 10:24:43 +0800）引入（`git log -S 't.status === "done"' -- plugin/scripts/goal-driver.ts` 唯一命中）。AC-343 的 census 子句把该文件的裸字面量计数钉在 `todo=2 / ready=2 / done=0`（GOAL-031 当时的快照），所以这一行把 done 计数从 0 变成 1。

<!-- dedup-ref --> 早先任务 `gap-goal031-needs-human-literal-migration`（status: done）是 GOAL-031 ① 的原修复：它在 2026-10-08 只迁移 5 处 needs-human，没有碰 done，本身没有写错。这次红不是那次修复失效，而是 census 子句是一份**快照**——此后任何在该文件新增裸 `"done"` 比较的无关特性都会把它打红。本任务是 AC-343 的再保证任务，不重复原修复的工作。

**修法（最小、零行为变化）**：该文件已经 import 了正本（`:72` `import { TASK_STATUS } from "./task-status.ts";`，`:2249` 已在消费 `TASK_STATUS.NEEDS_HUMAN`），而 `task-status.ts` 头注释的契约逐字是「Named status constants so consumers never write a raw lifecycle literal」。把 `:929` 的 `t.status === "done"` 换成 `t.status === TASK_STATUS.DONE`：常量取值同为 `'done'`，`acCarrierGate` 的四态行为完全不变，done 计数恢复到 0。

**可执行护栏（进入仓库 suite，不只靠 goal 台账每轮外部 grep）**：在 `plugin/test/goal-ac-carrier-gate.test.mjs` 增加一条静态护栏测试，读 `goal-driver.ts` 源码并断言：裸 `=== "done"` 比较为 0、且存在 `TASK_STATUS.DONE` 消费。示意（执行者可保持等价写法）：

```js
test("AC-343 护栏：goal-driver.ts 的 done 比较消费 TASK_STATUS.DONE，无裸 done 字面量", () => {
  const src = fs.readFileSync(new URL("../scripts/goal-driver.ts", import.meta.url), "utf8");
  assert.equal((src.match(/===\s*"done"/g) ?? []).length, 0);
  assert.match(src, /TASK_STATUS\.DONE/);
});
```

## Acceptance Criteria

- [x] `grep -c '=== "done"' plugin/scripts/goal-driver.ts` 精确为 0：`[ "$(grep -c '=== "done"' plugin/scripts/goal-driver.ts)" = "0" ]`（exit 0）
- [x] acCarrierGate 的 done 比较消费正本常量：`grep -q 't.status === TASK_STATUS.DONE' plugin/scripts/goal-driver.ts`（exit 0）
- [x] AC-343 criterion 的全部子句在仓库根通过（exit 0）：`f=plugin/scripts/goal-driver.ts; [ "$(grep -c 'status === "needs-human"' "$f")" = 1 ] && grep -qF '(r.status === "active" || r.status === "achieved" || r.status === "needs-human"),' "$f" && grep -qE "from [\"'].*task-status(\.ts)?[\"']" "$f" && [ "$(grep -c '=== "todo"' "$f")" = 2 ] && [ "$(grep -c '=== "ready"' "$f")" = 2 ] && [ "$(grep -c '=== "done"' "$f")" = 0 ] && ! grep -qE "kernel/task-transition|branch-selfhost-probe" "$f" && [ ! -e packages/quay/src/kernel/task-status.ts ]`
- [x] 行为不变且新护栏真跑过：`node --test plugin/test/goal-ac-carrier-gate.test.mjs > /tmp/ac343-test.log 2>&1; rc=$?; grep -q 'AC-343' /tmp/ac343-test.log && [ "$rc" = 0 ]`（原八臂 + 新增护栏同文件全绿）
- [x] 新护栏真能取假（负控）：`cp plugin/scripts/goal-driver.ts /tmp/gd.bak && sed -i 's/TASK_STATUS\.DONE/"done"/' plugin/scripts/goal-driver.ts && node --test plugin/test/goal-ac-carrier-gate.test.mjs; neg=$?; cp /tmp/gd.bak plugin/scripts/goal-driver.ts; [ "$neg" -ne 0 ]` —— 负控退出非 0 证明护栏可失败；恢复后 AC4 重新 exit 0
- [x] 被排除的 goal-AC status 行逐字节未动（与整条 criterion 分开单列以便审计）：`grep -qF '(r.status === "active" || r.status === "achieved" || r.status === "needs-human"),' plugin/scripts/goal-driver.ts`（exit 0）

## Definition of Done

在本任务 worktree 的仓库根直接复跑 AC-343 的 criterion，exit 0 并打印 `PASS: goal-driver.ts's 5 real needs-human comparisons migrated to task-status.ts; ...`；`goal-driver.ts` 的 done 比较消费 `TASK_STATUS.DONE`，文件内裸 `=== "done"` 计数为 0；`plugin/test/goal-ac-carrier-gate.test.mjs` 的原八臂与新增静态护栏在真实 `node --test` 下全绿；新护栏做过一次「改回裸 `"done"` ⇒ 红、恢复 ⇒ 绿」的负控并把两次退出码贴进提交说明。**只写出常量替换、或只在本任务体里声明完成，都不算落地**——criterion 真读数、测试真跑、负控真红真绿，三者缺一不可。合入后由 goal 台账的下一轮复跑独立核验。

## ADR-007 dark axis

该轴仍暗,理由:本任务只把 goal-driver.ts:929 的 "done" 字面量换成同一既有 import(:72) 的 TASK_STATUS.DONE 并新增一条静态护栏测试，零新增/删除依赖边，依赖结构面无输入变化；archguard 在本 worktree 无分析产物，故不给读数。

## Touches

- plugin/scripts/goal-driver.ts
- plugin/test/goal-ac-carrier-gate.test.mjs
- tasks/gap-goal-driver-accarriergate-done-literal-canonicalization.md
