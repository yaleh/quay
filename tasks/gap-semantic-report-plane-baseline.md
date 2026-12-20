---
id: gap-semantic-report-plane-baseline
title: 记录角色分离前后的 no-behavior-change 基线（prompt/schema/cache 身份）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  goal: GOAL-923
  schema: execution
depends_on:
  - gap-semantic-extractor-role
  - gap-report-synthesizer-role
goal_ac: AC-1014
---
## Proposal

GOAL-923 的 Phase 1 只做身份、provenance、控制面与行为一致性，不改模型。为了让「行为不变」可核，本任务记录一次角色分离前后的对照基线：同一批 section 的 extraction 调用、同一次 report map/reduce 调用，在 prompt 字符数、schema、cache object IDs、citation 校验结果上应完全一致；新增的只有 `job`/`role`/`declaredModel`/`transport` 字段。基线用 replay/fixture，不调用真实模型。

## Plan

1. 在角色切换前（T2/T3 落地前）用 fake launcher 录一份基线：N 个 section 的 prompt chars、prompt schema、期望 payload schema、cache object 身份、report map/reduce 的 citation 输入。
2. 把基线写进 `plugin/test/fixtures/semantic-report-plane-baseline.json`（脱敏、无真实模型输出）。
3. 新增 `plugin/test/semantic-report-plane-baseline.test.mjs`：角色切换后重放同一输入，断言 prompt/schema/cache 身份/citation 输入与基线逐字段相等；只允许新增 provenance 字段。
4. 负臂：改一个 prompt 字符或一个 object ID 会让测试红，证明基线不是恒真。
5. 不调用真实模型；不改生产代码。

## Acceptance Criteria

- [x] `node --test plugin/test/semantic-report-plane-baseline.test.mjs` exit 0；测试断言角色切换前后的 prompt chars/schema/cache object IDs/citation 输入逐字段相等，且 provenance 字段是唯一新增。
- [x] 负臂（改一个 prompt 字符或一个 object ID）使同一测试红。

## DoD

- [x] 基线 fixture 与测试文件随 T1–T3 同分支落地；测试在角色切换后仍绿。
- [x] 任务体 Evidence 记录基线读数与负臂读数；不调用真实模型。
- [x] 不修改生产代码；不改变模型、prompt、schema、cache namespace。

## Evidence

本轮（2026-12-21，worktree `/data/home/yale/work/quay-worktrees/gap-semantic-report-plane-baseline`；零真实模型调用：extraction 只注入 `spawnFn`，report 只注入 adapter 的 `spawn`，两条启动 argv 仍由真实 `launchArgv` / 真实 adapter 构造）。

- 载体：`plugin/test/fixtures/semantic-report-plane-baseline.json`（基线，workspace-scope 归一化 —— scope 是「哪个检出」的身份而非行为读数，归一化后基线不绑临时路径）+ `plugin/test/semantic-report-plane-baseline.test.mjs`（7 arms）。
- AC1 实测：`node --test plugin/test/semantic-report-plane-baseline.test.mjs` → 7/7 pass，exit=0。before/after 两臂逐字段相等 —— extraction：6 条 prompt，chars=885,881,887,885,881,887（sha256 逐条相等），promptSchema=`quay-task-semantic-extract-prompt/v1`，payload schema=`claims,entities,openQuestions,summary,version`，version=`quay-task-semantic-extract/v1`，6 个 cache object 的归一化内容地址（`sha256:26ba260b…`,`sha256:3a21a097…`,`sha256:816baebe…`,`sha256:0ab4081d…`,`sha256:25845e0c…`,`sha256:836a5023…`）；report：`map:0`=1088 chars、`reduce:L1:0`=808 chars，shard inputKey=`45e6f184…`/`37b002ad…`，6 条 citation 输入（scope 归一化 sectionKey/objectId），citation 校验 evaluated=true、checked=6、valid=6、invalid=0。
- 「provenance 是唯一新增」实测：extraction round manifest 的 16 个 core keys 完全一致，唯一新增字段 `provenance`（键集 `declaredModel,job,role,transport`，值 `{job:"semantic-extraction",role:"semantic-extractor",declaredModel:null,transport:"replay"}`）；report attempt record 的 17 个 core keys 完全一致，唯一新增 `declaredModel,job,role`。调用面唯一差异是启动身份：extraction argv `-n quay-meta-driver`→`-n quay-semantic-extractor`（其余 token 逐字相同），report host argv `--role task-worker`→`--role report-synthesizer`（其余 token 逐字相同）。
- 「切换前」的取得方式（T2/T3 已落地，不能回放旧树）：before 臂跑同一个生产调用路径、只把旧 role 名传给 launcher（本 fixture 的 profiles.yml 同时声明两组 role，且 `llm-default` 逐字镜像 `worker-default`），A2/A4 证明行为读数相等；carrier 侧新增由 A3/A5 的键集差单独钉住。若切换动过 prompt/schema/cache 身份/citation 输入，A2/A4 会红。
- AC2 负臂实测（把同一个测试跑红）：把基线 `extraction.prompts[0].chars` 改 1（885→886）⇒ exit=1，A2 失败并具名 `prompts.0.chars`；把 `report.citationInputs[0].normalizedObjectId` 改 1 个 hex 位 ⇒ 同一次 exit=1，A4 失败并具名 `citationInputs.0.normalizedObjectId`。恢复基线后 7/7 绿。另有端到端负臂 A6：把某个 section 正文改 1 个字符 ⇒ 同一比较器具名 `prompts.*` 与 `objects.*.normalizedObjectId`（读数是输入的函数，不是常量；硬规则 2/4）。
- DoD 实测：基线 fixture 与测试在包含 T1–T3 的 `task/gap-semantic-report-plane-baseline` 分支落地、角色切换后仍绿；零真实模型调用；`git diff develop --stat` 只有 2 个新增文件（生产代码零改动），模型/prompt/schema/cache namespace 未改。
- scoped gate 实测（merge develop 后在本 worktree）：`scripts/test.sh --for-task gap-semantic-report-plane-baseline --allow-thin` → exit 0（本文件 7/7）；`registry-bare-filename-scan --check` → PASS；`anti-drift-touches-check --merge-target develop` → OK（2 actual files，均在 Touches 内）。

## Dark axis (ADR-007)

- L_D import-graph-check: files=756, edges=2392, valueSccs=0, typeSccs=0, reverseEdges=0, kernelChecked=true, retiredShimHits=0, gateLayerViolations=0
- L_G archguard-runner: scopes=6, entitySccCount=0, directoryCycleCount=0, verdict=PASS

## Touches

- plugin/test/semantic-report-plane-baseline.test.mjs (new)
- plugin/test/fixtures/semantic-report-plane-baseline.json (new)
- tasks/gap-semantic-report-plane-baseline.md