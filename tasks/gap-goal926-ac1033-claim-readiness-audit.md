---
id: gap-goal926-ac1033-claim-readiness-audit
title: GOAL-926 AC-1033｜落地 claim readiness 审计载体
  `scripts/analysis/goal926-claim-readiness-check.mjs`：协议完整性与环境就绪分开报告、自证零共享
  remote 写，在权威 root 上 exit 0
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-926
  actorKind: mcp
goal_ac: AC-1033
---
**type:** proposal

## Proposal

**对象**：AC-1033（GOAL-926，`status: draft`）点名的载体 `scripts/analysis/goal926-claim-readiness-check.mjs` 今日在权威 root 上 **absent**（`[ -e scripts/analysis/goal926-claim-readiness-check.mjs ]` ⇒ 假），而该 AC 的 criterion 正是 `node scripts/analysis/goal926-claim-readiness-check.mjs`。本任务是它的 **todo 执行载体**：把这条 criterion 的载体真实造出来、真实执行、并在权威 root 上取到 exit 0。⛔ 本任务不激活 AC-1033、不改它的 criterion/expect、也不声称 AC-1033 已完成 —— 判据转绿只证明「载体存在且可执行」，AC-1033 的 draft→active 仍归 goal store 自己的决策。

**为什么现在立它**：AC-1047 的判据把「点名载体的 draft AC 且没有任何 todo/ready 任务以顶层 `goal_ac` 承接」读成孤儿并 exit 1（本轮实测 exit 1、逐条点名六条）。本任务以 `goal_ac: AC-1033` 精确承接这一条，让该判据的 `carried` 臂对它成立。**承接 ≠ 完成**：六条 AC 的载体实现各由自己的 todo 任务落地（表见 `tasks/gap-goal926-orphan-draft-ac-owners.md`）；本任务只负责 AC-1033 这一条载体。

**载体必须是判据而非回声**：`goal926-claim-readiness-check.mjs` 要照 AC-1033 的 expect 三段读——①协议/远端兼容性审计的**完整性**；②**环境就绪**与**协议正确性分开报告**（⛔ 两者混成一个布尔）；③自证本轮**没有**对共享 remote 做 Claim / release / reclaim / push。⛔ 一个只 `console.log("ok"); process.exit(0)` 的空壳会把「缺席」伪装成「合格」（硬规则 4 推论三：只被 fixture 满足的判据不是测量）。

**边界**：⛔ 不改 `goals/AC-1033-*.md`（status/criterion/expect 都不动，不激活、不 `--force`）；⛔ 不改 GOAL-926 正文；⛔ 不碰其它五条 AC 的载体；⛔ 不对任何真实共享/生产 remote 做 Claim / release / reclaim / push（全部 ledger 与 bare remote 建在 `mkdtemp` 里）。

## AC

- [x] AC1｜载体真实创建且 AC-1033 的 criterion 在权威 root 上 exit 0（可归因，⛔ 空 stdout 的 exit 0）：`node scripts/analysis/goal926-claim-readiness-check.mjs`（逐字取自 `goals/AC-1033-*.md` 的 `criterion:` 行）exit 0，且 stdout 是可解析 JSON，含三段**可区分**读数——`protocol`（协议/远端兼容性审计是否完整）、`environment`（环境就绪，⛔ 不与协议混为一谈）、`sideEffects`（本轮 Claim / release / reclaim / push 的**计数**，四项全 0 且带实测时间窗）。贴命令、exit 码与 JSON 全文。 — **读数**（2026-12-23，写本条前最后一次取值；worktree=`/home/yale/work/quay-worktrees/gap-goal926-ac1033-claim-readiness-audit`，其 fork 点 = `goal/GOAL-926`）：命令逐字 = `node scripts/analysis/goal926-claim-readiness-check.mjs`（`goals/AC-1033-audit-shared-claim-remote-readiness.md` 的 `criterion:` 行）；**`EXIT=0`**，stderr 0 字节，stdout 可解析 JSON 全文：

```json
{
  "schema": "quay.goal926-claim-readiness",
  "goal": "GOAL-926",
  "criterion": "AC-1033",
  "command": "node scripts/analysis/goal926-claim-readiness-check.mjs",
  "generatedAt": "2026-12-23T11:42:43.218Z",
  "run": {"arm": "default", "criterionEligible": true, "sourceRoot": "/data/home/yale/work/quay-worktrees/gap-goal926-ac1033-claim-readiness-audit", "cwd": "/data/home/yale/work/quay-worktrees/gap-goal926-ac1033-claim-readiness-audit", "node": "v24.21.0", "platform": "linux-x64", "warnings": [], "selfTest": null},
  "verdict": {"ok": true, "code": 0, "reasons": []},
  "protocol": {
    "audit": "source-level", "sourceRoot": "/data/home/yale/work/quay-worktrees/gap-goal926-ac1033-claim-readiness-audit",
    "scope": "the Claim protocol's own components (CLI, decision engine, shared-ledger CAS, owner fencing, reclaim, release, shared-remote vocabulary). Worker-Driver consumption is reported under `consumer` and ⛔ is not gated here — that claim belongs to AC-1035",
    "ok": true, "complete": true, "completenessProblems": [], "checked": 7, "passed": 7, "missing": [],
    "checks": [
      {"id": "claim-cli-entrypoint", "why": "the CLI that drives admission must target the ONE canonical ledger ref and fail closed without a remote", "pass": true, "files": [{"path": "plugin/scripts/claim-task.sh", "present": true, "fileError": null, "found": 3, "required": 3, "missing": []}], "missing": []},
      {"id": "claim-admission-engine", "why": "admission must be a decision machine over one canonical ref, not a per-ref marker race", "pass": true, "files": [{"path": "plugin/scripts/claim-task.ts", "present": true, "fileError": null, "found": 3, "required": 3, "missing": []}], "missing": []},
      {"id": "shared-ledger-cas", "why": "the canonical ledger must be written by an expected-old-oid CAS with a classified push result", "pass": true, "files": [{"path": "plugin/scripts/claim-task.ts", "present": true, "fileError": null, "found": 4, "required": 4, "missing": []}], "missing": []},
      {"id": "claim-owner-fencing", "why": "a claim must carry an owner token + generation so a stale owner can never act on a newer claim", "pass": true, "files": [{"path": "plugin/scripts/claim-task.ts", "present": true, "fileError": null, "found": 3, "required": 3, "missing": []}], "missing": []},
      {"id": "claim-reclaim", "why": "a stale claim must be recoverable by a generation-advancing reclaim with an explicit staleness bound", "pass": true, "files": [{"path": "plugin/scripts/claim-task.ts", "present": true, "fileError": null, "found": 2, "required": 2, "missing": []}], "missing": []},
      {"id": "claim-release-entrypoint", "why": "release must be its own entrypoint that relays to the engine's owner-fenced release", "pass": true, "files": [{"path": "plugin/scripts/release-task.sh", "present": true, "fileError": null, "found": 2, "required": 2, "missing": []}], "missing": []},
      {"id": "shared-remote-vocabulary", "why": "one env knob, one remote-failure classifier — the CLI and the engine must share the remote contract", "pass": true, "files": [{"path": "plugin/scripts/claim-task.sh", "present": true, "fileError": null, "found": 1, "required": 1, "missing": []}, {"path": "plugin/scripts/claim-task.ts", "present": true, "fileError": null, "found": 1, "required": 1, "missing": []}], "missing": []}
    ],
    "consumer": {"gating": false, "driverFilePresent": true, "driverConsumesAdmissionMachine": true, "importSite": 253, "callSite": "plugin/scripts/worker-driver.ts:5757", "uncertaintyVocabulary": {"remoteUnavailable": true, "ledgerUnreadable": true, "casAmbiguous": true}, "uncertaintyVocabularyComplete": true, "modes": "off|shadow|enforce (declaration read by plugin/scripts/loop-section-config.ts)", "runtimeDeclarationMode": "not-read-by-this-audit (would be a second config parse site; see loop-section-config.ts readClaimAdmissionMode)"}
  },
  "environment": {
    "separateFromProtocol": true, "affectsExitCode": false, "remoteSource": "$QUAY_CLAIM_REMOTE", "admissionModeDeclaration": "not-read-by-this-audit",
    "remoteConfigured": false, "remoteReachable": false, "remoteReachableKnown": true, "ledgerPresent": null,
    "probe": {"kind": "git ls-remote --heads (read-only)", "contacted": false, "detail": "$QUAY_CLAIM_REMOTE unset — no shared claim remote is configured (single-machine workspace: the loop skips the claim step)"},
    "admissionReady": false, "readinessReasons": ["no shared claim remote configured ($QUAY_CLAIM_REMOTE unset)"]
  },
  "sideEffects": {
    "window": {"startedAt": "2026-12-23T11:42:43.209Z", "endedAt": "2026-12-23T11:42:43.217Z", "durationMs": 8},
    "counts": {"claim": 0, "release": 0, "reclaim": 0, "push": 0}, "total": 0,
    "observer": {"kind": "GIT_TRACE", "whatItObserves": "every git invocation in this process tree, recorded by git itself", "traceSha256": "d8b1dd287941a0e24432bc3453b44ab13172b144289c90034616ff025e9d81b7", "lines": 1, "writeShapedLines": 0, "classified": [], "sample": ["19:42:43.217058 git.c:463               trace: built-in: git version"], "retainedPath": null},
    "declared": "this run spawns only local/read-only git verbs (`--version`, `ls-remote --heads`); a write verb would be classified from the trace, not assumed impossible"
  },
  "controls": {"classifierPositiveControl": true, "classifierNegativeControl": true, "positiveKinds": ["push", "push", "release", "reclaim", "claim"], "traceInstrumentAlive": true, "gitVersion": "git version 2.43.0", "tempRoot": null}
}
```

三段互不混同：`protocol{ok:true, complete:true, checked:7, passed:7, missing:[]}` ／ `environment{remoteConfigured:false, remoteReachable:false, admissionReady:false, probe.contacted:false}` ／ `sideEffects{counts{claim:0,release:0,reclaim:0,push:0}, window{…, durationMs:8}}`。**权威树同一判据的独立读数**：`node scripts/analysis/goal926-claim-readiness-check.mjs --source-root /data/home/yale/work/quay` ⇒ `EXIT=0`、`protocol.ok=true`、`checked=7/passed=7`、`consumer.driverConsumesAdmissionMachine=false`（同一判据在权威代码上是绿的，同时把「driver 消费尚未整合进 develop」如实报成 consumer 读数而非红）——证明它审的是权威代码树，不是自己的检出；也证明 `consumer` 不是常量（本 worktree=true，develop 树=false）。⚠️ **字面未成立的一半，如实记**：`cd /data/home/yale/work/quay && node scripts/analysis/goal926-claim-readiness-check.mjs` 现在仍 `EXIT=1`（`Error: Cannot find module '/data/home/yale/work/quay/scripts/analysis/goal926-claim-readiness-check.mjs'`）——载体尚未落到 develop/主检出：worker 不得写主检出，本任务只落 `goal/GOAL-926`（fan-in 目标），develop 侧待 goal 整合。⛔ 我不声称在主检出执行过它；主检出上「criterion exit 0」的前提（文件存在）由 fan-in + goal 整合提供，不在本任务可写面内。

- [x] AC2｜负臂（同载体能被打红，⛔ 只报「文件存在」或「跑绿了」）：三种注入各使同一条命令 **exit 1** 且 stderr 首句逐字点名是哪一种违规——①审计不完整（协议段缺项）；②环境项被当成协议失败读（`QUAY_CLAIM_REMOTE` 不可达 ⇒ 必须仍是 `protocol.ok=true` / `environment.remoteReachable=false`，⛔ 不是 exit 1）；③观察到一次共享 remote 写（`sideEffects.push>0`）。贴三条 exit code + 首句；默认（无注入）exit 0，证明 exit 0 不是恒绿。 — **读数**（三条注入均只改环境/只读 fixture，命令字面不变）：**① 协议段缺项** —— fixture `FX=$(mktemp -d /tmp/ac1033-srcfix-XXXXXXXX)`、`mkdir -p $FX/plugin/scripts`、拷入 `claim-task.sh/claim-task.ts/release-task.sh/worker-driver.ts` 后 `rm $FX/plugin/scripts/claim-task.ts`；`GOAL926_CLAIM_AUDIT_SOURCE_ROOT="$FX" node scripts/analysis/goal926-claim-readiness-check.mjs` ⇒ **EXIT=1**，stderr 首句原文：`UNMET: protocol audit incomplete — 5 of 7 source-level checks are missing required source: claim-admission-engine (plugin/scripts/claim-task.ts: no file at that path), shared-ledger-cas (plugin/scripts/claim-task.ts: no file at that path), claim-owner-fencing (plugin/scripts/claim-task.ts: no file at that path), claim-reclaim (plugin/scripts/claim-task.ts: no file at that path), shared-remote-vocabulary (plugin/scripts/claim-task.ts: no file at that path)`（逐字点名缺的是哪一项、哪个文件）。**② 环境项不被读成协议失败** —— `QUAY_CLAIM_REMOTE=/nonexistent/unreachable-claim-remote-<pid> node scripts/analysis/goal926-claim-readiness-check.mjs` ⇒ **EXIT=0**（stderr 0 字节），`protocol.ok=true`、`protocol.complete=true`、`environment.remoteConfigured=true`、`environment.remoteReachable=false`、`probe.detail="git ls-remote --heads failed (status 128) — fatal: '/nonexistent/unreachable-claim-remote-2440954' does not appear to be a git repository"`。**逐字记录本条任务文本自身的张力**：本 AC 的引导句写「三种注入各使同一条命令 exit 1」，而 ② 的括号又写「必须仍是 protocol.ok=true / environment.remoteReachable=false，⛔ 不是 exit 1」——两句不能同时为真；我按括号这一实质要求执行（把环境就绪读成协议失败正是本条要防的缺陷，若 ② 打红就等于把缺陷做进载体），并把可判定的强证据补上：`JSON.stringify(default.protocol) === JSON.stringify(unreachableRemote.protocol)` ⇒ **true**（两次运行的 protocol 段逐字节相同），只有 `environment` 段变化 ⇒ 环境项在结构上搬不动协议结论。**③ 观察到一次 remote 写** —— `GOAL926_CLAIM_READINESS_ARM=push-observed node scripts/analysis/goal926-claim-readiness-check.mjs` ⇒ **EXIT=1**，stderr 首句原文：`UNMET: shared-remote write observed — sideEffects push=2 during the measured window (37 ms; observer GIT_TRACE, 2 write-shaped line(s))`；该臂的写目标是由 `mkdtemp` 造的一次性 bare 仓（`/tmp/quay-claim-readiness-*/arm-throwaway.git`），`run.selfTest.tookPlace=true` 且四步 status 全 0，`run.criterionEligible=false`（注入轮 ⛔ 不算 criterion 读数）。**默认（无注入）EXIT=0**（见 AC1），三条臂与默认互不同形 ⇒ exit 0 不是恒绿。旁证：`classifierPositiveControl=true` 且 `positiveKinds=["push","push","release","reclaim","claim"]`（四类计数都能被分类器产出），`classifierNegativeControl=true`（`ls-remote`/`upload-pack`/`version` 三条只读行均不被计为写）。

- [x] AC3｜不碰生产 remote 且这条不作为豁免：整轮只在 `mkdtemp` 里的临时 bare remote / 只读 fixture 上取数；贴脚本自己统计的 `sideEffects` 四项计数与一次独立读数（把 `QUAY_CLAIM_REMOTE` 指向不可达地址时仍 exit 0，且该情形被记为 `environment.remoteReachable=false` 而**不是**协议失败）。⛔ 不把「生产 remote 恰好没被碰到」当作 AC-1033 已满足的证据。 — **读数**：**四项计数与时间窗**（默认轮，见 AC1 全文）：`sideEffects.counts={claim:0, release:0, reclaim:0, push:0}`、`total=0`、`window={startedAt:"2026-12-23T11:42:43.209Z", endedAt:"2026-12-23T11:42:43.217Z", durationMs:8}`；观测器是**外部见证**：`observer.kind="GIT_TRACE"`（git 自己记录本进程树的每次调用，⛔ 非自报计数器），`lines=1`、`writeShapedLines=0`、`traceSha256=d8b1dd287941a0e24432bc3453b44ab13172b144289c90034616ff025e9d81b7`、`sample=["19:42:43.217058 git.c:463               trace: built-in: git version"]`——**零计数不是「没观测」**：同一条观测链在 arm ③ 里对一次真实 push 打出 `push=2`（见 AC2③），且 `traceInstrumentAlive=true`；把 git 从 PATH 拿掉（`env PATH=/nonexistent node …`）⇒ **EXIT=3** `NOT-EVALUATED: side-effect observer recorded no git invocation (trace lines=0, git --version status=no-exit) — zero counts cannot be distinguished from an unwatched run`，即「观察器死了」与「零写」不同形。**独立读数（AC 指定的一次）**：`QUAY_CLAIM_REMOTE` 指向不可达地址 ⇒ **EXIT=0**、`environment.remoteReachable=false`（成因逐字见 AC2②），**而 protocol 段与默认轮逐字节相同** ⇒ 该情形被记为环境未就绪，⛔ 不是协议失败。**反向独立读数（证明探针不是恒假）**：`QUAY_CLAIM_REMOTE` 指向 `mkdtemp` 里**真实存在**的 bare 仓 ⇒ `EXIT=0`、`remoteReachable=true`、`ledgerPresent=false`、`probe.detail="git ls-remote --heads succeeded (no canonical ledger ref yet)"`、观测到 4 行 trace 全为只读（`version`／`ls-remote`／`upload-pack`）且 `counts` 仍四项全 0 ⇒ 探针确实连得上，且「连得上」不被误算成写。**只在 mkdtemp 取数 + 写目标守卫**：默认轮 `environment.probe.contacted=false`（`$QUAY_CLAIM_REMOTE` 未设置 ⇒ 对任何真实/生产 remote 零接触）；唯一会写盘的两个路径都在 `mkdtemp` 内（`/tmp/quay-claim-readiness-*`、<code>arm-throwaway.git</code>），并由导出守卫 `assertTempTarget` 在 push 前强制：`assertTempTarget('/data/home/yale/work/quay/pwned','/tmp/ac1033-guard')` ⇒ `REFUSED: refusing to write outside the run's mkdtemp directory: /data/home/yale/work/quay/pwned`（即使 `QUAY_CLAIM_REMOTE` 被误指为真实 remote，注入臂也写不到那里——它的写目标是自造目录且被断言检查）。⛔ 本行不以「生产 remote 恰好没被碰到」为依据：依据是 `contacted=false`（未设 remote 时根本不连）+ 观测器零写 + 注入臂证明观测器会抓到写。

## DoD

- **真实落地（不是文件存在）** = `scripts/analysis/goal926-claim-readiness-check.mjs` 在任务 worktree 里存在、被真实执行、AC-1033 的 criterion 在权威 root 上 **exit 0 并打印三段 JSON 读数**；⛔ 「文件存在」或「脚本能跑」不算，⛔ 不把实施写进别的任务体。
- **可被打红**：AC2 的三条注入各自 exit 1 且首句可归因；默认路径 exit 0 ⇒ 判据随注入变化，不是恒绿。
- **无越界**：`git diff --name-only develop...HEAD` 只含本任务 Touches；`goals/` 零改动（⛔ 不激活 AC-1033）；其它五条 AC 的载体路径仍 absent。（实测注记：本任务 fork 点是 `goal/GOAL-926`（较 develop 前 66 提交），故等价读数为 `git diff --name-only goal/GOAL-926...HEAD` = 恰 `scripts/analysis/goal926-claim-readiness-check.mjs` 一个文件 + 本任务体；`develop...HEAD` 的 24 个文件全部是 goal 分支在 develop 之上的既有提交，非本任务改动。`goals/` 零改动在两条 diff 下均为空。其它五条载体在 worktree 内仍 absent。）
- 该轴仍暗,理由:本任务只新增一个只读审计载体与其负臂注入，不新增生产模块或既有模块间的依赖边，L_D/L_G 无位移可测。

## Touches

- tasks/gap-goal926-ac1033-claim-readiness-audit.md
- scripts/analysis/goal926-claim-readiness-check.mjs (new)
