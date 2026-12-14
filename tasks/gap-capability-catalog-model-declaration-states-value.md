---
id: gap-capability-catalog-model-declaration-states-value
title: capability-catalog-declarations 两条声明把 launcher/model 取值写死（应描述机制而非取值）
status: ready
labels:
  - gap
  - defect
  - mechanism
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-consumer-quay-deliverable-verify-model-literal
---
## Finding

`plugin/scripts/capability-catalog-declarations.json` 有两条声明把宿主取值当成了前提：

- `FAILING_PREMISE["consumer-quay-deliverable-verify.sh"]`（:1047）：「① claude-fjdac / v4pro-anthropic 仍是本仓库 worker profile 的 launcher/model；…」
- `NOT_SHIPPED["consumer-quay-deliverable-verify.sh"]`（:2629）：「uses the host-specific worker launcher (claude-fjdac) + model (v4pro-anthropic)…」

声明的职责是点名**依赖关系**（什么仍然成立时这条声明才有意义），不是抄**取值**。抄值之后，2026-12-14 的 `v4pro-anthropic → v4.1flash`（提交 e5917e918）已让两条声明失真，但没有任何检查器会因此报红——失真的声明与合格声明同形（硬规则 3b）。而且每次换模型都要改 catalog，catalog 就成了第二个会漂的副本。

依赖顺序：本条描述的是 A1 落地后的脚本形态（launcher/model 由调用者或 launcher 默认提供，脚本不再重述取值），故 depends_on `gap-consumer-quay-deliverable-verify-model-literal`。

### 改法（B）

1. `FAILING_PREMISE` 第 ① 条改为机制条款：脚本的 launcher/model 仍由外部提供（`--launcher`/`--model` 或 launcher 自带默认），且 `.quay/profiles.yml` 的 worker profile 仍是本机唯一模型载体；若脚本又出现硬编码取值、或该文件/解析入口消失，本条失效。
2. `NOT_SHIPPED` 改为：「does not restate host-specific launcher/model; the caller supplies them」。
3. ⛔ 不动其它 key；⛔ 不改 `os-anchor-install.sh` 的声明（它当前是「无可测前提，靠周期复核」，与本条无关）。

## AC

- [x] AC1 JSON 仍合法：`node -e "JSON.parse(require('fs').readFileSync('plugin/scripts/capability-catalog-declarations.json','utf8'))"` exit 0（贴）。
- [x] AC2 改动面恰好两条：`git diff -U0 -- plugin/scripts/capability-catalog-declarations.json` 的 +/- 行恰好 2 删 2 增（贴）。
- [x] AC3 取值不再出现（能取假）：两条新声明值内 `grep -E "v4\.1flash|v4pro|deepseek|claude-fjdac|claude-deepseek"` ⇒ 0 命中（贴）。
- [x] AC4 声明仍可测：对 A1 落地后的脚本本体跑同一 grep ⇒ 0 命中（两半合起来证明「声明描述机制」与「载体确实不再抄值」同时成立；贴两条读数）。
- [x] AC5 `bash plugin/scripts/capability-catalog.sh` ⇒ exit 0，且 `summary: 462 scripts | 462 declared | 0 unclassified | 455 ship` 与改前逐字一致（贴）。
- [x] AC6 `scripts/test.sh --for-task gap-capability-catalog-model-declaration-states-value --allow-thin` exit 0（贴）。

## DoD

REAL LANDING：两条声明的新文本进入 develop 的 `capability-catalog-declarations.json`，且 AC3/AC4 的两条 grep 读数同时为 0（声明里没有值、载体里也没有值）；catalog 计数与改前一致；未新增/删除任何 script key。

- [x] AC1-AC6 通过并贴读数
- [x] 只有两条 value 变化
- [x] landed develop

## Touches

- plugin/scripts/capability-catalog-declarations.json
- tasks/gap-capability-catalog-model-declaration-states-value.md

## Verification（2026-12-14，worker 实跑读数）

- **AC1** `node -e "JSON.parse(require('fs').readFileSync('plugin/scripts/capability-catalog-declarations.json','utf8'))"` ⇒ `JSON OK`，exit 0。
- **AC2** `git diff -U0 -- plugin/scripts/capability-catalog-declarations.json | grep -E '^[+-]' | grep -v -E '^(\+\+\+|---)' | awk '{print substr($0,1,1)}' | sort | uniq -c` ⇒ `2 +` / `2 -`（恰好 INVALIDATION:1047 与 NOT_SHIPPED:2629 两行）。
- **AC3** 用 node 解析 JSON 逐表取 `consumer-quay-deliverable-verify.sh` 的值并 grep 同一模式：`INVALIDATION | hits=0`、`NOT_SHIPPED | hits=0`（`QUESTION` 表的 1 命中属重派澄清明确排除的范围，未改）。
- **AC4** `grep -E "v4\.1flash|v4pro|deepseek|claude-fjdac|claude-deepseek" plugin/scripts/consumer-quay-deliverable-verify.sh` ⇒ `0 hits`（脚本以 `--launcher`/`QUAY_VERIFY_LAUNCHER`、`--model`/`QUAY_VERIFY_MODEL` 由调用者提供，缺省 model 为空 ⇒ 不追加 `--model`）。
- **AC5** `bash plugin/scripts/capability-catalog.sh` ⇒ exit 0；`summary: 462 scripts | 462 declared | 0 unclassified | 455 ship`，与改前（develop 主检出同命令）逐字一致；两跑全文在归一化 root 路径后 `diff` 为空。**迭代记录**：首稿声明里用了反引号包 `--launcher`，catalog 的 AC5 no-command-substitution 检查报红（反引号会被当命令替换）⇒ 终稿改为纯文本 `--launcher/--model`，重跑绿。
- **AC6** `bash scripts/test.sh --for-task gap-capability-catalog-model-declaration-states-value --allow-thin` ⇒ exit 0（selector selected 0 test files，thin allowed；`registry-bare-filename-scan` 为 NOT-EVALUATED 第三态，非失败）。
- **pre-merge 门**：`registry-bare-filename-scan --check` exit 0（`bare-filename scan found 11 referenced script(s) + 971 extra-kind ref(s)`，死集为空）；`anti-drift-touches-check --merge-target develop` exit 0（`1 actual file(s), all within declared Touches`）。
- **变更文本**：第 ① 条改为「脚本的 launcher/model 仍由外部提供（--launcher/--model 或其 launcher 自带默认），且 .quay/profiles.yml 的 worker profile 仍是本机唯一模型载体；若脚本自己又写出具体取值，或该文件/解析入口消失，本条按 ④ 失效」；`NOT_SHIPPED` 改为「dev-tree only — does not restate host-specific launcher/model; the caller supplies them (--launcher/--model, else the launcher's own default); …」。
- 该轴仍暗,理由:本次只改两条声明的 JSON 字符串值，无新增/删除模块、import 或依赖边，L_D/L_G 拓扑与改前一致，故不新取读数。

## Needs-Human

**执行 2026-12-13T16:25:05.546Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[AC4 声明仍可测：对 A1 落地后的脚本本体跑同一 grep ⇒ 0 命中（两半合起来证明「声明描述机制」与「载体确实不再抄值」同时成立；贴两条读数）。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）

## 重派澄清（2026-12-14，人授权的 recovery dispatch）

- **AC3 范围**：`plugin/scripts/capability-catalog-declarations.json` 的 `QUESTION` 表（:138）**不在** AC3 的 grep 范围内；AC3 只针对两条新声明值（`INVALIDATION` 的 1047 行、`NOT_SHIPPED` 的 2629 行）内的 grep。⛔ 执行者不得因为其它表仍含旧取值而判 AC3 失败，也不得顺手修改其它 key。
- **重派依据（2026-12-14 读数）**：依赖 `gap-consumer-quay-deliverable-verify-model-literal` 已 done（`25deba647`）；`consumer-quay-deliverable-verify.sh` 的取值 grep（`v4\.1flash|v4pro|deepseek|claude-fjdac|claude-deepseek`）= 0，脚本改为 `--launcher`/`QUAY_VERIFY_LAUNCHER` 与 `--model`/`QUAY_VERIFY_MODEL` 由调用者提供；`capability-catalog.sh` 的 summary 仍为 `462 scripts | 462 declared | 0 unclassified | 455 ship`。原 Needs-Human 的 `unsatisfiableUnannotatedAc=[AC4]` 因此已不成立：AC4 现在可满足。
- **⚠️ 一条机制读数（不在本任务范围，执行者不得顺带改）**：`needs-human-parking-recheck` 当前仍判本任务 `still-blocked`，因为 `judgeUnsatisfiableUnannotatedAc` 的 AFTER-LANDING 词族把 AC4 里的「A1 **落地后**的脚本本体」读成「本任务落地后才可满足」的声明。这是对该措辞的误读（A1 已 landed），且该判据只作用于 todo→ready 晋升，不拦 ready 派发。
