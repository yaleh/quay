---
id: gap-ac911-loaded-version-third-src-root-shim
title: AC-911 回归：d047b0156 让 loaded-version.ts 成为第 3 个 src 根 FORWARDING shim——删
  shim、消费方改指 core/、棘轮扩到它 + suite 级真树断言
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-911
depends_on:
  - gap-worktree-prebuild-dist-contract
---
## Proposal

**机械事实（立案当轮实测，cwd = git 根）**：AC-911 的 shipped criterion 现在读 **3**，不是 2：

```
$ grep -rln 'FORWARDING re-export' packages/quay/src/*.ts
packages/quay/src/abi.ts
packages/quay/src/loaded-version.ts
packages/quay/src/config.ts

$ n=$(grep -rln 'FORWARDING re-export' packages/quay/src/*.ts | wc -l); if [ "$n" -ne 2 ]; then echo "src-root shim count is $n (want 2: abi.ts + config.ts)" >&2; exit 1; fi
src-root shim count is 3 (want 2: abi.ts + config.ts)   # exit 1
```

ledger evidence 记录同一读数：`AC-911` 最新 evidence `verdict: fail`，`reading: "acceptance failed (exit 1) — src-root shim count is 3 (want 2: abi.ts + config.ts)"`（2026-12-04T16:40:41Z）。第 3 个 shim 是 `packages/quay/src/loaded-version.ts`（首行 `// loaded-version.ts — FORWARDING re-export`，正文只有一行 `export * from "./core/loaded-version.ts";`）。

**为什么早先那次修复没守住（它当时并没有做错）**：前一个 claiming 任务 `gap-ac911-src-root-forwarding-shim-deletion`（status: done，`goal_ac: AC-911`，commit `fb1c1a240` 2026-10-21）删掉了 10 个具名 shim；**那一刻** `loaded-version.ts` 仍是 src 根上的**真实现**（不是转发面），所以 AC-911 当时确实读 2。**8 天后** `d047b0156`（2026-10-29，"refactor(init): split init.ts god module into phase modules under src/init/"）把它的实现下沉到 `core/loaded-version.ts`，并在 src 根留下 `FORWARDING re-export` 头 + 一行 `export *`。没有任何守卫拦住它：

- `plugin/scripts/import-graph-check.ts` 的 `RETIRED_SRC_ROOT_SHIMS` 只钉住那 10 条具名路径（:195 注释明说 `abi.ts` / `config.ts` 是**仅有的**两个永久公开 shim），`loaded-version.ts` 不在名单里；
- AC-911 自己的 criterion 在 GOAL-907 被标 `achieved`（`longTerm:false`）后离开复验域，不再每轮求值 ⇒ 一条**新增**的第 3 个 shim 可以静默存活 5+ 周，直到本轮被重新直接求值。

**机制方向（make the guarantee TRUE again，不 supersede）**：GOAL-907 退出条件 ① 逐字就是「带该头注释的文件恰为 2 个，且逐字是 abi.ts 与 config.ts」；`import-graph-check` 的注释也把这两个定为唯一永久公开面。⇒ 删掉第 3 个转发面、把所有消费方改指 `core/loaded-version.ts`，并把守卫的生效面从「AC 复验域」移到「suite 级真树断言」，使**任何**未来的第三个 header-bearing src 根 shim 都变红（不只这一条）。

**消费方分类（本轮 grep 实测）**：

1. **静态 import（5 处，全部改指 `core/loaded-version.ts`）**：
   - `packages/quay/src/init.ts:50` — `from "./loaded-version.ts"` → `"./core/loaded-version.ts"`
   - `packages/quay/src/cli/server.ts:72` — `"../loaded-version.ts"` → `"../core/loaded-version.ts"`
   - `packages/quay/test/init.test.mjs:38` — `"../src/loaded-version.ts"` → `"../src/core/loaded-version.ts"`
   - `packages/quay/test/init-install-steps-user-scope.test.mjs:23` — 同上
   - `plugin/scripts/driver-runtime.ts:633` — `"../../packages/quay/src/loaded-version.ts"` → `"../../packages/quay/src/core/loaded-version.ts"`（`plugin/ → packages/quay/src/core/` 是既有受认可方向：同目录的 `anti-drift-touches-check.ts`、`measure-trend-check.ts` 已直接深引用 core/）
2. **会因删除而失真的路径字面量（5 处，只改落点、不改论断）**：`plugin/scripts/driver-runtime.ts:615` 与 `:3427`（注释里的 `packages/quay/src/loaded-version.ts`）、`plugin/scripts/resolve-quay-cli.ts:45`（注释，与该文件实现的 tier 规则同源）、`docs/references/external-consumer-cli-location.md:135` 与 `:137`、`plugin/scripts/capability-catalog-declarations.json:879`（`resolve-quay-cli.ts` 的失效前提里点名该路径）。
3. **不是消费方（不动）**：`tasks/*.md` 历史任务体、`plugin/fixtures/ownership-*/*.arch.json` 与 `docs/analysis/ownership-tool-replay-results.json`（历史 replay 快照，不是 live 路径）、`packages/quay/src/core/fs-path.ts` / `core/server-state.ts` / `systemd-scope.ts` 里不写具体路径的散文引用、`packages/quay/dist/**` 与 `plugin/vendor/**`（未跟踪构建产物）。

**非目标**：`abi.ts` / `config.ts` 不动；`core/loaded-version.ts` 的实现不改；`gate/shared/acceptance-runner.ts` 的转发头在子目录、不在 `src/*.ts` 根判据内，不动；不重建 dist/vendor。

<!-- dedup-ref -->**去重与粒度（机制判定，不是症状关键词）**：全库 `goal_ac: AC-911` 命中 2 条，均为 `done`（`gap-ac911-src-root-forwarding-shim-deletion`、`gap-goal907-add-exit-conditions`）⇒ 按本轮规则不是 in-flight 重复，而是「早先修复未守住」的证据；机制关键词（`FORWARDING re-export` / src 根 shim / loaded-version 转发面）无 open 任务。相关但不同机制：`gap-ac349-forwarding-clause-survived-shim-deletion`（todo，`goal_ac: AC-349`）重锚的是**判据文本**里对已删 10 个转发面的引用，本任务处理**树上真实存在的第 3 个转发面**并扩棘轮，验收独立。`task-granularity-advice.ts --json` 的 `peers` 只有 `gap-anchor-exit-without-trace-result-success` 与 `gap-meta-anchorhosts`（ready，共享 `plugin/scripts/driver-runtime.ts` 单文件）；决定 **separate**：本任务在该文件里只改一行 import 与两行注释，两个 peer 的机制是 anchor 退出痕迹 / meta anchor host，合并会把无关验收捆在一起。

## Plan

1. **改指 5 处静态 import**（Proposal 第 1 类）；完成后 `grep -rn "loaded-version" --include=*.ts --include=*.mjs packages plugin`，去掉 `/core/` 命中后应只剩待删的 shim 本文件，以及 Proposal 第 2/3 类里已分类的散文与历史快照。
2. **删除 shim**：`git rm packages/quay/src/loaded-version.ts`，随后立刻跑 AC1 / AC2 两条命令。
3. **扩棘轮**：`plugin/scripts/import-graph-check.ts` 的 `RETIRED_SRC_ROOT_SHIMS` 追加 `"packages/quay/src/loaded-version.ts"`；同批更新 :185-195 的 docstring（「ten modules」→ 具名 11 条，并写明 `loaded-version.ts` 是 2026-10-29 由 `d047b0156` 产生的第三个转发面，不是 2026-10-21 那十个之一）。`plugin/test/import-graph-check.test.mjs` 增加两条位置判定夹具：(a) 把 `packages/quay/src/loaded-version.ts` 以 `git ls-files` 可追踪形态放回 ⇒ `retiredShimHits` 点名该 path 且 exit 1；(b) 一行活的 `import … from "../../packages/quay/src/loaded-version.ts"` ⇒ 同样点名；仅注释提及该路径 ⇒ 不报。
4. **suite 级真树断言（把守卫从复验域移进 CI）**：`packages/quay/test/ac912-criterion-discriminates-shim-deletion.test.mjs` 的 arm A（production carrier）增加一条真树读数：`packages/quay/src/*.ts` 中首部带 `FORWARDING re-export` 的文件名集合**逐字等于** `["abi.ts","config.ts"]`（枚举 + 具名，不是只数 2；失败时打印实际清单）。并加一个负控制：同一 fixture 里放第 3 个带该头的文件 ⇒ 断言必须红（复用该文件已有的 `mkSingleShimTree` / `headerBearingCount` 手法；机器断言该负控制确实翻转，不是布尔常量）。
5. **更新会失真的路径字面量（Proposal 第 2 类）**：`driver-runtime.ts:615` / `:3427`、`resolve-quay-cli.ts:45`、`docs/references/external-consumer-cli-location.md:135` / `:137`、`capability-catalog-declarations.json:879` 的 `packages/quay/src/loaded-version.ts` → `packages/quay/src/core/loaded-version.ts`。
6. **验证**：
   - AC-911 shipped criterion（cwd=git 根）exit 0，stdout `OK: src-root shim count = 2`；
   - `node --experimental-strip-types plugin/scripts/import-graph-check.ts --json` → `retiredShimHits: []`、`retiredShimsChecked: true`、exit 0；`--selftest` exit 0；
   - `node --experimental-strip-types --test plugin/test/import-graph-check.test.mjs packages/quay/test/ac912-criterion-discriminates-shim-deletion.test.mjs packages/quay/test/init.test.mjs packages/quay/test/init-install-steps-user-scope.test.mjs packages/quay/test/architecture-boundaries.test.mjs plugin/test/driver-runtime-loaded-version-drift.test.mjs`；
   - `bash scripts/test.sh --for-task gap-ac911-loaded-version-third-src-root-shim`。
   ⚠️ worktree 陷阱（沿用前任务实测）：任务 worktree 的 `node_modules` 指向主检出 ⇒ 裸子路径/包级解析的绿不证明 worktree 改动生效；本任务只涉及相对路径，仍以 worktree 内的 `node --experimental-strip-types` 直跑为准。

## AC

- [x] **AC1（判据本体的直接读数）**：在任务树根执行 AC-911 的 shipped criterion，exit 0 且 stdout 恰为 `OK: src-root shim count = 2`；同批 `grep -rln 'FORWARDING re-export' packages/quay/src/*.ts` 输出恰为 `packages/quay/src/abi.ts`、`packages/quay/src/config.ts` 两行。⛔ 不接受「删掉 loaded-version.ts 的头注释但仍转发」这种 AC-911 盲区解——AC-912 的 file-existence 判据同批重跑仍须 exit 0，并贴出两份输出。
- [x] **AC2（第三个转发面真的消失，消费方全部改指 core/）**：`test ! -e packages/quay/src/loaded-version.ts` 且 `git ls-files packages/quay/src/loaded-version.ts` 为空；`grep -rn "src/loaded-version\|\.\./loaded-version\|\./loaded-version" --include=*.ts --include=*.mjs packages plugin` 中 live import 命中数为 0（散文/历史快照命中逐条贴出并说明为何不是消费方）；`packages/quay/src/core/loaded-version.ts` 仍在，且 5 个原消费方的 import specifier 指向它（贴 grep 结果）。
- [x] **AC3（棘轮覆盖这一条，且能取假）**：`import-graph-check.ts` 的 `RETIRED_SRC_ROOT_SHIMS` 含 `packages/quay/src/loaded-version.ts`；真树 `--json` 的 `retiredShimHits` 为空且 `retiredShimsChecked:true`；两项负控制各跑一次并贴输出：(a) 临时把 `packages/quay/src/loaded-version.ts` 写回（可被 `git ls-files` 追踪的形态）⇒ `retiredShimHits` 点名该 path 且 exit 1；(b) 临时加一行活 import 指向该路径 ⇒ 同样点名；仅注释里提到 ⇒ 不点名。
- [x] **AC4（suite 级真树断言，让同类新 shim 在 CI 变红）**：`ac912-criterion-discriminates-shim-deletion.test.mjs` 的 arm A 真树断言逐字比对 `["abi.ts","config.ts"]` 并打印实际清单；第 3 个 header-bearing 文件的负控制在该测试内实测翻转（红）。贴通过输出与负控制失败输出，且贴出断言读的是真树（不是 fixture）。
- [x] **AC5（行为不回归）**：`node --experimental-strip-types --test packages/quay/test/init.test.mjs packages/quay/test/init-install-steps-user-scope.test.mjs packages/quay/test/architecture-boundaries.test.mjs plugin/test/driver-runtime-loaded-version-drift.test.mjs plugin/test/import-graph-check.test.mjs` 全绿（含 `architecture-boundaries` arm A 的 P1/P2/P3 真树读数），贴 exit 0 与 pass/fail 计数。

## DoD

`packages/quay/src` 根下带 `FORWARDING re-export` 头的文件由 **3** 降为 **2**（`abi.ts` + `config.ts`），`loaded-version.ts` **真的被删除**（磁盘与 `git ls-files` 都没有），并且它的 5 个静态消费方（`src/init.ts`、`src/cli/server.ts`、两个 init 测试、`plugin/scripts/driver-runtime.ts`）全部指向 `packages/quay/src/core/loaded-version.ts`，没有 live import / 动态 import 指向已删路径。`import-graph-check` 的具名棘轮扩到这一条并在真树上读 0、在夹具注入下 exit 1（能取假）；`ac912-…test.mjs` 新增的**真树** allowlist 断言与第 3 文件负控制都在产物里，因此下一个 `refactor: split …` 再留新 shim 时 CI 会红，而不是等 AC 复验轮。`bash scripts/test.sh --for-task gap-ac911-loaded-version-third-src-root-shim` 绿，fan-in 后再跑一次 AC-911 的 shipped criterion 得 exit 0 / 读数 2，并把全部命令与实际输出写进任务的 `## Evidence`（时间戳 + 落地 commit）。

⛔ 不算达成：只删头注释不删文件；把 `grep` 判据放宽或改成 fixture-only 读数；棘轮只加测试内重实现而不扩 `RETIRED_SRC_ROOT_SHIMS`；只让 AC-911 的 ledger verdict 短暂翻 pass 却没有留下 suite 级守卫（同一个缺口会在下一次 `refactor: split` 再出现——本轮就是它的第二次）；以「重跑绿了」代替对已登记 flake 的证明。

## Touches

- packages/quay/src/loaded-version.ts
- packages/quay/src/init.ts
- packages/quay/src/cli/server.ts
- packages/quay/test/init.test.mjs
- packages/quay/test/init-install-steps-user-scope.test.mjs
- packages/quay/test/ac912-criterion-discriminates-shim-deletion.test.mjs
- plugin/scripts/driver-runtime.ts
- plugin/scripts/driver-version-readings.ts
- plugin/scripts/import-graph-check.ts
- plugin/scripts/resolve-quay-cli.ts
- plugin/scripts/capability-catalog-declarations.json
- plugin/test/import-graph-check.test.mjs
- docs/references/external-consumer-cli-location.md
- tasks/gap-ac911-loaded-version-third-src-root-shim.md

## Evidence

- 2026-12-04T19:02:49Z，落地 commit `5f79c25cb`（任务 worktree `/data/home/yale/work/quay-worktrees/gap-ac911-loaded-version-third-src-root-shim`，分叉点 develop `d59bee219`）。
- 结构轴读数（本 worktree 真树，`import-graph-check --json`）：`evaluated:true`，`files=642`，`edges=1855`。
- L_G import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0 retiredShimHits=0

### AC1 — 判据本体（cwd = 任务树根）

```
$ n=$(grep -rln 'FORWARDING re-export' packages/quay/src/*.ts | wc -l); if [ "$n" -ne 2 ]; then echo "src-root shim count is $n (want 2: abi.ts + config.ts)" >&2; exit 1; fi; echo "OK: src-root shim count = 2"
OK: src-root shim count = 2          # exit 0

$ grep -rln 'FORWARDING re-export' packages/quay/src/*.ts
packages/quay/src/config.ts
packages/quay/src/abi.ts             # 集合 = {abi.ts, config.ts}，大小 2

$ still=""; for m in adr-store branch-model contract-validator criterion-fidelity document-store frontmatter-store-base goal-store plugin-root store-commit worktree-namespace; do
    [ -e "packages/quay/src/$m.ts" ] && still="$still $m"; done
$ [ -z "$still" ] && echo "OK: 10 internal shims deleted"
OK: 10 internal shims deleted        # exit 0（AC-912 盲区解的反向仍在）
```

### AC2 — 第三个转发面消失、消费方改指 core/

```
$ test ! -e packages/quay/src/loaded-version.ts && echo ABSENT
ABSENT
$ git ls-files packages/quay/src/loaded-version.ts
（空，exit 0 = 0 行）
$ grep -rn "src/loaded-version\|\.\./loaded-version\|\./loaded-version" --include=*.ts --include=*.mjs packages plugin
（无输出，grep exit 1 = live import 命中 0）
$ test -f packages/quay/src/core/loaded-version.ts && echo PRESENT
PRESENT

# 5 个原消费方现在指向 core/：
packages/quay/src/init.ts:50:} from "./core/loaded-version.ts";
packages/quay/src/cli/server.ts:72:import { serveHostLoadedVersionReading } from "../core/loaded-version.ts";
packages/quay/test/init.test.mjs:38:import { projectScopedVersionReading } from "../src/core/loaded-version.ts";
packages/quay/test/init-install-steps-user-scope.test.mjs:23:import { userScopedInstallReading } from "../src/core/loaded-version.ts";
plugin/scripts/driver-runtime.ts:633:} from "../../packages/quay/src/core/loaded-version.ts";
```

非消费方的旧路径提及（逐条，均非 live import）：`plugin/scripts/driver-runtime.ts:615` / `:3427` 与 `plugin/scripts/resolve-quay-cli.ts:45` 是注释里的散文（本轮已改成 `core/` 落点）；`docs/analysis/ownership-tool-replay-results.json` 与 `plugin/fixtures/ownership-*/*.arch.json` 是历史 replay 快照（Proposal 第 3 类，不动）；`tasks/*.md` 是历史任务体（不动）。

### AC3 — 棘轮（真树读 0，负控制能取假）

```
$ node --experimental-strip-types plugin/scripts/import-graph-check.ts --json   # exit 0
"retiredShimHits": []
"retiredShimsChecked": true
"verdict": {"ok": true, ..., "retiredShimsBlocked": false}

$ node --experimental-strip-types plugin/scripts/import-graph-check.ts --selftest
PASS — all 14 case(s) behaved        # exit 0
```

负控制 (a)：临时把 shim 写回并 `git add`（`git ls-files` 可见形态）：

```
retiredShimHits=[{"path":"packages/quay/src/loaded-version.ts","kind":"file"}]
retiredShimsChecked=true
verdict.retiredShimsBlocked=true
exit=1
```

负控制 (b)：临时加一行活 import 指向已删路径：

```
retiredShimHits=[{"path":"packages/quay/src/loaded-version.ts","kind":"import","from":"plugin/scripts/__ac911-negative-control.ts","line":1}]
exit=1
```

负控制 (c)：同一路径只出现在注释里 ⇒ 不点名：

```
retiredShimHits=[]
exit=0
```

（三个临时文件均已删除；`git status` 中不再出现。）

测试层夹具同步扩到这一条：`plugin/test/import-graph-check.test.mjs` 新增 AC-911 (e)（文件重现 ⇒ `[{path,kind:"file"}]` + exit 1）与 (f)（活 import ⇒ `[{path,kind:"import",from,line}]` + exit 1；注释提及 ⇒ `[]` + exit 0），并断言 `RETIRED_SRC_ROOT_SHIMS.includes("packages/quay/src/loaded-version.ts")`。该文件 35 tests / 35 pass / 0 fail。

### AC4 — suite 级真树断言（arm A）+ 负控制（arm D）

```
$ node --experimental-strip-types --test packages/quay/test/ac912-criterion-discriminates-shim-deletion.test.mjs
[arm A] FORWARDING-bearing src-root files = ["abi.ts","config.ts"]          ← 断言读的是真树（REPO），不是 fixture
[arm D clean] FORWARDING-bearing src-root files = ["abi.ts","config.ts"]
[arm D third] FORWARDING-bearing src-root files = ["abi.ts","config.ts","loaded-version.ts"]   ← 负控制红
[arm D swap] FORWARDING-bearing src-root files = ["config.ts","loaded-version.ts"]             ← 计数仍 2 也红
✔ both criteria are extracted verbatim from the shipped goal records
✔ arm A — the shipped AC-912 criterion is TRUE on this tree and the 10 files are really gone
✔ arm D — a THIRD header-bearing src-root file flips the allowlist assertion RED (machine-checked, not a boolean)
✔ arm B — a comment-erased, still-forwarding tree is GREEN under AC-911 and RED under AC-912 in the same run
✔ arm C — a directed mutation of the shipped text flips the verdict, so the extraction is not an idle spin
ℹ tests 5 / pass 5 / fail 0
```

`assertHeaderAllowlist` 逐字比对 `SRC_ROOT_HEADER_ALLOWLIST = ["abi.ts","config.ts"]`，失败消息打印实际清单；arm D 用 `assert.doesNotThrow`（2 文件树）→ `assert.throws`（第 3 个 header-bearing 文件）→ `assert.throws`（header 换名、计数仍 2）三次真实翻转证明它不是恒绿常量。

### AC5 — 行为不回归（targeted tests）

```
$ node --experimental-strip-types --test packages/quay/test/init.test.mjs \
    packages/quay/test/init-install-steps-user-scope.test.mjs \
    packages/quay/test/architecture-boundaries.test.mjs \
    plugin/test/driver-runtime-loaded-version-drift.test.mjs \
    plugin/test/import-graph-check.test.mjs
ℹ tests 177 / pass 177 / fail 0 / cancelled 0 / skipped 0        # exit 0

$ node --experimental-strip-types --test packages/quay/test/architecture-boundaries.test.mjs
[arm1] scanned=34 importEdges=98 crossDirEdges=59 violations=0   # P1/P2/P3 真树读数
ℹ tests 8 / pass 8 / fail 0
```

### 预合并 + scoped 门（2026-12-04T19:15Z）

```
$ git -C <worktree> merge --no-edit develop      # develop = f6d756abe（c4dd611da..f6d756abe 全是 tasks/*.md 文档提交，零代码变更）
Merge made by the 'ort' strategy.                 # 0 冲突

$ node --no-warnings --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts \
    --task gap-ac911-loaded-version-third-src-root-shim --worktree <worktree> --merge-target develop
ANTI-DRIFT OK: task gap-ac911-loaded-version-third-src-root-shim — 12 actual file(s), all within declared Touches (13 glob(s))
# exit 0

$ QUAY_TEST_SKIP_QUAY_REFRESH=1 bash scripts/test.sh --for-task gap-ac911-loaded-version-third-src-root-shim --allow-thin
ℹ tests 247 / pass 247 / fail 0 / cancelled 0 / skipped 0        # exit 0（duration_ms 668257）
```

### 2026-12-07 — develop 合并（450 提交）+ develop 带来的第 6 个消费方

第一次 exited-not-landed 的续做轮。worktree 在上轮退出后落后 develop **450 个提交**（6 ahead），必须在落地前重新合入。

```
$ git -C <worktree> merge --no-edit develop      # develop = b472cd12e
CONFLICT (content): Merge conflict in plugin/scripts/capability-catalog-declarations.json
CONFLICT (content): Merge conflict in plugin/scripts/driver-runtime.ts

$ conflict-resolution-rules.ts --resolve-all <worktree>
2 unmerged path(s) — 0 machine-resolved, 2 need your judgment (MANUAL: 两个文件均非机器可判定规则)
```

**driver-runtime.ts**：develop 把整个「Layer 0 · 已加载内核版本」簇**迁出**成新叶子模块 `plugin/scripts/driver-version-readings.ts`（finding `gap-routine-architecture-analysis-god-module-driver-runtime-5262-lines`），冲突段 = 旧实现（HEAD）vs 搬迁后的 import+再导出（develop）。取 **develop 侧**（搬迁逐字）；本分支对该簇的 import/散文改动已由 git 的 auto-merge 保留在别处（合并后实测 `:485` 散文、`:503` import、`:3402` 注释均为 `core/loaded-version.ts`）。

**capability-catalog-declarations.json**：语义并集 —— develop 新增 4 条（`agy-compat-probe.ts` / `agy-mcp-path-probe.ts` / `agy-stage1-selfcheck.sh` / `prebuilt-dist-preflight.sh`）全部保留，`resolve-quay-cli.ts` 条目取本分支版本（`core/` 落点）。`JSON.parse` 通过。

**第 6 个消费方（develop 新增）**：`plugin/scripts/driver-version-readings.ts:28` 从 `../../packages/quay/src/loaded-version.ts` import 10 个符号 ⇒ 本轮改指 `core/loaded-version.ts`（import + `:7`/`:71` 两处散文），并把该文件加进 `## Touches`。同步把 `capability-catalog-declarations.json` 里 `driver-version-readings.ts` 失效前提中的同名路径字面量改成 `core/` 落点。合并后 live import 命中 **0**，**7** 个消费方全部指向 `core/loaded-version.ts`（新增的 `init/delivery-surface.ts` 本来就直接指 core/）。

合并后逐条复跑（全部在本 worktree 真树）：

```
$ grep -rln 'FORWARDING re-export' packages/quay/src/*.ts | sort
packages/quay/src/abi.ts
packages/quay/src/config.ts                       # AC1：OK: src-root shim count = 2（exit 0）
$ test ! -e packages/quay/src/loaded-version.ts && echo ABSENT ; git ls-files packages/quay/src/loaded-version.ts | wc -l
ABSENT
0                                                 # AC2
$ grep -rnE 'from "[^"]*(^|/)loaded-version\.ts"' --include=*.ts --include=*.mjs --include=*.js packages plugin | grep -v '/core/loaded-version'
（无输出，rc=1 = 0 条 live import）

$ node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --json   # exit 0
retiredShimHits: []   retiredShimsChecked: true   evaluated: true   files: 656   edges: 1893
verdict.ok: true      retiredShimsBlocked: false                # AC3 真树（合并后 files 642→656）

$ node --experimental-strip-types plugin/scripts/import-graph-check.ts --selftest
PASS — all 14 case(s) behaved                                   # exit 0
```

负控制（合并后重跑，用 `git add` 让文件进入 `git ls-files` 可见面，跑完即撤）：

```
(a) 写回 shim：  exit=1  retiredShimHits=[{"path":"packages/quay/src/loaded-version.ts","kind":"file"}]  checked=true blocked=true
(b) 活 import：  exit=1  retiredShimHits=[{"path":"packages/quay/src/loaded-version.ts","kind":"import","from":"plugin/scripts/__ac911-negative-control.ts","line":1}]  blocked=true
(c) 仅注释：     exit=0  retiredShimHits=[]  checked=true blocked=false
cleanup：git status 无 residue（三个临时文件均已删除/撤出索引）
```

```
$ node --no-warnings --experimental-strip-types --test packages/quay/test/ac912-criterion-discriminates-shim-deletion.test.mjs
[arm A] FORWARDING-bearing src-root files = ["abi.ts","config.ts"]                              ← 真树
[arm D clean] ["abi.ts","config.ts"] / [arm D third] [...,"loaded-version.ts"] / [arm D swap] ["config.ts","loaded-version.ts"]
ℹ tests 5 / pass 5 / fail 0                                      # AC4

$ node --no-warnings --experimental-strip-types --test packages/quay/test/init.test.mjs \
    packages/quay/test/init-install-steps-user-scope.test.mjs packages/quay/test/architecture-boundaries.test.mjs \
    plugin/test/driver-runtime-loaded-version-drift.test.mjs plugin/test/import-graph-check.test.mjs
ℹ tests 177 / pass 177 / fail 0                                  # AC5
```

L_G import-graph-check（合并后真树）: valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0 retiredShimHits=0

### scoped 门 + anti-drift（2026-12-07，最终合并树）

develop 在 scoped 门运行期间又前进了 7 个提交（peer 的 `driver-filters.ts` + 1 个测试 + 2 个任务体，与本任务 Touches 无交集、无代码重叠）；再合一次后在**最终树**上重跑同一道门：

```
# prebuilt-dist 前置（ensurePrebuiltDist 的三条命令，worktree 内真 build）：
$ node packages/quay/scripts/build-dist.mjs            # exit 0
$ node packages/quay-native/scripts/build-dist.mjs     # exit 0
$ bash plugin/scripts/sync-vendor.sh --sync-dist       # exit 0
$ ls -la packages/quay/dist/quay.js packages/quay-native/dist/quay-native.js plugin/vendor/quay/dist/quay.js plugin/vendor/quay-native/dist/quay-native.js
…… Dec  7 10:57（四个 bundle 全部新于最新 .ts 源）      # ⛔ 不是 PREBUILT_DIST_STALE

$ node --no-warnings --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts \
    --task gap-ac911-loaded-version-third-src-root-shim \
    --worktree /data/home/yale/work/quay-worktrees/gap-ac911-loaded-version-third-src-root-shim --merge-target develop
ANTI-DRIFT OK: task gap-ac911-loaded-version-third-src-root-shim — 13 actual file(s), all within declared Touches (14 glob(s))
# exit 0（13 = 上轮 12 + develop 带来的 plugin/scripts/driver-version-readings.ts）

$ QUAY_TEST_SKIP_QUAY_REFRESH=1 QUAY_PREBUILT_DIST_SOURCE=fresh-build bash scripts/test.sh \
    --for-task gap-ac911-loaded-version-third-src-root-shim --allow-thin
ℹ tests 226 / pass 226 / fail 0 / cancelled 0 / skipped 0
ℹ duration_ms 17722.548363
tmp-root-telemetry: root=/tmp/quay-suite-2158135-9XTJlM created=3 reaped=3 leaked=0 evaluated=true
SCOPED_GATE2_EXIT=0                                   # exit 0
```

`task_check`（native ABI）：`{"gate":"execute->done","ok":true,"acTotal":5,"acChecked":5,"reason":"all AC and DoD checkboxes checked; eligible to move to done"}`。

scoped-gate 缓存：`{"event":"scoped-gate-cache-written","task":"gap-ac911-loaded-version-third-src-root-shim","developSha":"<最终 develop sha>","cacheFile":"/data/home/yale/work/quay/.quay/scoped-gate-cache.json"}`。

