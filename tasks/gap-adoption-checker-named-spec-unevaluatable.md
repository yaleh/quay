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

② **报出的行号失真**：实测 `codeOnlyText` 保持字符长度（15580 = 15580）但**不保持换行**（330 → 317 个换行），因为它把行注释的换行也替换成空格。于是 `oom-classify.ts` 真实在 `:283` 的调用被报成 `:270`（差 13 行 = 前面的注释行数）。这与该测试头注释「length-preserving, so line numbers stay valid」直接矛盾（硬规则 4：一个结构上不可能成立的读数承诺）。

## AC
- [ ] AC1（四臂，三态可分）：直接调 `specVerdicts`：(a) 内联 spec 且声明 `unknown` ⇒ `declared`；(b) 具名 `const spec = {...}` 且声明 `unknown` ⇒ `declared`；(c) 具名 spec 未声明 `unknown` ⇒ `omitted`；(d) 静态不可解析（import / 条件构造 / spread）⇒ `unevaluatable`。四个输入四种输出，逐条打印。
- [ ] AC2（能取假）：把 `plugin/scripts/oom-classify.ts` 里的 `unknown: "reject"` 删掉后，family-wide 扫描必须红并点名该文件（真实文件，不是 fixture）；还原后绿。
- [ ] AC3（行号真实）：对一个注释块位于调用之前的真实文件，报出的 `file:line` 必须等于源码中 `baseParseArgs(` 的真实行号（逐字相等断言）；用改动前的 `:270 vs :283` 作为负控制。
- [ ] AC4（不回归）：既有负控制「注释里的 unknown 不算声明」仍绿；非空性断言 `calls >= 20` 仍绿；该文件测试总数不减少。

## DoD
- [ ] 真实落地：family-wide 扫描在真实 `plugin/scripts/` 上把 `oom-classify.ts` 读成 `declared`，且其报出行号等于真实调用行；删掉 `unknown` 的 mutation 仍能红（AC2 实测）。
- [ ] 行号修复不靠放宽断言：`codeOnlyText` 的语义要么改为真正保持行号，要么检查器改用原始源码计算行号；两种方案任选，但 AC3 必须实跑通过。

## Touches
- plugin/test/gate-script-base-adoption.test.mjs
- plugin/test/source-text-lib.test.mjs
- plugin/scripts/source-text-lib.ts
- tasks/gap-adoption-checker-named-spec-unevaluatable.md