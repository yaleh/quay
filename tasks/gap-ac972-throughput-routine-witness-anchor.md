---
id: gap-ac972-throughput-routine-witness-anchor
title: AC-972 的见证面只剩 gitignored .quay/config.yml：裁定后把 throughput producer
  的例程声明落到判据读得到、且 routine track 真会驱动的锚点（现零 goal_ac 载体；every(N) 声明能让判据变绿而零产出）
status: ready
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

- [ ] AC1 裁定已写进 `tasks/gap-meta-call-ac-972-gitignored-quay-config-yml.md` 的 `## 人的裁定` 段，且本任务 `## Evidence` 首行逐字引用它（该段只能由人写入）（待外部）
- [ ] AC2 tracked 探针规格落地且可机械判定：`node --test plugin/test/throughput-ab-probe-routine.test.mjs` exit 0，且该用例断言 `readProbeSpec('throughput-ab', <pluginRoot>)` 解析成功（`instrument` 字段存在）且正文明文命中 `plugin/scripts/throughput-ab.ts`
- [ ] AC3 依裁定选中的那一支成立，且恰一支（另两支在 `## Evidence` 写明不适用的理由）：(a) ①：`grep -q 'plugin/probes/throughput-ab.md' goals/AC-972-*.md` exit 0 且 `node packages/quay/bin/quay.js goal gate AC-972` exit 0；(b) ②：`node packages/quay/bin/quay.js goal gate AC-972` exit 0 且 `node -e "const fs=require('fs');const L=fs.readFileSync('.quay/config.yml','utf8').split(String.fromCharCode(10));const i=L.findIndex(l=>/^\s*-\s+name:\s*throughput-ab\s*$/.test(l));if(i<0){console.error('no throughput-ab block');process.exit(1)}const tr=(L.slice(i,i+4).find(l=>/^\s*trigger:/.test(l))||'');if(!/^\s*trigger:\s*interval:[0-9]+m\s*$/.test(tr)){console.error('trigger not interval:<N>m: '+JSON.stringify(tr));process.exit(1)}console.log(tr.trim())"` exit 0；(c) ③：`node packages/quay/bin/quay.js goal show AC-972 --json` 的 `status` = `superseded`
- [ ] AC4 不是回声（负控制）：把本支的见证（② 的 config block / ① 的装配输入）临时移开后，同一条 AC3 命令必须给出**不同的、具名的读数**（判据 exit 1 或单测红）；恢复后复现绿。两条读数连同命令逐字进 `## Evidence`
- [ ] AC5 生产直接量：`.quay/throughput-ab.json` 的 `candidate.windowEnd` 在**无人手动跑 `throughput-ab.ts`** 的情况下前进过一次；产生它的 Fact（`name` = 该例程名，`fired:true`）与前进前后的 `windowEnd` 同轮记入 `## Evidence`（待外部）
- [ ] AC6 本任务自己的 scoped 门：`bash scripts/test.sh --for-task gap-ac972-throughput-routine-witness-anchor --allow-thin` exit 0

## DoD

- [ ] 裁定引文 + 该支的实测命令输出 + 正/负两条读数都在 `## Evidence` 里；⛔ 不以「已立案」「已讨论」「配置已改」本身充当完成
- [ ] 主指标载体真的由机制刷新过：AC5 的直接量可复读（前进前后的 `candidate.windowEnd` + 具名 Fact），而不是只看声明在场
- [ ] 两条互相矛盾的立场（goal 判据锚在 gitignored 配置 vs 该文件不进任何分支）中，裁定落败的一方已就地更正或标注（对齐 `gap-meta-call-ac-972-gitignored-quay-config-yml` 的 DoD 2）
- [ ] 全仓只剩一条周期路径 spawn 该生产者（红线 4 的择一决定写在 `## Evidence`）

## Touches

- plugin/probes/throughput-ab.md (new)
- plugin/test/throughput-ab-probe-routine.test.mjs (new)
- tasks/gap-ac972-throughput-routine-witness-anchor.md

## Evidence（立案轮读数，2026-12-12）

- 裁定引文（2026-12-12，人）：选项 ①（重锚到 tracked 代码/probe）——见 tasks/gap-meta-call-ac-972-gitignored-quay-config-yml.md 的 ## 人的裁定。
- AC-972 goal 读数：`{"at":"2026-12-12T09:11:47.215Z","verdict":"fail","reading":"acceptance failed (exit 1) — no throughput producer routine declared under loop.routines"}`
- `.quay/config.yml` gitignored：`git check-ignore -v .quay/config.yml` → `.gitignore:634:/.quay/config.yml`
- `loop.routines` 六条名：self-validation / architecture-analysis / history-mining / browser-explorer / semantic-dedup-scan / freshness-refresh
- 零 `goal_ac` 载体：`grep -l '^goal_ac: *AC-972' tasks/*.md` → 空
- 生产者入口（`plugin/scripts/throughput-ab.ts` 头注释）：`--out <file>` 必填、`--root <dir>`、`--no-write`；AC-971 任务立案轮实测墙钟 34.71s、`evaluated:true`
- 载体 gitignored：`git check-ignore -v .quay/throughput-ab.json` → `.gitignore:797`
- 合并候选：`task-granularity-advice.ts --touches plugin/probes/throughput-ab.md --json` → `peers: []`