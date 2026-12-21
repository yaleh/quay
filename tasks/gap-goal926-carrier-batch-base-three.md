---
id: gap-goal926-carrier-batch-base-three
title: GOAL-926 的三条基础载体（AC-1034 identity / AC-1035 admission / AC-1036 fence）先落地并逐条激活
status: ready
labels:
  - gap
  - test
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-926
  actorKind: mcp
---
**type:** proposal

## Proposal

GOAL-926 的九条判据 AC-1033..AC-1041 仍是 draft，九个 criterion 载体今天全部 absent；`criterion-capability.ts` 的 `uncertifiable-executed-artifact` 因此每轮拒绝 draft→active。先落最基础的三条载体，让 AC-1034/1035/1036 各自可激活；后续 lease/settlement（1037/1038）与 shadow/multicheckout（1039/1040/1041）再分批。⛔ 不用新增 AC、放宽证据门槛或手工激活判据载体不存在的 AC 来消除 insufficient。

## AC

- [x] AC1｜三条载体存在且可执行：`plugin/test/worker-claim-identity.test.mjs`、`plugin/test/worker-claim-admission.test.mjs`、`plugin/test/claim-fenced-landing.test.mjs`；各自 `node --test` exit 0，且 AC-1034/1035/1036 的 criterion 从 goals 读出后逐条 exit 0。 — 读数（本任务 worktree 内逐条跑）：identity exit 0（tests 4 / pass 4 / fail 0）、admission exit 0（tests 5 / pass 5 / fail 0）、claim-fenced-landing exit 0（tests 4 / pass 4 / fail 0）；从 `goals/` 读出的三条 criterion 逐字即上述 `node --test <path>` 命令，逐条运行同样 exit 0。三条记录的能力读数均 `capability=read-only / code=null / rules=[]`。⚠️ 载体 pin 的是三条 AC 所依赖的基础契约（`plugin/scripts/claim-task.ts` 的 admission/identity/generation 判定）；Worker Driver 与 fan-in 尚未消费 Claim identity —— 这是 `claim-fenced-landing` AC-1036/d 的 inventory 读数（含正向控制），本任务不声称该接线已存在。
- [x] AC2｜负臂可打红：三条 criterion 各自至少一个具名负控（同 task 两个 owner / 重叠 Touches 同时获准 / 旧 generation 晚到 landing），逐臂贴 exit 1 与 stderr 首句；⛔ 只报「全部通过」。 — 逐臂读数（每条均 exit 1）：① identity `QUAY_CLAIM_IDENTITY_NEGATIVE_ARM=1 node --test plugin/test/worker-claim-identity.test.mjs`，首句 `AssertionError [ERR_ASSERTION]: NEGATIVE-ARM identity (same task, two owners): a pre-reclaim owner must NOT match the current attempt`；② admission `QUAY_CLAIM_ADMISSION_NEGATIVE_ARM=1 node --test plugin/test/worker-claim-admission.test.mjs`，首句 `AssertionError [ERR_ASSERTION]: NEGATIVE-ARM admission (overlapping Touches both admitted): the overlapping candidate must be refused`；③ landing `QUAY_CLAIM_LANDING_NEGATIVE_ARM=1 node --test plugin/test/claim-fenced-landing.test.mjs`，首句 `AssertionError [ERR_ASSERTION]: NEGATIVE-ARM landing (old generation late landing): the previous generation must not land`。默认（无该 env）三文件均 exit 0，故负臂不是恒红。
- [x] AC3｜逐条激活：三条 AC 从 draft→active 各落一条 goal statusLog；激活后 `quay goal check --staleness` 不再把这三条读作 `uncertifiable-executed-artifact`。贴 statusLog 与 capability 读数。 — statusLog 各一条（经 `quay goal write <id> --status active`，goal store 写入）：AC-1034 `{at: 2026-12-21T17:35:06.759Z, from: draft, to: active, actor: goal-cli}`；AC-1035 `{at: 2026-12-21T17:35:10.543Z, from: draft, to: active}`；AC-1036 `{at: 2026-12-21T17:35:11.491Z, from: draft, to: active}`。capability 读数（同一 `judgeCriterionCapability`，criterion 逐字取自三条 goal 记录）：三条均 `capability=read-only, code=null, rules=[]` ⇒ 不再命中 `uncertifiable-executed-artifact`。旁证（不冒充干净）：`quay goal check --staleness` 仍把 GOAL-926 列入 `notEvaluated`，原因是其余六条载体（AC-1033/1037..1041）仍 absent；这三条本身已不再是 uncertifiable。
- [x] AC4｜未越界：不改 AC-1037..AC-1041 的载体；不改 GOAL-926 退出条件；`git diff --name-only develop...HEAD` 只含本任务 Touches。 — `git diff --name-only develop...HEAD` = 6 个文件，全部在 Touches：三条 goal 记录（仅 `status: draft→active` + 新增 `activatedAt`/`statusLog`/`fidelity`）与三个新 test 文件；`goals/AC-1037..AC-1041-*.md` 与 `goals/GOAL-926-*.md` 不在 diff 中（`git diff --stat develop...HEAD` 只列这 6 个文件）。`anti-drift-touches-check.ts --merge-target develop` ⇒ `ANTI-DRIFT OK: 6 actual file(s), all within declared Touches`。任务文件本身经 Provider ABI 提交，不在 worktree diff 内。

## DoD

真实落地 = 三个载体在 goal 分支上真的存在并可执行，三条 AC 各自被 goal store 激活，且负臂能打红。测试文件存在或「绿了」不算。

- 该轴仍暗,理由:本任务只新增三个 plugin/test carrier 并激活三条 goal 记录，不新增/移动生产模块或依赖边（测试只 import 既有 `plugin/scripts/claim-task.ts`），L_D/L_G 无位移可测。

## Touches

- tasks/gap-goal926-carrier-batch-base-three.md
- plugin/test/worker-claim-identity.test.mjs (new)
- plugin/test/worker-claim-admission.test.mjs (new)
- plugin/test/claim-fenced-landing.test.mjs (new)
- goals/AC-1034-propagate-unique-attempt-and-claim-identity.md
- goals/AC-1035-gate-worker-driver-spawn-on-claim-admission.md
- goals/AC-1036-fence-fan-in-by-claim-generation.md
