---
id: gap-report-failed-run-obligation-repair-handoff
title: 失败 report run 的恢复交接：Q8 义务、既有修复归属与原回复重判由 meta 实际消费
status: todo
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  acceptance: node scripts/analysis/report-failed-run-repair-handoff.mjs --check
depends_on: []
---
## Proposal

用户本会话明确立案：将已有的“失败 run → Q8 义务 → 既有修复 owner → 原回复重判结果”接起来，并证明结果被既有机制实际消费，不只留在交互会话。先完成一个真实失败事件的零模型小闭环，不建新 driver、不建设自动付费重试器。

真实案例为 `rep-20270101T135653Z-cab602`：run.json 保留 phase=failed；当次原回复 counts.task=4，unitTaskCount=4、corpusTaskCount=10，被 answer-count-contradicts-frozen 拒绝。既有 `.quay/gap-domain-history-counts-drop-refs/replay-u000.json` 记有 compact/v5 / c23ca3a9d6 下同一回复 replayOk=true；这只是人工重放的历史见证（该文件带注释，不冒充可直接 JSON.parse 的纯 JSON），不是新机制消费证据。原始 attempt、冻结请求、rawHash 和现有 report reader 可复用；不得再次花费生成回复。新任务交付的是关联、重判交接和真实消费者，不重写 codec。

<!-- dedup-ref --> 与 `gap-domain-history-q8-offline-readiness`（done）区分：它已保全被拒回复的原始字节，本任务复用 analyzer-attempts reader，不再造 raw/cache。与 `gap-report-promotion-single-rule` 区分：失败不得发布/latest 的既有语义不变。与 `run-recovery.ts` 的 running+死executor 恢复、quarantine 以及 `obligation-ledger.ts` 的轮次义务不同：本任务处理 terminal failed 的评估责任交接。已有 meta collect/digest/round 是接线承载框架，目前并不假定已有 report-failed 消费者。全 store 按 failed-run/run-repair/cab602/repair owner 查重未见同机制 open；粒度机件检查无共享 Touches peer，按独立可验收机制单列。10条Touches粒度检查evaluated=true、peers=[]；唯一mentions非声明重叠。

## Plan

1. 在现有 report 读面上增加最小 typed link/projection：失败 run/attempt 的稳定身份、冻结输入和原回复 hash → 原评估 task/AC 义务 → 既有 repair owner 与修复 revision → 零模型重判结果及下一步。词汇归既有 run-store/types.ts；复用 run-manifest/analyzer-attempts/layout 和现有哈希、原子写、任务 authority reader，不复制解析器，不让 run-store 反向 import report-service/plugin 而闭环。关联声明唯一落在任务 `extra.report_repair_links`，运行结果只投影/追加事实，不再维护第二份 task status。owner 以真实 ABI task 或具证据的既有执行者身份绑定；未找到就是 owner-unresolved，不编造 owner，不重复立源缺陷任务。
2. 候选实现阶段如需给原评估登记专属 extra，只通过任务 ABI：先读最新状态及完整 extra，保留 acceptance/全部既有键，立即重读、expectedStatus CAS 写后回读，遇并发变化停止重取，不覆盖其正文。整个任务不改原评估的 body/AC/DoD/status/goal_ac，不重排依赖。当前立案本身只新增本任务，不登记或改动 Q8。
3. 通过既有 driver-runtime Core 导入面，把 reportRepair 读数及处置接进 meta 的真实 collectReadings、变化摘要和持久 round/Fact。修复归属就绪或 revision 改变后，用固定、受控的零模型重判入口消费同一 raw reply+当次冻结 unit 输入；不执行 extra 内任意 shell，不使用当前全语料冒充当次 unit，不依赖 /tmp 临时脚本。重判器使用现有 shipping codec/replay 能力，不另写解码或替模型改答案。meta 能读取明确状态与下一步；引用坏、owner 未知、修复未就绪、重判失败、重判通过、待人/授权、载体不可读均可区分。重判通过不等于 Q8 已通过。
4. 按稳定 run/attempt/input/raw/obligation/repair-revision 身份幂等；重复扫描、进程重启不重复修复派发、不重跑模型、不刷同一建议。保留原 phase=failed、原始回复、所有历史拒绝与用量、latest、停车和授权事实。只读检查命令 `scripts/analysis/report-failed-run-repair-handoff.mjs --check` 从真实关联、重判载体和既有 meta 消费记录重新核对，不写入、不重判生成证据、不发调用。
5. 在本任务实现代码存在之后，针对本机真实 cab602 载体和合法关联，通过既有消费者实际路径完成至少一次有界零模型消费，并让新的独立进程重新读取关系、重判结果和下一步；不得靠本聊天、作者回填 consumed=true 或仅 fixture 注入。可用候选实现执行已有单轮/收集入口，记录 implementation commit、命令、输入 hash、消费者轮次与观测时间，不要求合并之后才能开始，不启动第二套 resident。持久生产消费者记录必须来自实现后的时间窗。缺载体/权限须如实保持未完成，不以合成正控顶替。

## Acceptance Criteria

- [ ] `node scripts/analysis/report-failed-run-repair-handoff.mjs --check` exit 0，逐段核对真实 cab602 失败、Q8/AC-1108 义务、可核既有 repair owner/revision 和同一原回复的零模型重判，输出各段绑定与枚举状态；声明、文件存在或历史 replayOk=true 单独不能满足。删除/脱绑任一段、篡改 rawHash、用全语料10替代当次unit4，均具名非通过。
- [ ] 同一 `--check` 读取实现后真实 meta 消费载体，至少一条新 round/Fact 逐项绑定上述真实事件、implementation revision、输入 hash、重判结果和下一步；关闭该新消费接线时，真实记录要求不成立并非通过。无 fixture/注入 seam 的真实案例仍可核；不得用自身回显或作者手填 consumed 字段替代消费者输出。
- [ ] `bash scripts/test.sh plugin/test/report-failed-run-repair-handoff.test.mjs` exit 0 且 tests>0，覆盖修复未就绪/owner未知/源载体缺失或不可读/重判拒绝/重判通过/仍待人或授权；合法 unit4 正控通过，故意错误计数或错误作用域仍拒绝。新进程在无父会话内存条件下重读并得出相同实质状态和 nextAction；重复扫描不新增模型/worker 调用，也不重复创建同一修复承载。link缺失、载体不可读、owner未解析与完整有效关联的取值不同形。
- [ ] 上述测试和 `--check` 分开证明：phase=failed 的 terminal 事件被本链消费，running+死executor 的 interruption/quarantine 仍由原路径判断；needs-human 与明确用户停车不被自动恢复；未完成/未评估与通过不混同。关闭新 link consumer 时 cab602 不再被消费，但旧中断恢复与停车读面正控不变。
- [ ] `--check` 核对实际执行前后原 run.json、attempt/raw、冻结输入、latest 及原评估 body/AC/status 字节/字段不变（关联声明的专属 extra 变更单独列出并保留其余 extra）；全过程零新模型/付费/诊断调用，无发布、无原 run 复活或改成功。测试以调用陷阱、私有副本及非空反例证明这些边界，不以恒零自报证明。

## Definition of Done

真实 cab602 事件已有可核关联、既有修复归属、基于原输入/原回复的重判，以及实现后来自既有 meta 路径的实际消费记录；独立进程可以在原交互会话退出后恢复该链并输出下一步。工程消费与研究/产品质量验收严格分开，不声称整个 Q8 完成。任务体写明代码身份、源/结果 hash、实际命令/退出码、消费轮次、时间窗和正反控制；仅有新 schema、登记行、fixture 绿或会话笔记不算 done。缺实际消费证据则保持未完成，不单方加外部豁免。

## Boundaries

不新增 Goal/AC，不挂靠或放宽 GOAL-933 离线实验，不增加 driver kind、调度循环、模型网关或费用系统；不改 Q8/Goal 验收和依赖，不自动解停任何 needs-human，不把 repair done/重判通过当新调用授权，不重发付费请求，不覆盖历史失败或移动 latest。若下一步确需人裁定/费用授权，只产生绑定到原义务的明确等待项，保留既有人工入口。本任务没有 Q8 完成前置；未来“manager 外部执行归属统一登记”不是本片交付，不在这里顺手扩建。

## Touches

- packages/quay/src/report/run-store/types.ts
- packages/quay/src/report/run-store/run-repair-links.ts (new)
- plugin/scripts/driver-runtime.ts
- plugin/scripts/meta-driver.ts
- plugin/probes/meta-driver.md
- plugin/test/report-failed-run-repair-handoff.test.mjs (new)
- scripts/analysis/report-failed-run-repair-handoff.mjs (new)
- docs/evidence/report-failed-run-repair-handoff.json (new)
- tasks/gap-domain-history-real-project-evaluation.md
- tasks/gap-report-failed-run-obligation-repair-handoff.md (new)

## Verification notes

立案时所有 AC 未勾，验收脚本/实现尚未交付；这不是已执行或已消费的声明。原始回复和冻结数据留在既有授权 runtime 载体，只提交脱敏引用/hash/摘要，不提交私有正文、原始模型思维或秘密。实现时如需额外源码文件，先通过 ABI 明确补 Touches 并核并发 owner，不能擅自改 source codec 或报告发布路径。