---
id: gap-goal-merge-scoped-verification-instead-of-full
title: 先测量再决定：定向（scoped/桶）验证能否替代 goal-merge 的全量 suite（含只能被全量检出的红的负控制）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**问题（吞吐上限）**：每次落地都要一次全量 suite（今天实测 1,243,343 / 1,254,569 / 1,277,983 ms ≈ 21 分钟），且**任务路径同样跑全量**（`resolveMechanicalSuiteCommand` → full-suite-runner）。所以「一次落地 = 21 分钟」是当前设计的吞吐天花板，换谁持锁都一样。可选方向是用 `--for-task` / buckets 的**定向验证**替代全量。

**⛔ 但这是降级，必须先测量再决定**，不能先改后验：
- 今天有现成的反例形状：`RATCHET 2`（两个模块行数越线）是**结构约束**，定向选择器按改动文件选桶时未必选得到；
- 同一天还有 `AC1/AC3` 这种读**活载体数据**的测试，定向面更容易漏。

**拟做**：先产出「同一棵树上 scoped 红集 vs full 红集」的差集读数，再用一条**已知只能被全量检出**的红做负控制，最后给出 keep-full / switch 的明确结论与允许 switch 的最小覆盖口径。若结论是 switch，才落地实现，并要求**合并后用 full 异步复验**兜底。

<!-- dedup-ref -->
与其他四条不同机制：锁形状（本条不改锁）、重试成因、记录冲突、gate 口径都不覆盖「用定向验证替代全量」。判定 **separate**；因都改 `plugin/scripts/worker-fan-in.ts`，调度器会串行，可接受。

## 实测读数与结论（2027-01-03；本机 nproc=128，load 30~36，另有并发 suite 占机）

### 0. 测量设计

在同一棵物理树上成对跑两条路径。树 = `HEAD 6773a35ab6`（= 当时的 develop）+ **两条植入的真实形状回归（未提交，测完已 revert）**：

| 植入 | 文件 | 它让哪条断言变红 |
|---|---|---|
| B1 | `packages/quay/src/core/goal-store-ledger.ts` ← 真实历史提交 `63dd373fdb` 的那一版（529 行；那次提交的说明本身就是「RATCHET 2 红」；它是当前版本的**严格超集**，公开导出面不变） | `RATCHET 2 — every extracted sub-surface module is < 400 lines` |
| B2 | `packages/quay/src/goal-merge.ts` 末尾一个**代码级**字符串字面量 `"merge-base --is-ancestor"`（不 spawn、不 import） | `§7 no Core carrier declares the invocation again` |

两条都**先单独验证它们真的红**：在植入树上直接 `node --test <该文件>` ⇒ `RATCHET 2` exit 1（`modules over the 400-line target: [{"m":"goal-store-ledger.ts","n":530}]`）、`§7` exit 1（`goal-merge.ts declares the ancestry invocation again`）。否则「scoped 没抓到」可能只是「本来就不红」。

两条路径只差一个参数：
- scoped：`bash scripts/test.sh --for-task gap-goal-merge-scoped-verification-instead-of-full --allow-thin`
- full：`bash scripts/test.sh`

### 1. 同一棵树上的成对读数（AC1）

| 树 | scopedExit | fullExit | 墙钟 | scoped 选中文件 | 失败清单 |
|---|---|---|---|---|---|
| A：干净 HEAD，无植入 | **0** | 未取（见 §6） | 72.2 s | 7 | ∅ |
| B：同一 HEAD + 2 条植入 | **0** | **1** | 69.6 s / 1781.0 s（其中 **1130.9 s 是单飞槽排队**，suite 本体 ≈ 650 s） | 7 | **7 个文件** |

差集（树 B）：
- `full \ scoped` = **7 个文件**（下表逐条点名）；
- `scoped \ full` = **∅**（scoped 在树 B 上 109/109 全绿，一条红都没贡献）。

| # | 失败文件 | 失败的断言（原文读数） | 归因（该文件在**干净树**上单跑的 exit） |
|---|---|---|---|
| 1 | `packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs` | `RATCHET 2 …`：`modules over the 400-line target: [{"m":"goal-store-ledger.ts","n":530}]` | 植入 B1（干净树 exit 0） |
| 2 | `packages/quay/test/ancestry.test.mjs` | `§7 …`：`goal-merge.ts declares the ancestry invocation again ("merge-base --is-ancestor…")` | 植入 B2（干净树 exit 0） |
| 3 | `packages/quay/test/ts-typecheck-gate-pass.test.mjs` | `M63 A2`：`goal-store-ledger.ts(271,3): error TS2741` | 植入 B1 的**副作用**（529 行那版来自旧提交，其 `GoalAcCostCalibration` 字面量与今天的类型已不符；干净树 exit 0） |
| 4 | `packages/quay/test/ts-typecheck-gate-config-wiring.test.mjs` | `M63 D1`：同上 TS2741 | 同上（干净树 exit 0） |
| 5 | `packages/quay/test/ts-typecheck-gate-cli-event.test.mjs` | `M63 C1`：同上 TS2741 | 同上（干净树 exit 0） |
| 6 | `plugin/test/full-suite-runner-phases.test.mjs` | `defaultLaneCount (unit)` / `gap-suite-lane-budget AC1/AC2`：`max(1, floor(4×1/1)) = 4`，**actual 8** | **既存红，非植入**（干净树单跑 exit 1；断言把 nproc=4 写死，本机 ≠ 4） |
| 7 | `plugin/test/suite-slot-ssot-check.test.mjs` | `AC4 — lane × S ≤ nproc × oversub`：`S=3: 3×8=24 ≤ 16×1=16`，actual false | **既存红，非植入**（干净树单跑 exit 1，同上成因） |

⇒ 关键读数：**scoped 选中的 7 个文件与全量失败的 7 个文件交集 = 0**。
#1 改的是任务 Touches **之外**的模块；#2 改的是本任务 `## Touches` **声明之内**的文件（`packages/quay/src/goal-merge.ts`）——**约束 Touches 内文件的断言同样不在定向面内**，这比「改到 Touches 外」更难防。

### 2. 负控制（AC2）：两条只能被全量检出的红，均点名

1. **`RATCHET 2`** — 模块行数越线：`goal-store-ledger.ts` n=530 ≥ 400（植入 B1）；
2. **`§7`** — Core 载体重新声明 ancestry 调用（植入 B2）。

「只能被全量检出」不是推断而是成对读数：同一棵树上 `scopedExit=0`（109/109 通过）、`fullExit=1` 且两条都在其中；且两条在**无植入的干净树**上单跑分别为 exit 0 / exit 0。

### 3. 覆盖口径读数（解释上面为什么会漏）

- 测试文件：scoped 选 **7** / 全量 **1344** = **0.52%**（`__PERFILE__` 记录 1344 条：1337 pass + 7 fail）。
- 静态检查器：scoped 选 **33** / 全量 `run_static_checks` 注册 **82**；且 scoped 把整店变异换成 `--check-changed`。
- **结构读者闭包**：本任务 5 条 Touches 的基名被测试文件字面引用的共 **69** 个（`scripts/test.sh` 61 / `worker-fan-in.ts` 8 / `goal-merge.ts` 2），**69 个全部不在** scoped 集合里。
- 定向面的**输入是声明的 `## Touches`，不是实际差分**：`select-tests-for-touches.ts` 只有 `--task`（读 Touches）与「显式文件」两种输入，`--touches-from-diff` 命中数 **0**。
- 桶选择器（fan-in 真正调用的那条）对**本任务**与**任何 GOAL id** 都回 `full=1 files=1344`：本任务触到 hub（`scripts/test.sh` ⇒ `hub=scripts/test.sh triggered=M+P+S`），GOAL id 没有 `tasks/GOAL-NNN.md` ⇒ 触发集为空 ⇒ fail-closed 全量（GOAL-927/003/018 三例实测同值）。
- `scripts/test.sh` 自陈：scoped 把「不相关仓库级棘轮」**DEFERRED to the full-suite gate**（`grep -c 'DEFERRED to the full-suite gate' scripts/test.sh` → **1**）。

### 4. 结论：**keep-full**

goal-merge / fan-in 的落地闸**保持全量**；scoped 维持「快速反馈面」，**不得**升格为闸门。理由都有上面的读数支撑：

1. 定向面的**输入**就不是被测对象（Touches ≠ 实际差分）⇒ 它结构上无法回答「这棵树对不对」。
2. 即使改动全在 Touches 内，**约束这些文件的断言**也可能不在定向面内（§1 的 #2 即此形，且它就是本任务声明要改的文件）。
3. 结构棘轮被显式 **deferred**，而 `RATCHET 2` 这类「固定路径集合读者」连 rule-6（readdirSync 扫描面）都覆盖不到。
4. 代价不对称：漏一条 = 一棵坏的树被判为可落地；多跑一次全量 = 约 11 分钟计算 + 排队。

⇒ 附带读数（对「21 分钟天花板」的重新归因）：「一次落地 21 分钟」里 **绝大部分不是验证本身**——树 B 全量墙钟 1781 s 中 1131 s 花在 **1 槽单飞锁排队**，suite 本体 ≈ 650 s（含 serial 相位 86 s、lowconc 相位 84 s）。要提吞吐，该动的是**锁形状与相位编排**，不是把闸门换成定向面。（锁形状属兄弟任务，本条不改。）
⇒ 另一条既存事实：`full-suite-runner-phases` 与 `suite-slot-ssot-check` 两台**在干净树上就是红的**（断言写死 nproc=4，本机 128）。keep-full 的含义是：这两条会红在每一次落地里，靠 fan-in 的 baseline-red（develop 侧同签名 ⇒ 豁免）区分，⛔ 不能靠「换成定向面」看不见它们。

### 5. 允许 switch 的最小覆盖口径（可核；每条今天都是「假」）

- **C1 输入必须是被测差分**：选择输入 = `git diff --name-only $(git merge-base <target> HEAD)...HEAD`，⛔ 不是 `## Touches`。
  今日判定：`grep -c -- '--touches-from-diff' plugin/scripts/select-tests-for-touches.ts` ⇒ **0**（该入口不存在）。
- **C2 结构读者闭包**：对被改文件 p，scoped 必须包含所有「以字面基名读取 p、却不 import/spawn p」的测试文件（**保守上界**：可机读、宁可多选）。
  今日判定：本任务 `comm -13 <scoped 7> <literal-readers 69>` ⇒ **缺 69**。
- **C3 不得 defer 仓库级棘轮**：scoped 必须跑完 `run_static_checks` 全集（含整店 `checker-mutation-check`），⛔ 不用 `--check-changed` 顶替。
  今日判定：`grep -c 'DEFERRED to the full-suite gate' scripts/test.sh` ⇒ **1**（defer 仍在）。
- **C4 合并后异步全量兜底**：即便 C1–C3 成立，落地后仍须跑一次全量并把它当回归源（红 ⇒ 回退该落地）。
  今日判定：未实现（没有 switch 路径）。

C1–C4 全为真之前，任何「用定向替代全量」都只是把可判定真空成绿。

### 6. 未取的那一条读数（诚实标注）

树 A 的**全量**没有取：它在 1 槽单飞锁上排队时被撤销（避免把墙钟翻倍、且会阻塞别的 fan-in）。树 A 只承担两件事——(a) 证明「无植入时 scoped 也绿」（72.2 s，exit 0）；(b) 作为 §1 表最后一列的**逐文件干净基线**（5 个失败文件在干净树 exit 0、2 个 exit 1）。AC1 要求的「同一棵树上成对跑」由树 B 满足：scoped 与 full 跑在同一棵物理树上，只差一个参数。

复现命令（全部在任务 worktree 内）：

```
node /home/yale/work/measure-gap-goal-merge-scoped/plant-tree-b.mjs "$PWD"        # 植入 B1+B2
node --test packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs   # exit 1（验证植入真红）
node --test packages/quay/test/ancestry.test.mjs                                                          # exit 1
bash scripts/test.sh --for-task gap-goal-merge-scoped-verification-instead-of-full --allow-thin            # exit 0
bash scripts/test.sh                                                                                      # exit 1（7 个失败文件）
node /home/yale/work/measure-gap-goal-merge-scoped/plant-tree-b.mjs "$PWD" --revert
```

## Acceptance Criteria

- [x] 同一棵树（同一 `HEAD`）上分别跑 scoped 定向验证与全量 suite，给出 `scopedExit` / `fullExit` 与两份失败清单的**差集**（读数：差集非空时必须逐条点名，⛔ 不允许只给一个「一致/不一致」）—— 证据：§1 表（树 B：`scopedExit=0` / `fullExit=1`；`full \ scoped` = 7 个文件逐条点名；`scoped \ full` = ∅；树 A 无植入时 0/—，scoped 亦绿）
- [x] 负控制：至少一条红**只能被全量检出**且被点名（今天 `RATCHET 2` 是现成样例：模块行数越线）——读数里必须出现该条 —— 证据：§2 两条点名（`RATCHET 2`，`goal-store-ledger.ts` n=530；`§7`，`goal-merge.ts` 重声明 `merge-base`），两条在植入树上单独 `node --test` 均 exit 1、在干净树均 exit 0，而 scoped 在同一棵树上 exit 0
- [x] 给出明确结论 `keep-full` 或 `switch`，并附「允许 switch 所需的最小覆盖口径」（可核：口径写成可执行判据，而非形容词）—— 证据：§4 结论 = **keep-full**；§5 口径 C1–C4 每条附一条可执行命令与今日数值（0 / 缺 69 / 1 / 未实现）
- [x] 若结论为 `switch`，则必须在一次真实 goal-merge 上落地，并随后有 full 异步复验的读数（读数：两次 exit code 与时间序）—— 条件不成立：结论为 `keep-full`，本条前件为假（条件式 AC 由假前件满足）；对应的 `keep-full` 分支由 §1/§2 的读数组承担

## Definition of Done

结论（含差集读数与负控制结果）写进本任务体；若结论是 `switch`，则必须有一次真实 goal-merge 用定向验证落地、且 full 异步复验通过；若结论是 `keep-full`，则必须写明全量不可替代的具体读数组（点名至少 2 条只能被全量检出的红）。

达成：结论 = **keep-full**（§4）；全量不可替代的读数组 = §1 的 7 个失败文件 + §2 点名的 2 条（`RATCHET 2` n=530、`§7` merge-base），且 `scoped \ full` = ∅。

该轴仍暗,理由:本任务零代码改动（只产出读数与口径），L_D/L_G 结构轴无增量可测

## Touches

- plugin/scripts/worker-fan-in.ts
- packages/quay/src/goal-merge.ts
- scripts/test.sh
- plugin/test/worker-fan-in.test.mjs
- tasks/gap-goal-merge-scoped-verification-instead-of-full.md