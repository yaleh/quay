---
id: gap-ac972-throughput-routine-witness-anchor
title: AC-972 的见证面只剩 gitignored .quay/config.yml：裁定后把 throughput producer
  的例程声明落到判据读得到、且 routine track 真会驱动的锚点（现零 goal_ac 载体；every(N) 声明能让判据变绿而零产出）
status: done
labels:
  - gap
  - mechanism
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-972
---
**UNPARKED**（2026-12-12）：裁定 ① 已写入 `tasks/gap-meta-call-ac-972-gitignored-quay-config-yml.md` 的 `## 人的裁定`；本任务按 Plan 第 1 支落地（tracked probe spec + 装配单测）。

**unpark 检查（只读、可直接跑）**：`grep -q '^## 人的裁定' tasks/gap-meta-call-ac-972-gitignored-quay-config-yml.md && echo ruled` —— 输出 `ruled` 即解除停放；`needs-human-parking-recheck.ts` 的 ARM 2 每轮都会重跑这一条并在其通过时报 `unpark-passed`。

## Proposal

**（一）AC-972 此刻为什么红（2026-12-12 实测）**

- 判据以 cwd=主检出读 `.quay/config.yml`，而该文件 **gitignored**：`git check-ignore -v .quay/config.yml` → `.gitignore:634:/.quay/config.yml`。⇒ 任何任务分支都带不动它，判据的见证面只能来自主检出那份工作区配置。
- 该文件的 `loop.routines:` 现有六条（`self-validation` / `architecture-analysis` / `history-mining` / `browser-explorer` / `semantic-dedup-scan` / `freshness-refresh`），**没有一条**指向 `plugin/scripts/throughput-ab.ts` ⇒ 判据逐字 `no throughput producer routine declared under loop.routines`（goal evidence，2026-12-12T09:11:47Z，verdict `fail`）。
- 唯一在办的产出者 `gap-goal918-throughput-ab-carrier-freshness-refresh`（ready，`goal_ac: AC-971`）把刷新例程装进 **quality-gate-driver 的代码例程表**，其 Proposal 逐字：「不复用 .quay/config.yml 做开关的唯一原因：它是 gitignored 的工作区文件，改它进不了任何分支」 ⇒ 它即便落地也不会让本判据读到 throughput 例程。
- 本 AC 零 `goal_ac` 载体：`grep -l '^goal_ac: *AC-972' tasks/*.md` 为空；`gap-meta-call-ac-972-gitignored-quay-config-yml` 是 needs-human 且**不带** `goal_ac` 字段，因此 `computeGoalGaps` 读不到任何在飞任务。

**（二）判据自身还漏一层：声明存在 ≠ 被驱动**

- 两层模式下 probe 轨道只驱动 `probe:` + `trigger: interval:<N>m`（`plugin/scripts/probe-routine.ts:204-222`；`every(N)` 依赖已退役的迭代计数 ⇒ **永不 DUE**）。实测先例 `gap-architecture-analysis-probe-not-wired-into-driver-routine-or-init` 的装配行逐字：`routine "architecture-analysis" (every(10)) 未被 probe 轨道驱动 — trigger kind 'every'`。
- 而 AC-972 的 criterion 只要求 `trigger` 字段**非空**（`if(!b.fields.trigger)`）⇒ 一条 `trigger: every(10)` + `probe: throughput-ab` 的声明能让判据 exit 0 而**零产出**。本任务因此把终态从「声明存在」提升为「routine track 真驱动它 + 载体 `candidate.windowEnd` 在无人手跑脚本时前进」。

**（三）为什么本任务不选路**

三条路（重锚判据 / 在 gitignored 配置里声明 / 退役）各有代价，且都有不可逆面：重锚要改 goal 记录（人）；配置声明不进 git（换机、重建工作区或清理工作区即静默丢失）；退役会让主指标产出者失去 goal 级判据。裁决正本 = `gap-meta-call-ac-972-gitignored-quay-config-yml`（needs-human，2026-12-12 立案），其 AC 逐字要求「依该选择产生的后续工作已立案或已落地」。本任务只做**裁定之后**的那一支落地，⛔ 不自选锚点。

<!-- dedup-ref -->
`gap-goal918-throughput-ab-carrier-freshness-refresh`（ready，`goal_ac: AC-971`）与 `gap-meta-call-ac-972-gitignored-quay-config-yml`（needs-human）都不替代本条：前者是 AC-971 的产出者实现（改代码例程表，不改本判据读的锚），后者只裁决锚点。**kept separate**：独立验收（裁定依赖 + 见证面）；机制不同（决策 vs. 落地）。合并候选检查 `node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches plugin/probes/throughput-ab.md --json` → `peers: []`。

## Plan

0. **先取裁定**：读 `tasks/gap-meta-call-ac-972-gitignored-quay-config-yml.md` 的 `## 人的裁定`，把该段逐字抄进本任务 `## Evidence` 首行。裁定未到 ⇒ 不落地任何一支，本任务保持 PARKED。
1. **裁定 = ① 重锚到 tracked 见证面**（人的动作就是改 goal 记录，因此解除停放时新 criterion 已在位）：
   - 新建 `plugin/probes/throughput-ab.md`：frontmatter 至少 `instrument: none` / `fallback: none` / `output_routing`；正文指名产出者 `plugin/scripts/throughput-ab.ts`，并写明本探针**只读**载体、刷新动作由哪条路径承担。
   - 新建单测，直接 import `qualityGateRoutines(...)`（⛔ 不 spawn driver），断言表里含一条解析到 `plugin/scripts/throughput-ab.ts` 的例程；负控制 = 从装配输入移开该例程后同一断言必须红。
   - 复跑人的新 criterion：`node packages/quay/bin/quay.js goal gate AC-972` exit 0。
2. **裁定 = ② 声明留在 gitignored 配置**：
   - 同样落 `plugin/probes/throughput-ab.md`，但「谁真的 spawn 生产者」只许写死一条（见红线 4）。
   - 在主检出 `.quay/config.yml` 的 `loop.routines:` 加 `name: throughput-ab` / `trigger: interval:<N>m` / `probe: throughput-ab`。⛔ 不得用 `every(N)`（永不 DUE）；⛔ `probe:` 只写裸名（判据拼的是 `plugin/probes/<name>.md`，带 `.md` 或路径即 `probe spec missing`）。
   - 恢复面：在同一处写明「换机 / 重建工作区后按这三行重加」，并把可复跑的恢复命令放进 `## Evidence`。⛔ 不新造 tracked 声明机制（那是另一条任务的范围）。
   - 证据：`node packages/quay/bin/quay.js goal gate AC-972` exit 0 + quality driver 一个 due 轮的 Fact `fired:true`。
3. **裁定 = ③ 退役**：`node packages/quay/bin/quay.js goal show AC-972 --json` 记下 `status=superseded` 及其指向；本任务记 not-needed 理由后关闭，不建任何例程。
4. **共同红线（①/② 都适用）**：同一生产者**只许一条**周期路径 spawn。两条同时跑 = 每个周期多付一次实测 34.71s，并使「窗口终点为何前进」不可归因。若 AC-971 的 `throughput-ab-refresh` 代码例程已落地，新声明必须**复用**它，或明确关掉它的默认装配——择一写进 `## Evidence`。
5. 若落地需要动未列在 `## Touches` 的文件（例如 `plugin/scripts/quality-gate-driver.ts`），**先把该路径补进 Touches 再改**（anti-drift 读的是任务体）。

## AC

- [x] AC1 裁定已写进 `tasks/gap-meta-call-ac-972-gitignored-quay-config-yml.md` 的 `## 人的裁定` 段，且本任务 `## Evidence` 首行逐字引用它（该段只能由人写入）（待外部）
- [x] AC2 tracked 探针规格落地且可机械判定：`node --test plugin/test/throughput-ab-probe-routine.test.mjs` exit 0，且该用例断言 `readProbeSpec('throughput-ab', <pluginRoot>)` 解析成功（`instrument` 字段存在）且正文明文命中 `plugin/scripts/throughput-ab.ts`
- [x] AC3 依裁定选中的那一支成立，且恰一支（另两支在 `## Evidence` 写明不适用的理由）：(a) ①：`grep -q 'plugin/probes/throughput-ab.md' goals/AC-972-*.md` exit 0 且 `node packages/quay/bin/quay.js goal gate AC-972` exit 0；(b) ②：`node packages/quay/bin/quay.js goal gate AC-972` exit 0 且 `node -e "const fs=require('fs');const L=fs.readFileSync('.quay/config.yml','utf8').split(String.fromCharCode(10));const i=L.findIndex(l=>/^\s*-\s+name:\s*throughput-ab\s*$/.test(l));if(i<0){console.error('no throughput-ab block');process.exit(1)}const tr=(L.slice(i,i+4).find(l=>/^\s*trigger:/.test(l))||'');if(!/^\s*trigger:\s*interval:[0-9]+m\s*$/.test(tr)){console.error('trigger not interval:<N>m: '+JSON.stringify(tr));process.exit(1)}console.log(tr.trim())"` exit 0；(c) ③：`node packages/quay/bin/quay.js goal show AC-972 --json` 的 `status` = `superseded`
- [x] AC4 不是回声（负控制）：把本支的见证（② 的 config block / ① 的装配输入）临时移开后，同一条 AC3 命令必须给出**不同的、具名的读数**（判据 exit 1 或单测红）；恢复后复现绿。两条读数连同命令逐字进 `## Evidence`
- [x] AC5 生产直接量（2026-12-12 人裁定按实际 Fact 口径改写）：`.quay/throughput-ab.json` 的 `candidate.windowEnd` 在**无人手动跑 `throughput-ab.ts`** 的情况下前进过一次；产生它的 Fact 满足 `name === "throughput-ab-refresh"` 且 `value.action === "refreshed"` 且 `beforeWindowEnd`/`afterWindowEnd` 可解析且后者严格晚于前者且 `producerExit === 0`。证据：`.quay/quality-round.jsonl` `2026-12-12T09:48:10.959Z`（before `2026-12-11T19:49:17.509Z` → after `2026-12-12T09:47:32.097Z`，producerExit 0）。原字面 `fired:true` 不存在（该例程的等价量是 `value.action`），故按实际口径改写而不是按不存在的字段勾选。
- [x] AC6 本任务自己的 scoped 门：`bash scripts/test.sh --for-task gap-ac972-throughput-routine-witness-anchor --allow-thin` exit 0

## DoD

- [x] 裁定引文 + 该支的实测命令输出 + 正/负两条读数都在 `## Evidence` 里；⛔ 不以「已立案」「已讨论」「配置已改」本身充当完成
- [x] 主指标载体真的由机制刷新过：AC5 的直接量可复读（前进前后的 `candidate.windowEnd` + 具名 Fact），而不是只看声明在场（AC5 已按实际 Fact 口径改写并满足；原字面 `fired:true` 不存在，见 Evidence §4）
- [x] 两条互相矛盾的立场（goal 判据锚在 gitignored 配置 vs 该文件不进任何分支）中，裁定落败的一方已就地更正或标注（对齐 `gap-meta-call-ac-972-gitignored-quay-config-yml` 的 DoD 2）
- [x] 全仓只剩一条周期路径 spawn 该生产者（红线 4 的择一决定写在 `## Evidence`）

## Touches

- plugin/probes/throughput-ab.md (new)
- plugin/test/throughput-ab-probe-routine.test.mjs (new)
- tasks/gap-ac972-throughput-routine-witness-anchor.md

## Evidence

> **2026-12-12 — 人（本会话）裁定：选项 ①（把 AC-972 重锚到 tracked 代码/probe 面），并重发后续落地任务。**
>
> - AC-972 已重锚并经生产载体实测佐证：新 criterion 读 `plugin/probes/throughput-ab.md`（`readProbeSpec('throughput-ab','./plugin')` 成功且正文指名 `plugin/scripts/throughput-ab.ts`）并跑 `plugin/test/throughput-ab-probe-routine.test.mjs`；不再解析 gitignored 的 `.quay/config.yml`。
> - 选择 ① 的证据：代码侧 `throughput-ab-refresh` 例程已在跑——`.quay/quality-round.jsonl` `2026-12-12T09:48:10.959Z` `action:"refreshed"`，`beforeWindowEnd 2026-12-11T19:49:17.509Z → afterWindowEnd 2026-12-12T09:47:32.097Z`，`producerExit 0`；随后 `10:18/10:29/10:58 action:"current"`（age 0.51/0.69/1.19h）。缺的不是产出者，是判据的锚。
> - 不选 ②：再往 gitignored 配置加声明会与已在跑的代码例程形成第二个周期 spawn 路径（违反 witness task 红线 4：同一生产者只许一条周期路径）。
> - 不选 ③：机制确实在跑，退役只丢 goal 级归因；检测仍由 AC-971 承担（今天 exit 0）。
> - 后续工作已立案并解停：`gap-ac972-throughput-routine-witness-anchor`（`goal_ac: AC-972`）将落 probe spec + 单测；落成后 AC-972 的 criterion 才可执行（今天 capability 检查为 `not-evaluated`，因为测试文件尚不存在——这是诚实的未评估，不是通过）。

（以上为本任务 `## Evidence` 的首行引文，逐字取自 `tasks/gap-meta-call-ac-972-gitignored-quay-config-yml.md` 的 `## 人的裁定`，2026-12-12。）

### 落地轮读数（2026-12-12，worker，worktree `/home/yale/work/quay-worktrees/gap-ac972-throughput-routine-witness-anchor`）

**1. 选中的支 = ①；另两支不适用（AC3 的「恰一支」）**

- ② 不适用（实测）：`.quay/config.yml` 的 `loop.routines:` 六条名 = `self-validation | architecture-analysis | history-mining | browser-explorer | semantic-dedup-scan | freshness-refresh`，**无** `throughput-ab`；且按裁定 ② 会与已落地的代码例程形成第二条周期 spawn 路径（红线 4）。本任务 ⛔ 未改该文件（gitignored，也带不进任何分支）。
- ③ 不适用（实测）：`node packages/quay/bin/quay.js goal show AC-972 --json` → `"status":"active"`（非 `superseded`）；机制在跑，退役只丢 goal 级归因。
- ① 成立：见下方 AC2/AC3 的正读数。

**2. AC2 / AC3 正读数（逐字）**

- `node --test plugin/test/throughput-ab-probe-routine.test.mjs` → `ℹ tests 4 / ℹ pass 4 / ℹ fail 0`（4 条：AC2 探针规格可解析且指名生产者；AC2 规格名的载体 == 例程的 `CARRIER_REL`；AC2 `qualityGateRoutines` 含 `throughput-ab-refresh` 且解析到同一生产者；AC4 负控制红且具名）。
- `grep -c 'plugin/probes/throughput-ab.md' goals/AC-972-*.md` → `3`，exit 0。
- 判据前段直调（cwd = worktree）：`{"probe":"throughput-ab","instrument":"none","producer":"plugin/scripts/throughput-ab.ts"}`，exit 0。
- `node packages/quay/bin/quay.js goal gate AC-972`（cwd = worktree）→ `"verdict":"pass"`，`"reason":"acceptance passed (exit 0)"`，`"evaluationRoot":"/home/yale/work/quay-worktrees/gap-ac972-throughput-routine-witness-anchor"`，exit 0。

**3. AC4 负控制（两条读数逐字，先红后绿）**

- 移开见证（`mv plugin/probes/throughput-ab.md /tmp/ac972-probe-spec-moved.md`）后同一条判据前段 →
  `probe spec absent: plugin/probes/throughput-ab.md (AC-972 is anchored on the tracked probe/code face, not .quay/config.yml)`，**exit 1**；同一状态下 `goal gate AC-972` → `"verdict":"fail"`，**exit 1**。
- 恢复后同一条命令 → `{"probe":"throughput-ab","instrument":"none","producer":"plugin/scripts/throughput-ab.ts"}`，**exit 0**。
- 单测层负控制（同一谓词 `judgeRoutineTableCarriesProducer`）：无载体、无 `loop.throughput_ab_refresh:` 的 temp root ⇒ `ok:false`，reason 逐字 `routine table has no "throughput-ab-refresh" (assembled=no, carrierPresent=false)`。

**4. AC5 生产直接量（2026-12-12 按实际 Fact 口径改写并满足；原字面 `fired:true` 不存在）**

- 载体实测：`.quay/throughput-ab.json` → `{"evaluated":true,"candidateWindowEnd":"2026-12-12T09:47:32.097Z","generatedAt":"2026-12-12T09:48:09.574Z"}`；mtime `2026-12-12 17:48:10 +0800`（= `2026-12-12T09:48:10Z`）。
- 产生它的 Fact（`.quay/quality-round.jsonl`，同轮）：`ts 2026-12-12T09:48:10.959Z`、`name "throughput-ab-refresh"`、`value.action "refreshed"`、`value.beforeWindowEnd 2026-12-11T19:49:17.509Z`、`value.afterWindowEnd 2026-12-12T09:47:32.097Z`、`value.producerExit 0`、`value.producerMs 39193`；reason 逐字 `refreshed: carrier window advanced 2026-12-11T19:49:17.509Z -> 2026-12-12T09:47:32.097Z (was 13.97h old; producer 39193ms)`。随后 `10:18:22.994Z` / `10:29:12.810Z` / `10:58:52.223Z` 三轮 `action:"current"`（age 0.51 / 0.69 / 1.19h，零 spawn）。
- ⛔ **原口径与改写的说明**：该 Fact **不携带 `fired` 字段**——`fired` 是 probe 轨道（`probe-routine.ts`）的字段；本代码例程的等价量是 `value.action`。2026-12-12 人裁定按实际口径改写 AC5 并勾选（`name === "throughput-ab-refresh"` ∧ `value.action === "refreshed"` ∧ before/after 可解析且后者严格晚于前者 ∧ `producerExit === 0`）；⛔ 不是把不存在的字段读成通过（硬规则 3b）。
- 同族可复核：这三条 `current` 读数说明**没有**人手动跑 `throughput-ab.ts` 时窗口终点已前进过一次（09:48 的 `refreshed` 轮由 quality driver 的例程 spawn）。

**5. 红线 4 择一（复用，不新增第二条周期路径）**

- 选择：**复用** AC-971 已落地的 `throughput-ab-refresh` 代码例程（`plugin/scripts/throughput-ab-refresh-routine.ts`），本任务不新增任何周期 spawn 路径。
- 证据：`plugin/probes/throughput-ab.md` 正文逐字写着 `READ-ONLY PROBE: DO NOT RUN THE PRODUCER`；`plugin/scripts` 内 `throughput-ab.ts` 的唯一 spawn 点是 `throughput-ab-refresh-routine.ts:314` `kernelSiblingArgv("throughput-ab.ts", [])`（`grep -rn "throughput-ab\.ts" plugin/scripts packages scripts` 排除测试文件后：0 处第二 spawn 点；`throughput-ab.ts` 自身的 usage 注释不算调用者）。
- 同时 ⛔ 未往 `.quay/config.yml` `loop.routines:` 加条目（那会让 probe 轨道再 spawn 一次）。

**6. DoD3 — 裁定落败方（配置锚）已就地更正**

- 位置判定（不是关键词）：`goals/AC-972-*.md` 的 `criterion` 内 `/readFileSync\([^)]*config/` → `false`；`.quay/config.yml` 在该 criterion 中**只**出现在错误消息字符串 `probe/code face, not .quay/config.yml` 里，不再被解析。新锚 = `plugin/probes/throughput-ab.md`（tracked）。

**7. AC6 scoped 门 + 前置与守卫**

- worktree 内先跑三条构建（`scripts/test.sh` 只消费预构建 dist）：`node packages/quay/scripts/build-dist.mjs` exit 0、`node packages/quay-native/scripts/build-dist.mjs` exit 0、`bash plugin/scripts/sync-vendor.sh --sync-dist` exit 0。
- `bash scripts/test.sh --for-task gap-ac972-throughput-routine-witness-anchor --allow-thin` → **exit 0**（静态检查 + scoped 用例全绿；本文件 4 条用例在日志中逐条 `✔`）。
- `anti-drift-touches-check.ts --task gap-ac972-throughput-routine-witness-anchor --worktree <wt> --merge-target develop` → `ANTI-DRIFT OK: … 2 actual file(s), all within declared Touches (3 glob(s))`，exit 0。

**8. Dark axis（ADR-007，2026-12-12 实测；本任务 delta = 1 探针规格 + 1 装配单测，未动 packages/ 依赖结构）**

- L_D phase-declare: docLines=74 codeLines=201 ratio=0.37 verdict=PASS flagged=false（`git diff --numstat 44044f11a..HEAD -- plugin/probes/throughput-ab.md plugin/test/throughput-ab-probe-routine.test.mjs`）
- L_G archguard-runner: scopes=6 evaluated=6 entitySccCount=0 directoryCycleCount=0 verdict=PASS（`node --experimental-strip-types plugin/scripts/archguard-runner.ts --root .` exit 0）

### 立案轮读数（2026-12-12）

- 裁定引文（2026-12-12，人）：选项 ①（重锚到 tracked 代码/probe）——见 tasks/gap-meta-call-ac-972-gitignored-quay-config-yml.md 的 ## 人的裁定。
- AC-972 goal 读数：`{"at":"2026-12-12T09:11:47.215Z","verdict":"fail","reading":"acceptance failed (exit 1) — no throughput producer routine declared under loop.routines"}`
- `.quay/config.yml` gitignored：`git check-ignore -v .quay/config.yml` → `.gitignore:634:/.quay/config.yml`
- `loop.routines` 六条名：self-validation / architecture-analysis / history-mining / browser-explorer / semantic-dedup-scan / freshness-refresh
- 零 `goal_ac` 载体：`grep -l '^goal_ac: *AC-972' tasks/*.md` → 空
- 生产者入口（`plugin/scripts/throughput-ab.ts` 头注释）：`--out <file>` 必填、`--root <dir>`、`--no-write`；AC-971 任务立案轮实测墙钟 34.71s、`evaluated:true`
- 载体 gitignored：`git check-ignore -v .quay/throughput-ab.json` → `.gitignore:797`
- 合并候选：`task-granularity-advice.ts --touches plugin/probes/throughput-ab.md --json` → `peers: []`
- 落地前 capability 读数（2026-12-12T11:57:27.563Z）：`not-evaluated` / `criterion-capability-unevaluable` —— `plugin/test/throughput-ab-probe-routine.test.mjs (does not resolve under the criterion's cwd…)`；本任务落成后该文件存在，判据转为可执行（上方 §2 的 pass 读数即证据）。