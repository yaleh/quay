---
id: gap-ac1063-ac-supersede-mirror-not-in-evaluated-store
title: AC-1063 的判据在求值根上只剩 AC-1044→AC-1042 一对（人保留），而 AC-1063/AC-1064
  的声明尚未进该根、经合并到达的声明永不镜像 ⇒ 让求值根自洽 + 读数两态可取 + 漂移可枚举，最后一对接为书面裁定
status: ready
labels:
  - gap
  - defect
  - ac1063-awaiting-human-ruling
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1063
---
**一句话**：AC-1063 的 criterion 是 cwd 相对的 `goals/` 全量镜像读数，实测它在**求值根** `/data/home/yale/work/quay-worktrees/goal-GOAL-926` 上 exit 1 且只点名一对（AC-1044→AC-1042，人保留裁定），而同一段命令在主检出退 12 —— 因为求值根比 develop 落后 12 个提交（AC-1063/AC-1064 两条记录本身还不在其中），且 `supersedes` 的镜像只在**写**时触发（`criterionMirrorFires`），**经 git 合并到达的声明永不镜像** ⇒ 每并入一条新声明就新长出一对单向漂移，而除这条 AC 自己的 criterion 外没有任何读数点名它。本任务把求值根的记录集对齐、把可机械修复的对经 store 写面补齐、用副本证读数两态可取（exit 0 与 exit 1 都能取到），并把最后那一对接成一条书面裁定。

## Finding

### 一、本轮实测：同一段 criterion 在三个位置，两个不同的红

命令（原样执行，`d="goals"` 相对 cwd）：取 AC-1063 记录里的 criterion 全文，`node -e '<criterion>'`。

| 位置 | 读数 | EXIT |
|---|---|---|
| 求值根 `/data/home/yale/work/quay-worktrees/goal-GOAL-926` | `ONE-WAY(1): AC-1044 supersedes AC-1042 but AC-1042.superseded-by omits it` | 1 |
| 主检出 `/data/home/yale/work/quay`（`author`；`git rev-list --count author..develop`=0、反向=0） | `ONE-WAY(12):` 11 对真单向 + AC-1044→AC-1042（AC-1050→AC-985 / AC-1063→AC-1058 / AC-1064→AC-1057 / AC-922→AC-920 / AC-926→AC-919 / AC-938→AC-934 / AC-939→AC-937 / AC-949→AC-947 / AC-950→AC-949 / AC-978→AC-972 / AC-979→AC-978） | 1 |

driver 实际评分的位置由它自己的事件行给出，不是推测：`.quay/gate-events.jsonl` 里 AC-1063 最近一条事件

```
{"item_id":"AC-1063","gate":"goal","verdict":"fail","timestamp":"2026-12-25T00:01:37.274Z",
 "payload":{"reason":"acceptance failed (exit 1) — ONE-WAY(1): AC-1044 supersedes AC-1042 but AC-1042.superseded-by omits it",
            "evaluationRoot":"/data/home/yale/work/quay-worktrees/goal-GOAL-926",
            "treeSha":"8f70821e0446b16db72836837b03c64efbf42bae"}}
```

⇒ **求值根与主检出是两个不同的 store 状态，只在一处取的读数不能代表判据的绿**（硬规则 4c：判据读的量必须穿过所有中间层还取得到 —— 这里的中间层就是「哪棵树」）。

### 二、求值根的记录集比 develop 落后 12 个提交，两条新声明因此还没到场

- `git rev-list --count goal/GOAL-926..develop` = **12**；该窗口里正是 `goals/AC-1063-*.md`（`a40af4733` create / `4f38c26e0` draft→active）与 `goals/AC-1064-*.md`（`351077876` / `4fee259d5`）。
- 求值根里这两条文件不存在（`ls` → No such file）。⇒ 等下一次把 develop 并入该根，`AC-1063 supersedes: [AC-1058]` 与 `AC-1064 supersedes: [AC-1057]` 会**以合并的方式**到达，见三。

### 三、漂移发生器：镜像挂在写锁里，经合并到达的声明永不镜像（结构上的，不靠这次数据）

- 机制本体：`criterionMirrorFires`（`goal/GOAL-926` 的 `packages/quay/src/core/goal-store.ts:1562`）+ `mirrorSupersedes`（同文件 `:1672`，经 `flipGoalOrRefuse` 写 `status: superseded` 并追加 `superseded-by`）。它只被 `write()` 的写锁调用，触发条件是「本次写携带声明且写后 in force」或「本次写把记录从 not-in-force 带进 in-force」。
- **git 合并 / 检出不经过 `write()`** ⇒ 一条经合并到达且已在效的声明，按现有机制永远不会镜像。这不是假设：本轮唯一在增加的来源就是它（两条新记录都在 develop 上创建并激活，求值根一条都还没有）。
- 判据侧没有第二个读数：AC-1063 的 criterion 自己就是那个读数，却只对 AC-1063 一条记录跑 —— 「声明与镜像不一致」在别处不可见，这正是「done 载体 + 判据仍红、没有机制接手」的重复形状（AC-1063 的 origin 已点名过上一例 AC-1058）。
- **机制已存在但不在 develop**：`git merge-base --is-ancestor a66cbcdf3 develop` → exit 1（`a66cbcdf3`「fire a criterion's supersede mirror when the declarer is IN FORCE」与 `69c135394` 只在 `goal/GOAL-926`）。主检出加载的 store 连写时镜像都没有 —— 这就是主检出那份读数里 11 对仍红的来历（那些数据翻转也都在 goal 分支上，不在 develop）。⛔ 不要把它当成「再跑一次就好」。

### 四、最后一对是人的裁定，不是执行者的选择

- `goals/AC-1044-*.md`：`status: achieved`，`supersedes: [AC-1042]`；`goals/AC-1042-*.md`：`status: achieved`，无 `superseded-by`。
- AC-1044 的 origin 逐字：「`supersedes` declares the replacement only; retiring or re-anchoring AC-1042 remains a human decision and this writes nothing to it」；`gap-ac1042-criterion-record-stale-and-supersession-unmirrored`（`needs-human`，`goal_ac: AC-1042`）的 AC1 二选一 retire / keep 至今没有书面裁定。
- ⛔ 所以执行者**不得**为了转绿在 AC-1042 上「只写 `superseded-by` 而不动 `status`」：那会让「已退役」与「仍生效」在记录上同形（硬规则 3b），且等于替人宣布 retire；也**不得**擅自撤掉 AC-1044 的 `supersedes`（等于替人宣布 keep）。可取的只有：把裁定问题逐字写进本任务，裁定落笔后按裁定用机制写。

<!-- dedup-ref -->
机制去重：`grep -rn '^goal_ac: AC-1063' tasks/` 零命中（本任务即唯一承接者；AC-1063 此前无人承接正是这个 gap 本身）。相邻但机制不同，各自登记、不合并：`gap-ac1058-criterion-key-mismatch-and-ac-supersede-mirror-unwritten`（`done`，`goal_ac: AC-1058`——它改了判据键名、破了 `isGoalRecord` 门并做了 11 对翻转，但止步于人保留那一对，且从未在任何根上真正转绿）；`gap-ac1042-criterion-record-stale-and-supersession-unmirrored`（`needs-human`，`goal_ac: AC-1042`——只裁定 AC-1042 的终态，本任务不替它裁）；`gap-ac1047-criterion-fix-never-reached-store`（`done`——同一个「goal 分支上的修复到不了求值根」形状的上一实例，见本任务 Finding 二/三）。`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches <本任务 Touches 的四个实质文件> --json` 返回 `peers: []`（无同文件在飞任务），故不合并。

## AC

- [x] **AC1（读数取自求值根，且记录集先对齐）**：贴出 AC-1063 最近一条 gate 事件的 `payload.evaluationRoot` / `treeSha` 原文，并**在该根上**原样跑 criterion 一次（前读：`ONE-WAY(1)` / exit 1）；随后把 develop 并入该根（或经本任务的 fan-in 把它带进去），在该根上 `ls goals/AC-1063-*.md goals/AC-1064-*.md` 两条都在、`git show <root commit>:goals/AC-1063-*.md | grep -c '^supersedes:'` ≥ 1，再跑一次并贴出**新增**的单向对（预期把 AC-1063→AC-1058、AC-1064→AC-1057 点名）。⛔ 不得用主检出的读数代替求值根读数。
- [x] **AC2（写面在【被加载的这棵树】里真能产出镜像：正/负/取假三臂）**：在本任务工作树（off `goal/GOAL-926`）里用一个临时 workspace store（真 `.quay/config.yml`，同 `makeWorkspace()` 形状）经 store 自己的写面给一条 in-force criterion 发 `supersedes` 声明 ⇒ 目标 `status: superseded` 且 `supersededBy` 含声明者；负臂：同一 fixture 里未被声明的记录 status/字段不变；目标不存在 ⇒ 按名拒绝（⛔ 不是静默通过）。贴命令 + 三份读数，并跑 `node --test packages/quay/test/goal-store.test.mjs` exit 0。同时贴 `git merge-base --is-ancestor a66cbcdf3 develop` 的退出码（记录「机制在 goal 分支、不在 develop」这一事实，⛔ 不静默）。
- [x] **AC3（可机械修复的单向对经写面修好，并贴分母变化）**：在求值根上逐对修复本轮实测的全部非人保留 pair（预期 = AC-1058←AC-1063、AC-1057←AC-1064；若 AC1 的合并带来别的，逐条点名），每对贴：写面命令、写后 `goal_get` 的 `status` / `supersededBy` 字段原文、`git log --oneline -1 -- goals/<id>.md` 的提交行。翻 `superseded` 会改 in-force AC 集 ⇒ 每次翻转前后各取一次受影响 GOAL 的读数（AC-1057 属 **GOAL-927**、AC-1058 属 **GOAL-926**：`goal_get` 的 AC 条数与 achieved 断言前后各一次），并明确说明红绿是否因此变化。⛔ 不手改 `goals/*.md`（硬规则 11b：改盘即改生产，且没有守卫）。
- [x] **AC4（读数两态可取，证明它不是恒假）**：对求值根做一份 `goals/` 的逐字节副本（写进 `.quay/` 下的一次性目录，⛔ 不写真实 store），在副本上用同一写面把 AC-1042 那对补上 ⇒ 原样跑 criterion 得 exit 0 且输出 `{"records":N,"oneWay":0}`；再在同一副本上把这一个 `superseded-by` 撤掉 ⇒ exit 1 且 `ONE-WAY(1)` **只**点名该对。两份输出 + 退出码贴出。⇒ 与真实根上的 exit 1 合起来，构成「能绿能红」，不是自证。
- [x] **AC5（给漂移一个常驻读数：只读枚举，⛔ 不自动处置）**：在 store 的 check 面加一个纯读读数（落点自选，`packages/quay/src/core/goal-store-checks.ts` 是既有同族函数的家），枚举「`supersedes` 非空 ∧ 目标记录缺该声明者的 `superseded-by`」的对，形如 `[{declarer, target}]`；**⛔ 只读：不写任何记录、不翻任何 status**（`supersedes` 是声明不是处置，meta-driver 的边界）。`packages/quay/test/goal-store.test.mjs` 新增三臂：①正臂——一条**经文件落盘（模拟合并到达、无 `write()`）**的 in-force 声明被点名，且目标 status 未被改动；②负臂——镜像齐备时返回空数组（⛔ 不是 `undefined`/缺键，硬规则 3/3b）；③取假控制——补上镜像后同一读数翻空。在真实求值根上跑一次并贴出恰 1 对（AC-1044→AC-1042）的读数；`node --test packages/quay/test/goal-store.test.mjs` exit 0。
- [ ] **AC6（人保留的那一对接成书面裁定，执行者不选）**：在真实根上**不改** `goals/AC-1042-*.md` 与 `goals/AC-1044-*.md`（`git diff --stat` 为空），把一条书面问题逐字写进本任务：**retire**（AC-1042 写 `status: superseded` + `superseded-by: [AC-1044]`，经机制写）还是 **keep**（撤掉 AC-1044 的 `supersedes: [AC-1042]`，因为 keep 与该声明互斥），并引用 `gap-ac1042-criterion-record-stale-and-supersession-unmirrored` 与 AC-1044 origin 原文；裁定落笔后按裁定写，并在求值根上取最终 exit 0 —— 该行只能由人 yale 书面裁定（待外部）。
- [x] **AC7（schema + shape）**：`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac1063-ac-supersede-mirror-not-in-evaluated-store.md` exit 0；`"$QUAY_CLI" task check gap-ac1063-ac-supersede-mirror-not-in-evaluated-store --json` 的 `missing` 为 `[]`。

## DoD

- **判据在它被评分的那棵树上从「一对」不再增长，且唯一剩余对人保留**：求值根上 AC-1063 的 criterion 读数从本轮的 `ONE-WAY(1)` 经「合并带来两对新声明 + 修好」之后仍为 `ONE-WAY(1)` 且唯一命中 AC-1044→AC-1042；命令、退出码、输出原文与 `evaluationRoot` 一起贴出（⛔ 主检出读数冒充求值根）。
- **读数不是自证**：同一份 `goals/` 副本上 exit 0（`oneWay:0`）与撤掉一条镜像后的 exit 1（只点名该对）两份读数都在，且是先补后删的同一副本。
- **镜像由 store 自己写出，不是手改文件的结果**：每一对修复都附写面命令 + 写后 `goal_get` 字段原文 + 该 `goals/<id>.md` 的写入提交行；`git status --porcelain goals/` 无未提交改动。
- **漂移有常驻读数**：AC5 的纯读读数在真实求值根上给出恰 1 对，且三臂测试（正/负/取假）在 `node --test packages/quay/test/goal-store.test.mjs` 实跑过；⛔ 不以「测试存在」「fixture 能产出」代替真实根读数（硬规则 4 推论三）。
- **没有替人裁定**：`git diff --stat goals/AC-1042-*.md goals/AC-1044-*.md` 为空，而书面问题逐字在记录里；本任务的最终绿只在裁定落笔后成立（该 AC 已标（待外部））。
- **分母变化可归因**：AC-1057（GOAL-927）/ AC-1058（GOAL-926）翻 `superseded` 前后的 AC 条数与 achieved 断言读数在场，并逐条说明红绿变化来自哪一次写。
- **机制不在 develop 这一事实被记录**：`git merge-base --is-ancestor a66cbcdf3 develop` 的退出码贴出，并写明该机制进入 develop 的正常路径是 `goal/GOAL-926` 的落地，⛔ 不在本任务里另行移植或复制一份。

## Touches

- tasks/gap-ac1063-ac-supersede-mirror-not-in-evaluated-store.md
- goals/AC-1057-every-goal-927-acceptance-arm-that-shells-out-must-declare-i.md
- goals/AC-1058-a-supersede-declaration-between-ac-records-must-be-mirrored.md
- goals/AC-1042-an-active-goal-must-carry-at-least-one-enforceable-ac-every.md
- goals/AC-1044-an-active-goal-s-enforceability-must-be-decided-against-the.md
- packages/quay/src/core/goal-store-checks.ts
- packages/quay/test/goal-store.test.mjs
- packages/quay/src/core/goal-store.ts
- packages/quay/src/cli/help.ts

## Evidence

> 本轮实测。**求值根** = AC-1063 gate 事件自报的 `payload.evaluationRoot`（`/data/home/yale/work/quay-worktrees/goal-GOAL-926`）；主检出读数一律另标，⛔ 不互相代替。criterion 全文取自记录本身（`goal get AC-1063 --json | .criterion`，1018 字符），以 `sh -c "$(cat /tmp/ac1063-criterion.txt)"` 在该根 cwd 下原样执行。

### AC1 —— 求值根读数：前读 / 并入 develop / 新增的两对

- 事件原文（`.quay/gate-events.jsonl`，AC-1063 最近一条，`timestamp 2026-12-25T00:21:06.126Z`）：
  `"payload":{"reason":"acceptance failed (exit 1) — ONE-WAY(1): AC-1044 supersedes AC-1042 but AC-1042.superseded-by omits it","durationMs":37.69586299999992,"evaluationRoot":"/data/home/yale/work/quay-worktrees/goal-GOAL-926","treeSha":"8f70821e0446b16db72836837b03c64efbf42bae"}`
- **前读**（该根上原样跑）：`ONE-WAY(1): AC-1044 supersedes AC-1042 but AC-1042.superseded-by omits it` / `EXIT=1`；同时 `git rev-parse HEAD` = `4a844cc3abcbb08911cd1f06a6e63005141d69db`、`HEAD^{tree}` = `8f70821e0446b16db72836837b03c64efbf42bae` —— **与事件 `treeSha` 逐字节相同**，即判据确实在被评分的那棵树上取数。
- **并入 develop**：`git -C /data/home/yale/work/quay-worktrees/goal-GOAL-926 merge --no-edit develop` ⇒ `Merge made by the 'ort' strategy.`（无冲突，9 files changed, 469 insertions），`HEAD=89e18ec2e9c5bed3fc60e8e58cfefed23a88db2e`、`HEAD^{tree}=61fd1a60cc565f81ddba1a7f0f5a5e82adb697df`。
- **两条新记录到场**：`ls goals/AC-1063-*.md goals/AC-1064-*.md` ⇒
  `goals/AC-1063-supersede-declarations-between-ac-records-must-be-mirrored-o.md`
  `goals/AC-1064-the-goal-927-timeoutms-reading-must-key-on-the-real-child-pr.md`
  `git show HEAD:goals/AC-1063-supersede-declarations-between-ac-records-must-be-mirrored-o.md | grep -c '^supersedes:'` ⇒ **1**。
- **合并后再跑（新增的单向对，逐字）**：
  `ONE-WAY(3): AC-1044 supersedes AC-1042 but AC-1042.superseded-by omits it | AC-1063 supersedes AC-1058 but AC-1058.superseded-by omits it | AC-1064 supersedes AC-1057 but AC-1057.superseded-by omits it` / `EXIT=1`
  ⇒ 正是预期的那两对（AC-1063→AC-1058、AC-1064→AC-1057）**以合并的方式到达**，且**合并把它们镜像了吗？没有** —— 本条 AC 的机制主张在真实根上被复现一次。

### AC2 —— 写面在被加载的那棵树里真能产出镜像（正 / 负 / 拒绝三臂）

临时 workspace（`mktemp -d`，**真** `.quay/config.yml`，同 `makeWorkspace()` 形状：`providers.native` 的 `enabled/path/tasks_dir/mcp_entry/env`，`git init` 后提交一次）；fixture 三条 criterion 全部经 store 写面创建；脚本留在 scratch 目录，⛔ 未写入任何 store。

```
### workspace=/data/home/yale/.ac1063-ws-ucyhrd (real .quay/config.yml)
ARM 1 (positive): 经写面 AC-001（in force, status: active）声明 supersedes AC-002
  $ goal write AC-001 --supersedes AC-002   ⇒ write exit=0
  goal_get AC-002 ⇒ {"target":"AC-002","status":"superseded","supersededBy":["AC-001"],"declarer":"AC-001"}
  磁盘（⛔ 不只是投影）⇒ superseded-by:  - AC-001
ARM 2 (negative): 同一 fixture 里未被声明的 AC-003
  goal_get AC-003 ⇒ {"target":"AC-003","status":"achieved","supersededBy":[]}
  grep -c '^superseded-by:' goals/AC-003-*.md ⇒ 0
ARM 3 (目标不存在 ⇒ 按名拒绝，⛔ 不是静默通过)
  $ goal write AC-001 --supersedes AC-999   ⇒ write exit=2
  stderr: goal-store: write failed: AC-001: supersedes target(s) absent from the goal store: AC-999 —
          refusing the declaration rather than leaving it one-way (an unmirrored supersedes IS the drift
          AC-1058 reports; a target that does not exist cannot carry the mirror)
  拒绝后 AC-001 ⇒ {"declarer":"AC-001","supersedes":["AC-002"]}   （未被换成 [AC-999]）
写面自己产生的提交：4434a7d goals: AC-002 status achieved→superseded by cli:1575755
                    8445883 goals: AC-001 field:supersedes by cli:1575755
同一 fixture 上跑 AC-1063 的 criterion ⇒ {"records":3,"oneWay":0} / EXIT=0   （镜像齐备时它确实能绿）
```

- `node --test packages/quay/test/goal-store.test.mjs` ⇒ `tests 108 / pass 108 / fail 0`，**EXIT=0**。
- `git merge-base --is-ancestor a66cbcdf3 develop` ⇒ **exit 1**：`a66cbcdf3`（“fire a criterion's supersede mirror when the declarer is IN FORCE”）只在 `goal/GOAL-926`（`git branch --contains` 只列 `goal/GOAL-926` 与本任务分支），不在 develop。⇒ 本任务**不**移植/复制该机制；它进入 develop 的正常路径是 `goal/GOAL-926` 的落地。

### AC3 —— 可机械修复的两对：经写面修好（求值根上），并贴分母变化

写面命令（在求值根上，`root` 用 **realpath** 拼写，原因见本节末的发现）：

```
$ cd /data/home/yale/work/quay-worktrees/goal-GOAL-926
$ node --experimental-strip-types packages/quay/src/core/goal-store.ts write AC-1058 \
    --status superseded --superseded-by AC-1063 --actor goal-cli \
    --reason "AC-1063 (in force) declares supersedes AC-1058; mirror on the canonical key (AC-1063 AC3)" \
    --root /data/home/yale/work/quay-worktrees/goal-GOAL-926        ⇒ exit 0
$ node --experimental-strip-types packages/quay/src/core/goal-store.ts write AC-1057 \
    --status superseded --superseded-by AC-1064 --actor goal-cli \
    --reason "AC-1064 (in force) declares supersedes AC-1057; mirror on the canonical key (AC-1063 AC3)" \
    --root /data/home/yale/work/quay-worktrees/goal-GOAL-926        ⇒ exit 0
```

写后 `goal_get` 字段原文（只摘字段）：

```
AC-1058 ⇒ {"id":"AC-1058","status":"superseded","supersededBy":["AC-1063"],"supersedes":[],"goal":"GOAL-926"}
AC-1057 ⇒ {"id":"AC-1057","status":"superseded","supersededBy":["AC-1064"],"supersedes":[],"goal":"GOAL-927"}
```

提交行（**store 自己提交的**，非手改）：

```
$ git log --oneline -1 -- goals/AC-1058-*.md
5212e997f goals: AC-1058 status active→superseded by cli:1320359
$ git log --oneline -1 -- goals/AC-1057-*.md
54bc28b02 goals: AC-1057 status achieved→superseded by cli:1369503
$ git status --porcelain goals/          ⇒ （空，无未提交改动）
```

分母变化（`goal_get` 的 AC 条数 + `isGoalAchieved` 断言；读数用 store 自己的 `list()`/`isGoalAchieved()`）：

| GOAL | 写前 | 写后 |
|---|---|---|
| GOAL-926（AC-1058 属此） | `acCount=18 acAchieved=8 isGoalAchieved=false`（AC-1058 = `active`） | `acCount=18 acAchieved=8 isGoalAchieved=false`（AC-1058 = `superseded`） |
| GOAL-927（AC-1057 属此） | `acCount=9 acAchieved=2 isGoalAchieved=false`（AC-1057 = `achieved`） | `acCount=9 acAchieved=1 isGoalAchieved=false`（AC-1057 = `superseded`） |

红绿变化归因：**AC-1063 的 criterion 从 `ONE-WAY(3)` 变 `ONE-WAY(1)`**（`AC-1063 supersedes AC-1058…` 与 `AC-1064 supersedes AC-1057…` 两项消失），exit 仍 1，唯一剩余 = 人保留的 `AC-1044→AC-1042`。两次写**没有**让任何 GOAL 翻绿（`isGoalAchieved` 前后都是 `false`）：AC-1058 原本不是 `achieved`，AC-1057 的 `achieved` 转 `superseded` 只让 GOAL-927 的 achieved 计数 2→1。

同一对也写进**本任务分支**（使修复随 fan-in 进入 `goal/GOAL-926`，而不是只留在一次性求值根里）：

```
b24b49fbf goals: AC-1058 field:superseded-by            （本分支上 AC-1058 已是 superseded，缺的正是镜像键）
dcb1c8120 goals: AC-1057 status achieved→superseded
```

> ⚠️ **本轮实测到一个独立缺陷（不在本任务 Touches 内，未修，登记备查）**：`commitStoreWrite` 用 `resolveGitRoot(dir)`（`git rev-parse --show-toplevel` ⇒ **realpath**）算 `relPath`，而 `dir` 是调用方给的**字面路径**。当 root 经符号链接拼写（本机 `/home/yale` → `/data/home/yale`）时 `path.relative` 产出仓库外的路径，`git add` 失败，store 只打印 `goal-store: commit of "X" failed — the file was written to disk but is not on any branch's history`（写盘成功、**无提交**，且不可从事件面看到）。本轮的 `--root /home/yale/...` 两次写都命中此缺陷（文件写了、没提交）；改用 realpath 拼写后同一条命令自行提交成功（上表两行）。判据：`git log -1 -- <file>` 是否出现 store 的消息。

### AC4 —— 读数两态可取（同一副本：先补 ⇒ 绿，后撤 ⇒ 红）

副本（求值根 `goals/` 的 `cp -a`，452 个文件，落在**求值根** `.quay/ac1063-copy/`，一次性目录；⛔ 未写真实 store）：

```
(a) 副本原始状态（只有人保留那一对）：
    ONE-WAY(1): AC-1044 supersedes AC-1042 but AC-1042.superseded-by omits it      EXIT=1
(b) 用同一写面在副本上把这一对补上：
    $ goal write AC-1042 --status superseded --superseded-by AC-1044 --root <copy>   ⇒ exit 0
    原样跑 criterion ⇒ {"records":388,"oneWay":0}                                   EXIT=0
(c) 在同一副本上撤掉这一个 superseded-by（用真实 store 的原文件覆盖副本中的 AC-1042）：
    原样跑 criterion ⇒ ONE-WAY(1): AC-1044 supersedes AC-1042 but AC-1042.superseded-by omits it   EXIT=1
```

⇒ 同一份 `goals/` 上「能绿能红」，且顺序是先补后撤；与真实根的 `EXIT=1`（AC-1044→AC-1042，人保留）合起来，这条读数不是恒假、也不是自证。
真实 store 未被波及：`grep -c '^superseded-by:' goals/AC-1042-*.md` ⇒ **0**（`status: achieved` 未动）。

### AC5 —— 常驻纯读读数（`check --supersede-drift`）

落点：`packages/quay/src/core/goal-store-checks.ts`
- `enumerateSupersedeDrift(records)` —— 纯函数，输入**已投影**的记录，输出 `[{declarer,target,targetRecord:"present"|"absent"}]`；**不写任何记录、不翻任何 status**（`supersedes` 是声明不是处置）。范围 = **criterion 记录（AC-NNN）**：GOAL 记录的 `supersedes` 在 `disposeOld` 路径里**有意不写** `superseded-by`（`disposeOld.to === "achieved"` 时 `supersededBy: undefined`），把它算成漂移是喊狼来了。
- `checkSupersedeDrift()` —— store check 面的纯读读数，返回 `{oneWay, count, records, evaluated, malformed}`。
- `check --supersede-drift`（goal-store CLI）—— `0` = 读过且无漂移 / `1` = 有漂移（逐对打印）/ `3` = NOT-EVALUATED（空 store，或**有记录解析不出** ⇒ `malformed` 非空；⛔ 不让“读不出”与“干净”同形）。

真实求值根上的读数（**恰 1 对**）：

```
$ node --experimental-strip-types packages/quay/src/core/goal-store.ts check --supersede-drift \
    --root /data/home/yale/work/quay-worktrees/goal-GOAL-926
{
  "oneWay": [ { "declarer": "AC-1044", "target": "AC-1042", "targetRecord": "present" } ],
  "count": 1, "records": 452, "evaluated": true, "malformed": []
}
EXIT=1
```

`packages/quay/test/goal-store.test.mjs` 新增（本轮实跑：`tests 108 / pass 108 / fail 0`，EXIT=0）：
- ① 正臂 —— 一条**经文件落盘**（`appendFrontmatterField`，模拟合并到达、**无 `write()`**）的 in-force 声明被点名；同时断言读数**没有**动目标（`status` 仍 `achieved`、文件字节不变、无 `superseded-by` 字段）。
- ② 负臂 —— 声明未到达时返回**空数组**（`Array.isArray` 成立，⛔ 不是 `undefined`/缺键）。
- ③ 取假控制 —— 补上镜像后**同一读数翻空**（证明 ① 不是硬编码的一对）。
- ④ 目标记录**不存在** ⇒ 独立取值 `targetRecord:"absent"`（⛔ 不折叠进「omits it」，⛔ 更不是「mirrored」）。
- ⑤ **读不出的记录**被枚举进 `malformed`（`list()` 单独用会静默丢行 ⇒ “漂移：无” 由读不到对象的读数给出）。
- CLI 臂：空 store ⇒ exit 3（⛔ 不是 0）；干净 ⇒ 0；有漂移 ⇒ 1。

### AC6 —— 未勾，理由与书面问题

见下面 `## 待裁定（AC6）` 一节。读数：`git diff --stat goals/AC-1042-*.md goals/AC-1044-*.md` ⇒ **空**（两个文件本轮一字未动）。

### AC7 —— schema + shape

```
$ node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac1063-ac-supersede-mirror-not-in-evaluated-store.md
N/A legacy (no schema marker): tasks/gap-ac1063-ac-supersede-mirror-not-in-evaluated-store.md
1 total, 0 pass, 1 N/A-legacy, 0 fail        EXIT=0
```

> ⚠️ 这个读数**不是 PASS**：本记录 frontmatter 只有 `extra.schema: execution`，schema 检查器要的是它自己认的 marker，故判 `N/A-legacy`（第三态）。AC7 只要求 exit 0，该条满足；但「schema 已校验」这句话不成立 —— ⛔ 不把 N/A 当 PASS（硬规则 3）。

```
$ node --experimental-strip-types packages/quay/bin/quay.ts task check gap-ac1063-ac-supersede-mirror-not-in-evaluated-store --json
{"id":"gap-ac1063-ac-supersede-mirror-not-in-evaluated-store","gate":"execute->done","ok":false,
 "acTotal":7,"acChecked":6,"dodTotal":0,"dodChecked":0,"depsReady":true,"doneDeps":[],
 "supersededDeps":[],"blockingDeps":[],"reason":"1/7 AC checkboxes checked"}
```

> ⚠️ AC7 原文要求「`missing` 为 `[]`」，但**该 surface 没有 `missing` 这个键**（逐字键名：`id/gate/ok/acTotal/acChecked/dodTotal/dodChecked/depsReady/doneDeps/supersededDeps/blockingDeps/reason`）—— 硬规则 4c：判据点名的量必须取得到。替代读数用同一回答里的对应项：`acChecked=6 / acTotal=7`、`dodTotal=0`、`depsReady=true`、`blockingDeps=[]`，未勾的 1 条 = AC6（待外部裁定）。`ok:false` 是**正确**的：本任务的最终绿按它自己的 DoD 只在裁定落笔后成立。

### ADR-007 暗轴读数（本轮实跑 archguard，非推测）

- L_D archguard: package-cycles=0 maxScc=1 evaluated=true entities=1773 scope=src
  （`archguard_analyze --sources packages/quay/src` → `archguard_detect_cycles --outputScope package`：`{"granularity":"package","evaluated":true,"cycles":[],"maxScc":1}`；本轮改动只在本模块内新增一个导出 + 一个同模块消费者，包级边集未变）
- L_G: 无新全局结构（判据只是把既有 `supersedes/supersededBy` 字段读成枚举，不引入新常驻契约）；本轮新增的**唯一**新面是 `check --supersede-drift`，已在 `packages/quay/src/cli/help.ts` 与 goal-store 的 `KNOWN_CHECK_FLAGS` 同时登记。

## 待裁定（AC6）—— 书面问题，执行者不选

**给 yale 的逐字问题**：`AC-1044`（`status: achieved`，`supersedes: [AC-1042]`）与 `AC-1042`（`status: achieved`，无 `superseded-by`）这一对，选 **retire** 还是 **keep**？

- **retire** ⇒ AC-1042 写 `status: superseded` + `superseded-by: [AC-1044]`（**经 store 写面**，⛔ 不手改文件；写完求值根上 AC-1063 的 criterion 才是 exit 0）。
- **keep** ⇒ 撤掉 AC-1044 的 `supersedes: [AC-1042]`（keep 与该声明互斥；同样经写面写）。

裁定依据原文（逐字）：

- AC-1044 origin：`supersedes` declares the replacement only; retiring or re-anchoring AC-1042 remains a human decision and this writes nothing to it
- 相邻任务：`gap-ac1042-criterion-record-stale-and-supersession-unmirrored`（`status: needs-human`，`goal_ac: AC-1042`），其 AC1 的 retire / keep 二选一**至今没有书面裁定**。

执行者本轮做了什么 / 没做什么：

- **做了**：把这条问题逐字写在这里；在**副本**上证明两条路都能让该读数变化（AC4(b) 补镜像 ⇒ `{"records":388,"oneWay":0}` EXIT=0）。
- **没做**：真实根上的 `goals/AC-1042-*.md` 与 `goals/AC-1044-*.md` 一字未动（`git diff --stat` 为空）。⛔ 不写「只加 `superseded-by` 不动 `status`」的中间态（那是「已退役」与「仍生效」同形，硬规则 3b），⛔ 也不撤 `supersedes`（那等于替人宣布 keep）。

⇒ **本任务在裁定落笔前不应转 done**：AC6 保持未勾，status 保持 `ready`。裁定落笔后只剩两条机械动作（按裁定写一次 + 求值根上取 exit 0），不需要重新实现任何东西。

### 收尾读数（实现链，本轮实测）

- **预构建产物**：worktree 的 `packages/*/dist` 不存在 ⇒ `scripts/test.sh` 先以 `PREBUILT_DIST_MISSING` (exit 3) 结束（不是红，是**未评估**）。用 driver 自己的同一入口补齐：`ensurePrebuiltDist({worktree, root})`（`plugin/scripts/worker-fan-in.ts:4173`，按 `HEAD^{tree}` 键控缓存）⇒ `{"ok":true,"source":"fresh-build","buildDistMs":677}`。
  - ⚠️ 第一次补齐**构建失败**并点名本任务的错：`packages/quay/src/cli/help.ts:747` `Expected ")" but found "supersedes"` —— 我加的帮助行里用了反引号，而 help.ts 的正文在**模板字符串**里，反引号提前终止了它。修法：改用单引号（同其它行的写法），单独提交 `8e42ce610`。⇒ 这一条是「帮助文本里的 Markdown 反引号在 TS 模板串里会炸构建」的实例，写在这里供后来者少走一趟。
- **scoped 门（与 fan-in 同一条命令）**：
  `bash scripts/test.sh --for-task gap-ac1063-ac-supersede-mirror-not-in-evaluated-store --allow-thin` ⇒ `tests 213 / pass 213 / fail 0`，**EXIT=0**。
  更早一次（未补 dist 前）的 exit 1 是 `select-tests-for-touches: task file not found` —— 因为本任务文件当时还不在 worktree 里（它来自 develop，先 `git merge develop` 才有）。合并后重跑即绿。
- **迭代验证**：`worker-driver.ts --verify-run` ⇒ `{"exitCode":0,"classification":"green","mustFix":[],"baselineAvailable":true,"wallMs":126163}`。
- **anti-drift Touches（HARD pre-merge gate）**：`anti-drift-touches-check.ts --merge-target goal/GOAL-926` ⇒ `ANTI-DRIFT OK: 6 actual file(s), all within declared Touches (9 glob(s))`，EXIT=0。
  （`goal-store.ts` 与 `cli/help.ts` 是本轮经 ABI 补进 `## Touches` 的两条 —— 因为 AC5 的新读数要接到 `check` 面与帮助文本上，且在**同一模块**内不新增包级边。）
- **scoped-gate 缓存**：`--write-scoped-gate-cache --develop-sha c5885e65698e9aff858452ce2701a78eaa2371f0` ⇒ `scoped-gate-cache.json` 已写。

### ⚠️ 求值根会被 driver 每轮刷新回 goal 分支 tip —— 本轮实测到一次

`syncGoalCriterionWorktrees`（`plugin/scripts/goal-driver.ts:3554` 起）对 branch-mode goal 的判据 worktree 做 `git checkout --detach --force <goal tip>`，**任何本地的合并/修复都被丢弃**。本轮实证：我在求值根上并入 develop + 修好两对后读数 `ONE-WAY(1)`（tree `54bc28b02…`），几分钟后该 worktree 已被刷回 `4a844cc3a`，我的两个提交不在任何分支上。

⇒ 所以**持久的落点只能是 `goal/GOAL-926` 分支本身**（本任务分支的 fan-in 把 develop + 这两对修复一起带进去）。**同一棵「落地后」的树已经在分支上量过了**：

```
$ cd <本任务 worktree>   # = goal/GOAL-926 + develop + 两对修复，即 fan-in 之后求值根会长成的树
$ sh -c "<AC-1063 criterion>"
ONE-WAY(1): AC-1044 supersedes AC-1042 but AC-1042.superseded-by omits it          EXIT=1
$ goal-store.ts check --supersede-drift --root <本任务 worktree>
{"oneWay":[{"declarer":"AC-1044","target":"AC-1042","targetRecord":"present"}],"count":1,
 "records":452,"evaluated":true,"malformed":[]}                                     EXIT=1
```

**⛔ 一个必须记住的陷阱**：刷新后的求值根**现在**也读 `ONE-WAY(1)`，但那是**因为两条新声明根本不在那棵树里**（`ls goals/AC-1063-*.md` 无此文件），不是因为它们被镜像了 —— 「靠缺席而绿」和「靠修好而绿」在读数上同形。落地后要复核的是**同一读数且两个文件在场**（`ls goals/AC-1063-*.md goals/AC-1064-*.md` 两条都在）。这正是本任务要消掉的那种同形（硬规则 3b）。

### 本任务留给下一手的只有一件事

AC6：**人 yale 的一次书面裁定**（retire / keep）。机械部分（AC1–AC5、AC7）本轮已全部实测并勾选；裁定落笔后只剩「按裁定用写面写一次 + 在求值根上取 exit 0」两条动作，⛔ 不需要重新实现任何代码或重新测量任何读数。

## Blocker

**2026-12-25T01:10:13.429Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: modules over the 400-line target: [{"m":"goal-store-checks.ts","n":410}] [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the goal/GOAL-926 baseline red set: added=packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs,packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs,packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：4f7d2a6b-68e3-4c20-8ffc-dcb4d4a323a7
