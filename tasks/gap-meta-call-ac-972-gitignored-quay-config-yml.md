---
id: gap-meta-call-ac-972-gitignored-quay-config-yml
title: AC-972 的判据锚在 gitignored 的 .quay/config.yml：改锚点、由人声明例程，还是退役？
status: done
labels:
  - meta-human-call
  - meta-driver
parent: null
children: []
extra: {}
---
## Unpark
- **unpark 检查（只读、可直接跑）**：`grep -q '^## 人的裁定' tasks/gap-meta-call-ac-972-gitignored-quay-config-yml.md && echo ruled` —— 输出 `ruled` 即表示裁定已写进本任务体的 `## 人的裁定` 段；届时删掉上面的 PARKED 行并按 ## AC 处置。

## Finding
AC-972（GOAL-918，active）要求 `.quay/config.yml` 的 `loop.routines` 出现一条带 trigger、且 probe/dispatch 指向 plugin/scripts/throughput-ab.ts 的例程，以此保证主指标载体被周期重测（AC-971 的 24h 新鲜度靠它）。但该文件是 gitignored 的主检出工作区配置，任何任务分支都带不动它，而唯一在办的产出者任务（goalAcTasks: AC-971 → gap-goal918-throughput-ab-carrier-freshness-refresh, status ready）把例程装进 quality-gate-driver 代码并明确不复用该配置。要让这条判据既反映真实机制、又能被机制满足，走哪条路？

**要人裁决的是什么**：AC-972 的判据锚在 gitignored 的 .quay/config.yml：改锚点、由人声明例程，还是退役？
**选项与代价**：① 改锚 AC-972 到可落地的代码面（quality-gate driver 的例程表 + plugin/test/throughput-ab-refresh-routine.test.mjs，或再补 tracked 的 plugin/probes/throughput-ab.md），代价 = 必须由人改 goal 记录，且要等 ready 的产出者任务落地后才可能变绿；② 保留 AC-972 原文，由人/管理者在主检出 .quay/config.yml 的 loop.routines 加一条 trigger+probe 声明并同时落地 plugin/probes/throughput-ab.md，代价 = 该声明不进 git、既有 worktree 拿到旧副本、只能靠 dispatch-worktree-setup.sh 重铺，换机或重建工作区即静默丢失；③ 退役 AC-972（标 superseded），产出者只由 ready 的 quality-driver 例程任务承担、判据面只剩 AC-971 检测老化，代价 = 主指标产出者从此没有 goal 级判据，载体再次冻结时没有任何判据会翻红。
**为什么机器不能自决**：机器不能自决的理由：三条路改变的都是「GOAL-918 的主指标由谁产出、由哪条判据背书」。(a) 已排除「修一个既有机制即可解决」——写面修在任务分支上结构不可达（判据以主检出 scriptRoot 为 cwd 读 gitignored 配置），本轮已由 divergences.AC-972.reason 的实测失败证明；(b) 已排除「已有裁定可直接适用」——仓库里没有任何裁定说 goal 判据可以锚在 gitignored 载体上，反而 .quay/config.yml 与在办产出者任务都写明此类改动进不了分支。(c) 因此这是三条各有代价、无人写过的取舍。⚠️ 与待裁定 35.5 天的 draft GOAL-915 区分：那条问「loop 之外谁产证据」的一般问题，本条只裁 AC-972 这一条判据的锚点；⛔ 不重新提 GOAL-915，也不激活它。
**若机器自行选错，什么难以撤销**：若选 ②（把 routine 声明写进 gitignored 配置），它不留在 git 历史、也不随任务分支传播：换机、重建 worktree 或清理工作区都会静默丢失，事后无法从仓库复原，只能靠这条裁定记录找回；若选 ①/③，AC-972 原文所表达的「主指标产出者必须挂在例程轨上」这条要求会从 goal store 的在域判据里消失，除非 supersedes 关系被显式保留，否则三个月后没人能说清它是有意退役还是被丢了。
**实测依据**：`divergences.AC-972.reason` = "acceptance failed (exit 1) — no throughput producer routine declared under loop.routines"（meta-driver 机械采集于 2026-12-12T09:08:03Z）

**互相矛盾的既有立场（逐字引用，已机械核对确实存在于对应文件）**：
- `goals/AC-972-goal-918-的主指标载体必须由-机制-周期产出-loop-routines-中有一条其-trigger-spec.md`：「`loop.routines` 中有一条其 trigger/spec 真正指向」
- `.quay/config.yml`：「改它不会进任何分支」
- `tasks/gap-goal918-throughput-ab-carrier-freshness-refresh.md`：「它是 gitignored 的工作区文件，改它进不了任何分支」

## AC（draft）
- [x] 人在上述选项中作出选择，并把选择写进本任务体的 `## 人的裁定` 段（若以 DIR 记录该裁定，同时在该段写一行指向该 DIR）—— 上面 unpark 检查读的就是这一段
- [x] 依该选择产生的后续工作已立案或已落地（⛔ 不以「已回答」本身充当完成）

## DoD（draft）
- [x] 裁定已记录在可被后续读到的正本里，⛔ 不只存在于本任务的对话中
- [x] 上面两条互相矛盾的立场中，落败的一方已被就地更正或标注，⛔ 不留着继续制造同一次冲突

## Touches
- `plugin/probes/throughput-ab.md`
- `goals/AC-972-goal-918-的主指标载体必须由-机制-周期产出-loop-routines-中有一条其-trigger-spec.md`
- `tasks/gap-meta-call-ac-972-gitignored-quay-config-yml.md`

## 人的裁定

**2026-12-12 — 人（本会话）裁定：选项 ①（把 AC-972 重锚到 tracked 代码/probe 面），并重发后续落地任务。**

- AC-972 已重锚并经生产载体实测佐证：新 criterion 读 `plugin/probes/throughput-ab.md`（`readProbeSpec('throughput-ab','./plugin')` 成功且正文指名 `plugin/scripts/throughput-ab.ts`）并跑 `plugin/test/throughput-ab-probe-routine.test.mjs`；不再解析 gitignored 的 `.quay/config.yml`。
- 选择 ① 的证据：代码侧 `throughput-ab-refresh` 例程已在跑——`.quay/quality-round.jsonl` `2026-12-12T09:48:10.959Z` `action:"refreshed"`，`beforeWindowEnd 2026-12-11T19:49:17.509Z → afterWindowEnd 2026-12-12T09:47:32.097Z`，`producerExit 0`；随后 `10:18/10:29/10:58 action:"current"`（age 0.51/0.69/1.19h）。缺的不是产出者，是判据的锚。
- 不选 ②：再往 gitignored 配置加声明会与已在跑的代码例程形成第二个周期 spawn 路径（违反 witness task 红线 4：同一生产者只许一条周期路径）。
- 不选 ③：机制确实在跑，退役只丢 goal 级归因；检测仍由 AC-971 承担（今天 exit 0）。
- 后续工作已立案并解停：`gap-ac972-throughput-routine-witness-anchor`（`goal_ac: AC-972`）将落 probe spec + 单测；落成后 AC-972 的 criterion 才可执行（今天 capability 检查为 `not-evaluated`，因为测试文件尚不存在——这是诚实的未评估，不是通过）。

## 关闭复核（2026-12-12）

- 裁定 ① 的落地半已完成：`gap-ac972-throughput-routine-witness-anchor` status=done；`plugin/probes/throughput-ab.md` 与 `plugin/test/throughput-ab-probe-routine.test.mjs` 已在 develop；`node packages/quay/bin/quay.js goal gate AC-972` = **pass (exit 0)**；`node --test plugin/test/throughput-ab-probe-routine.test.mjs` = 4/4 绿。
- AC1/AC2、DoD1/DoD2 均已满足：裁定在 `## 人的裁定`（`## 人的裁定` 标题处）；后续工作已落地；落败立场（判据锚在 gitignored `.quay/config.yml`）已由 AC-972 的 title/criterion 重锚就地更正。

## Dark Axis

该轴仍暗,理由:本任务只记录人的裁定并把既有落地任务收口，不改变任何生产代码、依赖边或并发行为，无 L_D / L_G 读数可采。