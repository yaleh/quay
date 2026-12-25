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

- [ ] **AC1（读数取自求值根，且记录集先对齐）**：贴出 AC-1063 最近一条 gate 事件的 `payload.evaluationRoot` / `treeSha` 原文，并**在该根上**原样跑 criterion 一次（前读：`ONE-WAY(1)` / exit 1）；随后把 develop 并入该根（或经本任务的 fan-in 把它带进去），在该根上 `ls goals/AC-1063-*.md goals/AC-1064-*.md` 两条都在、`git show <root commit>:goals/AC-1063-*.md | grep -c '^supersedes:'` ≥ 1，再跑一次并贴出**新增**的单向对（预期把 AC-1063→AC-1058、AC-1064→AC-1057 点名）。⛔ 不得用主检出的读数代替求值根读数。
- [ ] **AC2（写面在【被加载的这棵树】里真能产出镜像：正/负/取假三臂）**：在本任务工作树（off `goal/GOAL-926`）里用一个临时 workspace store（真 `.quay/config.yml`，同 `makeWorkspace()` 形状）经 store 自己的写面给一条 in-force criterion 发 `supersedes` 声明 ⇒ 目标 `status: superseded` 且 `supersededBy` 含声明者；负臂：同一 fixture 里未被声明的记录 status/字段不变；目标不存在 ⇒ 按名拒绝（⛔ 不是静默通过）。贴命令 + 三份读数，并跑 `node --test packages/quay/test/goal-store.test.mjs` exit 0。同时贴 `git merge-base --is-ancestor a66cbcdf3 develop` 的退出码（记录「机制在 goal 分支、不在 develop」这一事实，⛔ 不静默）。
- [ ] **AC3（可机械修复的单向对经写面修好，并贴分母变化）**：在求值根上逐对修复本轮实测的全部非人保留 pair（预期 = AC-1058←AC-1063、AC-1057←AC-1064；若 AC1 的合并带来别的，逐条点名），每对贴：写面命令、写后 `goal_get` 的 `status` / `supersededBy` 字段原文、`git log --oneline -1 -- goals/<id>.md` 的提交行。翻 `superseded` 会改 in-force AC 集 ⇒ 每次翻转前后各取一次受影响 GOAL 的读数（AC-1057 属 **GOAL-927**、AC-1058 属 **GOAL-926**：`goal_get` 的 AC 条数与 achieved 断言前后各一次），并明确说明红绿是否因此变化。⛔ 不手改 `goals/*.md`（硬规则 11b：改盘即改生产，且没有守卫）。
- [ ] **AC4（读数两态可取，证明它不是恒假）**：对求值根做一份 `goals/` 的逐字节副本（写进 `.quay/` 下的一次性目录，⛔ 不写真实 store），在副本上用同一写面把 AC-1042 那对补上 ⇒ 原样跑 criterion 得 exit 0 且输出 `{"records":N,"oneWay":0}`；再在同一副本上把这一个 `superseded-by` 撤掉 ⇒ exit 1 且 `ONE-WAY(1)` **只**点名该对。两份输出 + 退出码贴出。⇒ 与真实根上的 exit 1 合起来，构成「能绿能红」，不是自证。
- [ ] **AC5（给漂移一个常驻读数：只读枚举，⛔ 不自动处置）**：在 store 的 check 面加一个纯读读数（落点自选，`packages/quay/src/core/goal-store-checks.ts` 是既有同族函数的家），枚举「`supersedes` 非空 ∧ 目标记录缺该声明者的 `superseded-by`」的对，形如 `[{declarer, target}]`；**⛔ 只读：不写任何记录、不翻任何 status**（`supersedes` 是声明不是处置，meta-driver 的边界）。`packages/quay/test/goal-store.test.mjs` 新增三臂：①正臂——一条**经文件落盘（模拟合并到达、无 `write()`）**的 in-force 声明被点名，且目标 status 未被改动；②负臂——镜像齐备时返回空数组（⛔ 不是 `undefined`/缺键，硬规则 3/3b）；③取假控制——补上镜像后同一读数翻空。在真实求值根上跑一次并贴出恰 1 对（AC-1044→AC-1042）的读数；`node --test packages/quay/test/goal-store.test.mjs` exit 0。
- [ ] **AC6（人保留的那一对接成书面裁定，执行者不选）**：在真实根上**不改** `goals/AC-1042-*.md` 与 `goals/AC-1044-*.md`（`git diff --stat` 为空），把一条书面问题逐字写进本任务：**retire**（AC-1042 写 `status: superseded` + `superseded-by: [AC-1044]`，经机制写）还是 **keep**（撤掉 AC-1044 的 `supersedes: [AC-1042]`，因为 keep 与该声明互斥），并引用 `gap-ac1042-criterion-record-stale-and-supersession-unmirrored` 与 AC-1044 origin 原文；裁定落笔后按裁定写，并在求值根上取最终 exit 0 —— 该行只能由人 yale 书面裁定（待外部）。
- [ ] **AC7（schema + shape）**：`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac1063-ac-supersede-mirror-not-in-evaluated-store.md` exit 0；`"$QUAY_CLI" task check gap-ac1063-ac-supersede-mirror-not-in-evaluated-store --json` 的 `missing` 为 `[]`。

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
