---
id: gap-baseline-red-unevaluable-reason-carries-rerun-status
title: baseline-red 的 not-evaluated 必须携带基线重跑的 exit 状态、日志指针与有界尾部（⛔ 不止一句
  no-failure-signature-lines）
status: ready
labels:
  - gap
  - observability
parent: null
children: []
extra:
  schema: execution
---
## Proposal

基线 A/B 判成 `not-evaluated` 时，`worker-fan-in.ts:4286-4288` 只写
`baseline-side signatures unevaluable: <reason>`；而本地 `notEvaluated` 帮手（`:4118-4128`）把
`baselineWorktree` 与 `log` **硬编码成 null**。于是「基线重跑为什么非零退出」在三处人读面上都读不到：
reason 没有退出码、没有日志指针、没有尾部；`baselineWorktree`/`log` 两个能定位的字段又是 null。

### 一、立案轮读数（2026-12-07 → 12-13，主检出）

1. **26 次** `baseline-side signatures unevaluable: no-failure-signature-lines`（`--reasonKind`
   字段自 2026-12-06 起可读）：

   ```
   $ grep -c 'baseline-side signatures unevaluable' .quay/fan-in-step-trace.jsonl
   52          # 全量历史
   $ grep 'baseline-side signatures unevaluable' .quay/fan-in-step-trace.jsonl | grep -c '2026-12-0[6-9]\|2026-12-1[0-3]'
   26
   ```

2. **clean 臂已落地**：`rr.status === 0` 且无失败行 ⇒ `{evaluated:true, signatures:[]}`（`:4281-4285`）。
   ⇒ 剩下的 26 次是 **`rr.status !== 0` 且日志里没有可解析失败行**。

3. **解析器不盲**：把盘上幸存的基线日志（`fan-in-suite-gap-oom-classify-spec-inline-and-touches~wk-prod-anchor~baseline-1796972500832-430c4c.log`）直接喂生产解析器：

   ```
   $ node --experimental-strip-types -e 'import("./plugin/scripts/worker-fan-in.ts").then(async m=>{const fs=await import("node:fs");const r=m.parseFailureSignatures(fs.readFileSync(process.argv[1],"utf8"),process.argv[2]);console.log(r.evaluated,r.evaluated?r.signatures.length:r.reason)})' <log> /data/home/yale/work/quay-worktrees/.baseline-red-gap-oom-classify-spec-inline-and-touches-wk-prod-anchor
   true 11
   ```

   ⇒ 不是 spec-reporter 认不出。

4. **成因的最强候选已被既有夹具坐实**：`plugin/test/worker-fan-in-baseline-red.test.mjs:816-830`
   （`makePrebuildFixture("nobuild", …, {build:"absent"})`）断言「基线重跑日志以
   `PREBUILT_DIST_MISSING` 结束」，而退出码由 `plugin/scripts/prebuilt-dist-preflight.sh:99-102` 定为
   **3**（`exit 3`）——一条**没有失败行**的非零退出。

   ⛔ 但生产侧的 26 次**不能**直接断言是 `PREBUILT_DIST_MISSING`：日志已被 `pruneTaskSuiteLogs`
   轮转、baseline worktree 已清理。**本条任务的第一要务是补取证面，不是假定成因。**

## Contract

### 要实现的形状

本地 `notEvaluated`（`:4118`）增加**可选**第三参，并把它接到返回体：

```ts
const notEvaluated = (
  reasonKind: DevelopRedReasonKind,
  reason: string,
  obs?: { log?: string | null; worktree?: string | null },
): BaselineEquivalenceReading => {
  ...
  return { verdict: v, baselineWorktree: obs?.worktree ?? null, log: obs?.log ?? null, developRedObservation: {...} };
};
```

`:4286-4288` 的调用点改为：

```ts
if (!baseParse.evaluated) {
  return notEvaluated(
    "baseline-side-signatures-unevaluable",
    `baseline-side signatures unevaluable: ${baseParse.reason} ` +
      `(rerun exit=${rr.status ?? "null"}; log=${baselineLog ?? "unwritten"}; tail: ${baselineLogTail(baseCombined)})`,
    { log: baselineLog, worktree: baseDir },
  );
}
```

`baselineLogTail(text)`：取**最后 5 个非空行**、逐行 trim、以 ` | ` 连接，再 `slice(-BASELINE_UNEVALUABLE_TAIL_CHARS)`。

### 三条硬约束

1. **有界**：reason 会进 `.quay/fan-in-step-trace.jsonl`（当前 10 MB）。新常量
   `BASELINE_UNEVALUABLE_TAIL_CHARS = 400` **定义在模块顶部单一点**（⛔ 不在调用处写字面量，
   `concurrency-literal-check` 同族纪律）。
2. **不塌三态**：`verdict.kind` 仍是 `not-evaluated`、`reasonKind` 词表**不新增取值**——本条只丰富
   **同一取值的可读面**，不制造第四态。
3. **其余 6 个 `notEvaluated` 调用点逐字不变**：第三参缺省 ⇒ `log`/`baselineWorktree` 仍是 `null`，
   既有断言的 `deepEqual` 不受影响。

measure baseline_unevaluable_reason_has_status = reason 里含 `rerun exit=` 的 baseline-red not-evaluated 事件数（0 → 全部新事件）
band baseline_unevaluable_reason_has_status = 1
invariant reason_bounded = verdict.reason.length <= 600
invoke `node --test --test-reporter=tap plugin/test/worker-fan-in-baseline-red.test.mjs`
control 把 reason 改回单句 ⇒ AC1(a)(b)(c) 变红
resume n/a: 纯函数改动，不占用长跑资源，无恢复语义


## AC

- [x] AC1 正臂（现成夹具，不新造）：复用 `plugin/test/worker-fan-in-baseline-red.test.mjs` 的
  `dist-nobuild` fixture，断言
  (a) `baselineEquivalence.verdict.reason` 匹配 `/exit=3/`；
  (b) 匹配 `/log=fan-in-suite-.+~baseline-.+\.log/`；
  (c) `baselineEquivalence.log` 非 null 且 `.quay/<log>` 文件存在、其内容匹配 `/PREBUILT_DIST_MISSING/`；
  (d) `baselineEquivalence.baselineWorktree` 非 null 且等于夹具的 `baselineWorktree`。
- [x] AC2 负控制（字段不是恒量）：`dist-built`（绿基线）臂 ⇒ `verdict.kind === "exempt"`，且
  **不**出现 `baseline-side signatures unevaluable`——证明 (a)–(d) 的取值随基线读数变化。
- [x] AC3 有界：AC1 里 `verdict.reason.length <= 600`（前缀 + status + log 名 + 400 尾的上界）。
- [x] AC4 三态不塌：`plugin/test/worker-fan-in-baseline-red.test.mjs:825` 的
  `assert.match(..., /baseline-side signatures unevaluable/)` 与 `:1131` 的
  `baseline comparison not evaluated: baseline-side signatures unevaluable` 两条**原样通过**
  （只追加、不替换）。
- [x] AC5 取假：把 reason 改回单句（去掉 `exit=`/`tail:`）⇒ AC1(a)(b)(c) 变红；恢复后 `# fail 0`。

## DoD

- [x] AC1–AC5 全部通过，命令与原始输出逐字贴进本任务 §Verification（含 AC5 的两个对照读数）。
- [x] `node --test --test-reporter=tap plugin/test/worker-fan-in-baseline-red.test.mjs 2>&1 | grep -E "^# (tests|pass|fail)"` 打印 `# fail 0`。
- [x] `bash scripts/test.sh --for-task gap-baseline-red-unevaluable-reason-carries-rerun-status --allow-thin` 绿
      （首次 exit 3 = `PREBUILT_DIST_MISSING` 时，先在本 worktree 跑三条 build 命令再重跑）。
- [x] `npx tsc --noEmit -p tsconfig.json` 绿；`node --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task gap-baseline-red-unevaluable-reason-carries-rerun-status --worktree <worktree> --merge-target develop` 打印 `ANTI-DRIFT OK`。
- [ ] 落地后**第一次**生产 `baseline-side signatures unevaluable` 事件，其 reason 里带 `exit=` 与 `tail=`；可复跑的 unpark 检查（期望 `tail:true`）：`node -e "const fs=require('fs');const r=fs.readFileSync('.quay/fan-in-step-trace.jsonl','utf8').trim().split('\n').map(l=>JSON.parse(l)).filter(o=>o.step==='baseline-red'&&o.verdict==='not-evaluated');console.log(JSON.stringify({n:r.length,tail:r.filter(o=>/rerun exit=/.test(String(o.reason||''))).length}))"`（待外部）。

## Verification

### AC1 — 正臂（复用 `dist-nobuild` 夹具，不新造）

```
$ node --test --test-reporter=tap --test-name-pattern='AC1 \(pre-fix control\)' plugin/test/worker-fan-in-baseline-red.test.mjs
# [AC1 pre-fix control] verdict=not-evaluated prebuiltSource=not-applicable reason=baseline-side signatures unevaluable: no-failure-signature-lines (rerun exit=3; log=fan-in-suite-gap-baselinered-dist-nobuild~dist-nobuild~baseline-1797181129517-759fcd.log; tail: zbLA/baseline/packages/quay-native/dist/quay-native.js | - /tmp/baselinered-dist-nobuild-48zbLA/baseline/plugin/vendor/quay/dist/quay.js | - /tmp/baselinered-dist-nobuild-48zbLA/baseline/plugin/vendor/quay-native/dist/quay-native.js | scripts/test.sh: run: node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist)
ok 1 - AC1 (pre-fix control) — a provisioned-but-never-built baseline worktree dies on PREBUILT_DIST_MISSING: the A/B is not-evaluated and the pre-existing red can never be exempted
# tests 1
# pass 1
# fail 0
```

- (a) `reason` 匹配 `/exit=3/` ✓（`rerun exit=3`）
- (b) 匹配 `/log=fan-in-suite-.+~baseline-.+\.log/` ✓（`log=fan-in-suite-gap-baselinered-dist-nobuild~dist-nobuild~baseline-1797181129517-759fcd.log`）
- (c) `baselineEquivalence.log` 非 null、`<root>/.quay/<log>` 存在且正文匹配 `/PREBUILT_DIST_MISSING/` ✓（测试内三条断言通过）
- (d) `baselineEquivalence.baselineWorktree === path.join(fx.base, "baseline")` ✓

### AC2 — 负控制（`dist-built` 绿基线臂）

同一文件 `AC1+AC2 (positive arm)` 用例：`verdict.kind === "exempt"`，且序列化后的
`baselineEquivalence` 不含 `baseline-side signatures unevaluable`（新增断言通过）——证明 AC1(a)–(d)
的取值随基线读数变化，不是恒量。

### AC3 — 有界

`reason.length = 581 <= 600`（与上面 AC1 同一行读数）。

### AC4 — 三态不塌（只追加、不替换）

`plugin/test/worker-fan-in-baseline-red.test.mjs:825` 的 `assert.match(..., /baseline-side signatures unevaluable/)`
与 `:1131` 的 `baseline comparison not evaluated: baseline-side signatures unevaluable` 原样保留、原样通过。

### AC5 — 取假（对照读数）

变异①（reason 改回单句，去掉 `exit=`/`log=`/`tail:`）：

```
$ node --test --test-reporter=tap --test-name-pattern='AC1 \(pre-fix control\)' plugin/test/worker-fan-in-baseline-red.test.mjs
not ok 1 - AC1 (pre-fix control) — a provisioned-but-never-built baseline worktree dies on PREBUILT_DIST_MISSING: the A/B is not-evaluated and the pre-existing red can never be exempted
  error: 'AC1(a) — reason 必须带基线重跑的退出码（PREBUILT_DIST_MISSING ⇒ exit 3）'
# tests 1
# pass 0
# fail 1
```

变异②（保留 `exit=`，去掉 `log=`）：

```
  error: 'AC1(b) — reason 必须点名基线日志落点'
# tests 1
# pass 0
# fail 1
```

变异③（reason 完整，但 `obs` 第三参缺省）：

```
  error: 'AC1(c) — 读数上的 log 字段不得再是 null'
# tests 1
# pass 0
# fail 1
```

恢复后：

```
$ node --test --test-reporter=tap plugin/test/worker-fan-in-baseline-red.test.mjs
# tests 33
# pass 33
# fail 0
```

### DoD — 套件 / 类型 / 漂移

```
$ bash scripts/test.sh --for-task gap-baseline-red-unevaluable-reason-carries-rerun-status --allow-thin
…（首次 exit 3 = PREBUILT_DIST_MISSING；按 DoD 先在本 worktree 跑三条 build 命令：build-dist.mjs ×2 + sync-vendor.sh --sync-dist，exit 0）
ℹ tests 43
ℹ pass 43
ℹ fail 0
exit=0
```

```
$ npx tsc --noEmit -p tsconfig.json
（无输出）
tsc exit=0
```

```
$ node --no-warnings --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task gap-baseline-red-unevaluable-reason-carries-rerun-status --worktree <worktree> --merge-target develop
ANTI-DRIFT OK: task gap-baseline-red-unevaluable-reason-carries-rerun-status — 2 actual file(s), all within declared Touches (3 glob(s))
exit=0
```

## Touches

- plugin/scripts/worker-fan-in.ts
- plugin/test/worker-fan-in-baseline-red.test.mjs
- tasks/gap-baseline-red-unevaluable-reason-carries-rerun-status.md

## Dark Axis

该轴仍暗，理由：本改动只扩展一个既有本地帮手的可选参数与一句 reason 文本，不新增模块间 import 边、不
新增包依赖、不改任何生产默认、并发与资源行为，L_D/L_G 的依赖图与环结构与改动前相同，故无可采的数值
读数。

## Needs-Human

已解除：停放判据已知失效：（待外部） 注解落在续行，parking judge 只读 checkbox 首行；body 已改为首行行尾注解 + 补 `## Contract` 六键，重跑 judge=clean。

**解除方式**：2026-12-13T16:14Z `lifecycle_retreat needs-human→todo`（reason 同上），随后晋升驱动机械翻回 `ready`。停放判据复跑读数：`judgeUnsatisfiableUnannotatedAc` = `clean`（hits 0）。