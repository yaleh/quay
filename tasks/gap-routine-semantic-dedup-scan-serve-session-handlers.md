---
id: gap-routine-semantic-dedup-scan-serve-session-handlers
title: "semantic-dedup-scan: The two HTTP handlers differ only in which argv
  builder they call and the error label - a pure extract."
status: ready
labels:
  - gap
  - routine-filed
  - semantic-dedup-scan
parent: null
children: []
extra: {}
---
## Finding
The two HTTP handlers differ only in which argv builder they call and the error label - a pure extract.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797523841905` · ts `2026-12-17T16:10:41.905Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|serve-session-handlers`
- 观测符号：`handleNewSession`、`handleResumeSession`
- 涉及文件：
- `packages/quay/src/serve/io/serve-sessions.ts:716`
- `packages/quay/src/serve/io/serve-sessions.ts:734`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract a common POST-body -> spec -> spawn -> JSON handler

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|serve-session-handlers` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-17T16:10:41.905Z

## Resolution
**修掉（extract）**，不是「已有机制在管」。

`packages/quay/src/serve/io/serve-sessions.ts` 现在只有一份 `handleSessionSpawn(req, res, cfg, build, invalidLabel)`：
读 body → 交给该路由自己的 argv builder → 校验失败 400（用该路由自己的 i18n 行）/ 成功 spawn 并回显
`{ok, sessionId, pid, profile, permissionMode}`。`handleNewSession` / `handleResumeSession` 是它的薄包装，
只剩两个合法差异：`newSessionArgs` vs `resumeSessionArgs`、`newSessionInvalid` vs `resumeSessionInvalid`。
`NewSessionSpec` / `ResumeSessionSpec` 收为同一个 `SessionSpawnSpec` 形状（两个名字保留在导出面）。

同一 runId 的姊妹 finding `serve-session-argv-builders` 判 `leave`（两条 argv 按契约**必须**分叉：
`--session-id` 铸造新 id vs `--resume` 续接同一 id，合并会抹掉 AC2 的语义），本任务**不**合并它们。

## Evidence
- 结构读数（`packages/quay/test/serve-sessions-spawn.test.mjs` ①）：spawn+answer 体
  `const { pid } = spawnSession(spec.argv, cfg.workspaceRoot);` 在 `serve-sessions.ts` 中出现 **1** 次
  （修复前 `git show develop:packages/quay/src/serve/io/serve-sessions.ts` = **2** 次），
  `handleSessionSpawn` 声明 **1** 次（修复前 **0** 次）。
- 薄包装读数（②）：`handleNewSession` 7 行、`handleResumeSession` 7 行（修复前 13 / 11 行）；两者均**不含**
  `parsePostBody(` / `spawnSession(` / `writeJson(`，均含 `handleSessionSpawn(`。
- 行为对照（③，真实 `bash` spawn + mock `quay-launch.sh` 写回 argv）：`/sessions/new` 的 argv 含
  `--session-id` 与请求 id、不含 `--resume`；`/sessions/resume` 的 argv 含 `--resume` 与同一 id、
  不含 `--session-id`；两条路由的 400 `reason` 分别等于自己的字典行（en / zh 两态）。
- 负控制（④，硬规则 2 的零计数半边）：同一抽取谓词对不存在的 `handleNoSuchSessionRoute` 返回 `null`；
  mock launcher 未写 argv 文件时按**超时失败**，⛔ 不折成「空 argv ⇒ 通过」。
- 实测：`node --no-warnings --experimental-strip-types --test packages/quay/test/serve-sessions-spawn.test.mjs`
  = **5/5 pass**；`npx tsc --noEmit -p packages/quay` = **exit 0**；`archguard-runner.ts --root .` = **PASS**。
- L_D archguard: valueSccs=0 typeSccs=0 reverseEdges=0 (import-graph-check files=721 edges=2258)
- L_G archguard: cycles=0 (六个 scope 全部 evaluated=true；entities 1482/5985/19/16/4/91)

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `serve-session-handlers`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797523841905`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/serve/io/serve-sessions.ts`
- `packages/quay/test/serve-sessions-spawn.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-serve-session-handlers.md`