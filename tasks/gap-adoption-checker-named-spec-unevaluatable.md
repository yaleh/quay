---
id: gap-adoption-checker-named-spec-unevaluatable
title: adoption 检查器只读内联 spec ⇒ 具名 const spec 的合法写法被判 unevaluatable；且
  codeOnlyText 让报出的行号偏移
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Finding
两处实测，同一文件：`plugin/test/gate-script-base-adoption.test.mjs`。

① **具名 spec 不可读**：`specVerdicts`（:272）只取 `baseParseArgs(...)` 实参里的第一个顶层 `{...}`。`plugin/scripts/oom-classify.ts:269` 写 `const spec: CliSpec = { ... unknown: "reject" ... }`、`:283` 写 `baseParseArgs(argv, spec)` ⇒ 返回 `unevaluatable`，family-wide 扫描红。`unevaluatable` 本身是诚实的三态（不算 3b 违规），但一种完全合法的写法被永久判红，且错误信息读起来像仪器故障——它确实是仪器限制。

② **报出的行号失真**：实测 `codeOnlyText` 保持字符长度（15580 = 15580）但**不保持换行**（331 → 318 个换行），因为块注释分支把 `\n` 也替换成空格。于是 `oom-classify.ts` 真实在 `:283` 的调用被报成 `:270`（差 13 行 = 被吞掉的 13 个注释换行）。这与该测试头注释「length-preserving, so line numbers stay valid」直接矛盾（硬规则 4：一个结构上不可能成立的读数承诺）。

## Fix
- `specVerdicts` 现在解析**具名** spec：实参是裸标识符时，回到源码找模块级 `const|let|var <id>[: T] = { ... }` 并读它的顶层键。静态不可解析者（import 绑定 / 条件构造 / 顶层 spread / 未闭合调用 / **同名声明出现两次**）仍是 `unevaluatable`——**第四种独立读数**，而不是"红"。判据新增 `spec` 字段（`inline` / `named:<id>` / `unresolved`），报告说得出判定来自哪条臂。
- 顶层 spread 无显式 `unknown`/`strict` ⇒ `unevaluatable`（"读不出"不得写成"缺席"）；显式键优先于 spread。同名绑定出现两次 ⇒ `unevaluatable`（读哪一个都是猜，猜成 `declared` 就是假绿，硬规则 3b）。
- `source-text-lib.ts#maskComments`：**换行符永不被屏蔽**（块注释分支是此前唯一把 `\n` 一起屏蔽的分支，`//` 与 `#` 分支本来就停在换行处）⇒ `codeOnlyText` 同时保持**偏移**与**行号**。`specVerdicts` 的行号仍从**原始源码**取（`lineOf(source, i)`），不依赖掩码语义。

## AC
- [x] AC1（四臂，三态可分）：直接调 `specVerdicts`：(a) 内联 spec 且声明 `unknown` ⇒ `declared`；(b) 具名 `const spec = {...}` 且声明 `unknown` ⇒ `declared`；(c) 具名 spec 未声明 `unknown` ⇒ `omitted`；(d) 静态不可解析（import / 条件构造 / spread）⇒ `unevaluatable`。四个输入四种输出，逐条打印。 — 实测（直接 `import` 测试文件的 `specVerdicts` 并逐臂调用，`.quay/ac-namedspec-evidence/ac1-arms.txt`）：(a) `declared/inline`；(b) `declared/named:spec`；(c) `omitted/named:spec`；(d1 import 绑定) `unevaluatable/named:SPEC`（reason: no module-level object-literal declaration）；(d2 条件构造) `unevaluatable`；(d3 具名 spread) `unevaluatable`（reason: top-level spread may carry the key）；(d5 同名双声明) `unevaluatable`。提交内测试 `specVerdicts: four DISTINCT readings across the arms…`（8 条臂）覆盖同一四态并逐条 console.log；scoped gate 跑内实见 `(a)…(d5)` 八行。
- [x] AC2（能取假）：把 `plugin/scripts/oom-classify.ts` 里的 `unknown: "reject"` 删掉后，family-wide 扫描必须红并点名该文件（真实文件，不是 fixture）；还原后绿。 — 实测：把承载分支 `task/gap-oom-fixture-unit-naming-and-classifier` 上的**真实文件**原样放进 `plugin/scripts/` 后 `--test plugin/test/gate-script-base-adoption.test.mjs` ⇒ 29/29 绿（exit 0，`ac2-arm-green.txt`）；删除该文件中的 `  unknown: "reject",` 行后同一命令 ⇒ 28/29，红为 `these specs omit the unknown key … : oom-classify.ts:282`（删行后调用真实位于 282，`ac2-arm-mutated.txt`）；还原 ⇒ 29/29 绿（`ac2-arm-restored.txt`）。
- [x] AC3（行号真实）：对一个注释块位于调用之前的真实文件，报出的 `file:line` 必须等于源码中 `baseParseArgs(` 的真实行号（逐字相等断言）；用改动前的 `:270 vs :283` 作为负控制。 — 实测（`ac2-ac3-real-file.txt`）：真实文件里 `grep -n 'baseParseArgs(argv, spec)'` ⇒ `:283`，`specVerdicts` 返回 `{"line":283,"verdict":"declared","spec":"named:spec"}`，且 `srcLines[282]` 逐字为 `const parsed = baseParseArgs(argv, spec);`；同文件 `codeOnlyText` 换行数 331 = 331。负控制（`ac3-prefix-negative-control.txt`）：用 `HEAD` 版测试文件 + `HEAD` 版 `source-text-lib.ts` 跑同一真实文件 ⇒ `could not read the spec object of these calls: oom-classify.ts:270`（26 tests / 25 pass / 1 fail）。提交内另有 family-wide 测试「every reported line points AT a baseParseArgs( call in the raw plugin/scripts source」把"报出行号所在行必须含 `baseParseArgs(`"对全部真实文件逐条断言。
- [x] AC4（不回归）：既有负控制「注释里的 unknown 不算声明」仍绿；非空性断言 `calls >= 20` 仍绿；该文件测试总数不减少。 — 实测：`ac4-both-files-green.txt`——`gate-script-base-adoption.test.mjs` 29 tests / 29 pass（改动前 26，见 `ac3-prefix-negative-control.txt` 的 `tests 26`）；`source-text-lib.test.mjs` 39 tests / 39 pass（新增 1 条断言行号保持）；两文件合计 68/68，exit 0。「a comment mentioning the key is not a declaration」与 `assert.ok(calls >= 20, …)` 均在绿跑内。scoped 门（`bash scripts/test.sh --for-task gap-adoption-checker-named-spec-unevaluatable --allow-thin`）exit 0，实跑 68 tests / 68 pass；`--verify-run` 同一命令 `exitCode:0 / classification:"green" / mustFix:[]`。

## DoD
- [x] 真实落地：family-wide 扫描在真实 `plugin/scripts/` 上把 `oom-classify.ts` 读成 `declared`，且其报出行号等于真实调用行；删掉 `unknown` 的 mutation 仍能红（AC2 实测）。 — 实测见 AC2/AC3：`declared` @ `:283`，mutation 红 @ `:282`（删行后的真实行号），还原绿。⚠ 载体说明：`plugin/scripts/oom-classify.ts` 目前只存在于承载任务分支 `task/gap-oom-fixture-unit-naming-and-classifier`（develop 尚无，`git cat-file -e develop:…` 失败），故本条测量是把该分支上的真实文件**原样**放进本 worktree 的 `plugin/scripts/` 跑的；该文件未提交（不在本任务 `## Touches`），测量后已移除以避免与承载分支双写。
- [x] 行号修复不靠放宽断言：`codeOnlyText` 的语义要么改为真正保持行号，要么检查器改用原始源码计算行号；两种方案任选，但 AC3 必须实跑通过。 — 两条都做了，且断言未放宽：①`maskComments` 块注释分支不再屏蔽 `\n`（`codeOnlyText` 行号/偏移双保持，新增 `source-text-lib.test.mjs` 断言：块注释内换行 `mask==0`，并对每个偏移断言 `lineOf(src,i) === codeOnlyText(src).slice(0,i).split("\n").length`）；②`specVerdicts` 改用 `lineOf(source, i)`（原始源码）计算行号。AC3 的逐字相等断言与 family-wide 行号扫描均已实跑通过，负控制证明修复前读作 `:270`。

## Evidence
证据文件（worktree 内、untracked）：`.quay/ac-namedspec-evidence/{ac1-arms,ac2-ac3-real-file,ac2-arm-green,ac2-arm-mutated,ac2-arm-restored,ac3-prefix-negative-control,ac4-both-files-green}.txt` + 两个驱动脚本 `arms.mjs` / `real-file.mjs`。⛔ 证据用 `.txt` 而不是 `.log`：`refresh-worktree-quay.sh` 的 `REFRESH_SNAPSHOT_EXCLUDE` 含 `*.log`，会把它们从 worktree 快照中剪掉（本轮实测）。

## ADR-007 dark-axis
该轴仍暗,理由:本 diff 只改 `plugin/scripts/source-text-lib.ts`（0 import 的叶子，改动后仍 0）与两个测试文件，未增删任何模块依赖边，`L_D`/`L_G` 对本改动无可测增量（不谎报未跑过的 archguard 读数）。

## Touches
- plugin/test/gate-script-base-adoption.test.mjs
- plugin/test/source-text-lib.test.mjs
- plugin/scripts/source-text-lib.ts
- tasks/gap-adoption-checker-named-spec-unevaluatable.md

## Blocker

**2026-12-11T06:54:06.777Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=ff: fan-in-ff-merge: suite 证书 — suite_head..tip 恰为本任务的单个 flip-done 提交（身份判定：仅 M tasks/gap-adoption-checker-named-spec-unevaluatable.md）⇒ 判惰性，⛔ 未调分类器
fan-in-ff-merge: FF FAILED — ! [rejected]            task/gap-adoption-checker-named-spec-unevaluatable -> develop (non-fast-forward); not a fast-forward. Retry record written (attempt 1). Return to 无锁段 step 1 (merge develop again — 必须 merge 不得 rebase, AC75), re-judge the delta (step 2) and re-run.
fan-in-ff-merge: measure ff_only_locked=false
- run_id：wk-prod-anchor
- session_id：7106917b-5990-42cc-9bf1-e15bc1d42fea
