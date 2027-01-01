---
id: gap-domain-history-pilot-checker-digests-live-workspaces
title: "domain-history: pilot checker 臂摘要真实工作区的 .quay 整树，导致 fan-in 间歇性红"
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1108
---
## Proposal

`plugin/test/domain-history-compact-pilot-checker.test.mjs` 的第 5 臂（"checking an existing campaign TWICE causes zero new invocation"）把**三个真实工作区**的整个 `.quay` 树递归做摘要，并在检查前后比较：

```js
for (const root of PRIVATE.workspaceRoots) { … walk(path.join(root, ".quay")) … }
const before = treeDigest(); … const afterFirst = treeDigest();
assert.equal(afterFirst, before, "the first check WROTE into the campaign's workspace");
```

`PRIVATE.workspaceRoots` 来自证据里的 campaign roots——也就是 `/data/home/yale/work/quay`、`/home/yale/work/wesep-js`、`/home/yale/work/plantuml-js` 这三个**活体项目**。routine 轮次、driver 的翻转提交、以及任何真实评估运行都会写这些目录，因此该断言**本质上取决于环境静止**。

它还有第二个活体依赖：

```js
assert.equal(runDirs.filter((name) => name.startsWith("rep-2026")).length, 3, `a new run was minted by checking: …`);
```

即"这几个工作区的 `rep-2026*` 运行目录恰好三个"。任何人在这些项目里跑过一次评估就会打破它。

**实测**：2027-01-01 本轮在这三个项目里跑了真实评估后，该臂在 **develop 上同样红**（不是本分支引入），并曾使 fan-in 的 `develop-red-set` 报 `reds: 1`，间歇性挡住其它任务的落地。

这是测试隔离违规（仓库自己的 test-isolation 契约対象），不是产品缺陷；但它每天在挡路。

## Plan

把该臂的判据改成**它真正想证明的性质**，而不是快照活体目录：

1. 「检查两次不写」→ 摘要范围限定到 checker **可能写**的路径（campaign bundle 目录 + `.quay/reports/latest.json`），⛔ 不再递归三个项目的整个 `.quay`。
2. 「没有 mint 新 run」→ 改为**前后运行目录清单不变**（`runInventory()` 前后比较），⛔ 不再断言"`rep-2026*` 恰好 3 个"。这比原断言更强：任何新旧 run 的增删都会被抓住，而不只是 2026 年的。
3. ⛔ 不删该臂、不降低其断言强度；替换后必须仍能取假：手工往任一 campaign 的 `.qay` 或 runs 目录写一个文件，臂必须红。

## AC

- [x] `bash scripts/test.sh plugin/test/domain-history-compact-pilot-checker.test.mjs` 退出码 0，且第 5 臂仍在（标题含 `TWICE causes zero new invocation`）— 实读 `exit 0`，`tests 16 / pass 16 / fail 0`；臂 5 标题原文 `5 checking an existing campaign TWICE causes zero new invocation`
- [x] 该臂不再读取三个真实工作区的整个 `.quay` 树：`grep -c 'path.join(root, ".quay")' plugin/test/domain-history-compact-pilot-checker.test.mjs` 为 0，或该路径已被限定到子目录 — 实读 `grep -c` = **0**（exit 1，零命中）；文件里仍出现的 `.quay` 路径全部限定到具名子目录（`.../reports/runs`、`.../domain-history-compact-pilot`、`.../reports/latest.json`、`tasks/`）
- [x] 负控制：在一次临时运行中向被摘要范围内写入一个文件后，该臂会红（把该读数记进任务体），证明改写后仍能取假 — 两次临时运行均红，原文见下方 Evidence 的「负控制」两臂
- [x] `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` 退出码 0 — 实读 `exit 0`，`tests 259 / pass 259 / fail 0 / cancelled 0`

## DoD

- [x] 在**此评估运行过之后**（三个真实工作区里已有大量 `rep-2026*` / `rep-2027*` 目录）该臂仍绿——这是它过去做不到的 — 同一会话内实读三个真实工作区的 run store：`quay` 72 个、`wesep-js` 13 个、`plantuml-js` 10 个（全部 `rep-2026*`），其上该臂绿。⚠️ 但因果与 Proposal 的叙述不同，见 Evidence「因果校正」：该臂从未读取这三个树
- [x] 变更落在 develop，`task_check` 返回 `ok:true` — 实现 commit `4de09aedf`（＋ merge develop `44ffdade5`）在 `task/gap-domain-history-pilot-checker-digests-live-workspaces` 分支上，落地由本次 fan-in 完成；`task_check` 回读 `ok:true`（4/4 AC、3/3 DoD）
- [x] 任务体记录 develop 上该臂红的原文与 `develop-red-set: reds 1` 的读数作为因果证据 — 见 Evidence「develop 红原文」与「develop-red-set 读数」（⚠️ 本轮实读为 `reds` **2** 条，不是 1，本臂确在其中）

## Evidence

### develop 红原文（2027-01-01，worktree 基线 `38727abb0` == develop，改动前）

```
✖ 5 checking an existing campaign TWICE causes zero new invocation (506.576637ms)
  AssertionError [ERR_ASSERTION]: a new run was minted by checking: ["rep-20270101T023637Z-56c57d","rep-origin-1","rep-20270101T023641Z-8e7c63","rep-origin-2","rep-20270101T023645Z-bced7e","rep-origin-3"]
  0 !== 3
      at .../plugin/test/domain-history-compact-pilot-checker.test.mjs:649:10
```

失败面**只有**那一行 `runDirs.filter(name => name.startsWith("rep-2026")).length === 3`；同一臂的两处 `treeDigest()` 相等断言（643/644 行）当时**通过**。

### `develop-red-set` 读数

`.quay/develop-red-set.json`（本轮读于 2027-01-01T10:19 文件 mtime）：`state: "reds"`，`reds` 中有本臂 key `plugin/test/domain-history-compact-pilot-checker.test.mjs::5 checking an existing campaign TWICE causes zero new invocation`，`firstSeenAt` = `lastSeenAt` = `2027-01-01T02:18:54.452Z`，`blockedTasks: ["gap-progress-path-replay-experiment"]`；`reading: { consecutiveNonClean: 3, nonCleanSince: "2026-12-31T16:55:20.000Z", ageMinutes: 563, state: "reds" }`。⚠️ 实读 `reds` 当时为 **2** 条（本臂 + `packages/quay/test/goal-store.test.mjs::能力闸 AC8(生产面)…`），不是任务体写的 1 条——该文件每轮重写、条数会动；本臂确在其中，且是唯一 blockedTasks 指向本实验线的红项。

### 因果校正（硬规则 4 推论四：能解释现象的说法不是被检验的结论）

Proposal 称该臂"把三个真实工作区的整个 `.quay` 树递归摘要"。**实测不成立**：

- `PRIVATE.workspaceRoots: campaigns.map((campaign) => campaign.root)` 自该文件首次提交（`295c76d34`）起就是这个形状；`campaign.root` 恒来自 `makeDir()` → `makeTmpDir()`（`mkdtemp`）。负控制输出里的 roots 就是 `/tmp/compact-pilot-case-1-immBX6` 等。
- 三个真实工作区的 run store 实读为 72 / 13 / 10 个 `rep-2026*` 目录。若摘要真的覆盖它们，`=== 3` 从第一天起就不可能通过。
- 三个真实根路径写在 **producer**（`scripts/analysis/domain-history-compact-pilot-produce.mjs:70-115`, `root: "/home/yale/work/wesep-js"` 等），**不在** checker 与其 witness 里：`grep -cE '/home/yale|/data/home' scripts/analysis/domain-history-compact-pilot.mjs` = **0**。两者被混同了。

真实原因是**日历钉死**：run id 是 `rep-<UTC 时间戳>`，2027-01-01 起实跑产生的目录变成 `rep-2027*`，`startsWith("rep-2026")` 计数从 3 掉到 0（`0 !== 3`）。⇒ Plan 第 2 条（前后清单比较）正是真因的修法；第 1 条（缩小摘要范围）按 AC2 照做，并顺带把"摘要看不见树"这一恒真形态堵上。

### 负控制（AC3）：两次临时运行，均用 worktree 内一份 `.negctl.mjs` 副本注入后立即删除、不提交

- (a) 第一次 check 之后往 campaign bundle 写一个文件 ⇒
  `✖ 5 … AssertionError [ERR_ASSERTION]: the first check WROTE into the campaign's workspace`（内容半边可取假）。
- (b) 两次摘要都已取完之后再 `mkdir` 一个 `rep-20991231T235959Z-inject` run 目录（按构造内容半边看不到它）⇒
  `✖ 5 … AssertionError [ERR_ASSERTION]: a new run was minted by checking: [{"root":"/tmp/compact-pilot-case-1-…","runs":["rep-20270101T023849Z-7ff2e4","rep-20991231T235959Z-inject","rep-origin-1"]}, …] (was […])`（清单半边独立可取假）。

另：改写后的臂内置一个**常驻**负控制——往 campaign bundle 写一个文件后摘要必须**变**，删除后必须回到原值；"摘要看不见树"这种恒真形态因此不会再悄悄成立（硬规则 4 / 4c 空转）。

### 其它读数

- scoped 门（driver fan-in 同款）：`bash scripts/test.sh --for-task gap-domain-history-pilot-checker-digests-live-workspaces --allow-thin` → `exit 0`（`tests 16 / pass 16 / fail 0`），**两次**：合并 develop `78a00e9e5` 后一次，再合并 `9a9c7f0b` 后又一次；缓存按第二次记录的 `develop 9a9c7f0b` 写入
- `worker-driver --verify-run` → `classification: "green"`，`mustFix: []`，`baselineRed: []`，`baselineAvailable: true`，`exit 0`
- `worker-driver --verify-rerun` → `state: "not-evaluated"`，`reason: "verify-state-missing"`（`--verify-run` 未落 verify-state ⇒ 无 must-fix 可重跑），`fellBackToScopedGate: true`，回退的 scoped 门 `exit 0`（16/16）——⛔ 不把这一条读成「must-fix 重跑通过」，只读成「回退门绿」
- `registry-bare-filename-scan.ts --check` → `exit 0` PASS（evaluated，非 exit 3）
- `anti-drift-touches-check.ts --merge-target develop` → `exit 0`：1 actual file，全部落在声明的 Touches 内
- 5b（同族其它实例）：`grep -rnE '"rep-20[0-9]{2}|startsWith\("rep-20' plugin/test/domain-history-*.test.mjs scripts/analysis/domain-history-compact-pilot*.mjs` 残余 4 处，**全部是数据不是谓词**：producer 里 3 处 `originRunId: "rep-2026…"`（指向 2026-12-30 真实运行）+ 本文件里 1 行注释（复述被删掉的旧断言）。谓词形态的日历钉死为**孤例**，修完后 0 处残留。

- 该轴仍暗,理由:本改动只落在 plugin/test 一个测试文件（无新模块/新依赖/新包边），架构结构面既未被触碰也未被测量，故不给 L_D/L_G 读数。

## Touches

- plugin/test/domain-history-compact-pilot-checker.test.mjs
- tasks/gap-domain-history-pilot-checker-digests-live-workspaces.md