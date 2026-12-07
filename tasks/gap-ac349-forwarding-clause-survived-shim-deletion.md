---
id: gap-ac349-forwarding-clause-survived-shim-deletion
title: AC-349 判据仍钉已被 AC-911 删除的 src 根转发面：重锚为位置无关的委托/消费方断言，并让 goal criterion 的
  git show <ref>:<path> 声明进入复现守卫
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-349
---
**type:** execution

## Proposal

**机械事实（本轮立案前实跑，cwd=主检出；不是账本尾巴）**

```
$ node packages/quay/bin/quay.js goal gate AC-349 --dry-run --json
⇒ verdict=fail
   reason="acceptance failed (exit 1) — fatal: path
   'packages/quay/src/criterion-fidelity.ts' does not exist in 'develop'
   CAUSE=fidelity-public-import-surface-broken — develop's src-root
   criterion-fidelity.ts is no longer the forwarding re-export"
```

把 criterion 原文抽到临时脚本直接 `bash` 一次，同读数（exit 1）。**前面的断言全部通过**：GOAL-032 的 landed 合并形态（first-parent 链上 / 恰好两个父 / `landed^2 == tip` / 无分支提交泄漏到 first-parent）、develop 上 `export function parseFidelityVerdict(` 定义恰好 1 处（`packages/quay/src/core/criterion-fidelity.ts:76`）、该处调用 `parseBinaryVerdict(`（同文件 :77）、`plugin/scripts/goal-driver.ts:1254` 亦调用。⇒ **被测量的保证仍成立，死的是判据最后一条路径钉。**

**成因（有提交号）**：`fb1c1a240`（2026-10-21，AC-911）删除 `packages/quay/src/` 下 10 个 `FORWARDING re-export` 内部 shim（含 `criterion-fidelity.ts`），消费方全部改指 `src/core/`，并由 `plugin/scripts/import-graph-check.ts` 的 `retiredSrcRootShims` 棘轮禁止复活。AC-911 的步骤 5 重锚了被机械判据点名的同族 criterion（AC-196 / AC-347），**AC-349 不在那份清单里** ⇒ 它的 `fidelity-public-import-surface-broken` 子句原样留在一个已退役的路径上。AC-347 的重锚文本自己写着「The src-root forwarding surface is GONE … Do NOT re-create a forwarding file」，与 AC-349 仍要求的转发面直接矛盾。

**为什么上一次的修复没能保持**：`gap-ac349-criterion-reanchor-after-core-sink`（done，2026-10-20）已把「定义落在哪个文件」改成位置无关（正确地扛住 35dc5da93 的 core 下沉），但只重锚了定义/委托，把最后一条**公共导入面**原样保留成「src 根仍是转发 re-export」。第二次合法的分层移动（AC-911 删除转发面）就再次让它转红。复现守卫 `packages/quay/test/goal-criterion-import-specifiers-resolve.test.mjs` 的两类提取器都看不见这个形态：class 1 只认 `import(...)`/`require(...)`；class 2 只认**引号内整 token** 的 `.ts` 路径，而这里的路径是 `git show develop:packages/quay/src/criterion-fidelity.ts` 里的**非引号路径词**——正是该测试 COVERAGE BOUNDARY 自述的盲区。

**同族普查（按位置判，只看可执行行）**：live criteria 247 条里，`git show <branch>:<*.ts>` 形态的声明共 2 处，都在 AC-349：`plugin/scripts/goal-driver.ts`（存在）与 `packages/quay/src/criterion-fidelity.ts`（不存在）。重锚后第三类守卫在本仓库全树应有 0 命中；它不是给存量开豁免，而是补上 class 1/2 结构上看不见的形态。

**修法（与 AC-347 重锚同原则；⛔ 不重建 shim——与 AC-911 方向相反）**

1. 删掉 `fidelity-public-import-surface-broken` 子句与其 `expect:` 叙述，换成位置无关的四条（本轮已在主检出对着当前 develop 实跑验证 exit 0）：
   - ① `packages/quay/src` 下 `export function parseFidelityVerdict(` 定义恰好 1 处（保留，`fid_path` 动态推导）；
   - ② 该处**调用** kernel 的 `parseBinaryVerdict(`：剥整行注释（`grep -vE '^[[:space:]]*(//|/\*|\*)'`）后按调用语法判，import 行/注释不算（硬规则 2）；
   - ③ 存在生产消费者 import 该规范模块并在代码里调用 `criterionFidelityVerdict(`（当前命中 `packages/quay/src/core/goal-store.ts`；按 basename 推导，不写字面路径）；
   - ④ 已退役的 src 根路径不复活：`git cat-file -e develop:packages/quay/src/criterion-fidelity.ts` 必须失败（AC-911 的裁定）。

   实测的新判据尾段（本轮主检出 `bash` 读数 `exit 0`）：

   ```
   PASS: GOAL-032 landed as exactly one merge commit (second parent = goal tip); develop's single
   parseFidelityVerdict definition CALLS the kernel parser, goal-driver CALLS it too, a production
   consumer calls it, and the retired src-root forwarding shim stays absent
   ```

2. **硬化委托子句（硬规则 2）**：现在 `git show … | grep -q 'parseBinaryVerdict'` 会命中 import 行与注释，分不清「调用 kernel」与「提到 kernel」。本轮已在探针上验证旧谓词会 MATCH 一个只有 import + 注释的文件，而新谓词 NO-MATCH；真实定义文件仍 MATCH。fidelity 定义文件与 goal-driver 两处都要改成调用语法。
3. **复现守卫**：给 `goal-criterion-import-specifiers-resolve.test.mjs` 增加第三类提取器：`git show <ref>:<repo-relative .ts path>` 形式的**非引号**路径声明。判定：ref 用 `git rev-parse --verify <ref>^{commit}` 解析；解析不了 ⇒ 记 `notEvaluatedRefs`（NOT-EVALUATED，不红）；解析成功 ⇒ `git cat-file -e <ref>:<path>` 必须成功，否则报 `record → ref:path`。跳过 `ABSENCE_CLAIM` 行、SHA ref（历史比较合法）与插值形式（`"$fid_path"`）；边界写进文件头 COVERAGE BOUNDARY。负控：注入 `git show develop:packages/quay/src/__gone__.ts` ⇒ 红并点名；`cat-file -e` 取反/`! -e` 形态 ⇒ 不报；SHA ref ⇒ 跳过；refs 解析不了 ⇒ not-evaluated。

<!-- dedup-ref --> 已 ready 的 `gap-ac188-criterion-exec-paths-dead-and-carriers-frozen` 的 AC (e)/Touches 也点名 AC-349（它清扫 12 条同族 criterion 并扩同一个守），但它的 `goal_ac` 是 AC-188，且当前未派发（无 worktree、无 dispatch 记录）——驱动每轮按 `goal_ac: AC-349` 独立复验，看不到它。决定：**separate**，本任务拥有 AC-349 的记录重锚与第三类守卫；若执行时发现该 peer 已合入 develop 并把 AC-349 的旧子句清掉（`grep -c 'fidelity-public-import-surface-broken' goals/AC-349-*.md` = 0 且判据 pass），则本任务只做步骤 3 的守卫与复核，不重复改 criterion。

## Plan

1. **读回再动**：`quay goal show AC-349 --json --root <worktree>` 与 `git show develop:goals/AC-349-*.md`，确认旧子句仍在（若已不在 ⇒ 跳到步骤 3）。同时记下当前 `origin` 原文（写回时要逐字回填）。
2. **写回 criterion（store 写面）**：用 `node packages/quay/bin/quay.js goal write AC-349 --origin "<origin 原文>" --criterion "<新 criterion 全文>" --root <worktree>`。criterion 是多行 shell，先写到 /tmp 文件再用 `--criterion "$(cat /tmp/ac349-new-criterion.sh)"` 传入；⛔ 不手改 frontmatter 绕过写面。**保留从 `set -u` 到 `# ── RE-ANCHOR (AC-349, gap-ac349-criterion-reanchor-after-core-sink)` 之前的所有行不变**，只替换从该注释行起的尾段为下面这段（已在主检出对当前 develop 实跑 exit 0）：

   ```
   # ── RE-ANCHOR #2 (AC-349, gap-ac349-forwarding-clause-survived-shim-deletion) ────────────────
   # 第一次重锚把「定义落在哪个文件」改成位置无关，扛住了 35dc5da93 的 core 下沉；但最后一条
   # 「公共导入面 = src 根转发 re-export」原样留在了一个中间态路径上。AC-911（fb1c1a240）合法
   # 退役该中间态并删除 packages/quay/src/criterion-fidelity.ts，判据再次因路径钉转红，代码没有退化。
   # ⇒ 保证与实现落在哪个文件无关，也与那个中间态转发面无关。重锚为位置无关的四条：
   #    ① packages/quay/src 下 `export function parseFidelityVerdict(` 定义恰好一处；
   #    ② 该处【调用】kernel 的 parseBinaryVerdict(（剥整行注释后按调用语法判，import/注释不算）；
   #    ③ 存在生产消费者 import 该规范模块并在代码里调用 criterionFidelityVerdict(；
   #    ④ 已退役的 src 根路径不复活（git cat-file -e develop:<retired> 必须失败）。
   # ⛔ 不重建转发 shim：AC-911 的 retiredSrcRootShims 棘轮与 AC-347 的 criterion 文本都明确禁止。
   # ⛔ 不靠「往某个文件里塞 parseBinaryVerdict 字样」变绿：② 要求的是调用语法。
   fid_defs=$(git grep -l -E '^export function parseFidelityVerdict\(' develop -- packages/quay/src)
   fid_count=$(printf '%s\n' "$fid_defs" | sed '/^$/d' | wc -l)
   [ "$fid_count" -eq 1 ] || { echo "CAUSE=fidelity-not-thin-wrapper-or-duplicated — expected exactly 1 'export function parseFidelityVerdict(' definition under packages/quay/src on develop, found $fid_count" >&2; exit 1; }
   fid_path=${fid_defs#develop:}
   fid_base=$(basename "$fid_path")
   code_only() { grep -vE '^[[:space:]]*(//|/\*|\*)'; }
   git show "develop:$fid_path" | code_only | grep -q 'parseBinaryVerdict(' || { echo "CAUSE=production-not-delegated-fidelity — develop's $fid_path does not CALL the kernel parser in code" >&2; exit 1; }
   # sufficiency 调用方同样以 develop ref 读，不信工作树里的同名文件（同一判定手法）。
   git show develop:plugin/scripts/goal-driver.ts | code_only | grep -q 'parseBinaryVerdict(' || { echo "CAUSE=production-not-delegated-sufficiency — develop's goal-driver.ts does not CALL the kernel parser in code" >&2; exit 1; }
   # 生产消费者：某个 src 模块 import 规范模块，并在代码里调用 criterionFidelityVerdict(。
   consumers=$(git grep -l -E "from ['\"][^'\"]*${fid_base}['\"]" develop -- packages/quay/src | sed 's/^develop://' | grep -v -x -F "$fid_path")
   consumer_hit=
   for c in $consumers; do
     if git show "develop:$c" | code_only | grep -q 'criterionFidelityVerdict('; then consumer_hit=$c; break; fi
   done
   [ -n "$consumer_hit" ] || { echo "CAUSE=fidelity-consumer-detached — no module under packages/quay/src imports $fid_base and CALLS criterionFidelityVerdict(" >&2; exit 1; }
   # 已退役的 src 根转发面不得复活（AC-911 / AC-347 的裁定）。
   if git cat-file -e develop:packages/quay/src/criterion-fidelity.ts 2>/dev/null; then
     echo "CAUSE=retired-src-root-fidelity-shim-resurrected — develop's packages/quay/src/criterion-fidelity.ts exists again (AC-911 retired it)" >&2; exit 1
   fi
   echo "PASS: GOAL-032 landed as exactly one merge commit (second parent = goal tip); develop's single parseFidelityVerdict definition CALLS the kernel parser, goal-driver CALLS it too, a production consumer calls it, and the retired src-root forwarding shim stays absent"
   ```

   写回后 `quay goal show AC-349 --json` 复核 `status`、`statusLog`、`longTerm` 未被意外改动；`expect:` 同批改成：`exit 0 = 合并形态正确、develop 上 parseFidelityVerdict 定义唯一且【调用】kernel、goal-driver 亦【调用】kernel、存在生产消费者调用、已退役的 src 根转发面不复活；exit 1 = CAUSE= 指明哪一项（merge-not-on-first-parent | not-a-merge-commit | wrong-second-parent | branch-commit-on-first-parent | fidelity-not-thin-wrapper-or-duplicated | production-not-delegated-fidelity | production-not-delegated-sufficiency | fidelity-consumer-detached | retired-src-root-fidelity-shim-resurrected）；exit 3 = 尚未并入（无 landed goal-merge-result）或不在 git 仓库`。
3. **扩守**：在 `packages/quay/test/goal-criterion-import-specifiers-resolve.test.mjs` 增加第三类提取器 + 生产断言 + 负控（用既有 `mkGoalsDir()`/`writeCriterionRecord()` 夹具；新提取器导出为 `findUnresolvedCriterionRefPaths` 或同风格命名）；更新文件头 COVERAGE BOUNDARY。
4. **验证顺序**：新判据直跑（AC a）→ `node --test packages/quay/test/goal-criterion-import-specifiers-resolve.test.mjs`（AC d/e）→ `git merge --no-edit develop` 进 worktree → `bash scripts/test.sh --for-task gap-ac349-forwarding-clause-survived-shim-deletion --allow-thin`（AC f）→ 记录 scoped-gate cache → 退出，由 driver 机械 fan-in。

## AC

- [x] (a) 重锚后的判据在生产读数上 pass：从本 worktree 的 `goals/AC-349-*.md` 用 `yaml` 抽出 `criterion` 写到 `/tmp/ac349-criterion.sh`，在**主检出**（有 `.quay/gate-events.jsonl`）`bash` 执行 ⇒ exit 0，stdout 以 `PASS:` 开头（贴完整命令与输出；判据读 develop ref + 主检出账本，与 goal-driver 的求值面一致）。
- [x] (b) 旧路径钉清零且 expect 同步：`grep -c 'fidelity-public-import-surface-broken' goals/AC-349-*.md` = 0；`grep -c 'git show develop:packages/quay/src/criterion-fidelity.ts' goals/AC-349-*.md` = 0；`quay goal show AC-349 --json --root <worktree>` 的 `criterion` 含 `fidelity-consumer-detached` 与 `retired-src-root-fidelity-shim-resurrected`，`expect` 已同步（贴 JSON 片段）。
- [x] (c) 硬化后的委托谓词**能取假**（本轮已预跑，执行时重跑并贴两次读数）：① 探针文件只有 `import { parseBinaryVerdict } …` + 一行 `// parseBinaryVerdict(...)` ⇒ 新谓词 NO-MATCH、旧谓词 MATCH；② `git show develop:<fid_path> | code_only | grep -q 'parseBinaryVerdict('` 对真实定义文件 MATCH。⛔ 探针只在 /tmp，不改仓库文件。
- [x] (d) 第三类守卫能取假且三态可分：`node --test packages/quay/test/goal-criterion-import-specifiers-resolve.test.mjs` exit 0；新增夹具 ① `git show develop:<不存在>.ts` ⇒ 报告 `record → develop:path`；② `cat-file -e`/`! -e` 取反形态 ⇒ 不报告；③ SHA ref 或 refs 解析不了 ⇒ 记 not-evaluated 而不红（各贴一次读数）。
- [x] (e) 真 `goals/` 零误报：同一测试在**本仓库真 `goals/`**上 exit 0，且打印第三类 `checked` 计数（重锚后 `plugin/scripts/goal-driver.ts` 那条合法声明被检查且通过，`packages/quay/src/criterion-fidelity.ts` 那条已随重锚消失）。
- [x] (f) `bash scripts/test.sh --for-task gap-ac349-forwarding-clause-survived-shim-deletion --allow-thin` exit 0。
- [ ] (g) 落地后 goal-driver 下一轮把 AC-349 记为 pass（`.quay/gate-events.jsonl` 中该 AC 最新 `goal` 事件 verdict=pass）。（待外部）

## DoD

- `goals/AC-349-*.md` 的 criterion **真的**不再要求已退役的 src 根转发面（用 `quay goal show AC-349 --json` 复核，不是任务体声明），且仍测量 GOAL-032 的三件事：恰好一个合并提交的并入形态、`parseFidelityVerdict` 单一定义**调用** kernel、`goal-driver` **调用** kernel；生产消费者断言换成当前布局（`src/core/goal-store.ts` → 规范模块），不再钉任何中间态路径。
- 判据在**生产载体**上读到两次并留痕：修前（Proposal 的 exit 1 原文）与修后（AC (a) 的 exit 0 原文）都进任务 Notes。
- 复现守卫第三类在真树绿、在注入下红（AC (d) 的红/绿读数），COVERAGE BOUNDARY 已同步；⛔ 不用 allowlist 藏掉任何存量命中。
- ⛔ 不算达成：重建 `packages/quay/src/criterion-fidelity.ts` 转发 shim（与 AC-911 的 `retiredSrcRootShims` 棘轮及 AC-347 判据文本直接冲突）；只删旧子句而不补消费者断言；`expect:` 留着旧叙述；只在 fixture 上验证新守而未在真 `goals/` 上跑；把 `parseBinaryVerdict` 字样塞进某文件冒充委托。

## Notes

**执行 2026-12-07 — AC (a)–(f) 证据**

### AC (a) 重锚后的判据在生产读数上 pass

criterion 从本 worktree 的 `goals/AC-349-*.md` 用 `yaml` 抽出写到 `/tmp/ac349-criterion.sh`（sha256=`ef3be88ee27faec390aca1e451d912d8c860c98b92e9efcaf276096452390635`），在**主检出** `/data/home/yale/work/quay`（有 `.quay/gate-events.jsonl`）执行：

```
$ bash /tmp/ac349-criterion.sh
PASS: GOAL-032 landed as exactly one merge commit (second parent = goal tip); develop's single parseFidelityVerdict definition CALLS the kernel parser, goal-driver CALLS it too, a production consumer calls it, and the retired src-root forwarding shim stays absent
$ echo $?
0
```

### 修前读数（为什么本轮不是红→绿）

- 立案时的红（Proposal 原文）：`verdict=fail ... fatal: path 'packages/quay/src/criterion-fidelity.ts' does not exist in 'develop'` / `CAUSE=fidelity-public-import-surface-broken`。
- 本轮改前（`26d11cfb9:goals/AC-349-*.md`，criterion sha256=`a82e5c61891ab8ffddd49c259ec1ade57523e1d04ad94cfc45c66a6dbd7170ee`）实跑：`PASS ...` / exit 0 —— 同族 peer **AC-188**（`gap-ac188-criterion-exec-paths-dead-and-carriers-frozen`）先落地了「转发面必须保持缺席」的反向子句，判据的红已消失。本任务承担的是把该子句补完整：(i) CAUSE 令牌改成语义正确的 `retired-src-root-fidelity-shim-resurrected`；(ii) 两处委托谓词硬化成**调用语法**；(iii) 补上生产消费者断言；(iv) 补上 `git show <ref>:<path>` 复现守卫。

### AC (b) 旧路径钉清零、expect 同步

```
$ grep -c 'fidelity-public-import-surface-broken' goals/AC-349-*.md                     ⇒ 0
$ grep -c 'git show develop:packages/quay/src/criterion-fidelity.ts' goals/AC-349-*.md ⇒ 0
$ quay goal show AC-349 --json --root <worktree>
  status=achieved goal=GOAL-032 origin="GOAL-032 并入验收，同构 AC-342/AC-345"
  criterion has fidelity-consumer-detached=true
  criterion has retired-src-root-fidelity-shim-resurrected=true
  criterion has fidelity-public-import-surface-broken=false
  criterion has '! git cat-file -e develop:packages/quay/src/criterion-fidelity.ts'=true  （缺席断言，位置形态）
  expect has fidelity-consumer-detached=true retired-...-resurrected=true old-token=false
```

判据 ④ 写成 `! git cat-file -e develop:packages/quay/src/criterion-fidelity.ts 2>/dev/null || { … exit 1; }`：缺席断言按**位置**表达，第四类守卫的 ABSENCE_CLAIM 窗口因此按位置跳过它（不靠「exists again」这类散文词）。

### AC (c) 委托谓词能取假（探针只在 /tmp）

```
/tmp/ac349-probe/probe.ts
  1  import { parseBinaryVerdict } from "../kernel/verdict-parse.ts";
  2  // parseBinaryVerdict(...) mentioned only in a comment
  3  export function parseFidelityVerdict() { return "x"; }

旧谓词 grep -q 'parseBinaryVerdict'                              ⇒ MATCH
新谓词 code_only | grep -q 'parseBinaryVerdict('                 ⇒ NO-MATCH
新谓词 on develop:packages/quay/src/core/criterion-fidelity.ts    ⇒ MATCH
新谓词 on develop:plugin/scripts/goal-driver.ts                  ⇒ MATCH
```

### AC (d) 第四类守卫能取假且三态可分

`node --test packages/quay/test/goal-criterion-import-specifiers-resolve.test.mjs` ⇒ exit 0（25 passed / 0 failed / 0 skipped）。新增夹具读数：

- ① `git show develop:packages/quay/src/__gone_on_ref__.ts` ⇒ `AC-ref-fixture.md:1 → develop:packages/quay/src/__gone_on_ref__.ts`（红并点名）。
- ② `! git cat-file -e develop:….ts`（缺席）/ SHA ref `35dc5da93:….ts`（历史）/ 插值 `$landed:…`、`"develop:$fid_path"` ⇒ `checked=0`、`unresolved=[]`、`notEvaluatedRefs=[]`。
- ③ `git show refs/heads/__no_such_branch__:….ts` ⇒ `checked=1`、`unresolved=[]`、`notEvaluatedRefs=["AC-ref-unknown.md → refs/heads/__no_such_branch__:packages/quay/src/whatever__.ts"]`（NOT-EVALUATED，不红）。
- child run（`QUAY_GOALS_ROOT`=fixture）⇒ 生产读数转红，输出含 `AC-ref-fixture.md:1 → develop:packages/quay/src/__nope_on_ref__.ts`。

### AC (e) 真 `goals/` 零误报

同一测试在本仓库真 `goals/` 上 exit 0，打印：

```
fourth class: ref-qualified .ts declarations checked=1 resolved=1 unresolved=0 notEvaluatedRefs=0
```

唯一被检查的合法声明是 `git show develop:plugin/scripts/goal-driver.ts`（通过）；`packages/quay/src/criterion-fidelity.ts` 那条已随重锚消失。class 3 保持 `checked=180 unresolved=0`，并跳过 ref-qualified span（同一条声明只由一个裁判判——ref 裁判，⛔ 不再用工作树做第二权威）。

### AC (f) scoped gate

```
$ bash scripts/test.sh --for-task gap-ac349-forwarding-clause-survived-shim-deletion --allow-thin
...
EXIT=0
```

### 实现摘要

- `goals/AC-349-*.md`：criterion 尾段重锚为位置无关四条（① `packages/quay/src` 下 `export function parseFidelityVerdict(` 定义恰好一处；② 该处**调用** kernel `parseBinaryVerdict(`；③ 生产消费者 import 规范模块并**调用** `criterionFidelityVerdict(`；④ 退役 src 根路径不复活），`expect` 同步。
- `packages/quay/test/goal-criterion-import-specifiers-resolve.test.mjs`：新增第四类 `refQualifiedPathDeclarationsInCriterion` / `findUnresolvedCriterionRefPaths`（三态：resolved / unresolved / notEvaluatedRefs）+ 生产断言（打印计数且要求 `resolved>0`）+ 四组夹具 + child-run 负控；class 3 跳过 ref span；文件头 COVERAGE BOUNDARY 同步。
- ⛔ 未重建 `packages/quay/src/criterion-fidelity.ts`（与 AC-911 `retiredSrcRootShims` 棘轮相反）；scoped gate 的 import-graph-check 亦读到 `retiredShimHits=0`。

### ADR-007 暗轴读数（scoped gate 实跑 import-graph-check）

- L_D import-graph-check: valueSccs=0, typeSccs=0, reverseEdges=0
- L_G import-graph-check: cycles=0, retiredShimHits=0

（本轮 delta 是 goal 记录 + 守卫测试，没有新增/移动模块边界；两处读数来自 scoped gate 的 import-graph-check，不是 archguard MCP。）

## Touches

- goals/AC-349-并入形态-并入后生产核验-goal-032-以恰好一个合并提交进入-develop-两处调用方在-develop-上确已.md
- packages/quay/test/goal-criterion-import-specifiers-resolve.test.mjs
- tasks/gap-ac349-forwarding-clause-survived-shim-deletion.md
## Needs-Human

**执行 2026-12-04T16:28:21.029Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[(g) 落地后 goal-driver 下一轮把 AC-349 记为 pass（`.quay/gate-events.jsonl` 中该 AC 最新 `goal` 事件 verdict=pass）（待外部）。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）

## Needs-Human

**执行 2026-12-06T13:28:37.863Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[(g) 落地后 goal-driver 下一轮把 AC-349 记为 pass（`.quay/gate-events.jsonl` 中该 AC 最新 `goal` 事件 verdict=pass）（待外部）。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）

## Needs-Human

**执行 2026-12-06T13:44:13.283Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[(g) 落地后 goal-driver 下一轮把 AC-349 记为 pass（`.quay/gate-events.jsonl` 中该 AC 最新 `goal` 事件 verdict=pass）（待外部）。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）

## Needs-Human

**执行 2026-12-06T22:30:10.611Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[(g) 落地后 goal-driver 下一轮把 AC-349 记为 pass（`.quay/gate-events.jsonl` 中该 AC 最新 `goal` 事件 verdict=pass）（待外部）。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）

## Needs-Human

**执行 2026-12-07T02:47:37.762Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[(g) 落地后 goal-driver 下一轮把 AC-349 记为 pass（`.quay/gate-events.jsonl` 中该 AC 最新 `goal` 事件 verdict=pass）（待外部）。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）

## Needs-Human

**执行 2026-12-07T03:11:28.368Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[(g) 落地后 goal-driver 下一轮把 AC-349 记为 pass（`.quay/gate-events.jsonl` 中该 AC 最新 `goal` 事件 verdict=pass）（待外部）。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）

## Needs-Human

**执行 2026-12-07T03:36:27.797Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[(g) 落地后 goal-driver 下一轮把 AC-349 记为 pass（`.quay/gate-events.jsonl` 中该 AC 最新 `goal` 事件 verdict=pass）（待外部）。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）

## Needs-Human

**执行 2026-12-07T03:59:20.424Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[(g) 落地后 goal-driver 下一轮把 AC-349 记为 pass（`.quay/gate-events.jsonl` 中该 AC 最新 `goal` 事件 verdict=pass）（待外部）。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）

## Needs-Human

**执行 2026-12-07T04:09:18.720Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[(g) 落地后 goal-driver 下一轮把 AC-349 记为 pass（`.quay/gate-events.jsonl` 中该 AC 最新 `goal` 事件 verdict=pass）（待外部）。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）

## Needs-Human

**执行 2026-12-07T04:38:33.864Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[(g) 落地后 goal-driver 下一轮把 AC-349 记为 pass（`.quay/gate-events.jsonl` 中该 AC 最新 `goal` 事件 verdict=pass）（待外部）。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）

## Needs-Human

**执行 2026-12-07T04:47:41.412Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[(g) 落地后 goal-driver 下一轮把 AC-349 记为 pass（`.quay/gate-events.jsonl` 中该 AC 最新 `goal` 事件 verdict=pass）（待外部）。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）

## Needs-Human

**执行 2026-12-07T05:22:36.312Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[(g) 落地后 goal-driver 下一轮把 AC-349 记为 pass（`.quay/gate-events.jsonl` 中该 AC 最新 `goal` 事件 verdict=pass）（待外部）。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）

## Needs-Human

**执行 2026-12-07T05:35:07.561Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[(g) 落地后 goal-driver 下一轮把 AC-349 记为 pass（`.quay/gate-events.jsonl` 中该 AC 最新 `goal` 事件 verdict=pass）（待外部）。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）

## Blocker

**2026-12-07T06:18:51.827Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=ff: fan-in-ff-merge: suite 证书 — suite_head..tip 恰为本任务的单个 flip-done 提交（身份判定：仅 M tasks/gap-ac349-forwarding-clause-survived-shim-deletion.md）⇒ 判惰性，⛔ 未调分类器
fan-in-ff-merge: FF FAILED — ! [rejected]            task/gap-ac349-forwarding-clause-survived-shim-deletion -> develop (non-fast-forward); not a fast-forward. Retry record written (attempt 1). Return to 无锁段 step 1 (merge develop again — 必须 merge 不得 rebase, AC75), re-judge the delta (step 2) and re-run.
fan-in-ff-merge: measure ff_only_locked=false
- run_id：wk-prod-anchor
- session_id：db647ac5-40d5-440e-b062-9f227864262a
