---
id: gap-routine-semantic-dedup-scan-dispatch-check-cli-shell
title: "semantic-dedup-scan: The whole CLI shell is copy-paste - same
  --root/--file/--json/--help loop, same two-level repo-root default, same
  JSON-or-PASS/RED rendering, same exit mapping"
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
The whole CLI shell is copy-paste - same --root/--file/--json/--help loop, same two-level repo-root default, same JSON-or-PASS/RED rendering, same exit mapping, same isDirectEntry guard - leaving only the absent-file policy genuinely different.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798198775097` · ts `2026-12-25T11:39:35.097Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|dispatch-check-cli-shell`
- 观测符号：`main`
- 涉及文件：
- `plugin/scripts/dispatch-preference-check.ts:119`
- `plugin/scripts/dispatch-record-fingerprint-reason-check.ts:125`
- kind：`same-symbol-multi-file`
- verdict：`real-duplication`

## Requested action
extract runTextCheckerCli({resolvePath, check, render, onAbsent})

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|dispatch-check-cli-shell` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-25T11:39:35.097Z

## Disposition
**处置：修掉（extract 落地），⛔ 不是「已有机制在管」。** 两处 `main()` 的 CLI shell 逐项相同却各自维护：
`--root`/`--file`/`--json`/`--help` token loop、两级 repo-root 默认、文件读、`--json` arm、`PASS`/`RED`
渲染、流选择、0/1 退出映射。唯一真不同的是**文件缺失时的策略** —— 倾向文件缺失 ⇒ RED，派发记录缺失 ⇒
PASS；那正是 `onAbsent`，也是本条不能折进既有 `runReportCli` 的原因（同一个 `readFileSync` 抛出，两个相反
的答案）。

- 新增 `plugin/scripts/gate-script-base.ts#runTextCheckerCli({name, helpText, defaultRoot?, resolvePath,
  check, render, onAbsent})` —— 与 `runCheckerCli` / `runReportCli` 并列的**第三个**模板；三者输出契约不同
  （两态 PASS/RED vs 三态 verdict(exit 0/1/3) vs `{ok,reason}` report），模板头注释逐条写明为何不合并。
- 两个载体各只留三样：help 文本、`render`（PASS/RED 措辞）、`onAbsent`（缺失文件语义）；两级 repo-root
  默认只在共享处计算一次。
- 族扫描（硬规则 5b）：`plugin/scripts` 中带私有 `--file` token walk 的模块，修复前 3 个、修复后 1 个
  （`preference-notification-check.ts`）。它留下是因为形态确实不同：三输入模式（`--text` 内联样本 /
  `--file` 样本 / 默认真实日志）、真实日志判决由**两次读**（日志 + 倾向基线）拼成、样本读失败是 exit 2
  （usage error）而非 PASS/RED。该理由连同**正反两向**的 allowlist 校验落在
  `plugin/test/text-checker-cli-template.test.mjs` 的 `PRIVATE_SHELL_ALLOWED`——条目一旦不再成立（文件没了，
  或它收敛了）测试就红，不会静默过期成一条过期豁免。

可核读数（在本任务 worktree 实跑，非断言）：
- 新旧行为对照：同一 argv 矩阵（14 例：help / 缺文件两向 / `--json` 两向 / 未知 flag / 裸 token / 退出码）
  分别跑主检出旧码与本 worktree 新码 —— 除下面两处外**逐字节相同**。
- 行为差异**只有两处**，且都是「接受输入的放宽/纠正」，不是契约收紧：
  ① `--root=<dir>`：旧码 `unknown argument: --root=…` exit 2 ⇒ 新码接受（`gate-script-base` 共享 parser 契约）；
  ② `--root --help` / `--file --help`（flag 缺值且紧跟 `--help`）：旧码把 `--help` 当成该 flag 的值 ⇒ RED；
     新码 help 胜出 ⇒ exit 0（与 `parseArgs` 既有的 help 契约一致）。
- 既有两个载体测试 + 共享 parser 相关共 8 个测试文件 ⇒ **208 tests / 0 fail**。
- 新增 `plugin/test/text-checker-cli-template.test.mjs` ⇒ **14 tests / 0 fail**（含两个方向的控制：前缀
  `main()` fixture 必须被判为「带 glue」、注释里的同名字样必须不命中；`--file` 族扫描正反两向；allowlist
  双向不过期）。
- 两个 checker 的 mutation case（`plugin/scripts/checker-mutation-cases/dispatch-preference-check.sh` /
  `…/dispatch-record-fingerprint-reason-check.sh`）⇒ exit 0（基线 GREEN → 注入 RED → 还原 GREEN）。
- `npx tsc --noEmit`（worktree 根）⇒ 无输出、exit 0。
- `registry-bare-filename-scan.ts --check --root <worktree>` ⇒ exit 0（PASS，不是 exit 3 的 not-evaluated）。
- scoped gate `scripts/test.sh --for-task gap-routine-semantic-dedup-scan-dispatch-check-cli-shell
  --allow-thin` ⇒ exit 0，`ℹ fail 0`。

ADR-007 暗轴记录：
- L_G archguard(package-cycles, 主检出 scope b4f87b21, generatedAt 2026-12-07T01:55:03.717Z, 工具自报 stale vs HEAD f245c5fb1): cycles=0, maxScc=1, evaluated=true
- 读数来源须写明（否则会被读成 worktree 的现读数）：本任务 worktree 没有 `.archguard/query`，archguard 的读工具
  原文要求先跑 `archguard_analyze`（那会往 worktree 写分析产物），故取主检出 scope 的真实输出并标注其 stale；
  本次改动**不新增任何模块间依赖边**（两个载体本就 `import … from "./gate-script-base.ts"`），故 cycles=0
  这一读数不因本改动而改变方向。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `dispatch-check-cli-shell`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798198775097`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/dispatch-preference-check.ts`
- `plugin/scripts/dispatch-record-fingerprint-reason-check.ts`
- `plugin/scripts/gate-script-base.ts`
- `plugin/test/text-checker-cli-template.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-dispatch-check-cli-shell.md`