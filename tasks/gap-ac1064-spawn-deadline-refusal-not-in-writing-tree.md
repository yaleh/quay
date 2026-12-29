---
id: gap-ac1064-spawn-deadline-refusal-not-in-writing-tree
title: AC-1064 第三次红：会 spawn 的 criterion 无 timeoutMs 仍能写入 —— 拒绝闸只存在于
  goal/GOAL-927，而写入面跑的是 develop/author 的代码
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-927
goal_ac: AC-1064
---
**type:** plan

## Proposal

**本轮红点（2026-12-30，两棵树各跑 AC-1064 的 criterion 原文，⛔ 不是转述台账读数）**

- 求值根 `/home/yale/work/quay-worktrees/goal-GOAL-927`（HEAD `aff833bbf`，branch-mode goal 的 `resolveCriterionRoot` 返回 goal-worktree）：criterion 原文跑 ⇒ **exit 1**，stderr 逐字 `GOAL-927 ACs whose criterion spawns a child but declare no record timeoutMs: AC-1097,AC-1110,AC-1111`。
- 主检出 `/data/home/yale/work/quay`（author）：同一 criterion ⇒ **exit 1**，同一行另加 `AC-1112`（draft 记录，尚未进入 goal 分支）；`checked = 10`。
- 判据字节本轮零改动（DoD-5 用 sha256 钉住）。

**为什么前两次修法没兜住——缺陷不在判据，在拒绝闸的生产面**

1. 「记录声明」那一半是好的：`AC-1062:90000 / AC-1065:30000 / AC-1066:60000 / AC-1068:15000 / AC-1072:660000` 均在场，判据对它们不动。
2. 「写面拒绝」那一半**已经实现并提交**：`1f48030f0`（2026-12-27 05:27 +0800，`goal-store: refuse a spawning criterion that declares no record deadline (AC-1064)`）新增 `assertSpawningCriterionDeclaresDeadline`（`packages/quay/src/core/goal-store-types.ts`），并在 `write()` 内调用（goal 分支 `packages/quay/src/core/goal-store.ts:500`），测试 `packages/quay/test/goal-store-timeout-budget-guard.test.mjs` 同步 +167 行。
3. **它只存在于 `goal/GOAL-927`，从未进入写记录的树**：`git merge-base --is-ancestor goal/GOAL-927 develop` ⇒ **NO**（对 `author` 同）；主检出 `grep -rn assertSpawningCriterionDeclaresDeadline packages/` ⇒ **0 命中**；主检出 `write()` 只调 `assertValidTimeoutMs` + `assertValidSubjectGoal`。
4. **记录创建跑的是主检出的代码**：四条违规记录全部由 `cli:<pid>` 提交创建于闸落地之后——`ad09237ff` 2026-12-29 03:08（AC-1097）、`6150762ad` 12-30 02:24（AC-1110）、`5fd8cca9e` 12-30 03:16（AC-1111）、`68600768e` 12-30 05:38（AC-1112）。⇒ 闸是真的，**写的时候它不在场**。
5. 另一条并存事实：声称修好这件事的 `gap-ac1064-spawning-ac-undeclared-deadline`（done）自己的 5 条 AC 在任务文件里仍全是 `- [ ]` ⇒ 那次 done 没有 AC 通过证据（本项目「merge ≠ done」）。这就是「已修」与「仍可复现」并存的直接原因。

**结论**：本轮要补的不是判据、也不是第二个拒绝闸，而是**把已有的那一个送到真正执行写入的树**，并把四条违规记录补上声明。

<!-- dedup-ref --> 机制去重（⛔ 不按症状关键词）：`grep -rn '^goal_ac: AC-1064' tasks/*.md` 本轮命中三条、**全部 done**——`gap-ac1064-timeoutms-reading-self-match`（修判据自匹配/三层载体）、`gap-meta-goal-store-criterion-address`（修求值根落后）、`gap-ac1064-spawning-ac-undeclared-deadline`（写面闸，但只落在 goal 分支）；在飞（todo/ready/needs-human）里**没有**任何一条声明 `goal_ac: AC-1064` ⇒ 不是重复，且本轮判据原文逐字未改。与 `gap-ac1097-criterion-unrunnable-and-premise-expired`（needs-human，`goal_ac: AC-1097`）不重叠：那条判 AC-1097 自己的判据不可满足，本条只要求 AC-1097 **记录上有 timeoutMs 声明**。与 AC-1112（draft，要求写面拒绝 + `plugin/test/goal-ac-timeoutms-admission.test.mjs`）分工：本条只做**已有实现的传播**，不新造第二个拒绝闸、不新造那个测试文件。

<!-- dedup-ref --> 粒度决定（`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --root /data/home/yale/work/quay --touches packages/quay/src/core/goal-store.ts --touches packages/quay/src/core/goal-store-types.ts --touches packages/quay/test/goal-store-timeout-budget-guard.test.mjs --json` 本轮实跑）：`peers: []`、`mentions: []` ⇒ 无共享 Touches 的在飞任务，决定 **separate（none found）**。

## Plan

1. **红基线重测**（⛔ 不假定等于本文）：两棵树各跑 AC-1064 criterion 原文；`goal show AC-1064 --json` 取 criterion 写盘，贴字节数与 sha256（交付前必须与本步相同）；另贴四条违规记录 `grep -c '^timeoutMs:'`（今天全为 0）。
2. **声明半（让判据立刻绿）**：对 AC-1097 / AC-1110 / AC-1111 / AC-1112 各写一次 `timeoutMs`，**只走 store 写面**（`quay goal write <id> --timeout-ms <N> --store --root …`），⛔ 不手改 `goals/*.md`。取值规则：`N = max(120000, 该 criterion 本机实测最大墙钟 × 10)`——120000 是前次修法已确立的值（2× 门默认 60000），只有当某条实测超过 12s 才按 10× 上抬；逐条贴 ≥3 次实测读数、所选 N 与理由。提交主题须是 deadline 写入，`git show --stat` 只动该记录文件。
3. **传播半（让拒绝在写入面生效）**：把 `1f48030f0` 的语义搬到 develop 线——优先把该提交涉及的 3 个源/测试文件改动原样应用（`git cherry-pick -n` 或 `git show 1f48030f0 -- <files> | git apply`）；冲突时按 `git diff develop..goal/GOAL-927 -- <files>` 对齐。目标是**同一实现、同一谓词、同一测试**，⛔ 不写第二份正则、⛔ 不加第二个判据函数。
4. **双臂证伪（真 CLI，⛔ 单测绿不算）**：临时 root 的 scratch store 上四臂：① 会 spawn 的 criterion 不带 `--timeout-ms` ⇒ exit ≠ 0，stderr 点名该 id 与 `--timeout-ms`，目标文件 `ls` 不存在；② 同一写入带 `--timeout-ms 120000` ⇒ exit 0 且 frontmatter 的 `criterion` / `timeoutMs` 俱在；③ 只做 `fs` 读取的 criterion 无声明 ⇒ 写入成功（防空转臂）；④ 既存「会 spawn 且无声明」旧记录只写 `--status` ⇒ 允许（旧记录不被 brick）。四段逐行贴 exit / stderr / 文件是否存在。
5. **生效面如实**：develop 落地后贴主检出 `grep -c assertSpawningCriterionDeclaresDeadline packages/quay/src/core/goal-store.ts` 与 `git merge-base --is-ancestor <交付分支或 develop> author` 的 exit。不等于 1 就**逐字写「拒绝闸在主检出未生效，下一轮新记录仍可能被接受」**，⛔ 不写成已生效（driver 从主检出加载代码）。
6. **回归**：`node --test packages/quay/test/goal-store-timeout-budget-guard.test.mjs`（贴 tests/pass/fail 三数）；`bash scripts/test.sh --for-task <id>` exit 0（worktree 缺 dist 时先跑真实 build 步骤，⛔ 不在 test.sh / fan-in 内 build）。
7. **交付形态**：`git diff --name-only <分叉点>..HEAD` ⊆ Touches；AC-1064 criterion 的 sha256 与第 1 步相同。

## AC

- [ ] **AC1（判据真实转绿）**：在含本次交付的独立 `git clone --shared -b <交付分支> /data/home/yale/work/quay <tmp>` 里跑 AC-1064 criterion 原文（sha256 贴出）⇒ **exit 0**，stdout 逐字形如 `{"checked":N,"missing":0}` 且 `N ≥ 7`（今天 goal 根 9 / 主检出 10，交付时贴实际值）；`checked:0`、exit 3、exit 1 一律记为未达成。另**仅作补充读数**贴求值根 `/home/yale/work/quay-worktrees/goal-GOAL-927` 的同轮取值，并说明该根的翻转由送达面（fan-in）提供，本 AC 不以根的取值判定。
- [ ] **AC2（声明是量出来的，不是填的）**：四条记录各自 `grep -c '^timeoutMs:' goals/<id>-*.md` = **1**，值等于第 2 步规则给出的 N；每条贴 ≥3 次 criterion 实测墙钟、所选 N 与理由，并贴 `git log -1 --format='%s' -- goals/<id>-*.md` 是 deadline 写入且 `git show --stat` 只动该文件（四条各一段）。
- [ ] **AC3（拒绝在写入面真的在场，且只有一份实现）**：交付分支上 `grep -n assertSpawningCriterionDeclaresDeadline packages/quay/src/core/goal-store.ts` 命中 ≥1 且位于 `write()` 内（贴行号与上下文三行）；`git diff goal/GOAL-927 HEAD -- packages/quay/src/core/goal-store.ts packages/quay/src/core/goal-store-types.ts` 为空，或其每处差异被逐行解释（证明没有第二份实现）。
- [ ] **AC4（四臂，真 CLI，scratch store）**：见 Plan 第 4 步；四段逐行贴 exit / stderr / `ls` 结果；缺任一条结论就塌。
- [ ] **AC5（回归与交付形态）**：`node --test packages/quay/test/goal-store-timeout-budget-guard.test.mjs` 绿（贴 tests/pass/fail 三数）；`bash scripts/test.sh --for-task <id>` exit 0；`git diff --name-only <分叉点>..HEAD` ⊆ Touches；AC-1064 criterion 的 sha256 与第 1 步相同。

## DoD

REAL LANDING（DIR-026 Reading A）：不是「有闸了」也不是「单测绿了」，而是 ① AC-1064 判据在含本次交付的树里逐字 exit 0 且 `missing:0`；② 用真 CLI（⛔ 不是单测）证明「会 spawn 且无声明」的新写入在写记录的那棵树的代码里被拒绝且零落盘；③ 判据字节未改。

1. **判据转绿**：贴独立 clone 的 exit 0 与完整 stdout；`missing:0` 是唯一可接受形态，`checked` 实际数与 `N ≥ 7` 一并贴出。
2. **拒绝在场**：Plan 第 4 步四臂逐条贴 exit / stderr / 文件是否存在；其中第 ③ 臂（只做 fs 读取的 criterion 必须放行）是空转对照，缺它则结论塌。
3. **生效面如实**：贴主检出 `grep -c assertSpawningCriterionDeclaresDeadline packages/quay/src/core/goal-store.ts`；不等于 1 就逐字写「拒绝闸在主检出未生效」，⛔ 不写成已生效。
4. **无第二份实现**：贴 `git diff goal/GOAL-927 HEAD -- <两文件>` 的结果与判定。
5. **判据零改动**：贴第 1 步与交付前两次 AC-1064 criterion 的 sha256，两行必须相同。

## Touches

- goals/AC-1097-判据总体的读取不得依赖原始-frontmatter-文本-被-yaml-行折叠拆开的内部-timeout-声明仍必须进入.md
- goals/AC-1110-an-achieved-ac-whose-criterion-reads-a-gitignored-quay-carri.md
- goals/AC-1111-a-declared-replacement-must-have-an-executor-a-non-supersede.md
- goals/AC-1112-a-record-whose-criterion-spawns-a-child-process-must-be-refu.md
- packages/quay/src/core/goal-store.ts
- packages/quay/src/core/goal-store-types.ts
- packages/quay/test/goal-store-timeout-budget-guard.test.mjs
- tasks/gap-ac1064-spawn-deadline-refusal-not-in-writing-tree.md
