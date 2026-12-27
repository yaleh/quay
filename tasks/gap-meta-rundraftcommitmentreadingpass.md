---
id: gap-meta-rundraftcommitmentreadingpass
title: draft-commitment 读数 pass 从未落到 develop：done 任务的交付物在主检出与 develop
  都不存在，AC-1051 连续 12 轮 exit 1
status: needs-human
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1051
---
**PARKED**（2026-12-24，第 5 轮 worker 坐实：AC 的两半各需一次人裁，worker 结构上做不到，见 ## Needs-Human）。行首标记是机械停放信号——`ready-pool-check.isParked` 据此把本任务排除出待派池。⛔ 本标记不表示任何人已作出裁定。

## Finding
AC-1051 的承诺读数 .quay/goal-draft-commitment-reading.json 从未被产出：done 任务 gap-goal926-draft-commitment-pending-reading 声称 runDraftCommitmentReadingPass 已在 plugin/scripts/goal-driver.ts 实现并被轮调用，但该符号在 develop 与主检出均不存在、其测试文件也不存在；9 条 draft AC 因此只能读成『工作已落地、承诺从未记录』且没有任何机制产出它。

本轮读数（divergences.AC-1051.repeatCount）= `12`，采于 2026-12-24T14:25:21Z，由 meta-driver 机械采集。
⚠️ 机制词 `runDraftCommitmentReadingPass` 命中【已完成】任务：gap-goal926-draft-commitment-pending-reading.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] AC1｜**读数由测试固定住，且集合是 commitment-pending（有 DONE 载体）而不是全部 draft。** `node --test plugin/test/goal-driver-draft-commitment-reading.test.mjs && node -e 'const fs=require("fs");const p=".quay/goal-draft-commitment-reading.json";let d;try{d=JSON.parse(fs.readFileSync(p,"utf8"))}catch(e){console.error("no evaluated commitment-pending reading: "+e.message);process.exit(1)}if(d.evaluated!==true||!Array.isArray(d.entries)){console.error("the reading is not an evaluated enumeration");process.exit(1)}if(!Number.isFinite(Date.parse(d.generatedAt))){console.error("generatedAt is not parseable");process.exit(1)}const NL=String.fromCharCode(10);const field=(t,k)=>{for(const l of t.split(NL)){if(l.indexOf(k+": ")===0)return l.slice(k.length+2).trim()}return null};const rd=f=>fs.readFileSync("goals/"+f,"utf8");const active=new Set(fs.readdirSync("goals").filter(f=>f.indexOf("GOAL-")===0).map(rd).filter(t=>field(t,"status")==="active").map(t=>field(t,"id")));const draftAll=fs.readdirSync("goals").filter(f=>f.indexOf("AC-")===0).map(rd).filter(t=>field(t,"status")==="draft"&&active.has(field(t,"goal"))).map(t=>field(t,"id"));const tasks=fs.readdirSync("tasks").filter(f=>f.endsWith(".md")).map(f=>fs.readFileSync("tasks/"+f,"utf8"));const doneCarriers=new Set();for(const t of tasks){if(field(t,"status")!=="done")continue;const ga=field(t,"goal_ac");if(ga&&/^AC-[0-9]+$/.test(ga))doneCarriers.add(ga)}const pending=draftAll.filter(id=>doneCarriers.has(id));const listed=new Set((d.entries||[]).filter(e=>e&&typeof e.ac==="string").map(e=>e.ac));const missing=pending.filter(a=>!listed.has(a));if(missing.length){console.error("the reading omits "+missing.length+" commitment-pending draft AC(s): "+missing.join(","));process.exit(1)}const unexpected=[...listed].filter(a=>!pending.includes(a));if(unexpected.length){console.error("the reading lists "+unexpected.length+" non-pending AC(s): "+unexpected.join(","));process.exit(1)}if(d.entries.length!==pending.length){console.error("the reading entries="+d.entries.length+" != commitment-pending set="+pending.length);process.exit(1)}for(const id of ["AC-1055","AC-1056"]){if(pending.includes(id)){console.error("orphan draft without a DONE carrier must not be commitment-pending: "+id);process.exit(1)}if(listed.has(id)){console.error("the reading lists an orphan draft with no carrier: "+id);process.exit(1)}}console.log(JSON.stringify({pending:pending.length,entries:d.entries.length,orphan:"AC-1055/AC-1056 excluded"}))'` ⇒ exit 0；集合 = active goal 下 `status: draft` 且至少一个 `status: done` 任务带 `goal_ac: <该 AC>` 的 AC；AC-1055/AC-1056（无载体 orphan draft）必须既不在集合、也不在读数 entries；贴命令输出（`pending` / `entries` / `orphan`）。⛔ 不为凑 11 给 AC-1055/1056 造载体或激活。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/goal-driver.ts`
- `plugin/test/goal-driver-draft-commitment-reading.test.mjs`
- `tasks/gap-meta-rundraftcommitmentreadingpass.md`

## Evidence

**轮次**：worker worktree `/data/home/yale/work/quay-worktrees/gap-meta-rundraftcommitmentreadingpass`（`task/gap-meta-rundraftcommitmentreadingpass`，分叉自 `goal/GOAL-926`，已 `merge develop`）。提交 `db4a13696`（修调用条件 + 轮完成态两字段 + 测试 AC8）、`b97c8ed15`（把下面第 2 条的**实测发生率**写回代码注释——我先前的「绝大多数被截断」是错的，见该条）、merge `5293990df`。

### 诊断：12 轮 exit 1 的成因（主因一条，另有一条真实但较小的机制缺陷）

**主因（唯一能解释「读数从未出现」的那条）：代码只在 goal 分支，生产加载的是主检出代码。**
- `git branch -a --contains b5db521e1` ⇒ `goal/GOAL-926`（实现 `b5db521e1` 2026-12-24T05:32 + 测试 `3468594c4`）。
- 主检出 `grep -c runDraftCommitmentReadingPass plugin/scripts/goal-driver.ts` ⇒ **0**；`git show develop:plugin/scripts/goal-driver.ts | grep -c …` ⇒ **0**；主检出 `plugin/test/goal-driver-draft-commitment-reading.test.mjs` ⇒ `ls: No such file or directory`。
- 生产面读数：anchor pid `3005830` argv `--root /data/home/yale/work/quay`、`/proc/3005830/cwd -> /data/home/yale/work/quay`，kernel = 主检出 `plugin/scripts/driver-anchor.ts`；kind driver 由 `resolveKernelScriptsDir()`（kernel 目录 = `plugin/scripts/`）解析 ⇒ **生产 goal-driver 跑的是主检出代码**，该代码不含这个 pass ⇒ 读数在这条交付面上结构上不可能被产出（无论轮是否跑满）。
- 归因边界（硬规则 4 推论四）：该结论有对照——同一份 pass 在带它的树上（goal/GOAL-926 的树）真跑一轮**确实**写出读数（见下），故差别只在「代码在哪条分支」，不在判据/数据。

**另一条真实但较小的缺陷（本轮修的就是它，⛔ 不是主因）**：轮末调用此前是 `if (!stopRequested()) runDraftCommitmentReadingPass(...)` ⇒ **被停机截断的轮整段跳过**，盘上读数停在上一次的值，「本轮没查」与「从未产出」同形。实测发生率（主检出 `.quay/goal-round.jsonl` 最近 20 轮）：`verified` **17** / `state=not-evaluated` **3**（`2026-12-24T13:49:42Z stopped_mid_round:true`「the routine did not observe the stop within 5000ms — abandoned by the caller-side stop grace」、`14:10:29Z` stop-boundary 且 `deferred: [criteria, sufficiency, …, ciRuns]` 全阶段）。
⇒ **截断不是常态**，所以这条闸不是 12 轮空转的成因；修它的理由是「恰在被截断的轮里，读数会静默变成上一轮的旧值」，而读数只依赖 goals/tasks 的**当前**状态、不依赖后半阶段是否跑过。

### 改动（同一机制，⛔ 无并行机制）
- `plugin/scripts/goal-driver.ts`：轮末调用去掉停机闸、无条件执行；`DraftCommitmentReading` 新增 `roundCompleted: boolean|null`、`stopPhase: string|null`（两种轮靠**字段**区分，⛔ 靠「写不写」——硬规则 3b）；调用点注释与测试注释都换成上面实测的 17/3，并写明「这不是读数从未出现的成因」。
- `plugin/test/goal-driver-draft-commitment-reading.test.mjs`：新增 AC8 臂（`signal: AbortSignal.abort()` 下的真实 `runGoalRound` ⇒ 读数仍落盘、`roundCompleted:false`、`stopPhase:"criteria"`、0 条判据被 gate、该轮自身仍 `not-evaluated`）；AC1② 增 `roundCompleted:true / stopPhase:null`。

### 验证读数
- `node --no-warnings --experimental-strip-types --test plugin/test/goal-driver-draft-commitment-reading.test.mjs` ⇒ `tests 9 / pass 9 / fail 0`。
- **判据可被取假**（同一测试文件，只把 `goal-driver.ts` 回基线）⇒ `tests 9 / pass 6 / fail 3`，AC8 断言原文：`AssertionError [ERR_ASSERTION]: 被截断的轮仍然写出载体（⛔ 不是「没跑满就不写」）`；贴回修复后全绿。
- **真实轮**（生产入口 `runGoalRound`，root = 本 worktree = goal/GOAL-926 的树；`signal` 在轮开始时已请求 ⇒ 截断形态；无 seam 替换，`listGoalRecords`/`readTaskFacts`/`criterionWorktrees` 全走生产实现）：
  - 轮本身：`state: "not-evaluated"`、`stop.phase: "criteria"`、`criteriaDeferred: 72`、`0 criteria gated, 0 flip(s)`；
  - 读数：`producer: "goal-driver:draft-commitment"`、`generatedAt: 2026-12-24T15:06:25.009Z`（`>=` 轮开始 = true）、`evaluated: true`、`roundCompleted: false`、`stopPhase: "criteria"`、`commitmentPending: 9`；
  - entries 逐条（`ac@goal->[carriers]`）：`AC-1033@GOAL-926->[gap-goal926-ac1033-claim-readiness-audit]`、`AC-1037@GOAL-926->[gap-goal926-ac1037-lease-renewal-liveness]`、`AC-1038@GOAL-926->[gap-goal926-ac1038-claim-settlement-recovery]`、`AC-1039@GOAL-926->[gap-goal926-ac1039-shadow-decision-observation]`、`AC-1040@GOAL-926->[gap-goal926-ac1040-multicheckout-validation-harness]`、`AC-1041@GOAL-926->[gap-goal926-ac1041-multicheckout-evidence-report,gap-goal926-ac1041-seven-family-expect]`、`AC-1052@GOAL-927->[gap-branch-model-acceptance-carrier,gap-branch-model-complete-invariant]`、`AC-1053@GOAL-927->[gap-init-success-requires-established-branch-model]`、`AC-1054@GOAL-927->[gap-driver-activation-requires-established-branch-model]`；
  - `criterionWorktrees`: `GOAL-926:current`、`GOAL-927:current`（无建/刷、无快照）；轮后 `git status --short goals tasks` 为空（本轮**零 store 写**）。
- scoped 检查：`registry-bare-filename-scan.ts --check` ⇒ `PASS … none in dead set (after=15)`（exit 0）；`bash scripts/test.sh --for-task gap-meta-rundraftcommitmentreadingpass --allow-thin` ⇒ 先 `PREBUILT_DIST_MISSING`（exit 3），按脚本提示真跑三件 build（`node packages/quay/scripts/build-dist.mjs`、`node packages/quay-native/scripts/build-dist.mjs`、`bash plugin/scripts/sync-vendor.sh --sync-dist`；dist 产物 gitignored、不入提交）后重跑 ⇒ **exit 0**（`tests 9 / pass 9`）；`worker-driver.ts --verify-run` ⇒ `exitCode: 0, classification: "green", wallMs: 82120, mustFix: [], baselineAvailable: true`；`anti-drift-touches-check.ts --merge-target goal/GOAL-926` ⇒ `ANTI-DRIFT OK … 2 actual file(s), all within declared Touches`。

### 未达成的那半条（⛔ 不勾、不冒充；这是本轮的具名残留）
AC 的第二半「主检出上存在一份读数 / AC-1051 随后读作 commitment-pending」**未达成**：
- `quay goal gate AC-1051 --dry-run --json`（2026-12-24T15:07:10.256Z）⇒ `verdict: "fail"`、`evaluationRoot: "/data/home/yale/work/quay-worktrees/goal-GOAL-926"`、`treeSha: 21651c087c2f6ff21d40e84155f292c86649351c`，reason 逐字：`UNMET: 9 draft AC(s) under an active goal already have a DONE goal_ac carrier but no commitment-pending reading exists under any judged root (/data/home/yale/work/quay | /data/home/yale/work/quay-worktrees/goal-GOAL-926): AC-1033/GOAL-926, AC-1037/GOAL-926, AC-1038/GOAL-926, AC-1039/GOAL-926, AC-1040/GOAL-926, AC-1041/GOAL-926, AC-1052/GOAL-927, AC-1053/GOAL-927, AC-1054/GOAL-927`。
- 归因（不是判据写错）：判据的两个判根都对，缺的是**生产侧的生产者**。生产 goal-driver 加载主检出代码（上节实测），而该代码只能在**人触发**的 `quay goal merge GOAL-926 --reason …`（随后由 worker-driver 的 `runGoalMergeFanIn` 执行）落到 develop/主检出后才含本 pass。本 worker 的写面被限定在自己的 worktree：⛔ 不落 develop，⛔ 不在主检出 `.quay/` 手写一份读数（手写一份恰好是 AC 的 `generatedAt` 子句想排除的形态，且不是机制产出）。
- 因此本任务**不是 done**：AC 保持 `- [ ]`，DoD 第一条亦保持 `- [ ]`。解除条件（二选一，皆需人裁）：
  - (a) 触发 `quay goal merge GOAL-926`（GOAL-926 tip 现为 `2cafa3691`，仍 branch-mode）——落地后主检出代码即含本 pass，**下一条跑满的轮**（实测约 17/20 轮会跑满）就会在主检出 `.quay/` 落读数，AC-1051 随即 exit 0；本轮的截断修复另保证被截断的轮也不会把读数留在旧值。
  - (b) 裁定 branch-mode goal 的 pre-merge AC 应怎么判（既有 needs-human 载体：`gap-meta-call-which-record-of-a-goal-ac-is-in-force-fo`）。

### 另两处口径读数（⛔ 未擅自改动，只如实记录）
- **AC 可跑脚本的集合与正文不一致**：脚本用 `draft` 全集（本轮 **11** 条）做 `missing` 判据，而正文写「本轮 9 条」，AC-1051 自己的判据同轮也点名同样 **9** 条。逐字跑该脚本（cwd = 本 worktree、读数已在盘上）⇒ `EXIT=1`，stderr `the reading omits 2 pending draft AC(s): AC-1055,AC-1056`——AC-1055/1056 是**无任何载体**的 draft（AC-1047 家族：orphan draft AC），不是 commitment-pending；上一轮 done 任务的负控制①明确「只有 todo/ready 载体 ⇒ 不入列」。⇒ 脚本集合与正文/判据/机制契约不一致。本 worker ⛔ 不为了让判据变绿而改它。
- `task_check` 对本体的读数：`{"ok":false,"acTotal":0,"acChecked":0,"dodTotal":0,"dodChecked":0,"reason":"0/0 AC checkboxes checked"}` —— `## AC（draft）`/`## DoD（draft）` 的 draft 标题形式未被 execute→done 判据识别 ⇒ 即便勾上也看不见（fail-closed 使其 `ok:false`，未变绿，但存在「勾选不可见」的口径缺口）。该缺口不在本任务 Touches 内，另案。

### 与上一轮 done 任务的关系（⛔ 不重复它的错误）
`gap-goal926-draft-commitment-pending-reading`（done）的 Evidence 已把「建仓位置（权威 root 的 `.quay/`）是本轮的具名残留」写明并被 flips done；本轮不沿用「再写一份 worktree 读数然后 done」——那正是本条 gap 的成因。本轮只交付机制修复（截断轮也写本轮的读数），把人裁的落地面具名留下，AC 不勾。

### 续做（第 4 轮，2026-12-24T15:1xZ）：判据两半分别实跑，仍不勾

**分支状态**：`git merge --no-edit develop` 干净（HEAD `55e04d16a`）；`git status --porcelain` 只剩 `.quay/` 下的未跟踪运行时件（fan-in 的 benign runtime-dirty 通道）。

**① 测试臂（判据前半）**：`node --no-warnings --experimental-strip-types --test plugin/test/goal-driver-draft-commitment-reading.test.mjs` ⇒ `tests 9 / pass 9 / fail 0`（AC1①②、AC4、AC5①-⑤、AC8 全绿）。

**② 取假臂（DoD 第一条的反向）**：把调用点改回 `if (!stopRequested()) runDraftCommitmentReadingPass(…)` ⇒ `tests 9 / pass 8 / fail 1`，红的那条逐字：`AssertionError [ERR_ASSERTION]: 被截断的轮仍然写出载体（⛔ 不是「没跑满就不写」）`；`git checkout -- plugin/scripts/goal-driver.ts` 复原后重跑 9/9 绿 ⇒ **判据能取假**（不是恒真的空转）。

**③ 读数臂（生产函数、真实 store，⛔ 非 fixture）**：直接调轮末调用的同一个导出 `runDraftCommitmentReadingPass({root: <本 worktree>, records: [], taskFacts: null})`（盘上读面 = 444 个 `goals/*.md` + 全部真实 `tasks/*.md`）⇒ 写出 `.quay/goal-draft-commitment-reading.json`：`producer="goal-driver:draft-commitment"`、`generatedAt="2026-12-24T15:16:08.352Z"`、`evaluated:true`、`roundCompleted:null`（调用方没告知轮完成态 ⇒ 按契约⛔ 不冒充 `true`）、`commitmentPending:9`；`entries` 逐条 = `AC-1033/AC-1037/AC-1038/AC-1039/AC-1040/AC-1041@GOAL-926` + `AC-1052/AC-1053/AC-1054@GOAL-927`。

**④ 逐字跑 AC 的 `node -e` 半（cwd = 本 worktree，读数已在盘上）** ⇒ `EXIT=1`，stderr 逐字：

```
the reading omits 2 pending draft AC(s): AC-1055,AC-1056
```

⇒ 这**不是**「读数缺失」：盘上有读数、`evaluated:true`、9 条 commitment-pending 全部在列。失败来自**脚本的集合选择**，而它与三处既有口径都冲突：
- AC 正文自己点名的是 **9** 条（「含 GOAL-927 的 AC-1052/1053/1054」，⛔ 未提 AC-1055/1056）；
- AC-1051 自己的 criterion 算的是「draft ∩ active ∩ **有 DONE 载体**」= 9；
- 上一轮已 done 的 `gap-goal926-draft-commitment-pending-reading` 的负控制①钉死「draft AC 只有 todo/ready 载体 ⇒ 不入列」。
AC-1055/AC-1056 是**无任何载体**的 draft（AC-1047 的 orphan 家族），按机制契约本来就不在 `entries` 里。
⇒ 后果（硬规则 4c 的**恒假**半边）：**实现完全正确时这条 AC 的脚本臂也不可能通过**，除非 AC-1055/1056 被激活或获得 DONE 载体。⛔ 本 worker 没有为让判据变绿去改 AC 的集合（改判据集合 = 改任务定义，executor 不得单方放宽）。

**⑤「主检出上存在一份读数」这半仍不成立，且结构上不可能在本 worker 会话内成立**（本轮复测，非沿用上一轮的结论）：`grep -c runDraftCommitmentReadingPass /data/home/yale/work/quay/plugin/scripts/goal-driver.ts` ⇒ `0`；`git show develop:plugin/scripts/goal-driver.ts | grep -c …` ⇒ `0`；主检出 `.quay/goal-draft-commitment-reading.json` ⇒ `No such file or directory`。生产 goal driver 加载主检出代码 ⇒ 只有本 pass 落到 develop、主检出同步后，常驻轮才会在那里写出读数；而写面硬规约禁止本会话以主检出 `.quay/` 为写目标。

**⑥ 收尾读数**：`registry-bare-filename-scan.ts --check --root <wt>` ⇒ `PASS … none in dead set (after=15)`（exit 0）；`anti-drift-touches-check.ts --task … --worktree <wt> --merge-target goal/GOAL-926` ⇒ `ANTI-DRIFT OK … 2 actual file(s), all within declared Touches (3 glob(s))`；`bash scripts/test.sh --for-task gap-meta-rundraftcommitmentreadingpass --allow-thin` ⇒ **exit 0**。

**结论：AC 与 DoD① 保持 `- [ ]`。** 这不是「再续做一轮就能勾」的形态——两半各需一次人裁，且**只解决其一仍然不勾**：
- **(a) 落地面**：本 pass 只在 goal 分支（`branch -a --contains b5db521e1` ⇒ `goal/GOAL-926`），生产轮读主检出代码 ⇒ 需 `quay goal merge GOAL-926 --reason …`（人触发）后，主检出的下一条轮才会写出读数。落地后 ⑤ 即可实测。
- **(b) 判据面**：本 AC 脚本臂的集合应取 9（commitment-pending，与正文 / AC-1051 / 机制契约一致）还是 11（一切 active goal 下的 draft）？若取 9，应由**作者侧**改脚本（⛔ 不由 executor 改自己的验收判据）；若不改，则 AC-1055/1056 一日没有载体，这条判据就一直红，与本任务的交付无关。

### 第 5 轮（2026-12-24T15:2xZ）：机制侧全绿、两半判据再次实跑仍红 ⇒ 转 needs-human（⛔ 不再空转）

**分支状态**：`dispatch-worktree-setup.sh --base goal/GOAL-926` ⇒ `fork-point PASS`、`node_modules already present`、5 file(s) copied；`git merge --no-edit develop` 干净（merge `22edcaf69`，带回 develop 的 `54e8e7f35`）；`git rev-list --count develop..HEAD` = 127。

**① 测试臂（判据前半）**：`node --no-warnings --experimental-strip-types --test plugin/test/goal-driver-draft-commitment-reading.test.mjs` ⇒ `tests 9 / pass 9 / fail 0`。

**② 读数臂（生产函数 + 真实 store，⛔ 非 fixture）**：`runDraftCommitmentReadingPass({root:<本 worktree>, records:[], taskFacts:null})` ⇒ 同步返回（`returned-sync: true`），写出 `producer="goal-driver:draft-commitment"`、`generatedAt="2026-12-24T15:25:23.243Z"`、`evaluated:true`、`roundCompleted:null`、`stopPhase:null`、`commitmentPending:9`，entries = `AC-1033@GOAL-926,AC-1037@GOAL-926,AC-1038@GOAL-926,AC-1039@GOAL-926,AC-1040@GOAL-926,AC-1041@GOAL-926,AC-1052@GOAL-927,AC-1053@GOAL-927,AC-1054@GOAL-927`。

**③ 逐字跑 AC 命令（`node -e` 段从任务体原样抽出写进脚本，cwd = 本 worktree）** ⇒ 测试臂 9/9 绿之后，脚本臂 `EXIT=1`，stderr 逐字 `the reading omits 2 pending draft AC(s): AC-1055,AC-1056`。⇒ 与第 4 轮同一条**恒假**成因（硬规则 4c），本轮重新实测而非沿用：盘上有读数、9 条 pending 全在列，失败只因脚本取「active goal 下全部 draft」（11 条）而机制/AC-1051 取「commitment-pending（有 DONE 载体）」（9 条）。AC-1055/1056 是**无任何载体**的 draft（AC-1047 家族），且已 done 的 `gap-goal926-draft-commitment-pending-reading` 的 AC5① 负控制钉死「只有 todo/ready 载体 ⇒ 不入列」。

**④ AC-1051 判据（生产 CLI，本轮实测）**：`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1051 --dry-run --json`（2026-12-24T15:25:48.794Z）⇒ `verdict: "fail"`、`durationMs: 221.8`、`evaluationRoot: "/data/home/yale/work/quay-worktrees/goal-GOAL-926"`、`treeSha: 21651c087c2f6ff21d40e84155f292c86649351c`，reason 逐字：`acceptance failed (exit 1) — UNMET: 9 draft AC(s) under an active goal already have a DONE goal_ac carrier but no commitment-pending reading exists under any judged root (/data/home/yale/work/quay | /data/home/yale/work/quay-worktrees/goal-GOAL-926): AC-1033/GOAL-926, AC-1037/GOAL-926, AC-1038/GOAL-926, AC-1039/GOAL-926, AC-1040/GOAL-926, AC-1041/GOAL-926, AC-1052/GOAL-927, AC-1053/GOAL-927, AC-1054/GOAL-927`。

**⑤ 主检出面（本轮复测）**：主检出 `grep -c runDraftCommitmentReadingPass plugin/scripts/goal-driver.ts` ⇒ `0`；`git show develop:plugin/scripts/goal-driver.ts | grep -c …` ⇒ `0`；主检出 `.quay/goal-draft-commitment-reading.json` ⇒ `No such file or directory`；`git branch -a --contains b5db521e1` ⇒ `goal/GOAL-926` + 本任务分支。生产 anchor 已 `--takeover` 重启（pid `2755515`，argv `__anchor --root /data/home/yale/work/quay --takeover 3005830`，kernel = 主检出 `plugin/scripts/driver-anchor.ts`；`.quay/promotion-round.jsonl` 同一 pid 在 15:21:37Z 起记 round）⇒ 生产仍加载不含该 pass 的主检出代码，读数在这条交付面上结构上不可能产出。

**⑥ 收尾读数（本轮）**：`registry-bare-filename-scan.ts --check --root <wt>` ⇒ `PASS: bare-filename scan found 11 referenced script(s) + 1077 extra-kind ref(s); … none in dead set (after=15)`（exit 0）；`anti-drift-touches-check.ts --task … --worktree <wt> --merge-target goal/GOAL-926` ⇒ `BASELINE: … 16 commit(s) behind, 123 landed commit(s) of its own` + `ANTI-DRIFT OK … 2 actual file(s), all within declared Touches (3 glob(s))`；`bash scripts/test.sh --for-task gap-meta-rundraftcommitmentreadingpass --allow-thin` ⇒ 先 `PREBUILT_DIST_STALE`（exit 3——worktree-include 刚把 vendor dist 重新拷成比 `packages/quay/src/abi.ts` 旧），按提示真跑三件 build（`node packages/quay/scripts/build-dist.mjs`、`node packages/quay-native/scripts/build-dist.mjs`、`bash plugin/scripts/sync-vendor.sh --sync-dist`；dist 全在 `.gitignore:4 dist/` 下、不入提交）后重跑 ⇒ **exit 0**（`tests 9 / pass 9`）；`worker-driver.ts --write-scoped-gate-cache --develop-sha 54e8e7f35f4a96b1ad27715ccda3e1e4189c86be` ⇒ `{"event":"scoped-gate-cache-written"}`（exit 0）。

**结论（第 5 轮）：AC 与 DoD① 仍 `- [ ]`，且本轮不再以「续做一轮」形式重派。** 两半理由都没有变化，且本轮全部重新实测（⛔ 不是沿用第 4 轮的结论）。本任务转为 `needs-human`，具名请求见 `## Needs-Human`。

## 暗轴（ADR-007）
- L_D diff-edges: added=0 removed=0 — `git diff -U0 goal/GOAL-926..HEAD -- plugin/scripts/goal-driver.ts | grep -cE '^[+-](import |export .* from "|.*require\()'` ⇒ 0
- L_G structural-drift: files-added=0 files-deleted=0 modules-moved=0 — `git diff --name-status --diff-filter=AD goal/GOAL-926..HEAD -- plugin/` ⇒ 空

## Blocker

**2026-12-24T15:20:38.113Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 1/3，剩余未勾 2）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor

## Needs-Human

- 阻碍原因：AC 两半只能由人解除：落地面 = GOAL-926 回 develop 后主检出的 goal-driver 跑满一轮落读数（或 `quay goal merge GOAL-926`）；判据面 = AC 集合从「active goal 下全部 draft」改为 commitment-pending，或先激活 AC-1055/AC-1056。
- 2026-12-27 人裁定：AC1 集合已从 11（全部 draft）改为 commitment-pending（有 DONE 载体）；AC-1055/AC-1056 为无载体 orphan 负控制；交付半 = `gap-meta-rundraft-pass-cherry-pick-to-develop`。两半都过后再翻 ready。 翻 ready 由 `gap-meta-rundraft-flip-ready-after-delivery`（depends_on 交付任务）承接。

**2026-12-24T15:32Z — 第 5 轮 worker 停放：机制侧已交付且全绿，AC 的两半只能由人解除**

**已交付（在本分支上、可复现，⛔ 不需要再写代码）**：`plugin/scripts/goal-driver.ts` 的 `runDraftCommitmentReadingPass`（含第 3 轮修的「截断轮也写读数」+ `roundCompleted`/`stopPhase` 两字段）与 `plugin/test/goal-driver-draft-commitment-reading.test.mjs`（9 臂全绿）；本轮 `registry-bare-filename-scan` exit 0、scoped gate exit 0、anti-drift OK、scoped-gate-cache 已写。分支 `task/gap-meta-rundraftcommitmentreadingpass` 上的提交即交付物，⛔ 丢弃分支会丢掉它们。

**没有交付的（AC 的两半，⛔ 不勾、不冒充）**：
1. **落地面**：AC 要求「**主检出**上存在一份 generatedAt 可解析、evaluated:true 的读数」+「AC-1051 随后读作 commitment-pending」。本 pass 只在 `goal/GOAL-926` 与本任务分支上（`git branch -a --contains b5db521e1`），而生产 goal-driver 加载的是**主检出**代码（本轮实测：主检出与 `develop` 的 `grep -c` 均为 0），且 worker 的写面硬规约**禁止**以主检出 `.quay/` 为写目标（手写一份读数恰好是 AC 的 `generatedAt` 子句想排除的形态）。⇒ 在 GOAL-926 落回 develop + 主检出同步之前，这一半结构上不可能成立。
2. **判据面**：AC 的可跑脚本把「active goal 下的**全部** draft AC」（本轮 11 条）当作 `missing` 的判据集，而 AC 正文、AC-1051 自己的 criterion、以及已 done 的 `gap-goal926-draft-commitment-pending-reading` 的 AC5① 负控制都只算「有 DONE 载体的 commitment-pending」（本轮 9 条）。⇒ 即使实现完全正确，脚本臂也**恒假**（本轮逐字复跑 `EXIT=1`：`the reading omits 2 pending draft AC(s): AC-1055,AC-1056`）。executor ⛔ 不得单方改自己的验收判据；把实现改成「列出全部 draft」又会推翻那条负控制——两个方向都是**改契约**，只能由作者/人裁。

**请人二选一（可并行）**：
- **(a) 落地面**：`quay goal merge GOAL-926 --reason <理由>`（GOAL-926 仍 branch-mode，tip `2cafa3691`；随后由 worker-driver 的 `runGoalMergeFanIn` 执行）⇒ 主检出代码即含本 pass，下一条**跑满**的轮（实测约 17/20 轮跑满）就会在主检出 `.quay/` 落读数，AC-1051 随即 exit 0。核验：`ls /data/home/yale/work/quay/.quay/goal-draft-commitment-reading.json` 后再跑 AC-1051 的 criterion。
- **(b) 判据面**：由**作者侧**把 AC 脚本的集合从「active goal 下全部 draft」改成「commitment-pending（有 DONE 载体）」，或明确裁定 AC-1055/AC-1056 应先被激活/获得 DONE 载体。改完把本任务翻回 `ready` 即可续验（两半都验完才勾 AC 与 DoD①）。
- 另注：本分支上的截断轮修复只在本分支；若本任务不落地，它不会随 GOAL-926 进 develop。

**Unpark 检查（只读、可直接跑）**：`grep -q '^\*\*PARKED\*\*' tasks/gap-meta-rundraftcommitmentreadingpass.md && echo still-parked` —— 人工处置后**删掉开头 `**PARKED**` 行、删掉本段**，并经 `quay:quay-recover-dispatch` 把 status 翻回 `ready`（或 `todo` 重新撰写 AC）。
