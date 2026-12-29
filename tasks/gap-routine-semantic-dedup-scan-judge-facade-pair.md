---
id: gap-routine-semantic-dedup-scan-judge-facade-pair
title: "semantic-dedup-scan: Both bodies are exactly `return
  judgeRatchet(measured, baseline, worktree, head, BASELINE_AXES);` — a one-line
  facade over the already-single-homed `judgeRatch"
status: ready
labels:
  - gap
  - routine-filed
  - semantic-dedup-scan
parent: null
children: []
extra: {}
depends_on:
  - gap-develop-baseline-fix-20261229t1444z
---
## Finding
Both bodies are exactly `return judgeRatchet(measured, baseline, worktree, head, BASELINE_AXES);` — a one-line facade over the already-single-homed `judgeRatchet`, differing only in their own axis table; a third consumer already bypasses the facade and calls judgeRatchet directly

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798544557602` · ts `2026-12-29T11:42:37.602Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|judge-facade-pair`
- 观测符号：`judge`
- 涉及文件：
- `plugin/scripts/sh-census-check.ts:878`
- `plugin/scripts/shipped-set-rules.ts:448`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
merge — delete both facades or export one generic `judge` from ratchet-baseline.ts

## Disposition

取第一条分支：**删掉两个 facade**。⛔ 没有「新增一个通用 `judge` 导出自 ratchet-baseline.ts」——
`judgeRatchet` 本身就是那个通用函数（finding 原文也这么说），再加一个同形同义的 `judge` 只是给同一条
机制起第二个名字，正是这条 finding 要消除的东西。

复核读数一：finding 说的是真事（两条 facade 是同一个语句）。

```
$ git show develop:plugin/scripts/sh-census-check.ts | grep -c 'return judgeRatchet(measured, baseline, worktree, head, BASELINE_AXES);'
1
$ git show develop:plugin/scripts/shipped-set-rules.ts | grep -c 'return judgeRatchet(measured, baseline, worktree, head, BASELINE_AXES);'
1
```

复核读数二：`import-graph-check.ts` 的 `judge` **不是**第三条同体拷贝（它 `{...core, ok: core.ok && !kernelBlocked && …}`
再叠三个 blocked 轴），所以它保留，只把它的 `judgeRatchet(...)` 直调形态当作统一形态。

处置后的形态（每个 ratchet 在自己的调用点给出**自己的轴表**，没有一个第二次拼装同一 body 的包装）：

- `sh-census-check.ts` `decide()` → `judgeRatchet(measuredOf(reading), baseline, baseline, headBaseline, BASELINE_AXES)`
- `shipped-set-rules.ts` `check()` → `judgeRatchet(measuredOf(reading), baseline, baseline, head, BASELINE_AXES)`
- `verify-plugin-channel-assertions.ts` 的 shipped-set 判据 → `judgeRatchet(measured, baseline, baseline, null, BASELINE_AXES)`
- `import-graph-check.ts` → 组合式包装（不是 facade），原样保留

顺带同一簇的另一处复制（硬规则 5b：修源头，不只修被报的那一处）：两个文件里**逐字段重复声明**的
`RatchetVerdict` interface 不再是第二/第三份声明，而是 `RatchetJudgeVerdict` 的类型别名
（`sh-census-check` 用 `(typeof BASELINE_AXES)[number]`，`shipped-set-rules` 用 `BaselineAxis`）——
五字段判词的声明只剩 `ratchet-baseline.ts` 一处。

处置后读数：

```
$ grep -c 'export function judge(' plugin/scripts/sh-census-check.ts plugin/scripts/shipped-set-rules.ts
plugin/scripts/sh-census-check.ts:0
plugin/scripts/shipped-set-rules.ts:0
$ grep -rc 'return judgeRatchet(measured, baseline, worktree, head, BASELINE_AXES);' plugin/scripts/*.ts | grep -v ':0'
（无输出）
```

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|judge-facade-pair` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-29T11:42:37.602Z

## 架构轴读数（ADR-007）

- L_G archguard: cycles=0（`archguard-runner.ts --root <task worktree>`：六个 scope 全 `entitySccCount=0` / `directoryCycleCount=0`，`exit 0 PASS`；本次是删一行 facade + 类型别名，不改模块/目录依赖边）

## 同轮修复：baseline A/B 的**粒度差**（本任务能否落地的唯一阻塞，2026-12-29 第 3 轮）

前两轮 `exited-not-landed` 的判词是
`baseline A/B: HARD RED (changed-assertion) — ... changed=plugin/test/rework-predictors.test.mjs,plugin/test/launch-settings.test.mjs`。
本轮先复核它，结论：**这两个红点都是 develop 自带的既存红，A/B 把它们判成「本任务改了断言」是机制缺陷**
——与 facade 删除（本任务 delta）无关。

读数（拿生产解析器直接喂**两份真实日志**，⛔ 不是读代码推断）：

```
$ node --experimental-strip-types -e 'import(worker-fan-in.ts) → parseFailureSignatures(两份真实日志)'
task sigs: 4  baseline sigs: 2
```

根因（两条日志的**记录粒度**不同）：

- task 臂日志 = full-suite reporter 形态 ⇒ 每个红点**两条**签名：spec 的 `test at` + `✖ <name>`（**测试级**）、
  `__PERFILE_FAILURE__ <path> failure=<token>`（**文件级**、带断言文本）；
- baseline 臂日志 = `loop.rerun_command`（`bash {worktree}/scripts/test.sh {files}`）⇒ **只有**测试级签名
  （那条窄路径不加载 measure-suite-reporter ⇒ 没有 sidecar）；
- 于是同一个红点在两侧是「token 文本 vs 测试名」——结构上永不等 ⇒ `changed-assertion` ⇒ 硬红，**每轮必然复现**
  （`gap-fan-in-failure-signature-empty-marker-absorbs-tap` 修的是它的兄弟半边「空文本 vs 非空文本」，本条是「两种粒度」）。

修法（比较侧；⛔ 不动解析侧——token 是任务侧货真价实的信息）：只按**两边都提供了的**粒度比文本。基线侧对该文件
没有任何文件级签名时，任务侧的**文件级**签名记进 `uncompared`（独立取值，⛔ 不折进「相等」），前提是该文件的
**测试级**签名逐字相等。四条负控（⛔ 不放宽闸）：基线也带文件级文本且不同 ⇒ 仍 `changed-assertion`；文件级红落在
基线没点名的文件 ⇒ 仍 `task-introduced-red`；task 侧只有文件级签名（没有测试级）⇒ 仍硬红；测试级证据没对上 ⇒ 不吸收。

修复后同一对真实日志：

```
VERDICT: {"kind":"exempt","unchanged":2,"uncompared":[{"file":"plugin/test/rework-predictors.test.mjs","text":"every line of the production carrier parses"},{"file":"plugin/test/launch-settings.test.mjs","text":"claude --settings must exit 0:"}],…}
```

- 判词的人读面也带这条读数：`baseline-red` trace 增 `uncomparedText`，`baseline-red-exempt` 的 reason 点明
  「N 个文件级红点的文本基线侧不提供 ⇒ 按测试级对上、**文本没比**」（硬规则 3b：`0` 是评估过的零）。
- 退出前的 fan-in 前置门自检（本轮实跑）：`anti-drift-touches-check` ⇒ `ANTI-DRIFT OK … 9 actual file(s), all within declared Touches (10 glob(s))`；
  `fan-in-ts-typecheck-gate` ⇒ `ADMITTED (exit 0)`（无 new/moved .ts）；`registry-bare-filename-scan --check` ⇒ `PASS … none in dead set (after=15)`。

## 相邻缺陷（同轮发现，⛔ 不在本任务处置范围，留给管理者立案）

1. `.quay/worker-outcome.jsonl:4765` 是一行**撕裂记录**：`…"selector_r{"ts":"2026-12-29T12:07:25…`（一条被
   截断的记录后面直接接了下一条）⇒ `plugin/test/rework-predictors.test.mjs` AC1
   （`every line of the production carrier parses`，`1 !== 0`）在 develop 上恒红。形状：写手被 SIGKILL 在 append
   中途留下半行，下一次 append 接在同一行上（append 对「写手被杀」不原子）。
2. `plugin/test/launch-settings.test.mjs` AC7 在 suite 的**重定向 HOME** 下恒红：`claude` 解析到
   `/home/yale/.local/bin/claude` 这个 shim，其第 2 行指向 `$HOME/.nvm/versions/node/<v>/bin/claude`，而 suite 把
   HOME 换成 `/tmp/quay-suite-…/home`（无 `.nvm`）⇒ exit 127。该测试的 NOT-EVALUATED 臂只覆盖 `spawnSync` 的
   `ENOENT`（二进制缺席），不覆盖「shim 在场但在沙箱 HOME 下不可用」。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `judge-facade-pair`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798544557602`）所描述的问题被复核并处置
  - 复核：develop 上两条 `return judgeRatchet(measured, baseline, worktree, head, BASELINE_AXES);` 各 1 处（见 Disposition 读数一），finding 成立；第三条 `import-graph-check` 是组合包装，不属同体。
  - 处置：两个 facade 及其调用点全部改直调（commit `b05620b00`）。
  - 可核：`grep -c 'export function judge('` ⇒ 0 / 0；`grep -rc 'return judgeRatchet(measured, baseline, worktree, head, BASELINE_AXES);'` 无非 0 项。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案
  - 修掉了，不是「已注意到」：改动是本 session 的代码提交 `b05620b00`（3 个脚本 + 3 个测试，7 文件），
    且四个消费点现在都在自己的调用点显式传 `BASELINE_AXES` —— 「第二次拼装同一 body」的位置已不存在。
- [x] （本轮）baseline A/B 不再把**两臂失败记录粒度不同**的同一个 develop 既存红读成 `changed-assertion`：「文本没比」是独立取值 `uncompared`，⛔ 不与「比过且相等」同形
  - 判据：`node --no-warnings --experimental-strip-types --test --test-concurrency=1 plugin/test/worker-fan-in-baseline-red.test.mjs` ⇒ `ℹ tests 43` / `ℹ pass 43` / `ℹ fail 0`（新增 5 条 `granularity …`）
  - 能取假（反向读数）：把 `plugin/scripts/worker-fan-in.ts` 换回修复前（`git show HEAD:…`）再跑同样这 5 条 ⇒ `pass 2 / fail 3`（正臂 + 两条形状负控转红）
  - 真实载体回放：上面那对生产日志修复前 `{"kind":"hard-red","reason":"changed-assertion","changed":[2 文件]}`、修复后 `{"kind":"exempt","unchanged":2,"uncompared":[2 条文件级 token]}` —— 两侧读数都由**同一个** `parseFailureSignatures` 产出，⛔ 不是手写期望
  - 回归面：`develop-red-set` / `worker-fan-in-spec-attribution` / `worker-fan-in` 三个消费方测试 `ℹ tests 67` / `pass 67` / `fail 0`

## DoD
- [x] 上面的判据实跑通过
  - scoped gate（`bash scripts/test.sh --for-task gap-routine-semantic-dedup-scan-judge-facade-pair --allow-thin`）**末次**读数：`exit 0`，`ℹ tests 150` / `ℹ pass 150` / `ℹ fail 0` / `cancelled 0`（`FAIL` 行 0；含 scoped static checks 全 PASS）。同一命令的**上一版树**读数是 `ℹ tests 93`（差异来自合并 develop 新增的 `plugin/test/semantic-graph-string-array.test.mjs`，⛔ 不是判据放宽）。
  - dist 前提：合并 develop 的新 `.ts` 后 `scripts/test.sh` 会以 `PREBUILT_DIST_STALE`(exit 3) 早退 ⇒ 按它自print 的命令重建 dist（`node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist`）再跑，⛔ 不把 exit 3 当绿。
  - 另：`for d in packages/*/; do npx tsc --noEmit -p "$d"; done` ⇒ `exit 0`（本文件是 `.ts` 改动，⛔ 只靠 scoped 测试不足以覆盖类型面）。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑
  - 探针只写了 `.quay/routine-findings.jsonl` 的记录与本任务；修复由派发链（worker 会话 + task 分支）执行。
- [x] 本轮新增的机制修复自带负控（⛔ 不是「加一条总是为真的判据」）
  - 四条负控都在 `granularity …` 用例里，且都**先红后绿**（见 AC 第 3 条的反向读数）。

## Touches
- `plugin/scripts/sh-census-check.ts`
- `plugin/scripts/shipped-set-rules.ts`
- `plugin/scripts/ratchet-baseline.ts`
- `plugin/scripts/verify-plugin-channel-assertions.ts`
- `plugin/scripts/worker-fan-in.ts`
- `plugin/test/sh-census-check.test.mjs`
- `plugin/test/shipped-set.test.mjs`
- `plugin/test/ratchet-baseline.test.mjs`
- `plugin/test/worker-fan-in-baseline-red.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-judge-facade-pair.md`

## Blocker

**2026-12-29T14:58:26.741Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: every line of the production carrier parses [baseline A/B: HARD RED (changed-assertion) — the task's red set is NOT a subset of the develop baseline red set: added=- changed=plugin/test/rework-predictors.test.mjs,plugin/test/launch-settings.test.mjs]
- run_id：wk-prod-anchor

**2026-12-29（第 3 轮）—— 上述阻塞已定位并修复（⛔ 不是「再等一轮」）**

- 定位：红点两个都在 develop 上自有（见「相邻缺陷」两条）；把它们判成 `changed-assertion` 的是 A/B 的
  **粒度差**（task 臂有文件级 token、baseline 臂只有测试级名字），机制缺陷，非本任务代码。
- 修复：`plugin/scripts/worker-fan-in.ts` 的 `compareFailureSignatures` 只按两边都提供的粒度比文本 +
  `uncompared` 独立取值；5 条用例（1 正臂 + 4 负控）钉住。
- 遗留（⛔ 本任务不处置，需另立任务）：`worker-outcome.jsonl` 撕裂行（rework-predictors AC1 的真因）、
  launch-settings AC7 在沙箱 HOME 下 exit 127。
