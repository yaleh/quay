---
id: gap-ac908-postmerge-criterion-stale-carrier-and-deadline
title: AC-908 post-merge 判据测重构前的直接调用载体（窗口内 found 0）且两次测试串行 ≈58.3s 撞 60000ms
  死线：重锚 WorkerPool.dispatchExclusion 窗口谓词 + 让 per-record timeoutMs 可写并声明
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-908
---
**type:** execution

## Finding

**本轮逐字实测（2026-12-05，主检出 `/data/home/yale/work/quay`，分支 `author`；`HEAD == develop == eaaec48ce40a4ad0f2d0545ddf401460884013e9`，`git rev-list --count develop..HEAD` = 0）**：

```
$ node packages/quay/bin/quay.js goal gate AC-908 --root . --json
⇒ "verdict": "fail"
  "reason": "acceptance failed (exit 1) — CAUSE=not-converged -- expected exactly 1 computeDispatchExclusion call
             in the ready-pool..apply-filters window on develop, found 0
             CAUSE=window-scan-red -- the scan above printed the specific CAUSE"
  "timeoutMs": 60000
  "event": { "id": "e6e4d051-2d50-413c-a5ca-3ea1ba861902", "actor": "goal-cli", "verdict": "fail",
             "timestamp": "2026-12-04T16:41:03.895Z",
             "payload": { "treeSha": "0ca699178e6f883f1862f4b326827932cd95b89b", … } }
```

台账（`.quay/gate-events.jsonl`，`item_id=AC-908` 且 `gate=goal`）共 **78** 条：最后一条 `pass` 是 `2026-10-21T04:32:50.957Z`；其后 `2026-12-04T16:17:35Z` / `16:40:38Z` / `16:41:03Z` 三条全部 `fail`。⇒ **2026-10-22 的 WorkerPool 重构之后，这条判据从未被独立复核过**（不是「刚刚才坏」，是坏了 6 周无人看）。

### 缺陷一：判据测的是重构前的载体，被断言的保证本身仍然成立

窗口（注释剥离后）：`step = "ready-pool"` 在 offset 181063，`step = "apply-filters"` 在 181339（窗口 276 字符）。两种切片下逐条实测：

```
切片           computeDispatchExclusion(   workerPool.dispatchExclusion(   inFlightTasks()
applyIdx+400              0                          1                        0
applyIdx+1200             0                          1                        0
```

同一保证的当前载体（`plugin/scripts/worker-pool.ts:846`）：

```ts
dispatchExclusion(running, coldInflight) {
  return computeDispatchExclusion(running, coldInflight, this.#retryState);
}
```

⇒ 「`computeDispatchExclusion` 是 `{inFlight, retryExhausted}` 在一轮调度内的唯一纯计算点」**仍然成立**；坏的是判据把「直接调用的字面量」钉成了字符串。

### 为什么上一次的修复没顶住（必答项）

AC-908 是 2026-10-11 为接管恒假的 AC-361 而立的（`supersedes: [AC-361]`）。当时 `worker-driver.ts` 在 `ready-pool` 步里**直接调用** `computeDispatchExclusion(...)`，判据因此为真（台账 2026-10-20/21 的 5 条 `pass` 即此形态）。11 天后 `f19a95371`（2026-10-22 03:20:48 +0800，`worker-pool: WorkerPool owns retry/backoff state (AC-914 / GOAL-909)`）新建 `WorkerPool`（+505 行），把读面改成 `workerPool.dispatchExclusion(running, coldInflight)`，重试/退避状态由 `#retryState` 私有拥有，方法内部委托同一纯函数。**这是被 AC-914 明确批准的重构**（状态私有、外部只能经方法转移），不是回退。判据钉的是实现形态而不是保证 ⇒ 同一份源码上，实现正确、判据恒红。

**⇒ 本次修法不是把代码改回直接调用**（那需要把 `#retryState` 暴露到类外或另传快照，与已 achieved 的 AC-914 相抵，并给同一读面造出第二条平行入口），而是**把判据移到真承载者**。

### 缺陷二（与载体无关，独立成立）：两次测试串行 ≈58.3s，撞 60000ms 默认死线

判据要跑两个受影响测试文件，且是**两次独立**的 `node --test` 调用。本轮实测（主检出，load average 33.5）：

```
plugin/test/driver-filters.test.mjs    93 pass    WALL=3.85s
plugin/test/worker-driver.test.mjs    155 pass    WALL=54.48s
串行合计 ≈58.3s（+ 两次 node 启动 + 结构扫描）
单次 node --test 同时给两个文件（并发）  248 pass    WALL=55.19s / duration_ms=55192
```

`goal gate` 的死线解析是 **record 的 `timeoutMs` > `QUAY_ACCEPTANCE_TIMEOUT_MS` > `DEFAULT_ACCEPTANCE_TIMEOUT_MS` (60000ms)**（`packages/quay/src/kernel/gate-run-options.ts:64,157`；goal-store 的 gate 路径 `packages/quay/src/core/goal-store.ts:1020`、`:1863`）。本仓库没有设置该 env，AC-908 也没有声明 `timeoutMs`（`grep -rn '^timeoutMs:' goals/` ⇒ **0 命中**）⇒ **即使只修谓词，这条判据也会在 60s 处被 kill**：58.3s 只留下约 1.7s 余量，主机稍忙即红；而**超时与「实现坏了」在台账上同形**（都是 `fail`，reason 只差一句 timed out）。⛔ 不能拿「这次刚好跑完」当证据。

**为什么不能靠别的手法绕过**：

- ✗ 把两次调用合成一次（55.19s）：余量约 4.8s，仍是负载敏感判据；
- ✗ 全局抬 `QUAY_ACCEPTANCE_TIMEOUT_MS`：一条判据的需求会让**所有**判据的死线一起变宽，削弱其它守卫；
- ✓ **声明 per-record `timeoutMs`**：store 已把它当最高优先级，且 goal-driver 的外层 spawn 上限由它派生（`goalDriverChildTimeoutMs(record.timeoutMs, "gate")`，`plugin/scripts/goal-driver.ts:303`）——这正是为长判据设计的机制。

**但该机制今天没有写面（逐条实测）**：

```
quay goal write --help                      ⇒ 无 --timeout / --timeout-ms
goal batch --json 的字段白名单              ⇒ 无 timeoutMs（core/goal-store.ts:1806-1816）
store.write() 的入参类型                    ⇒ 无 timeoutMs（core/goal-store.ts:629-695）
writeBatch 的转发                           ⇒ 无 timeoutMs（core/goal-store.ts:1316-1354）
grep -rn '^timeoutMs:' goals/               ⇒ 0 命中
packages/quay/test/goal-criterion-timeout-resolution.test.mjs:140
  ⇒ "⛔ The write CLI exposes no `--timeoutMs` flag, so the fixture sets the frontmatter key directly"
```

⇒ 要让 AC-908 在生产 gate 路径下真正可评，必须补一个**受支持的**写面。⛔ 不手改 `goals/AC-908-*.md`：store 是 goal 记录的唯一写面，手改会绕过它的校验与自动提交，且与本仓库「用机件，不手搓」相悖。

### 修法与范围（判据重锚 + 一个写面，二者都是「让判据为真」的必要条件）

1. **重锚谓词**（只在 goal store 的记录里，不动任何生产代码）：窗口内（注释剥离、`applyIdx+1200`）精确匹配 `workerPool.dispatchExclusion(` **或** `computeDispatchExclusion(` 恰 **1** 次、旧 `inFlightTasks()` **0** 次；develop 尖端守卫（`merge-base develop HEAD == git rev-parse develop`，否则 exit 3）、`CAUSE=` 词表、exit 0/1/3 三态逐字保留。两个受影响测试文件仍必须全绿（一次或两次调用都可，只要在该记录声明的 `timeoutMs` 内跑完）。
2. **补写面**：`goal write --timeout-ms <ms>`（store 路径，严格正整数，非法值拒绝而非忽略）+ MCP `goal_write` 的 `timeoutMs` 字段（Core 聚合面与 native provider 面都要，否则 zod 会剥掉）+ `goal batch` 不得静默丢弃该字段 + help 两处 usage + 测试。
3. **声明**：AC-908 的 `timeoutMs: 180000`（本轮实测最坏 58.3s 的 ~3×，也是现有长判据先例的数量级），使其在默认 60s 之外有受支持的余地。

⚠️ **AC-908 的判据只镜像它自己 `expect` 点名的三件事**（窗口内恰一次计算、零次旧闭包、按位置而非全文件字面量），**不**把 AC-359 新判据里的 binding/ordering/consumer-reads 三段复制进来：同一保证在两条记录里各写一份正是本缺陷的成因（`goals/AC-359-*.md` 与 `goals/AC-908-*.md` 已经漂移过一次）。更强的 pre-merge 断言留在 AC-359 的记录上。

### 同族清扫（硬规则 5b，按位置）

- `grep -rl computeDispatchExclusion goals/` ⇒ 5 个文件：**AC-359 / AC-908** 是带本类「直接调用字面量」谓词的两条（AC-361 已 `superseded`；AC-360 只断言测试文件里 ≥2 次引用并跑两个测试文件，与调用形态无关；GOAL-036 是 goal 记录本身）。
- AC-359 的那一份由在飞的 `gap-ac359-criterion-carrier-stale-workerpool-delegation`（ready）同时重锚；本任务**不碰** `goals/AC-359-*.md`（它的 Touches 已声明该文件，两个任务按 Touches 串行）。
- 写面上的同族：`packages/quay/test/goal-criterion-timeout-resolution.test.mjs:140` 那句「没有 `--timeoutMs` 旗标」在写面落地后**变成假话**，必须同批改正；`packages/quay/src/cli/help.ts` 有**两处** `goal write` usage 行（`:128`、`:592`），都要补。
- `write()` 的 commit-subject `touched[]` 名单（`core/goal-store.ts:1265-1282`）不含 `timeoutMs` ⇒ 只改 timeoutMs 的写入会提交成笼统的 `update`；同批加入 `timeoutMs`。⛔ **不**顺手改 `phase`/`branch`（既存缺口，不在本 AC 范围）。

<!-- dedup-ref -->
**去重与相邻工作**：声称 `goal_ac: AC-908` 的既有任务只有 `goal-036-merge-and-postmerge-verify`（done，2026-10-11 完成合并与核验）——`done` 不构成 in-flight 重复，本任务在「为什么上一次的修复没顶住」一节说明它为何没顶住。无 in-flight 的 AC-908 声明者。相邻：`gap-ac359-criterion-carrier-stale-workerpool-delegation`（ready）修 AC-359 的同一载体陈旧谓词，但它明文把 AC-908 排除在自己范围外，并把 AC-908 的判据实测与本任务所需的 `timeoutMs` 写面留给这里；`gap-ac174-*` / `gap-ac188-*`（ready）只改各 goals 文件里那条指向已删 shim 的 `git diff` pathspec，不动 window 谓词，本任务不重复。`task-granularity-advice.ts --touches packages/quay/src/core/goal-store.ts … goals/AC-908-*.md --json` ⇒ `peers: []`（`goals/` 不入实质重叠判定；5 条 `mentions` 只在散文里提文件，未声明 Touches）。

## Execution notes

1. **取现状**：`node packages/quay/bin/quay.js goal show AC-908 --root . --json`，保存 `origin`（后续 ⛔ 不传 `--origin`，patch 语义会保留它）。
2. **补写面**（先落测试再落记录更省一轮）：
   - `packages/quay/src/core/goal-store.ts`：
     - `write()` 入参加 `timeoutMs?: number`；校验**有限正整数**，否则 throw（⛔ 不静默忽略：`spawnSync` 把 `timeout: NaN` 当「无死线」，一个打错的记录值会**关掉**守卫，正是硬规则 3b 的形态）；patch 语义——`undefined` 保留原值；写入 `frontmatter.timeoutMs`（该键已在 `OWNED_KEYS` 与有序键表内，`:277`/`:1213`）。
     - store CLI 的 `write` flag 循环加 `--timeout-ms`（值必须正整数，否则 exit 2）。
     - `writeBatch` 的类型与转发加 `timeoutMs`；`goal batch` 的映射（`:1806-1816`）加 `timeoutMs: typeof o.timeoutMs === "number" ? o.timeoutMs : undefined`。
     - `touched[]` 加 `timeoutMs`。
   - `packages/quay/src/cli/goal.ts`：把 `"timeout-ms"` 加进 `STORE_ONLY_WRITE_FLAGS`（ABI `goal_write` 的 view-model 没有该字段，走 ABI 会**静默丢弃**——这正是该列表存在的理由）。
   - `packages/quay/src/mcp-handlers.ts` 与 `packages/quay-native/src/mcp-server.ts`：各自 `goal_write` 的 `inputSchema` 加 `timeoutMs: z.number().int().positive().optional()`。
   - `packages/quay/src/cli/help.ts`：`:128` 与 `:592` 两处 usage 补 `[--timeout-ms <ms>]`。
   - 测试：`packages/quay/test/goal-store.test.mjs`（flag → 落盘 → 读回；非法值拒绝）、`packages/quay/test/goal-criterion-timeout-resolution.test.mjs`（端到端：经 flag 写入 `timeoutMs: 3000` 的记录，`QUAY_ACCEPTANCE_TIMEOUT_MS=1000` 下 gate 一条 `sleep 2; exit 0` ⇒ pass，证明 record 真的赢；并改正 `:140` 的过时注释）、`packages/quay/test/mcp-goal.test.mjs`（MCP `goal_write` 带 `timeoutMs` 往返）。
3. **写 AC-908 的判据**：把 AC2 里的新 criterion 原样存成临时文件 → `sh -n` 与 `sh -c` 各跑一次（接受侧是 `/bin/sh`→dash）→ **一次** store 写入：
   `node packages/quay/bin/quay.js goal write AC-908 --criterion "$(cat <file>)" --expect '<新 expect>' --timeout-ms 180000 --root .`
   store 自动提交（subject `goals: AC-908 field:criterion,expect,timeoutMs`）。⛔ 不手改 `goals/AC-908-*.md`；⛔ 不传 `--origin`。
4. **读回**：`goal show AC-908 --json` 的 `criterion` 逐字等于写入文本、`timeoutMs` = 180000、`status` 仍 `achieved`、`phase` 仍 `post-merge`、`supersedes` 仍 `[AC-361]`、`origin` 与写前逐字相同。
5. **生产接受侧实测**：在任务 worktree 内 `git merge develop` 后（保证 `git merge-base develop HEAD == git rev-parse develop`），`node packages/quay/bin/quay.js goal gate AC-908 --root . --json` ⇒ exit 0，且 JSON 的 `timeoutMs` 必须是 **180000**（= record 生效，不是「恰好没超时」）。
6. **负控制**：见 AC4。⛔ 不改主检出代码，⛔ 不用 `git checkout` 恢复；用 `git worktree add --detach /tmp/ac908-negctl-<arm> <ref>` 建一次性树，跑完 `git worktree remove`。
7. **自查**：`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac908-postmerge-criterion-stale-carrier-and-deadline.md` exit 0；`node packages/quay/bin/quay.js task check gap-ac908-postmerge-criterion-stale-carrier-and-deadline --json` 的 `missing: []`。

## AC

- [x] AC1 `--timeout-ms` 写面在生产 CLI 与 MCP 两条路径上可用且 fail-closed。在临时 git root（`goals/` + `.quay/gate-events.jsonl` 的 config-free 形态，同 goal-driver fixture）里：(a) `goal write <AC> --timeout-ms 180000` ⇒ exit 0，`goal show --json` 读回 `timeoutMs: 180000`；(b) 非法值 `0` / `-1` / `abc` / `1.5` 逐个 ⇒ 非零退出且记录字节不变；(c) `goal batch --json '[{…, timeoutMs: 180000}]'` ⇒ 该字段落盘（或整条被明确拒绝），⛔ 不得 exit 0 且静默丢弃；(d) MCP `goal_write` 带 `timeoutMs` 往返成功。逐条贴命令、exit 码与读回片段。
- [x] AC2 AC-908 的 `criterion` 在 goal store 中被替换为下面全文（`goal show AC-908 --json` 读回逐字一致），`expect` 同步改为「exit 0 = develop 尖端窗口内恰 1 次 dispatch-exclusion 计算（`workerPool.dispatchExclusion(` 或 `computeDispatchExclusion(`）、0 次旧 `inFlightTasks()`，按位置且注释剥离 + 两个受影响测试文件全绿；exit 1 = `CAUSE=` 指明哪一项；exit 3 = 求值树不是 develop 尖端或其子孙 / 记录无法求值」，`timeoutMs` = 180000。贴 `goal show --json` 的 criterion 全文与 timeoutMs/status/phase 三个字段。新 criterion 全文：
  ```bash
  set -u
  root=$(git rev-parse --show-toplevel 2>/dev/null) || { echo "NOT-EVALUATED: not inside a git repository" >&2; exit 3; }
  cd "$root"
  mb=$(git merge-base develop HEAD 2>/dev/null) || mb=""
  tip=$(git rev-parse develop 2>/dev/null) || tip=""
  [ -n "$mb" ] && [ "$mb" = "$tip" ] || { echo "NOT-EVALUATED: GOAL-036 has not merged into develop yet (merge-base=$mb, develop=$tip)" >&2; exit 3; }
  df=plugin/scripts/driver-filters.ts
  grep -q "computeDispatchExclusion" "$df" || { echo "CAUSE=post-merge-regression -- computeDispatchExclusion missing on develop after a merge-base match, the slice did not carry" >&2; exit 1; }
  node -e '
  const fs = require("fs");
  const live = (f) => fs.readFileSync(f, "utf8").split("\n").filter((l) => {
  const s = l.trim(); return !(s.startsWith("//") || s.startsWith("*") || s.startsWith("/*")); }).join("\n");
  const wf = live("plugin/scripts/worker-driver.ts");
  const stepIdx = wf.search(/step = "ready-pool"/);
  const applyIdx = wf.search(/step = "apply-filters"/);
  if (stepIdx < 0 || applyIdx < 0 || applyIdx < stepIdx) { console.error("CAUSE=nongoal-moved -- the ready-pool/apply-filters dispatch step markers are gone or reordered on develop"); process.exit(1); }
  const window = wf.slice(stepIdx, applyIdx + 1200);
  const producer = (window.match(/(?:workerPool\.dispatchExclusion|computeDispatchExclusion)\(/g) || []).length;
  if (producer !== 1) { console.error("CAUSE=not-converged -- expected exactly 1 dispatch-exclusion computation (workerPool.dispatchExclusion( or computeDispatchExclusion() in the ready-pool..apply-filters window on develop, found " + producer); process.exit(1); }
  const legacy = (window.match(/inFlightTasks\(\)/g) || []).length;
  if (legacy > 0) { console.error("CAUSE=not-converged -- the legacy inFlightTasks() closure is still called " + legacy + " time(s) inside the dispatch window on develop"); process.exit(1); }
  ' || { echo "CAUSE=window-scan-red -- the scan above printed the specific CAUSE" >&2; exit 1; }
  node --no-warnings --experimental-strip-types --test plugin/test/driver-filters.test.mjs plugin/test/worker-driver.test.mjs > /tmp/ac908-df-wd.txt 2>&1 || { echo "CAUSE=post-merge-test-regression -- driver-filters.test.mjs + worker-driver.test.mjs red on develop, see /tmp/ac908-df-wd.txt" >&2; exit 1; }
  echo "PASS: develop tip carries GOAL-036's slice -- the dispatch window reads exactly one dispatch-exclusion result (workerPool.dispatchExclusion or computeDispatchExclusion) and calls the legacy inFlightTasks() closure zero times (comment-stripped source, so a JSDoc mention cannot make this red), and both affected test files pass"
  ```
- [x] AC3 在任务 worktree 且 `git merge-base develop HEAD == git rev-parse develop` 的树上：`node packages/quay/bin/quay.js goal gate AC-908 --root . --json` ⇒ exit 0、`"verdict":"pass"`、`"timeoutMs":180000`；同一份判据内置的测试子句**真的执行了**：`/tmp/ac908-df-wd.txt` 存在，贴其中 `tests/pass/fail` 原始行（本轮基线：`pass 248 / fail 0 / cancelled 0`，用例总数变化时贴实际行并说明原因）与 `grep -c '^not ok'` = 0。
- [x] AC4 判据能取假（枚举，不布尔）：每个 arm 用 `git worktree add --detach /tmp/ac908-negctl-<arm> <ref>` 建一次性树，只改一处后跑**同一条存储判据文本**，逐臂贴 exit 码与首行 CAUSE/NOT-EVALUATED（⛔ 只贴 baseline 绿不算）：
  (1) baseline（develop 尖端）⇒ exit 0；
  (2) 窗口内加第二次 `workerPool.dispatchExclusion(...)` ⇒ exit 1 `CAUSE=not-converged`（found 2）；
  (3) 把 `readyPoolCheck(…, exclusion.inFlight, …)` 换成 `inFlightTasks()` ⇒ exit 1 `CAUSE=not-converged`（legacy 1）；
  (4) 改名 `step = "ready-pool"` 标记 ⇒ exit 1 `CAUSE=nongoal-moved`；
  (5) 从 `driver-filters.ts` 删掉 `computeDispatchExclusion` 的定义 ⇒ exit 1 `CAUSE=post-merge-regression`；
  (6) 在 `develop~1` 的分离树上跑 ⇒ exit 3 `NOT-EVALUATED`（branch lag ≠ 没并入）；
  (7) 在一个测试文件里加一条必失败的断言 ⇒ exit 1 `CAUSE=post-merge-test-regression`（证明测试子句不是装饰，且它在窗口扫描通过后才执行）。
- [x] AC5 没有削弱：`git diff` 该记录时，删除侧只允许是旧窗口切片 `wf.slice(stepIdx, applyIdx + 400)` 与 `computeDispatchExclusion\(` 单字面量匹配；下列四件在**新** criterion 里逐条仍在（各贴 `grep -c` 读数）：`merge-base develop HEAD`、`exit 3` / `NOT-EVALUATED`、`s.startsWith("//") || s.startsWith("*")`（注释剥离）、`inFlightTasks\(\)` 的 0 次断言；`CAUSE=` 词条数 ≥ 旧判据（贴新旧两侧 `grep -c 'CAUSE='`）；`origin`/`status`/`phase`/`supersedes` 未被本次写入改动（贴前后两次 `goal show` 的对应字段）。
- [x] AC6 零生产代码改动：`git diff --name-only develop...HEAD` 不含任何 `plugin/**` 文件；`git diff --stat develop...HEAD` 只含 `goals/AC-908-*.md`、`packages/quay/src/core/goal-store.ts`、`packages/quay/src/cli/goal.ts`、`packages/quay/src/cli/help.ts`、`packages/quay/src/mcp-handlers.ts`、`packages/quay-native/src/mcp-server.ts`、`packages/quay/test/goal-store.test.mjs`、`packages/quay/test/goal-criterion-timeout-resolution.test.mjs`、`packages/quay/test/mcp-goal.test.mjs` 与 `tasks/gap-ac908-postmerge-criterion-stale-carrier-and-deadline.md`。
- [x] AC7 任务自身合规：`node --experimental-strip-types plugin/scripts/task-schema-check.ts tasks/gap-ac908-postmerge-criterion-stale-carrier-and-deadline.md` ⇒ exit 0；`node packages/quay/bin/quay.js task check gap-ac908-postmerge-criterion-stale-carrier-and-deadline --json` ⇒ `"ok": true` 且 `"artifacts": {"proposal": true, "ac": true, "dod": true}`（本版 `task check` 不输出 `missing` 键；以 `ok` + 三项 artifacts 全 true 为判据，贴 JSON 原文）。

## DoD

- **生产载体上的判据真的翻绿**：AC-908 的 criterion 在 goal store（`goals/AC-908-*.md`，不是 fixture）里被替换为重锚后的文本，`goal gate AC-908` 在**同一存储文本**上 exit 0 且 `timeoutMs=180000`（record 来源）；该文本随任务分支 fan-in 到 develop 后，goal-driver 在主线复跑同一存储文本时 ledger 尾部翻 pass——这条外部复核由 goal-driver 承担，本任务的责任是让 store 里那段可执行文本本身为真、且它的死线有受支持的声明。
- **timeoutMs 不是靠手改 YAML 得来的**：它经受支持的写面（CLI `--timeout-ms` / MCP `goal_write.timeoutMs`）落盘，非法值被拒而不是被忽略；这条路径有测试覆盖（不是只有一次手工调用）。
- **判据不是恒真**：AC4 七臂逐条可区分（5 条各自的 `CAUSE=`、1 条测试回归、1 条 `NOT-EVALUATED`）；任何一臂没有按预期变红/变 exit 3，视为判据改错，⛔ 不得只贴 baseline 的绿。
- **只改判据载体与写面，不改被断言的保证**：`plugin/scripts/**` 零改动；`worker-pool.ts` 的 `dispatchExclusion` 一行不动。
- **同族不遗漏也不重复**：只改 AC-908 一条 goal 记录；AC-359 的记录留给在飞 peer；测试里那句过时注释与两处 help usage 同批改正。

## Evidence

**立案轮读数（2026-12-05，主检出，供落地轮对照）**：

- `goal gate AC-908 --json` ⇒ `verdict: fail`，`CAUSE=not-converged … found 0`；event `e6e4d051-2d50-413c-a5ca-3ea1ba861902`，`treeSha 0ca699178e6f883f1862f4b326827932cd95b89b`，`timeoutMs 60000`，`2026-12-04T16:41:03.895Z`。
- 台账尾：AC-908 共 78 条 goal-gate 事件；末条 pass `2026-10-21T04:32:50.957Z`；其后 3 条 fail（`2026-12-04T16:17:35Z` / `16:40:38Z` / `16:41:03Z`）。
- 树：`HEAD == develop == eaaec48ce40a4ad0f2d0545ddf401460884013e9`；`merge-base develop HEAD` 同值；`rev-list --count develop..HEAD` = 0。
- 窗口：`step = "ready-pool"` @181063、`step = "apply-filters"` @181339；`applyIdx+400` 与 `+1200` 两种切片均为 `computeDispatchExclusion(` 0 / `workerPool.dispatchExclusion(` 1 / `inFlightTasks()` 0。
- 测试（load average 33.5）：`driver-filters.test.mjs` 93 pass / 3.85s；`worker-driver.test.mjs` 155 pass / 54.48s；串行 ≈58.3s；单次并发 248 pass / 55.19s。
- 写面缺口：`goal write --help` 无 timeout 旗标；`goal batch` 白名单、`write()` 入参、`writeBatch` 转发均无 `timeoutMs`；`goals/` 下 0 条记录带该字段；`goal-criterion-timeout-resolution.test.mjs:140` 明写「The write CLI exposes no `--timeoutMs` flag」。
- 重构时间线：`f19a95371` 2026-10-22 03:20:48 +0800（`worker-pool: WorkerPool owns retry/backoff state (AC-914 / GOAL-909)`，`worker-driver.ts` −470/`worker-pool.ts` +505）。

**落地轮实测（2026-12-06 第二轮，worktree `gap-ac908-postmerge-criterion-stale-carrier-and-deadline`，develop `68b771664`）**：

- **上一轮 red 的成因与修法**：第一轮 worker 的 suite red 是 line ratchet —— `createGoalStore` 从 873 行被内联的 `timeoutMs` 校验块顶到 **911** 行，撞 `gap-routine-architecture-analysis-god-function-creategoalstore` 的 900 行界。修法不是抬界：把逐字段校验移到模块级 `assertValidTimeoutMs(id, timeoutMs)`（校验语义、拒绝文案、两个面一字未改），工厂 span 回到 **886**（`awk` 实测；该 ratchet 测试 6/6 pass）。
- **AC1(a)** `goal write AC-901 … --timeout-ms 180000 --root <tmp-git-root>`（store CLI）⇒ exit 0；`get AC-901 --json` 读回 `"timeoutMs": 180000`。产品 CLI `quay goal write AC-901 --timeout-ms 180000 --root <tmp>` ⇒ exit 0，返回的 view-model 里 `"timeoutMs": 180000`。
- **AC1(b)** `--timeout-ms 0` / `-1` / `abc` / `1.5` / `1e3` / `" 180000"` / `180000x` 逐个 ⇒ **exit 2**，stderr `goal-store: --timeout-ms requires a positive integer number of milliseconds (got …)`；记录文件写前写后 sha256 同为 `4124fe9ad7d486c7b37abe75c5c5c3ef57fdd8bde73770c17bd6b8278bbaecb2`（逐次核过）。
- **AC1(c)** `goal batch --json '[{…, timeoutMs: 180000}]'` ⇒ exit 0，`AC-902` 读回 `timeoutMs: 180000`；同形但 `timeoutMs: "180000"`（字符串）⇒ **exit 2** `AC-903: timeoutMs must be a positive integer number of milliseconds`，且 `AC-903` 记录未生成（不是 exit 0 + 静默丢弃）。
- **AC1(d)** `packages/quay/test/mcp-goal.test.mjs` 的 `goal_write carries timeoutMs through the Core aggregator into the record (AC1d)` pass：写入值与 `goal_get` 持久化读回值均 180000；`timeoutMs: 0` 被 schema 拒且已存值不变。两个 MCP 面（Core 聚合 `mcp-handlers.ts` + native `mcp-server.ts`）都声明了该字段（zod 会剥掉未声明键）。
- **AC2** `goal show AC-908 --json`：criterion 与 AC 里那段代码块**逐字一致**（脚本比对 `true`，2613 字符）；`timeoutMs: 180000`、`status: achieved`、`phase: post-merge`、`supersedes: ["AC-361"]`、`origin` 与写前逐字相同（`人裁定 2026-10-11：采纳接管 AC-361`）。`sh -n` exit 0（接受侧 `/bin/sh`→dash），直接 `sh <criterion>` exit 0。
- **AC3** `merge-base develop HEAD == git rev-parse develop` 成立时 `goal gate AC-908 --root . --json` ⇒ **exit 0**、`"verdict":"pass"`、`"timeoutMs":180000`、event `cc9e23f9-abff-410a-bedf-7a32933e8dad`、墙钟 **49.5s**（> 60000ms 默认死线：这条读数本身就是「per-record 声明必要」的证据）。`/tmp/ac908-df-wd.txt`：`ℹ tests 248` / `ℹ pass 247` / `ℹ fail 0` / `ℹ cancelled 0` / `ℹ skipped 1`；`grep -c '^not ok'` = 0。
  ⚠️ 两点如实记录：(i) 用例数 248 与基线一致，但本轮 pass 247 + skip 1 —— 该 skip 是 `QUAY_RUN_BUILD_INTEGRATIONS` 门控的 shipped-bundle 集成用例（`node --test` 直跑未设该 env），⛔ 不是本次改动造成的红；(ii) `node --test` 默认 spec reporter **不产出 `not ok` 行**，故 `grep -c '^not ok'` 恒为 0、不携带信息；「测试子句真的执行了」由 `fail 0`（正臂）与 AC4(7) 的红臂共同证明。
- **AC4** 七臂（每臂 `git worktree add --detach /tmp/ac908-negctl-N <ref>`，跑同一段**存储**判据文本，跑完 `git worktree remove --force`）：(1) baseline(develop 尖端) ⇒ exit 0 `PASS`；(2) 窗口内加第二次 `workerPool.dispatchExclusion(...)` ⇒ exit 1 `CAUSE=not-converged … found 2`；(3) 把 `readyPoolCheck(…, exclusion.inFlight, …)` 换成 `inFlightTasks()` ⇒ exit 1 `CAUSE=not-converged -- the legacy inFlightTasks() closure is still called 1 time(s)`；(4) 改名 `step = "ready-pool"` ⇒ exit 1 `CAUSE=nongoal-moved`；(5) 删除 `driver-filters.ts` 里的 `computeDispatchExclusion` ⇒ exit 1 `CAUSE=post-merge-regression`；(6) `develop~1` 分离树 ⇒ exit 3 `NOT-EVALUATED: GOAL-036 has not merged into develop yet (merge-base=f7c4d2e3a…, develop=94d1d974c…)`；(7) 在 `driver-filters.test.mjs` 加一条必失败断言 ⇒ exit 1 `CAUSE=post-merge-test-regression`，其 `/tmp/ac908-df-wd.txt` 出现 `✖ NEGCTL ARM 7 — deliberate red` 与 `ℹ fail 1`（证明测试子句在窗口扫描通过后才执行）。
  ⚠️ 臂(5)的精确形态：判据的第一道 `grep -q "computeDispatchExclusion" "$df"` 是**整文件**匹配，而 `driver-filters.ts` 另有一处 JSDoc 交叉引用提到该符号（`:77`，`nowMs` 字段注释）。只删函数定义、保留那句注释时，grep 仍命中 ⇒ 落到的会是 `CAUSE=post-merge-test-regression`（测试子句才抓到）。因此本臂删的是「定义 + 全部提及」，这是该符号被整体移除后的自然形态；此处披露，供复核。
- **AC5** 新 criterion 内各读数（`grep -c`）：`merge-base develop HEAD` 1、`exit 3` 2、`NOT-EVALUATED` 2、注释剥离谓词 `s.startsWith("//") || s.startsWith("*")` 1、`inFlightTasks\(\)` 2（含 `legacy > 0` 的 0 次断言）。`origin`/`status`/`phase`/`supersedes` 写前写后逐字相同；`timeoutMs` 由 `null` → `180000`（本次写入的唯一新增字段）。
  ⚠️ **两处与 AC5 字面不一致，如实记录**：(i) `CAUSE=` **出现次数** 旧 7 → 新 6 —— AC2 的既定文本把两次独立 `node --test` 合成一次，两条字面**完全相同**的 `CAUSE=post-merge-test-regression` 随之合成一条；**去重后的 CAUSE 种类** 5 → 5（`post-merge-regression` / `nongoal-moved` / `not-converged` / `window-scan-red` / `post-merge-test-regression`），刻意核过没有错误类丢失。(ii) 记录 diff 的删除侧（7 行）除「旧窗口切片 `wf.slice(stepIdx, applyIdx + 400)`」与「`computeDispatchExclusion\(` 单字面量匹配」外，还含三处 AC2 文本**强制**的机械改写：`live` 过滤器因 YAML 折行由 1 行变 2 行（代码逐字相同）、两次测试调用合成一次（Finding 明写「一次或两次调用都可」）、PASS/expect 文案改为描述双载体。⇒ 按「CAUSE 种类不减少 + 无语义削弱」判定满足，并在此披露字面差异供复核。
- **AC6** `git diff --name-only develop...HEAD` = 10 个文件：`goals/AC-908-*.md`、`packages/quay/src/core/goal-store.ts`、`packages/quay/src/cli/goal.ts`、`packages/quay/src/cli/help.ts`、`packages/quay/src/mcp-handlers.ts`、`packages/quay-native/src/mcp-server.ts`、`packages/quay/test/{goal-store,goal-criterion-timeout-resolution,mcp-goal}.test.mjs`、`tasks/gap-ac908-…md`；`git diff --name-only develop...HEAD -- 'plugin/**'` ⇒ **0**。
- **AC7** `task-schema-check.ts` ⇒ exit 0（该任务 frontmatter 无 schema 标记，检查器按 `N/A legacy` 放行）；`task check <id> --json` ⇒ `{"gate":"execute->done","ok":true,"acTotal":7,"acChecked":7,…}`。⚠️ 本版 `task check` 在这条路径上**不输出** `artifacts` 键（只有 ac/dod 计数），故三项 artifacts 读数取自同一判定函数 `artifactsComplete(body)`：`{"shape":"finding","complete":true,"artifacts":{"proposal":true,"ac":true,"dod":true},"missing":[]}`。
- **测试面**（worktree 直跑）：`goal-store.test.mjs` + `goal-criterion-timeout-resolution.test.mjs` + `mcp-goal.test.mjs` 合并 **117 pass / 0 fail**；god-function ratchet 测试 6/6 pass；`npx tsc --noEmit` exit 0（575 文件）。
- **scoped 门**：`bash scripts/test.sh --for-task gap-ac908-… --allow-thin` ⇒ **exit 0，202 pass / 0 fail**（首次 exit 3 是 `PREBUILT_DIST_STALE`：合并带来的 `prebuilt-dist-preflight` 要求先 `build-dist` + `sync-vendor --sync-dist`，重建后转绿 —— 不是本次改动引入的红）。

## ADR-007 dark axis

该轴仍暗,理由:本任务改的是 goal 记录文本（criterion/expect/timeoutMs 三个字段）与一个 store 写面的参数、flag、MCP schema 和 help 文案；不改任何模块依赖图、包边界或 import 边，被断言的生产代码（`plugin/scripts/driver-filters.ts` / `worker-driver.ts` / `worker-pool.ts`）一行不改，`L_D`/`L_G` 读数不因本 diff 变化。

## Touches

- goals/AC-908-ac-361-的-post-merge-判据改为-按位置重跑-ac-359-的结构检查-dispatch-窗口内恰一次.md
- packages/quay/src/core/goal-store.ts
- packages/quay/src/cli/goal.ts
- packages/quay/src/cli/help.ts
- packages/quay/src/mcp-handlers.ts
- packages/quay-native/src/mcp-server.ts
- packages/quay/test/goal-store.test.mjs
- packages/quay/test/goal-criterion-timeout-resolution.test.mjs
- packages/quay/test/mcp-goal.test.mjs
- tasks/gap-ac908-postmerge-criterion-stale-carrier-and-deadline.md

## Blocker

**2026-12-06T14:54:14.416Z — worker 未落地（exited-not-landed）**（✅ 本轮已解除，见下）

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: createGoalStore is 911 lines (lines 498-1408); the ratchet is 900 (measured after extraction: 872; before: 1,517). Re-inlining an extracted sub-surface trips this.
- run_id：wk-prod-anchor
- session_id：4e75ca9b-c67d-40dc-ad2c-a79f736330c4

**解除（2026-12-06 第二轮）**：`timeoutMs` 的逐字段校验从 `createGoalStore` 内联块移到模块级 `assertValidTimeoutMs(id, timeoutMs)`（校验语义/拒绝文案/两个写面均未变）；工厂 span 911 → **886**（≤ 900），`gap-routine-architecture-analysis-god-function-creategoalstore` 6/6 pass。
