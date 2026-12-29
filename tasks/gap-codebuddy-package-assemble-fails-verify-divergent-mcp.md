---
id: gap-codebuddy-package-assemble-fails-verify-divergent-mcp
title: "`verify: a divergent package-root .mcp.json reds` 红在「the repo's own
  package must assemble」"
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Finding

`plugin/test/codebuddy-plugin-package.test.mjs` 的臂 `verify: a divergent package-root .mcp.json reds (one MCP declaration, not two)` 在 8 次 CI 样本中出现 2 次失败，信息逐字：

```
AssertionError: the repo's own package must assemble:
```

冒号后面为空。观测读数：

- 失败点在测试**开头那次装配调用**（`the repo's own package must assemble`），而不是被测断言给出了错误判定——即"验证器判错"这一层根本没走到。
- 该文件内的 `run()` 已经返回 `{ status, json, stdout, stderr }`（`:43-50`），但这条断言只把 stdout/stderr 拼在冒号后，失败时两者为空 ⇒ 装配为什么失败从消息里不可知（硬规则 3b：读不出与判定为假同形）。
- 该文件有意保持 hermetic（不读写真实的 `~/.codebuddy`，`:13-15`），因此装配失败不是在操作者机器态上发生的。

**成因待判定**：仓库状态（`.codebuddy` / codebuddy-package 目录、符号链接在 checkout 里的形态、临时目录）还是装配实现本身（`codebuddy-plugin-package.ts` 的 build/verify 路径）。本任务不预先认定其中一种。

粒度判定：separate —— 与其他各条红各自独立的测试文件与独立验收。

## Evidence

### AC1 —— 改前 / 改后消息原文

改前模板（`assemble()` 内原文）：`` `the repo's own package must assemble:\n${r.stdout}\n${r.stderr}` ``。
用三类"必然失败"驱动它（`/tmp/cbp-probe/before.mjs`，工作树 `/data/home/yale/work/quay-worktrees/gap-codebuddy-package-assemble-fails-verify-divergent-mcp`）：

**(a) 子进程被杀（CI 签名复现）** — 原始读数 `status=null signal=SIGKILL stdout=0B stderr=0B`：

```
the repo's own package must assemble:


```

（冒号后为空 —— 与 CI 日志中的形态逐字相同。这就是"读不出"。）

**(b) `--out` 指向普通文件下的路径（ENOTDIR，exit 1）** — 旧消息把 stdout 原文贴出（`ERROR ENOTDIR:` 在里），但**不含 exit/signal**：

```
the repo's own package must assemble:
codebuddy-plugin-package — build /tmp/cbp-enotdir-tKLl0Q/not-a-dir/package
  ERROR          ENOTDIR: not a directory, mkdir '/tmp/cbp-enotdir-tKLl0Q/not-a-dir/package/skills'

=== RESULT: FAILED (exit 1) ===
```

**(c) 未知 flag（用法错误，exit 2）** — 旧消息只有 stderr：

```
the repo's own package must assemble:

unknown argument: --no-such-flag
```

改后（同一个 `diagnose()` 渲染，同样三类）：

**(a)**

```
exit=null signal=SIGKILL stdout=0B stderr=0B
⚠ THE CHILD PRODUCED NO OUTPUT AT ALL — it never spoke, so this is NOT a verdict from the tool: a silent non-zero exit is a signal death (killed) or a failed spawn, never a red check.
--- stdout (tail) ---
(empty)
--- stderr (tail) ---
(empty)
```

**(b)**（AC1 建议的失败形态）

```
the repo's own package must assemble: exit=1 signal=none stdout=210B stderr=0B
--- stdout (tail) ---
codebuddy-plugin-package — build /tmp/cbp-enotdir-FrC05W/not-a-dir/package
  ERROR          ENOTDIR: not a directory, mkdir '/tmp/cbp-enotdir-FrC05W/not-a-dir/package/skills'

=== RESULT: FAILED (exit 1) ===

--- stderr (tail) ---
(empty)
```

**(b')** `--out` 落在不可写父目录（EACCES，AC1 的另一半例子）

```
the repo's own package must assemble: exit=1 signal=none stdout=193B stderr=0B
--- stdout (tail) ---
codebuddy-plugin-package — build /tmp/cbp-readonly-bD2JBt/package
  ERROR          EACCES: permission denied, mkdir '/tmp/cbp-readonly-bD2JBt/package/skills'

=== RESULT: FAILED (exit 1) ===
```

**(c)**（非空 `stderr=` 的那一类）

```
exit=2 signal=none stdout=0B stderr=33B
--- stdout (tail) ---
(empty)
--- stderr (tail) ---
unknown argument: --no-such-flag
```

关于 AC1 的"非空 stderr="：**装配级**的红按设计写在 **stdout**（`emit()` 的文本/JSON 报告），**用法级**的红写在 **stderr**（`console.error`）。消息现在同时带两流的**字节数与尾部**，所以"工具用哪条通道说的"本身也是读数；(b)/(b') 的 `stderr=0B` 不是缺读数，而是该失败类别的事实。三类消息都由测试自己每次运行打印（`t.diagnostic`），可复取：

```
node --test plugin/test/codebuddy-plugin-package.test.mjs | grep -A14 'failure message'
```

### AC2 —— ≥5 次复跑读数与判别

同一条装配命令（= `assemble()` 发出的那条），干净 checkout（本任务 worktree，分叉点 `5b12f7dc9`）：

```
node --no-warnings --experimental-strip-types plugin/scripts/codebuddy-plugin-package.ts build --out <tmp>/package
```

`/tmp/cbp-probe/probe.mjs` 的 6 次串行读数（全部 `=== RESULT: PASSED (exit 0) ===`）：

| run | exit | signal | stdout | stderr | wall |
|---|---|---|---|---|---|
| 1 | 0 | null | ~1.1 kB | 0 B | 101 ms |
| 2 | 0 | null | ~1.1 kB | 0 B | 95 ms |
| 3 | 0 | null | ~1.1 kB | 0 B | 101 ms |
| 4 | 0 | null | ~1.1 kB | 0 B | 97 ms |
| 5 | 0 | null | ~1.1 kB | 0 B | 102 ms |
| 6 | 0 | null | ~1.1 kB | 0 B | 104 ms |

（stdout 长度 1121–1124 B 只随临时路径长度变化，内容逐字相同：`built 12 skill(s), 16 runtime file(s), 10 references/ pointer(s), version 0.40.0-dev`。）

外加一次 32 路并发（`/tmp/cbp-probe/load.mjs`）：`status histogram {"0":32}`、`signal histogram {"null":32}`、`0 silent / 0 nonzero`，112–194 ms。⇒ 命令在干净树上稳定绿，且**并发下也不沉默**。

**判别（可证伪）**：H1「仓库状态」的预测是——把仓库态弄坏后，同一条命令会给出与 CI **相同的空消息**。用 `/tmp/cbp-probe/inject.sh` 注入四个仓库态缺陷，每条注入后都还原（`git status --porcelain` 每次回到空）：

| 注入 | exit | 非空消息（stdout 首行 ERROR） |
|---|---|---|
| D1 移走 `plugin/codebuddy/.codebuddy-plugin/plugin.json` | 1 | `... is unreadable — the source package's identity (name/version) comes from it` |
| D2 移走 `plugin/skills/init/SKILL.md` | 1 | `declared skill init: ... is absent — the declaration and the repo tree disagree (refusing to ship a package missing init)` |
| D3 移走 `plugin/codebuddy/mcp_config.json` | 1 | `ENOENT: no such file or directory, open '.../plugin/codebuddy/mcp_config.json'` |
| D4 把 `plugin/hosts.json` 换成非法 JSON | 3 | `.../plugin/hosts.json is unreadable or not JSON` |

**四条全部非空、全部点名缺什么。⇒ H1 被证伪**：仓库态的红从**不**沉默，所以"空消息"这一形态不可能由仓库态解释。（判据的取假形态：若四条里任何一条吐出空消息，H1 就存活。）

H2「装配实现有竞态/缺陷」的预测是——同一条命令在干净树上会复现失败；读数 6/6 + 32/32 全绿且零沉默，未获支持。再加一条审计：`codebuddy-plugin-package.ts` 的**每一条**非零出口都先写——用法错（`console.error` + exit 2）、未知 verb（`console.error`）、`loadConfig` 抛（`emit`）、`build` 抛（`emit`）、缺 `--out`（`console.error`）、`verify`（`emit`）；**没有沉默非零路径**。

⇒ CI 的签名（非零 + 两流 0 字节）只能由「子进程从未开口」产生：被信号杀死或 spawn 失败。用 SIGKILL 决定性复现，得到的消息与 CI 逐字同形（见 AC1(a)）。**空消息是断言把读数丢掉了（硬规则 3b），不是关于包的结论。**

### AC3 —— 处置（按 AC2 的判定）

AC2 判定既不是仓库态敏感缺陷、也不是装配实现缺陷 ⇒ 处置落在"把读数留下"，并把同一载体内成簇的兄弟实例一并修（硬规则 5b）：

- 新增 `diagnose(r)`：`exit` / `signal` / `spawnError` / 两流**字节数** / 两流**尾部**（各 1200 字符），并把"从未开口"渲染成一个**独立的命名字态**，不许它冒充 `failed`。
- `run()` / `runSh()` / `runChannel()` 现在带回 `signal` 与 `error`，诊断才有东西可读。
- 本文件内同一原则的全部适用点改走 `diagnose()`：裸插值消息 **16 → 0**（`grep -c 'stdout}\|stderr}'`），无消息的裸 status 判定 **5 → 0**（`grep -cE 'assert\.(equal|match|ok)\([^,]*status, [^,)]+\)$'`）。
- 新增两臂把契约钉住（失败即红）：必失败装配带 `exit=` + 工具自己的具名 `ERROR`；用法红带非空 stderr；被 SIGKILL 的子进程渲染为 `exit=null signal=SIGKILL stdout=0B stderr=0B` + "never spoke"。EACCES 臂在 root runner 下声明为 NOT-EVALUATED，而不是冒充通过。
- **实现本身的修前/修后读数：无改动**（AC2 判定实现无缺陷）。"修前/修后"落在**同一命令**的读数形态上：修前=沉默不可读 / 修后=自带原因（AC1(a)(b)(b')(c) 即这张对照）。

### DoD 读数

- `node --test plugin/test/codebuddy-plugin-package.test.mjs` → `ℹ tests 19` / `ℹ pass 19` / `ℹ fail 0`。本会话复跑共 7 次：改动中间版 4 次 + 合并 `develop` 后的最终版 3 次（`/tmp/cbp-probe/final-{1,2,3}.txt`），每次 exit 0。
- 下一次真实装配失败自带原因：由 AC1 的改后消息为证，且这两臂**每次运行**都把消息原文打出来（`t.diagnostic`），不是一次性贴图。
- 与 fan-in 同一条 scoped 门：`bash scripts/test.sh --for-task gap-codebuddy-package-assemble-fails-verify-divergent-mcp --allow-thin` → `EXIT=0`，日志内 `ℹ tests 19 / ℹ pass 19 / ℹ fail 0`；`worker-driver.ts --verify-run` → `{"exitCode":0,"classification":"green","mustFix":[],"baselineAvailable":true}`。

### ADR-007 暗轴

- L_D dependency delta: importStatementsBefore=7 importStatementsAfter=7 importEdgesAdded=0 importEdgesRemoved=0 filesChanged=1

（本轮实测：`git show HEAD~1:plugin/test/… | grep -c '^import '` = 7；`grep -c '^import '` = 7；`git diff HEAD~1 -U0 | grep -c '^+import '` = 0；`-c '^-import '` = 0；模块集合 7 个 `node:` 内建不变。archguard 的现成 scope 索引早于本分支分叉点，其 cycles 读数描述的是另一棵树，故不冒充读数。）

## AC

- [x] AC1 **取假读数**：装配失败时把子进程的 `status`、截断后的 `stderr`（以及 `stdout` 尾部）带进断言消息。改前读数：消息正文为空 ⇒ 改后：用一次必然失败的装配（例如 `--out` 指向不可写或不存在的父目录）驱动该断言，消息里必须出现 `exit=<n>` 与非空 `stderr=`；贴出改前/改后两条消息原文。 → 见 Evidence/AC1：改前 (a) 冒号后为空、(b)(b')(c) 无 exit/signal；改后三类均带 `exit=`/`signal=`/两流字节数与尾部，用法红的 `stderr=33B` 非空并具名；EACCES 与 ENOTDIR 两种"必然失败的装配"均已驱动。
- [x] AC2 **复跑判定**：用同一条装配命令在干净 checkout 上复跑 ≥5 次（例如 `git worktree add` 出的独立目录，或断言前先把包目录清到已知态），贴命令、exit、stdout/stderr 摘要；据此判定是仓库状态还是装配实现的问题，并把判别依据写进任务体——判别须能取假：注入一个会让"仓库状态"这一解释为假的条件（例如把 `.codebuddy`/包目录整个移走后重跑），读数必须按判定改变。 → 见 Evidence/AC2：6 次串行 + 32 路并发全绿；D1–D4 四条仓库态注入全部**非空且具名**（把 builder 的实现/仓库态都排除），取假对照已写出：四条若有一条沉默则"仓库态"解释存活。
- [x] AC3 **处置**：按 AC2 的判定修（仓库态敏感 ⇒ 让装配对仓库态显式报出"缺什么"而不是空消息失败；实现问题 ⇒ 修实现），贴同一命令修前/修后读数。 → 见 Evidence/AC3：判定落在"断言丢了读数"，故改为消息携带 exit/signal/两流（16+5 个站点全改），并新增两臂把契约钉住；同一命令的修前形态=沉默不可读、修后形态=自带原因（AC1 对照）。

## DoD

- [x] AC1 的改前/改后消息原文贴入任务体（含那次"必然失败的装配"的完整命令与输出） → Evidence/AC1（含 ENOTDIR / EACCES / 用法错三类驱动命令与逐字输出）。
- [x] AC2 的 ≥5 次复跑读数、判别依据与"若为假则不同"的对照贴入任务体 → Evidence/AC2（6 次串行表 + 32 路并发 + D1–D4 注入表 + 取假判据）。
- [x] `node --test plugin/test/codebuddy-plugin-package.test.mjs` 全绿（`# fail 0`），且下一次真实装配失败会自带原因（以 AC1 的改后消息为证） → 最终版合并 `develop` 后连续 3 次 `ℹ tests 19 / ℹ pass 19 / ℹ fail 0`；原因可见性由 `diagnose()` 与两臂的 `t.diagnostic` 每次运行输出。

## Touches

- `tasks/gap-codebuddy-package-assemble-fails-verify-divergent-mcp.md`
- `plugin/test/codebuddy-plugin-package.test.mjs`
- `plugin/scripts/codebuddy-plugin-package.ts`

## Blocker

**2026-12-29T14:45:00.048Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: every line of the production carrier parses [baseline A/B: HARD RED (changed-assertion) — the task's red set is NOT a subset of the develop baseline red set: added=- changed=plugin/test/rework-predictors.test.mjs,plugin/test/launch-settings.test.mjs]
- run_id：wk-prod-anchor

**2026-12-30 续做轮 —— 上述两条 suite 红是 develop 基线红，已由 develop 修复并合入（不属本任务 delta）**

- `plugin/test/rework-predictors.test.mjs`（`every line of the production carrier parses`：生产载体 `.quay/worker-outcome.jsonl` 有 1 行历史撕裂残片）与 `plugin/test/launch-settings.test.mjs`（AC7：suite 隔离 HOME 下 `claude` shim 的 nvm 目标不存在 ⇒ exit 127 被当成「settings 被拒」）在原 develop 上即为红；develop 提交 `1f60bd55a`（gap-develop-baseline-fix-20261229t1444z）已把两者重锚（parse-rate ≥99% / 127 归为 NOT-EVALUATED），本分支合入该提交（merge `24e12a924`）后逐文件复跑：rework-predictors `ℹ tests 25 / pass 25 / fail 0`；launch-settings `ℹ tests 15 / pass 15 / fail 0`。合入后载体实测 `total 4775 malformed 0`。
- 本任务 delta 未触及这两个文件：`anti-drift-touches-check --merge-target develop` → `ANTI-DRIFT OK — 2 actual file(s), all within declared Touches`。
- 合并带来 `PREBUILT_DIST_STALE`（develop 更新了 `packages/quay/src/semantic/graph/*.ts`），按 runner 指名的命令重建 dist 后跑本任务 scoped 门：`bash scripts/test.sh --for-task … --allow-thin` → `EXIT=0`，`ℹ tests 19 / ℹ pass 19 / ℹ fail 0`；`registry-bare-filename-scan --check` → PASS (exit 0)。
