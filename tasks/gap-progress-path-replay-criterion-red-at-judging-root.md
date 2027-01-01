---
id: gap-progress-path-replay-criterion-red-at-judging-root
title: AC-1118 的 replay 判据在求值根仍 exit 3：批次内 evaluations.jsonl 与批次作用域修法都只在未落地的
  worktree 里
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-progress-path-independent-evaluation
goal_ac: AC-1118
---
## Proposal
**求值根（`/data/home/yale/work/quay`，author 检出）上 AC-1118 的判据现在 exit 3 NOT-EVALUATED，不是 0 也不是 1。** 实测（2027-01-01，只读，本轮立案轮次）：

```
node experiments/progress-path-repair/check.mjs --claim replay --batch batch-r5b-20270101
→ state: NOT-EVALUATED, exit 3
→ carrier: experiments/progress-path-repair/batches/batch-r5b-20270101/replay-records.jsonl [ok]
→ dependencies: corpus=PASS
→ missing: evaluations.jsonl（独立 judge 输出未交付：16 条已执行 run 待评）
→ readings: runs=16 receipts_complete=16 run_verified_source_bindings=64 judge_inputs=16
   judge_inputs_bound=16 judge_outputs=0 judge_outputs_bound=0 judge_missing_outputs=16
   batch_approval_verified=true research_model_calls=16 burned_model_calls=0
   total_model_calls=16 batch_call_limit=32 within_call_limit=true
```

**同一条命令在 `gap-progress-path-independent-evaluation` 的 worktree 里（branch head fb87a6856 + 未提交改动）是 exit 0 PASS**：`judge_outputs=16 / judge_outputs_bound=16 / judge_missing_outputs=0 / judge_self_evaluations=0 / reasons=[] / missing=[]`。

⇒ 实质证据已经跑出来了（16 条四臂真实运行、16 份 receipts 完整、64 条可核来源绑定、批次授权可核、16 ≤ 32 在限内、0 烧损），**但它在求值根上是缺席的**，而且缺的是两件不同的东西：

1. **载体缺席。** `experiments/progress-path-repair/batches/batch-r5b-20270101/evaluations.jsonl`、`experiments/progress-path-repair/evaluations.jsonl`、`experiments/progress-path-repair/evaluate.mjs`、`plugin/test/progress-path-evaluation.test.mjs` 在求值根全部不存在（`git cat-file -e develop:<path>` ⇒ `does not exist in 'develop'`；主检出同样没有）。它们在未落地的 worktree 里：`git -C <worktree> diff --name-status develop...HEAD` ⇒ `A/A/A/A` + `M plugin/test/progress-path-replay.test.mjs`。
2. **判据本身在求值根上还没修。** root `experiments/progress-path-repair/check.mjs:251` 的 `BATCH_SCOPED_CARRIERS` 仍是 4 项（`replay-records.jsonl / replay-preflight.json / judge-inputs.jsonl / replay-raw`），**不含 `evaluations.jsonl`**；worktree 版本是 5 项（含）。后果不是「读不到」而是「读错批」：一旦根上有了 `evaluations.jsonl`，批次作用域会把它当共享冻结依赖从**父根**读 ⇒ 用 `batch-r5-20261231`（诊断批次，22 = 16 + 6 > 16，永久只作诊断材料）那 16 条评价去判 `batch-r5b-20270101`；而 `evaluation` claim 按 `event_id/arm` 索引、两批的 16 个 key 逐个重合 ⇒ **静默判绿**，输出里没有任何字段能看出读了另一批。

**为什么先前 5 个 claiming AC-1118 的任务都 done 而判据仍红——这次不是「修好了又坏」，是从来没在求值根上验过。** `gap-progress-path-policy-adapters`(R3)、`gap-progress-path-isolated-harness`(R4)、`gap-progress-path-replay-experiment`(R5)、`gap-progress-path-replay-compliant-batch-separation`(R5b)、`gap-meta-call-goal-933-r5b-ac-1118` 记录的判据读数，全部取自**各自 worktree**（worktree 内的 `check.mjs` + worktree 内的载体）。没有一个在落地之后回到求值根复跑这条命令。而 AC 的成立只按求值根判（goal-driver 以 `resolveCriterionRoot` 派生的 cwd 执行判据）⇒「worktree 绿」是代理量，「求值根绿」才是直接量（硬规则 4b）。这五个任务同时证明了另一件事：它们的 done 与这条 AC 的真之间没有任何机械联系。

<!-- dedup-ref --> 粒度决定（`task-granularity-advice.ts` 的 `peers[]`）：与在飞的 `gap-progress-path-independent-evaluation` 在 4 个实质文件上重叠（`check.mjs` / `evaluate.mjs` / `evaluations.jsonl` / `batches/batch-r5b-20270101/evaluations.jsonl`）。**分开立案，不并入它**：① 它承载的是 AC-1120（独立评价与消融），本条承载 AC-1118，两者的验收对象不同——AC-1120 判「评价内容与独立性」，AC-1118 判「判据在求值根上可判真」；② 它当前正在执行（worker 在跑，已有 2 次 exited-not-landed），把 AC-1118 的读数并入它会让 AC-1118 再次没有任何自己的执行器——这正是驱动本轮立案的成因；③ 本任务不改评价内容，只在它落地之后做求值根复判与批次作用域负控，写上 `depends_on` 以免两边同时改同一批文件。

## Plan
1. **先取现场读数（只读，不动任何东西）**：求值根的判据全文（state / exit / missing / readings）、`git cat-file -e develop:<四个载体>` 的结果、root 与 worktree 两份 `BATCH_SCOPED_CARRIERS` 的行号与内容、worktree 的 `git diff --name-status develop...HEAD`。全部写进任务体，作为「前」读数。
2. **等 `gap-progress-path-independent-evaluation` 落地**（`depends_on` 已声明，它拥有评价载体与批次作用域修法）。它落地后第一件事是**复跑判据**，⛔ 不要重写评价、⛔ 不要重造 `evaluate.mjs`、⛔ 不要改 `protocol.json` 的 schemaVersion。
3. **若它落地了但缺件：只做落地，不做重新实现。** 从它的分支按 sha256 取回四个载体与 `check.mjs` 的批次作用域改动（`evaluations.jsonl` 进 `BATCH_SCOPED_CARRIERS`，`carrierRootFor` 随之把它指到批次目录），把取回件的 sha256 与来源分支 commit 写进任务体。⛔ 不得顺手改动任何记录内容来「帮助」判据变绿。
4. **本任务 worktree（已 merge develop）上重跑判据**：必须 exit 0 且 `runs=16 / receipts_complete=16 / judge_inputs_bound=16 / judge_outputs_bound=16 / judge_missing_outputs=0 / judge_self_evaluations=0 / research_model_calls=16 / burned_model_calls=0 / total_model_calls ≤ batch_call_limit / within_call_limit=true / batch_approval_verified=true / reasons=[] / missing=[]`；readings 全量贴进任务体（⛔ 不得只写「已通过」）。
5. **三条具名负控，全部做在离线副本上**（⛔ 不动真载体；每条都要附实际输出与退出码）：
   a. 删掉批次目录的 `evaluations.jsonl` ⇒ 必须 exit 3（NOT-EVALUATED）且 `missing` 具名它；⛔ 不得退回父根那份、⛔ 不得 PASS。
   b. 把一条评价的 run 回绑 id 改成不存在的 run ⇒ exit 1 RED 且 `judge_missing_outputs=1`（`JUDGE-OUTPUT-DANGLING` 具名该 run）。
   c. 批次 `replay-records.jsonl` 与**父根**的 `evaluations.jsonl` 同时存在（父根那份属于 `batch-r5-20261231`）⇒ 判定必须只读批次目录那一份，`judge_outputs` 计数不得来自父根。这一条正对着 root `check.mjs:251` 缺 `evaluations.jsonl` 时会静默判错的方向。
6. **负控要留在测试里**：a/b/c 三条必须在 `node --test plugin/test/progress-path-*.test.mjs` 里有对应的具名用例。若落地后的测试已经覆盖某条（`gap-progress-path-independent-evaluation` 自报覆盖了 a 与 c 两个方向），**实测复跑、指名那条用例并贴它的输出**，⛔ 不重写别人的用例；缺哪条补哪条。
7. **收尾**：`bash scripts/test.sh --for-task gap-progress-path-replay-criterion-red-at-judging-root --allow-thin` 绿；`anti-drift-touches-check` 无越界；ADR-007 暗轴记账（一个数值 L_D 读数，或「该轴仍暗,理由:…」）。

## 现场读数（前 / 后）与 5 个 done 的缺口

**前读数**（2027-01-01 立案轮次，求值根 `/data/home/yale/work/quay`，只读；原文见 Proposal）：

```
node experiments/progress-path-repair/check.mjs --claim replay --batch batch-r5b-20270101
→ state: NOT-EVALUATED   exit 3
→ dependencies: corpus=PASS
→ missing: evaluations.jsonl（独立 judge 输出未交付：16 条已执行 run 待评）
→ readings: runs=16 receipts_complete=16 run_verified_source_bindings=64 judge_inputs=16
            judge_inputs_bound=16 judge_outputs=0 judge_outputs_bound=0 judge_missing_outputs=16
            batch_approval_verified=true research_model_calls=16 burned_model_calls=0
            total_model_calls=16 batch_call_limit=32 within_call_limit=true
```

**同一前态的可复现重建**（本轮实测；离线副本里拿掉两份评价载体与 `evaluate.mjs`、其余逐字节保留，⛔ 未动真载体）
—— 判定与前读数逐字段相同，说明前读数既是真的、也是可复现的：

```
$ node <tmp>/experiments/progress-path-repair/check.mjs --claim replay --batch batch-r5b-20270101 \
      --repo-root <tmp> --carrier-root <tmp>/experiments/progress-path-repair
state: NOT-EVALUATED
EXIT=3
missing:
  - evaluations.jsonl (独立 judge 输出未交付：16 条已执行 run 待评 —— 缺值 = 未查，⛔ 不得用「跑完了」冒充「被独立评价了」)
readings: research_model_calls=16 burned_model_calls=0 total_model_calls=16 batch_call_limit=32
          within_call_limit=true batch_approval_verified=true runs=16 receipts_complete=16
          judge_inputs=16 judge_inputs_bound=16 judge_outputs=0 judge_outputs_bound=0 judge_missing_outputs=16
```

**后读数**（本轮；worktree `gap-progress-path-replay-criterion-red-at-judging-root`，已 merge develop；同一条命令）
—— `RESULT PASS`，`exit 0`：

```
readings:
  research_model_calls: 16
  burned_model_calls: 0
  total_model_calls: 16
  batch_call_limit: 32
  within_call_limit: true
  batch_id: "batch-r5b-20270101"
  batch_role: "research"
  batch_role_source: "default"
  batch_approval_verified: true
  accounting_source: "persisted-runner-report-not-independent-billing-proof"
  runs: 16
  events: 4
  run_complete_four_arm_events: 4
  batches: 1
  run_verified_source_bindings: 64
  run_unverified_private_bindings: 0
  run_receipts: 16
  receipts_complete: 16
  denied_side_effects: 0
  denials_before_effect: 0
  non_causal_simulations: 0
  cleanup_bound: 16
  driver_starts: 0
  workspace_outside_repo: 16
  declared_arms: ["B0","B1","P0","P1"]
  declared_versions: {"B0":"b0-current-mechanism-v1","B1":"b1-blocking-path-checklist-v1","P0":"p0-path-repair-v1","P1":"p1-path-repair-effect-feedback-v1"}
  policy_records: 16
  policy_events: 4
  complete_four_arm_events: 4
  expected_runs: 16
  per_run_budget: {"batch_id":"batch-r5-20261231","wall_clock_limit_ms":900000,"max_model_calls":1,"max_tool_calls":10}
  feedback_entries: 6
  feedback_rejected_from_future: 0
  reference_marker_hits: 0
  synthetic_record_seen: false
  verified_source_bindings: 16
  unverified_private_bindings: 0
  run_receipt_branch: "declared"
  runner_stages: 9
  runner_receipt_fields: 13
  runner_late_keys: 14
  runner_reference_marker_keys: 12
  judge_branch: "declared"
  judge_input_carrier: "judge-inputs.jsonl"
  judge_output_carrier: "evaluations.jsonl"
  judge_inputs: 16
  judge_outputs: 16
  judge_inputs_bound: 16
  judge_outputs_bound: 16
  judge_self_evaluations: 0
  judge_scope: "executed-runs"
  judgeable_runs: 16
  judge_missing_outputs: 0
negative-controls:
  - fixture-self-satisfaction: enforced
  - self-reported-verdict: enforced
  - future-leakage: enforced
  - empty-or-plan-only: enforced
RESULT PASS
```

（`state=PASS / exit=0 / reasons=[] / missing=[]`。）

**求值根对照（AC4）**：在 `/data/home/yale/work/quay` 上跑同一条命令 ⇒ `exit 0`；把
`state / exit / reasons / missing / readings / dependencies` 逐字段比对 ⇒ `identical: true`（**53 个 readings 字段逐个相同**）。
唯一差异是 `carrier.path` 的绝对路径前缀（worktree 路径 vs 主检出路径）—— 那是**检出位置**，不是读数。
AC4 括号里的「须在本次改动合入 develop、主检出同步之后才可能读到」被**依赖任务的落地**提前满足了：
`gap-progress-path-independent-evaluation` 已由 driver 机械 fan-in 落在 develop（`f10ebb770`，四个载体与
`BATCH_SCOPED_CARRIERS` 的修正随之进入 develop；主检出 `91b389cd2` 与之同头）。所以本条按**实测读数**判真，
不是「待外部」在等；本任务自己的改动只新增一条测试用例、不触碰判据与载体，故合入前后这条读数不变。

**为什么先前 5 个 done 的 AC-1118 claim 没有让它成立**：`gap-progress-path-policy-adapters`(R3)、
`gap-progress-path-isolated-harness`(R4)、`gap-progress-path-replay-experiment`(R5)、
`gap-progress-path-replay-compliant-batch-separation`(R5b)、`gap-meta-call-goal-933-r5b-ac-1118` —— 这五个任务立案时
都是 `done`，而同一时刻求值根上的同一条命令是 `exit 3`（上面的前读数）。两者不可能同时为真，除非它们的读数
**不是从求值根取的**：它们记录的判据读数全部来自**各自的 worktree**（worktree 内的 `check.mjs` + worktree 内的载体），
落地之后没有任何一个回到求值根复跑这条命令。AC 的成立只按求值根判（goal-driver 用 `resolveCriterionRoot` 派生的
cwd 执行判据）⇒「worktree 绿」是**代理量**，「求值根绿」才是**直接量**（硬规则 4b）；五个 done 与这条 AC 的真之间
没有任何机械联系。本轮补这条缺口的办法不是再加一条 worktree 读数，而是：① 在求值根上直接测（后读数 + 逐字段对照）；
② 把「读错批」这个方向做成**测试里的可执行负控**（AC2 那条用例），这样下一次的「绿」不再依赖谁记得复跑。

**负控 a（删批次评价载体 ⇒ exit 3，⛔ 不退回父根）**：离线副本；父根仍留着 `batch-r5-20261231` 的 16 条（污染源在位）：

```
$ node check.mjs --claim replay --batch batch-r5b-20270101 --json --repo-root <tmp> --carrier-root <tmp>/experiments/progress-path-repair
EXIT=3
state: NOT-EVALUATED    reasons: []
missing: ["evaluations.jsonl (独立 judge 输出未交付：16 条已执行 run 待评 —— 缺值 = 未查，⛔ 不得用「跑完了」冒充「被独立评价了」)"]
readings: runs=16 receipts_complete=16 judge_inputs_bound=16 judge_outputs=0 judge_outputs_bound=0 judge_missing_outputs=16
          batch_scope: {layout: "batch-dir", batch_id: "batch-r5b-20270101"}
```

**负控 b（一条评价回绑到不存在的 run ⇒ exit 1、judge_missing_outputs=1）**：离线副本，只改一条评价的
`source_refs[carrier-record].id`（`…::B0::batch-r5b-20270101` → `run:not-a-record`）：

```
$ node check.mjs --claim replay --batch batch-r5b-20270101 --json …
EXIT=1
state: RED    reason_codes: ["JUDGE-OUTPUT-DANGLING"]
detail: evaluations.jsonl 指向不存在的 run run:not-a-record
readings: judge_outputs_bound=15 judge_missing_outputs=1
```

**负控 c（批次与父根两份评价同时存在 ⇒ 只读批次目录那一份）**：见 a（`judge_outputs=0`，⛔ 不是父根的 16）
与下面 AC2 那条具名用例 —— 同一份现场跑两臂：当前 5 项名单 ⇒ `judge_outputs=0` / exit 3；把分类退回修之前的
4 项名单（只在离线副本上改）⇒ `judge_outputs=16` + 16 条 `JUDGE-OUTPUT-DANGLING`，即它**真的**读了父根。

**AC2 的具名用例（`node --test plugin/test/progress-path-*.test.mjs`，本轮实跑）**：

```
$ node --test --test-name-pattern="AC2 负控: 批次目录缺评价载体" plugin/test/progress-path-evaluation.test.mjs
✔ AC2 负控: 批次目录缺评价载体、父根有另一批 16 条 ⇒ exit 3 具名 evaluations.jsonl，⛔ 不读父根 (128.1ms)
ℹ tests 1  ℹ pass 1  ℹ fail 0  ℹ cancelled 0  ℹ skipped 0
```

负控 b 另有**既有**具名用例（⛔ 未重写别人的用例，本轮复跑）：`AC1 负控制: 载体缺失／脱绑／篡改 ⇒ 具名非零退出（⛔ 一个都不许静默通过）`
⇒ `✔ (218.8ms)  ℹ pass 1  ℹ fail 0`。全量：`node --test plugin/test/progress-path-*.test.mjs` ⇒ `tests 182 / pass 182 / fail 0`。

**真载体 sha256（负控前 / 后各一次，`diff` 无输出 ⇒ 逐字节未变）**：

```
$ sha256sum <研究载体>                      # 负控前
7af19996e14cd8ba7c0aad80f2b00df9d5f7dd4c625a3b24d632963fffe30796  experiments/progress-path-repair/evaluations.jsonl
88d80cd2e146eb7be8d94eda7e48ecd0b0db3304a2ea844d4f06949a41fba686  experiments/progress-path-repair/batches/batch-r5b-20270101/evaluations.jsonl
e37082d4e33eded5d313f08b042be6f40c38c858efb95ae43a41a04ec3b8df36  experiments/progress-path-repair/batches/batch-r5b-20270101/replay-records.jsonl
86fdc5dd9d54ebb65b9273da76d9cce9d3d1567b5ecbbbfd3bd15b4973fbc0f6  experiments/progress-path-repair/evaluate.mjs
$ sha256sum <同一组>                        # 负控后：同上四行逐字节相同
```

**收尾**：`bash scripts/test.sh --for-task gap-progress-path-replay-criterion-red-at-judging-root --allow-thin` ⇒ `exit 0`（0 条红行）；
`anti-drift-touches-check` ⇒ `ANTI-DRIFT OK … 1 actual file(s), all within declared Touches`；
`registry-bare-filename-scan --check` ⇒ `PASS … none in dead set`。

该轴仍暗,理由:本任务只新增一条测试用例（AC-1118 判据的批次作用域负控），不改包边界、依赖方向与抽象结构，没有可支付的 L_D/L_G 读数。

## AC
- [x] 本任务 worktree（已 merge develop）上 `node experiments/progress-path-repair/check.mjs --claim replay --batch batch-r5b-20270101` exit 0，且 readings 同时满足 runs=16、receipts_complete=16、judge_inputs_bound=16、judge_outputs_bound=16、judge_missing_outputs=0、judge_self_evaluations=0、research_model_calls=16、burned_model_calls=0、total_model_calls ≤ batch_call_limit、within_call_limit=true、batch_approval_verified=true、reasons=[]、missing=[]；读数全文贴进任务体（⛔ 不得只写「已通过」）。
- [x] 该 worktree 的 `experiments/progress-path-repair/check.mjs` 的 `BATCH_SCOPED_CARRIERS` 含 `evaluations.jsonl`（按裸名比较），并有可执行负控证明它真的改了行为：批次目录没有评价载体、而父根存在另一批的 16 条评价时，判定为 exit 3 NOT-EVALUATED 且 `missing` 具名 `evaluations.jsonl`，⛔ 不读父根、⛔ 不 PASS；该负控由 `node --test plugin/test/progress-path-*.test.mjs` 中的一条具名用例复现（贴用例名与实际输出）。
- [x] 两条篡改/悬空负控在离线副本上实测并附输出：删批次评价载体 ⇒ exit 3；把一条评价回绑到不存在的 run ⇒ exit 1 且 judge_missing_outputs=1。真载体在这两次负控前后 sha256 不变（`sha256sum` 前后两次输出贴进任务体，证明没有为了变绿改研究载体）。
- [x] 求值根（`/data/home/yale/work/quay`）上同一条命令 exit 0，且其 readings 与本任务 worktree 的读数逐字段一致；须在本次改动合入 develop、主检出同步之后才可能读到，由 goal-driver 下一轮的判据求值确认（待外部）。
- [x] 任务体写明「为什么先前 5 个 done 的 AC-1118 claim 没有让它成立」：逐个指名这些任务的判据读数是 worktree 内的代理量、求值根从未复跑；并把本轮求值根的**前**读数（exit 3 / `missing` 具名 `evaluations.jsonl`）与**后**读数并列在同一节里。

## DoD
AC-1118 的判据命令在求值根上可重复判真（exit 0），且这个真不是靠改判据或改载体换来的：研究载体与其 sha256 与交付任务产出的逐字节一致，三条负控都能把绿打回具名非零态。求值根与交付分支之间不再存在「只在 worktree 里成立」的证据缺口：判据点名的四个载体与 `BATCH_SCOPED_CARRIERS` 的修正都在 develop 上，任何人在主检出复跑同一条命令都得到同一份 readings。本任务不改任何评价内容、不改 `protocol.json` 的 schemaVersion、不改已冻结的批次预算与批准声明，也不追认诊断批次 `batch-r5-20261231`。

## Touches
- experiments/progress-path-repair/check.mjs
- experiments/progress-path-repair/evaluate.mjs (new)
- experiments/progress-path-repair/evaluations.jsonl (new)
- experiments/progress-path-repair/batches/batch-r5b-20270101/evaluations.jsonl (new)
- plugin/test/progress-path-replay.test.mjs
- plugin/test/progress-path-evaluation.test.mjs (new)
- tasks/gap-progress-path-replay-criterion-red-at-judging-root.md
