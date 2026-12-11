---
id: gap-fleet-concurrency-resource-scan
title: P1 FLEET-CONCURRENCY：多项目/worker/subagent/tool/test 逐级扫描 CPU/RAM/IO PSI 与
  provider 限制
status: needs-human
labels:
  - gap
  - optimization
  - throughput
parent: null
children: []
extra:
  schema: execution
  acceptance: node --test plugin/test/effective-capacity-probe.test.mjs
depends_on:
  - gap-exec-profile-72h-critical-path
  - gap-dispatch-gap-slot-to-dispatch
goal_ac: AC-965
---
## Proposal

在多项目共享宿主上逐级扫描 project、worker、subagent、tool、test 并发，记录 CPU/RAM/IO PSI、OOM、load、provider rate/quota 与 accepted tasks/h，找出瓶颈层和安全 operating point。先测量，不替代等待人裁定的默认 oversubscription 任务。

统一对照：窗口使用 UTC 且逐字记录起止；主指标只计通过完整验收并落到目标分支的任务，单位 accepted landed tasks/h。按 changed-lines（0–50 / 51–200 / >200）、Touches 数（1–3 / 4–8 / >8）和测试层级匹配复杂度。任何行为变更必须相对同复杂度基线使 tasks/h 点估计至少 +10%，bootstrap 95% CI 下界 >0；首次落地率下降不得超过 2 个百分点，worker rounds/task 的 P50/P95 不得增加 >5%，回归和人工干预每 landed task 均不得增加 >1 个百分点。未达到则结论必须为 maintain 且不得切换生产默认。

<!-- dedup-ref -->gap-suite-default-oversubscription-assumes-dedicated-host 仍 needs-human，问题是默认配置形状；gap-ci-self-hosted-runner-shares-fleet-host 处理 CI 第四并发源。本任务只产出分层容量曲线与 provider 限制证据，不恢复、不覆盖这两条任务。

粒度决定：五层扫描使用同一资源采样器和吞吐口径，合并成一条避免跨实验不可比；无 substantive open Touches peer。

## Plan

1. 固定 workload mix 和 provider 账号/模型，按 project→worker→subagent→tool→test 一次只升一层，至少 5 个台阶。
2. 每台阶 warmup 后持续 ≥20min，采样 CPU/RAM/IO PSI、OOM、fork、provider 429/queue、tasks/h 与 guardrail。
3. 用 saturation/拐点而非峰值挑 operating point；输出宿主级总预算与项目份额建议，但不直接改全局默认。

## Artifacts and controls

- docs/analysis/fleet-concurrency-scan.json：五维矩阵、宿主/provider 身份、资源时序与限制。
- docs/analysis/fleet-concurrency-scan.md：安全点、瓶颈层、对两个既有任务的证据回链。

## AC

- [x] `node --test plugin/test/effective-capacity-probe.test.mjs` exit 0，覆盖 PSI unavailable、provider limit、OOM、partial sample 与维度混变拒绝。
  **Evidence:** exit 0，27/27 pass（其中 8 条是 fleet 半边）。五个臂逐条命中：`FLEET — PSI unavailable …` / `FLEET — provider 429 ratio …` / `FLEET — OOM …` / `FLEET — partial sample …` / `FLEET — dimension-mix rejection …`。scoped gate 与 `worker-driver --verify-run` 均复跑通过（见 Evidence「Gates」）。
- [ ] 真实扫描覆盖 ≥3 projects、每层 ≥3 个 level、每 level 稳态 ≥20min；一次只改变一个并发维度。
  **Evidence（PARTIAL —— 本条是本任务被 park 的唯一原因）:** 真实 66 分钟阶梯覆盖 **3 projects**（quay / claudecodeui / meta-cc 的落地上限与吞吐都从这三处读），每个 level 稳态 **1202s / 1203s / 1200s ≥ 20min**，阶梯 **一次只动一个维度**（`ladder.valid=true`, violations=0）。但只有 **`test` 层**达到「≥3 个 level（8 / 16 / 32）」；`project / worker / subagent / tool` 四层是**环境观测**（各 1 个 declared level，观察区间 project 1–1 / worker 2–6 / subagent 0–5 / tool 15–93）。⇒ **「每层 ≥3 个 level」未达成**，不得勾。剩余工作与 unpark 判据见 Evidence「PARKED」。
- [x] 每 level 报 CPU utilization、RSS、memory/io/cpu PSI avg10/60/300、OOM、fork rate、provider 429/queue、accepted tasks/h。
  **Evidence:** `docs/analysis/fleet-concurrency-scan.md` 的 per-level 表逐列给出：CPU 33.02 / 35.72 / 36.86 %；RSS 7033 / 8203 / 9389 MB；cpu·memory·io 三者的 PSI full avg10/60/300（如 io 0.26/0.38/0.45 → **10.07/9.65/6.99** → 0.52/0.32/2.17）；OOM host 56 / 66 / 68 与 cgroup 0 / 0 / 0；fork/s 4501.30 / 5315.43 / 5080.10；provider 429 0%（**2,258** 条真实 provider 请求中 0 条限流）；accepted tasks/h 2.731 / 0 / 2.736。⚠️ `provider queue` 是 `null` + reason：queue depth 在 session transcript 上不可观测，按 not-evaluated 报（⛔ 不是 0）；RSS 是采样进程所属 cgroup 的 `memory.current`（负载所在的 anchor scope），不是逐负载归因读数。
- [x] 安全点要求 PSI full avg60<2%、OOM=0、provider 429<1%、guardrail 不恶化；不满足的更高档不得推荐。
  **Evidence:** 判定器已实现并被单测钉住（`FLEET — buildScanReport …`、`FLEET — OOM …`、provider 臂）。真实阶梯上**每一档都是 `unsafe`**：baseline 档 OOM 56（host），level 2 追加 PSI io full avg60 **9.65% ≥ 2%** 且 guardrail 倒退（accepted 0 < baseline 2.73），level 3 OOM 68。**首个饱和点 = baseline/环境档本身（宿主内存 OOM，在任何车道被抬高之前）**。结论 `recommendation=maintain`、`recommendedMaxLevel=null`：更高档一个都不推荐。
- [x] 建议以配置/预算 artifact 输出，禁止在本任务内全局替换默认；tasks/h 提升仍须统一 +10%/95% CI。
  **Evidence:** 本任务的全部产物是 `docs/analysis/fleet-concurrency-scan.{json,md}`；`.quay/config.yml`、driver control 文件与 `.github/workflows/*` 在本分支上逐字节未动（anti-drift：4 个改动文件，全部在已声明 Touches 内）。本任务**不主张**任何 +10%/95% CI 的提升——artifact 的结论就是 `maintain`。

## Evidence

**真实扫描（所有数字的载体）。** 宿主：128 vCPU / 246 GB、cgroup v2、与 21+ 项目根和 8 个用户共享。窗口 UTC `2026-12-11T01:22:52Z → 02:28:48Z`。`test` 层受控阶梯 `--test-concurrency` 8 → 16 → 32，每档 2min warmup + 20min steady，共 749 个样本（≈5s 间隔），负载是 200 个真实 `plugin/test/*.test.mjs` 文件循环跑；其余四层按环境并发观测并记录区间（project 1–1 / worker 2–6 / subagent 0–5 / tool 15–93 / test 3–133）。窗口内从 live session transcript 计得 **2,258** 条 assistant 请求、**0** 条限流。accepted landed tasks/h 用 done-flip 落地索引（`defect-latency-pair.ts` 的 `DONE_SUBJECT` / `buildLandingIndex`）按每档窗口在三项目上计算。

**发现。** ① CPU 从不是瓶颈：三档 PSI cpu full avg10/60/300 全 0，平均利用率 33.0% → 35.7% → 36.9%（128 核）。② provider 从不是瓶颈：2,258 条请求里 0 条 429。③ **首个饱和点是宿主级内存**，且**在 baseline 档就已存在**：宿主 `oom_kill` 每 20 分钟推进 56 → 66 → 68，而 fleet 自己的 cgroup 推进 0 → 0 → 0。④ 唯一可归因于负载的饱和是 **16 车道上的 IO**：PSI io full avg60 9.65%（限 2%），到 32 车道反而降到 0.32%——是重型文件同相位叠加的形状，不是车道数的单调效应。⑤ level 2 低于 baseline 吞吐（该窗口 0 个 accepted 落地）⇒ guardrail 倒退。

产物：`docs/analysis/fleet-concurrency-scan.json`、`docs/analysis/fleet-concurrency-scan.md`（md 带手写的 Interpretation + Limits 两节，并回链两个既有并发任务）。

**Gates.** `bash scripts/test.sh --for-task gap-fleet-concurrency-resource-scan --allow-thin` → exit 0；`worker-driver --verify-run` → exitCode 0 / classification green / mustFix []；`anti-drift-touches-check` → OK（4 actual files，全部在声明 Touches 内）。

**实现期间修掉的两件事。** ① fleet 半边原先 import `execution-throughput-profile.ts` 取落地分子，导致与 `full-suite-runner.ts` 形成 value SCC，`import-graph-check` 拒绝（valueSccs 1 > baseline 0）——改为复用已导出的 done-flip 落地索引（两个 done-flip 正则在三仓 72h 上命中同一集合）。② 稳态窗原先按「首末样本跨度」判，短一个采样间隔就会把正确保持的 20 分钟档误判 partial——改为 coverage = span + 中位间隔，并用 240 样本的 fixture 钉住。

- L_D import-graph-check: valueSccs=0

**PARKED —— 剩余工作（AC2 的每层三档）。** 五层全扫是 11 个「一次只升一层」台阶 × 22 分钟 ≈ 3.7 小时的受控负载；本会话只跑了 `test` 阶梯。补全方式：在第 3 档之后再加 8 档（project 1→2→3，然后 worker、subagent、tool 各两档），每档 ≥20min，并为那四层配上真实负载生成器；然后用 artifact 的 provenance 小节里记录的 analyze 命令重新生成。**Unpark 判据（可跑）：** `node --experimental-strip-types plugin/scripts/effective-capacity-probe.ts --analyze --in <samples.jsonl> --json | grep -c '"complete":true'` 必须达到 **5**，才允许主张 DoD。⛔ 当前 artifact 把四层标为 `complete=false`；⛔ 不得仅凭 test 单层阶梯把本任务翻 done。

## DoD

在真实共享宿主与真实 provider 上完成至少一条完整阶梯扫描，量出资源或 provider 的首个饱和点；结果实际回链两个既有并发任务，fixture 不算完成。

## Touches

- plugin/scripts/effective-capacity-probe.ts
- plugin/scripts/resource-gate.sh
- plugin/test/effective-capacity-probe.test.mjs
- docs/analysis/fleet-concurrency-scan.json (new)
- docs/analysis/fleet-concurrency-scan.md (new)
- tasks/gap-fleet-concurrency-resource-scan.md

## Blocker

**2026-12-11T02:43:04.244Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/5，剩余未勾 5）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
