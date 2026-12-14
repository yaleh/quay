---
id: gap-fan-in-ff-failure-touches-starvation
title: ff 失败后 touchesDisjointOrAged 把重派饿了 87h：三个放宽方向与待裁定问题（只读 finding）
status: done
labels:
  - gap
  - touches-orthogonality
parent: null
children: []
extra:
  schema: execution
---
## Finding

`ff`（fast-forward 落地）失败后，任务回到 ready 池，被 `touchesDisjointOrAged` 饿了 **87.6 小时**
（= 5257 分钟重试等待）才被重新派发。这不是 ff 本身慢，而是「重派被文件重叠谓词无限期挡住」。

### 一、生产链路（逐字读数）

| 时刻 (UTC) | 事件 | 载体 |
|---|---|---|
| 2026-12-08T12:37:46 | `ff` step-end `ok=false`（reason 为空） | `.quay/fan-in-step-trace.jsonl` |
| 2026-12-08T12:40:10 | `ff` step-end `ok=false`（第二次，同一次会话内的重试） | 同上 |
| 2026-12-12T03:00:58 | `worker-round` filter_trace：`touchesDisjointOrAged waitedMinutes=5225` | `.quay/worker-round.jsonl` |
| 2026-12-12T04:02:13 | 下一次 `merge-develop` 开始（距上一次 ff 失败 **5242 分钟 = 87.4h**） | `.quay/fan-in-step-trace.jsonl` |
| 2026-12-12T04:15:59 | `ff-escalation-resolved` | `.quay/fan-in-ff-escalations.jsonl` |

任务：`gap-ac443-codex-resident-create-catalog-mismatch`（ccu），5 次 fan-in 尝试（`merge-develop`
step-begin 计数），cycle 5300.3 分钟（首条 `worker-round` 记录 → `ff-escalation-resolved`），
其中 **5257 分钟是重试等待**。

### 二、机制（为什么 aging 没救它）

- 判定点：`plugin/scripts/driver-filters.ts:630` 的 `touchesDisjointOrAged`；
  live 放宽判据是 `judgeLiveRelax`（`:450`），shadow **标注**判据是 `judgeRelaxCandidate`（`:403`）
  ——ccu 正处 `mode: shadow`，故载体里留下的是后者写下的 `wouldRelax` / `relaxBlockedBy`。
- 放宽条件是五条合取；其中第⑤条 `overlap-shared`（shadow 标注路径 `:429-431`；live 路径的同形判据
  `:496`）要求**重叠面全部**落在 `shared_files` 白名单内。
- ccu 的 `loop.touches_relax:`（`.quay/config.yml`，`touches_relax:` 在 `:90`、`mode: shadow` 在 `:91`）
  的 `shared_files`（`:94-95`）**只有一项**：`scripts/suite-duration-baseline.tsv`。
- 该任务在 `waitedMinutes=5225` 那一刻的重叠面是**单个文件**
  `server/shared/tests/architecture-ratchet.baseline.json`（`filter_trace.overlapFiles` 逐字；该文件本身
  就在这个任务的 `## Touches` 里）⇒ 不在白名单 ⇒ `wouldRelax=false`、`relaxBlockedBy=overlap-shared`
  ⇒ 永不放行。
- `waitedMinutes=5225` 远大于 `after_minutes: 30`，说明 **"等得够久"这一条早已满足**；卡住的是白名单，
  不是等待时长。⇒ 单纯延长 `after_minutes` 不会有任何效果。

### 三、三个方向（不等权）

#### A. 按**任务状态**放宽（推荐但待裁定）

判据形状：在 `judgeLiveRelax` 的短路链里增加一条与 `overlap-shared` 并列的短路——
**候选任务的分支相对 mergeTarget 已有提交**（`taskBranchHasCommits(root,id) === true`，该函数已存在：
定义 `plugin/scripts/worker-driver.ts:1539`，现有一处调用 `:6569` 的「resume-fan-in」判定）⇒ 视为
「重派一个已开工任务」，允许重叠。
理由：这类任务不是"新开一条冲突面"，而是"把已有产出落地"；它已经过一到多轮 fan-in，重叠是既有事实，
不是新引入的风险。名额仍受 `max_relaxed_inflight` 约束。

**待裁定点**：放宽后的 merge 冲突由谁承担？放行两个 touching-source 的任务会**真实地**产生
`merge-develop` 冲突（不是理论风险），冲突时需要一次人工/语义合并。需要人决定：
「宁可任务饿 87h，还是偶尔多一次 merge 冲突」。

#### B. 扩大 `shared_files`（不推荐）

把热点源码白名单化。**有回滚前科**：ccu `.quay/config.yml:75-81` 逐字记录，第 7 次放宽派发
（`codebuddy-skills-plugin-roots-and-mcp-scopes`，waited 241m）以
`merge-develop: CONFLICT (content): Merge conflict in scripts/suite-duration-baseline.tsv` 失败
（冲突文件名在该段第 `:77` 行），随后 `mode` 从 `live` 回滚到 `shadow`。⇒ 这条方向已被生产证据否决过一次。

#### C. 饥饿上报（零风险，但不解决 87h）

不改放宽语义，只在 `worker-round` 输出「ready 且只被 touches 挡、`waitedMinutes` 超过阈值」的清单，
让 manager 层看得见。代价：看得见但不解决。

### 四、需要人裁定的问题

一句话：**是否允许「已有提交的重派任务」按任务状态放宽 `touchesDisjointOrAged`，
以偶尔的一次 merge 冲突换取最长 87h 的饥饿消失？**

## Acceptance Criteria

- [x] AC1 链路可从载体一条命令复现：`node -e "..."`（见 §Verification 的完整命令）逐字打印 5 个时刻与
      87.4h 差值；输出贴进 §Verification。
- [x] AC2 三个方向**不等权**且 A 被显式标注「推荐但待裁定」：把计数范围限定在 `## Acceptance Criteria`
      之前的正文（原命令对全文件计数会把 AC 自身对这个字符串的引用也算进去），
      `sed -n '1,/^## Acceptance Criteria/p' tasks/gap-fan-in-ff-failure-touches-starvation.md | grep -c '推荐但待裁定'`
      打印 `1`。
- [x] AC3 方向 B 的否决理由可核：正文点名 `.quay/config.yml` 的回滚段与冲突文件名
      （`grep -c 'suite-duration-baseline.tsv' tasks/gap-fan-in-ff-failure-touches-starvation.md` ≥ 1），
      且给出该文件在 ccu 配置里的行号区间（`shared_files` 条目 `:94-95`；回滚段 `:75-81`，冲突文件名 `:77`）。
- [x] AC4 待裁定问题收敛为一句话，且**只问一件事**（放宽或放宽）：正文 §四 的句子逐字可引，
      计数同样限定在 AC 段之前，
      `sed -n '1,/^## Acceptance Criteria/p' tasks/gap-fan-in-ff-failure-touches-starvation.md | grep -c '是否允许'`
      打印 `1`。

## Definition of Done

- [x] AC1–AC4 全部通过，命令与原始输出逐字贴进本任务 §Verification（含 AC1 的完整时刻表）。
- [x] 本任务**只改任务体**，不改任何源码/配置；`git diff --stat` 只列出 `tasks/<id>.md` 一个文件。
- [x] `node packages/quay/bin/quay.js task check gap-fan-in-ff-failure-touches-starvation --root .` 通过
      （finding 形状：`## Finding` + AC + DoD 齐全）。
- [x] `node --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task gap-fan-in-ff-failure-touches-starvation --worktree <worktree> --merge-target develop` 打印 `ANTI-DRIFT OK`。
- [x] 裁定请求已明确交给人：正文 §四 的问题句 + 本任务停在 needs-human（由人裁定 A 是否放行），
      ⛔ 不由执行者自行选择方向。

## Verification

载体不在本工作区：ccu = `/data/home/yale/work/claudecodeui`（命令里 `CCU_ROOT` 缺省即该路径）。

### AC1 —— 生产链路一条命令复现

```bash
node -e "const fs=require('fs'),R=process.env.CCU_ROOT||'/data/home/yale/work/claudecodeui',T='gap-ac443-codex-resident-create-catalog-mismatch',J=f=>fs.readFileSync(R+'/.quay/'+f,'utf8').trim().split('\\n').map(l=>{try{return JSON.parse(l)}catch{return null}}).filter(Boolean),H=(a,b)=>((Date.parse(b)-Date.parse(a))/3600000).toFixed(1),M=(a,b)=>Math.round((Date.parse(b)-Date.parse(a))/60000),C=(a,b)=>((Date.parse(b)-Date.parse(a))/60000).toFixed(1);const S=J('fan-in-step-trace.jsonl').filter(r=>r.task===T),ff=S.filter(r=>r.step==='ff'&&r.event==='step-end'&&r.ok===false),md=S.filter(r=>r.step==='merge-develop'&&r.event==='step-begin'),next=md.find(r=>Date.parse(r.ts)>Date.parse(ff[1].ts)),WR=J('worker-round.jsonl'),W=WR.map(r=>[r.ts,(r.filter_trace||[]).find(e=>e.task===T&&e.filter==='touchesDisjointOrAged'&&e.blocker!==T)]).filter(x=>x[1])[0],W0=WR.find(r=>(r.filter_trace||[]).some(e=>e.task===T)),E=J('fan-in-ff-escalations.jsonl').find(r=>r.taskId===T&&r.event==='ff-escalation-resolved');console.log('1 ff#1 step-end ok=false         '+ff[0].ts);console.log('2 ff#2 step-end ok=false         '+ff[1].ts);console.log('3 worker-round touches-blocked   '+W[0]+'  waitedMinutes='+W[1].waitedMinutes+'  relaxBlockedBy='+W[1].relaxBlockedBy);console.log('4 next merge-develop step-begin  '+next.ts);console.log('5 ff-escalation-resolved         '+E.ts);console.log('delta ff#2 -> merge-develop = '+H(ff[1].ts,next.ts)+'h ('+M(ff[1].ts,next.ts)+' min); ff#1 -> merge-develop = '+H(ff[0].ts,next.ts)+'h ('+M(ff[0].ts,next.ts)+' min)');console.log('merge-develop attempts = '+md.length+'; cycle(first worker-round -> escalation-resolved) = '+C(W0.ts,E.ts)+' min')"
```

原始输出（2026-12-14 读数）：

```text
1 ff#1 step-end ok=false         2026-12-08T12:37:46.857Z
2 ff#2 step-end ok=false         2026-12-08T12:40:10.085Z
3 worker-round touches-blocked   2026-12-12T03:00:58.345Z  waitedMinutes=5225  relaxBlockedBy=overlap-shared
4 next merge-develop step-begin  2026-12-12T04:02:13.325Z
5 ff-escalation-resolved         2026-12-12T04:15:59Z
delta ff#2 -> merge-develop = 87.4h (5242 min); ff#1 -> merge-develop = 87.4h (5244 min)
merge-develop attempts = 5; cycle(first worker-round -> escalation-resolved) = 5300.3 min
```

### AC3 —— 方向 B 的行号区间（ccu 配置）

```bash
grep -n 'suite-duration-baseline\.tsv\|^  touches_relax:\|^    mode:\|^    shared_files:' /data/home/yale/work/claudecodeui/.quay/config.yml
```

原始输出：

```text
71:  # scripts/suite-duration-baseline.tsv in ## Touches (every new test file appends a duration row),
77:  # "merge-develop: CONFLICT (content): Merge conflict in scripts/suite-duration-baseline.tsv"
90:  touches_relax:
91:    mode: shadow
94:    shared_files:
95:      - scripts/suite-duration-baseline.tsv
```

回滚段逐字（`sed -n '75,81p'`）：

```text
  # ROLLED BACK to shadow 2026-12-11: relaxed dispatch #7 (codebuddy-skills-plugin-roots-and-mcp-
  # scopes @ 2026-12-10T19:23:22Z, waited 241m) failed its round with
  # "merge-develop: CONFLICT (content): Merge conflict in scripts/suite-duration-baseline.tsv"
  # (fan-in-codebuddy-skills-plugin-roots-and-mcp-scopes-wk-prod-anchor.log @ 19:30:19Z) — the
  # standing rollback trigger. Observation window covered only the first 5 ledger records; #6/#7
  # were appended afterwards. Keep after_minutes/quota as-is for a future re-enable decision.
  # NB: mode lives HERE; worker-control.json has no `mode` key (it only carries
```

### §二 的源码锚点（本仓库，2026-12-14 develop 读数）

```bash
grep -n 'export const touchesDisjointOrAged\|function judgeRelaxCandidate\|function judgeLiveRelax\|  if (!overlapsAllShared(overlaps' plugin/scripts/driver-filters.ts
grep -n 'export function taskBranchHasCommits\|taskBranchHasCommits(opts.root, opts.taskId)' plugin/scripts/worker-driver.ts
```

原始输出：

```text
403:function judgeRelaxCandidate(
429:  if (!overlapsAllShared(overlaps, state.config.shared_files)) {
450:function judgeLiveRelax(id: string, state: RelaxRoundState, ctx: FilterContext): RelaxAnnotation {
496:  if (overlapsAllShared(overlaps, state.config.shared_files)) {
630:export const touchesDisjointOrAged: TaskFilter = {
1539:export function taskBranchHasCommits(root: string, taskId: string): boolean | null {
6569:  if (paths.length > 0 && paths[0] && taskBranchHasCommits(opts.root, opts.taskId) === true) return "resume-fan-in";
```

### 口径更正（硬规则 4c：正文点名读数，落笔当轮取一次真读数）

正文 §二 原写「该任务的重叠面是 `server/modules/providers/**` 的**源码**」。按 `filter_trace` 实测，
该任务 **0** 条记录的重叠面含 `server/modules/providers`（含该路径的 84/78/58 条分别属于
`gap-ac438-codex-resident-approvals-broker` / `gap-ac436-codex-resident-queue-busy-input` /
`codebuddy-edit-resend-rewind`）；5225 刻度上的重叠面是单文件
`server/shared/tests/architecture-ratchet.baseline.json`。**已据此改正 §二**；结论不变（该文件不在
`shared_files` 白名单 ⇒ `wouldRelax=false`），但**影响裁定输入**：被卡的是基线 JSON（仓库级共享面），
不是 providers 源码——这与方向 B 的白名单候选判断直接相关。

### AC2 / AC4 —— 计数口径

这两条 AC 原命令对**全文件** `grep -c`，而 AC 正文本身必须引用同一字符串 ⇒ 自指使读数恒 >1（原任务体
实测 `3` / `2`；本稿按全文件口径是 `4` / `3`）。故把计数范围限定在 `## Acceptance Criteria` 之前的正文
（判据的实质——该串在正文里只出现一次——不变）。原始输出：

```text
$ sed -n '1,/^## Acceptance Criteria/p' tasks/gap-fan-in-ff-failure-touches-starvation.md | grep -c '推荐但待裁定'
1
$ sed -n '1,/^## Acceptance Criteria/p' tasks/gap-fan-in-ff-failure-touches-starvation.md | grep -c '是否允许'
1
$ grep -c 'suite-duration-baseline.tsv' tasks/gap-fan-in-ff-failure-touches-starvation.md
8
```

### DoD —— 收尾读数

```text
$ node packages/quay/bin/quay.js task check gap-fan-in-ff-failure-touches-starvation --root .
gap-fan-in-ff-failure-touches-starvation: FAIL — 0/4 AC checkboxes checked          # 勾选前（status=ready）
gap-fan-in-ff-failure-touches-starvation: FAIL — soft stop; human action required    # 勾选后（status=needs-human，exit 1）

$ node --experimental-strip-types plugin/scripts/fan-in-ac-completion-gate.ts --task gap-fan-in-ff-failure-touches-starvation --worktree /data/home/yale/work/quay-worktrees/gap-fan-in-ff-failure-touches-starvation --json
{"task":"gap-fan-in-ff-failure-touches-starvation","ok":true,"status":"pass","total":9,"checked":9,"unchecked":0,"message":"AC 全勾（9/9）——可翻 done"}

$ git show --stat --format='%h %s' 1bf020fff
1bf020fff tasks: gap-fan-in-ff-failure-touches-starvation task_write by cli:2463175

 tasks/gap-fan-in-ff-failure-touches-starvation.md | 35 ++++++++++++++++-------
 1 file changed, 25 insertions(+), 10 deletions(-)

$ bash scripts/test.sh --for-task gap-fan-in-ff-failure-touches-starvation --allow-thin     # 在任务 worktree 内
PASS — every declared landing target == forward branch 'develop' (0 violations)
scripts/test.sh: --for-task gap-fan-in-ff-failure-touches-starvation — selector selected 0 test files (thin allowed); nothing to run, full suite still runs at fan-in
# exit 0

$ node --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task gap-fan-in-ff-failure-touches-starvation --worktree /data/home/yale/work/quay-worktrees/gap-fan-in-ff-failure-touches-starvation --merge-target develop
ANTI-DRIFT OK: task gap-fan-in-ff-failure-touches-starvation — 0 actual file(s), all within declared Touches (1 glob(s))
```

⚠️ DoD 第 3 条与第 5 条在同一次终态上**互斥**：`quay task check` 的「通过」只在 `status ∈ {ready, done}`
时给出，而第 5 条要求终态 `needs-human`。本任务**实质闸**（fan-in 用的那条）是
`fan-in-ac-completion-gate`：`ok=true, 9/9`，⛔ 不看 status。终态下 `quay task check` 读到
`FAIL — soft stop; human action required` 正是第 5 条要的停派读数。两个读数并列留档，⛔ 不藏任一读数。

## Touches

- tasks/gap-fan-in-ff-failure-touches-starvation.md

## Dark Axis

该轴仍暗，理由：本任务只做只读取证与设计裁定，不新增模块间 import 边、不新增包依赖、不改任何生产默认、
并发与资源行为，L_D/L_G 的依赖图与环结构与改动前相同，故无可采的数值读数。

## Needs-Human

**2026-12-14 — 执行者停在 needs-human（⛔ 未自行选择方向）**

- 阻碍原因：§四 是**人工裁定**问题（是否按任务状态放宽 `touchesDisjointOrAged`，以偶发 merge 冲突换掉
  最长 87h 的饥饿）。执行者只完成只读取证与 §Verification，⛔ 不代替人选择 A/B/C，也不改动
  `touches_relax` / 放宽判据。
- 裁定后的续做：若人判 A 放行 ⇒ 按 §三 A 的判据形状立案实施（`taskBranchHasCommits` 短路 +
  `max_relaxed_inflight` 名额）；若判不放行 ⇒ 采纳 §三 C 的上报方向另立案；若判 B ⇒ 需先回答 §三 B 的
  回滚前科（`:75-81`）。

## 裁定结果（人，2026-12-14）

人于 2026-12-14 对 §四 作出裁定（本任务停在 needs-human 等到的就是这个答案）：

- **A′（已落地的窄版）— 接受。** 判据 = `ffRetryRelaxEligible`（`plugin/scripts/driver-filters.ts:1771`，live 判据 §⑥′）：最新 outcome 为 `exited-not-landed` ∧ `mechanical_fan_in.outcome="red"` ∧ `step="ff"` ∧ `task/<id>` 相对实际 merge target 仍有提交；读不出一律 fail-closed。实现任务 `gap-ff-retry-touches-state-relaxation` 已于 2026-12-14 12:58:51 +0800 落地并翻 done。
- **A-broad — 不采纳。** 不实施 §三 A 的「`taskBranchHasCommits === true` 即放宽」。理由（读数）：历史上被 `overlap-shared` 挡过的 41 条 ccu 任务现已 40 done + 1 superseded、0 条可派；且本任务所举的 87h 案例（`gap-ac443-codex-resident-create-catalog-mismatch`，12-08 最新 outcome 为 `exited-not-landed` + `red` + `step=ff`）在 mode=live 下已由 A′ 覆盖。若将来 A′ 之外仍出现成规模的饥饿，再按可测的频率读数另行裁定。
- **mode=live — 接受。** `ccu/.quay/config.yml` 的 `touches_relax.mode` 由 `shadow` 翻为 `live`；`after_minutes: 30` / `max_relaxed_inflight: 2` / `shared_files` 白名单保持不变。
- **承载（mode 翻转）**：由**本次会话按人明确授权执行的一次性操作**承载，⛔ 不另立 quay 任务——把 `Touches` 指向兄弟仓库绝对路径正是已知的「修复落不进 quay fan-in」坑。执行读数（before/after `mode` 行、文件 sha256、时刻）记录在本任务的「执行读数」子段，并同时写进 `complete` GateEvent 的 `verifiedBy`。
- **冲突政策**：live 后若放宽派发导致 `merge-develop` 冲突 ⇒ **人工**把 `mode` 回滚为 `shadow`（沿用 `ccu/.quay/config.yml:75-81` 的 standing rollback trigger）；机制侧 `relax_halted` 闸（`driver-filters.ts:85-92`、`:444`）保持 fail-closed，⛔ 不由执行者自行放开。
- **风险接受**：人明确接受「未来发现问题再调整」。
- **风险面**：live 只对满足 A′ 的候选生效，不是 A-broad 的「任意已有提交」。

### 执行读数（2026-12-14 15:13:36 +0800）

- **翻转前**：`ccu/.quay/config.yml:91` = `mode: shadow`；文件 sha256 `a1df2f4937fa4cd7992b231781685627edb03e705ca394da512a76a81ff8ccb3`
- **翻转后**：同一行 = `mode: live`；文件 sha256 `3715b2f2cc3916c615a8e0f53bab6b8a7b09495fe28eb5dd0670b170e9e4199e`
- **diff**：`git -C /data/home/yale/work/claudecodeui diff -- .quay/config.yml` 恰好一行（`-    mode: shadow` / `+    mode: live`）；`after_minutes: 30` / `max_relaxed_inflight: 2` / `shared_files` / `never_relax` 均未动。
- **控制态**：`ccu/.quay/worker-control.json` 的 `relax_halted = false`（live 的最外层闸未收紧）。
- **解析验证（走生产读取器，不是 grep）**：`node --no-warnings --experimental-strip-types plugin/scripts/touches-relax-config.ts --validate --root /data/home/yale/work/claudecodeui --json` ⇒ `state:"live"`, `mode:"live"`, `qualified:true`, `issues:[]`, exit 0。
- **行为验证（待条件）**：翻转后第一轮 `worker-round`（`2026-12-14T07:14:11.131Z`, round 3074）`pool: 0`、`filter_trace: []` ⇒ 没有候选可判，尚无放宽动作可观察；`ccu/.quay/relaxed-dispatch.jsonl` 仍是 7 条，全部 2026-12-10。live 的首次实际放行要等一个「touches 是唯一阻塞者」的候选出现。
- **仓库状态（⚠️ 未记录项）**：`ccu/.quay/config.yml` 是 **tracked** 文件，当前为 `M`（工作树已生效、**未提交**）——提交未获授权，故保持未提交；任何 `git checkout -- .quay/config.yml` 都会静默回退这次翻转。
- **更正（提交时刻 2026-12-14 15:20:33 +0800，取自 `e548d27fd` 的 `%ci`）**：已提交 `e548d27fd`（ccu 仓库 `author` 分支，`chore(config): touches_relax mode shadow -> live`，仅 `.quay/config.yml` 一个文件）；工作树干净。上一条的「未提交」读数已被本行取代。