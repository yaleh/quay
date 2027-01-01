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

## AC
- [ ] 本任务 worktree（已 merge develop）上 `node experiments/progress-path-repair/check.mjs --claim replay --batch batch-r5b-20270101` exit 0，且 readings 同时满足 runs=16、receipts_complete=16、judge_inputs_bound=16、judge_outputs_bound=16、judge_missing_outputs=0、judge_self_evaluations=0、research_model_calls=16、burned_model_calls=0、total_model_calls ≤ batch_call_limit、within_call_limit=true、batch_approval_verified=true、reasons=[]、missing=[]；读数全文贴进任务体（⛔ 不得只写「已通过」）。
- [ ] 该 worktree 的 `experiments/progress-path-repair/check.mjs` 的 `BATCH_SCOPED_CARRIERS` 含 `evaluations.jsonl`（按裸名比较），并有可执行负控证明它真的改了行为：批次目录没有评价载体、而父根存在另一批的 16 条评价时，判定为 exit 3 NOT-EVALUATED 且 `missing` 具名 `evaluations.jsonl`，⛔ 不读父根、⛔ 不 PASS；该负控由 `node --test plugin/test/progress-path-*.test.mjs` 中的一条具名用例复现（贴用例名与实际输出）。
- [ ] 两条篡改/悬空负控在离线副本上实测并附输出：删批次评价载体 ⇒ exit 3；把一条评价回绑到不存在的 run ⇒ exit 1 且 judge_missing_outputs=1。真载体在这两次负控前后 sha256 不变（`sha256sum` 前后两次输出贴进任务体，证明没有为了变绿改研究载体）。
- [ ] 求值根（`/data/home/yale/work/quay`）上同一条命令 exit 0，且其 readings 与本任务 worktree 的读数逐字段一致；须在本次改动合入 develop、主检出同步之后才可能读到，由 goal-driver 下一轮的判据求值确认（待外部）。
- [ ] 任务体写明「为什么先前 5 个 done 的 AC-1118 claim 没有让它成立」：逐个指名这些任务的判据读数是 worktree 内的代理量、求值根从未复跑；并把本轮求值根的**前**读数（exit 3 / `missing` 具名 `evaluations.jsonl`）与**后**读数并列在同一节里。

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
