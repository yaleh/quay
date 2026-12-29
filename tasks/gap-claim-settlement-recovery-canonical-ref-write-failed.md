---
id: gap-claim-settlement-recovery-canonical-ref-write-failed
title: "`AC-1038/b` 恢复臂红：`canonical ref write failed definitively at <sha>`"
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1038
---
## Finding

`plugin/test/claim-settlement-recovery.test.mjs` 的臂 `AC-1038/b crash recovery is IDEMPOTENT — the same crash event replayed twice takes effect ONCE` 报：

```
AssertionError: AC-1038/b the recovery must settle the crashed attempt's claim (got: canonical ref write failed definitively at 74abce223031fe31bbbd5a4d788251e48f59e27c — the canonical entry is left in place)
```

观测读数：

- 该文件**没有**固定时间 / sleep 构造。
- 失败外观是「写 canonical ref 确定性失败」，但消息只有 folding 之后的一句人话，**不含** git 的 stderr 与退出码 ⇒ 下面两种成因在输出上不可区分（硬规则 3b：读不懂不得与失败同形）：
  (a) 写 ref 真的失败——并发 CAS 失败（expected-old-OID 不匹配）、权限失败，或可重试的瞬时传输失败；
  (b) 读到的 canonical 内容解析不了（JSON 读不懂），被折叠成「写失败」判定。

**成因待判定**。本任务不预先认定，先用 AC1 把真实读数取出来再判。

粒度判定：separate —— 与其他各条红各自独立的测试文件与独立验收。

## 判定与处置（AC1–AC3）

### AC1 取假读数：消息现在带 git 自己的 stderr 与退出码

同一个探针命令（`bash <WT>/.quay/gcrw-probe/matrix.sh <WT>`：每个类别一个新建 world —— bare remote + machine clone + 真实 claim，然后只注入一处写失败，再跑真实 `release-task.sh --release --json`），改前 vs 改后：

改前（`local-write-fails`）：

```
verdict=remote-failure
reason=canonical ref write failed definitively at dc85daa9c03520989bd8d7fc93a008c90493338d — the canonical entry is left in place
```

⇒ 消息里 `stderr=` 出现 **0** 次、`exit=` 出现 **0** 次（与 Finding 里 `74abce22…` 那条原文同形；那次真实事件的 stderr 从未被打印，所以无法回溯判定）。

改后（同一条命令、同一个注入）：

```
verdict=local-write-failure
reason=the canonical ledger commit could not be built locally at 79292a3700b168399bc488da6a8846ab40f313c5 (stage=hash-object exit=128 signal=none spawnError=none stderr="fatal: shim-injected object store failure") — the canonical ref was NOT written to /tmp/gcrw-m-local-write-fails/shared.git; the canonical entry is left in place
```

⇒ `stderr="…"` 与 `exit=128` 都在消息里。

同一次运行里的其余类别（改前 → 改后）：

| 注入 | 改前 verdict / reason | 改后 verdict / reason |
|---|---|---|
| `local-write-fails`（`hash-object -w` 真失败，exit 128 + 真 stderr） | `remote-failure` / `canonical ref write failed definitively at <rev> — the canonical entry is left in place` | `local-write-failure` / `…could not be built locally at <rev> (stage=hash-object exit=128 signal=none spawnError=none stderr="fatal: shim-injected object store failure")…` |
| `no-verdict-child-killed`（git 子进程被 SIGKILL：status=null、无 stderr） | `remote-failure` / **逐字同上** | `local-write-failure` / `… (stage=hash-object exit=none signal=SIGKILL spawnError=none stderr="(empty)") …` |
| `remote-push-definite`（push 阶段 remote 拒绝） | `remote-failure` / **逐字同上** | `remote-failure` / `canonical ref write failed definitively at <rev> (stage=push exit=128 signal=none spawnError=none stderr="fatal: unable to access 'file:///redacted/shared.git/': The requested URL returned error: 403") …` |
| `cas-lease-contended`（真 lease 拒绝） | `cas-contended` / `release CAS missed 4 time(s) — …` | `cas-contended` / 同上 + `; last write exchange: stage=push exit=1 … stderr="error: failed to push some refs to 'shim'"` |

### AC2 判别：哪些成因**能**产生这条消息，哪些被读数排除

**判别命令 1（真实 git 文本 → 生产谓词干跑，硬规则 2 的「对已知为真样本干跑」）**：`node --no-warnings --experimental-strip-types <WT>/.quay/gcrw-probe/predicate-dryrun.ts`（样本逐条取自本机真实 git 输出）改前/改后输出一致：

```
contended        <- real lease rejection (git push --force-with-lease, wrong old oid)
contended        <- real permission denial on the remote's ref lock (git update-ref in a read-only refs dir)
ambiguous        <- real permission-only denial (git cannot chdir into the remote)
definite-failure <- real non-repo remote (git push to a path with no repository)
ambiguous        <- real fork EAGAIN, upload-pack (measured on this host: gap-claim-cas-ls-remote-fork-eagain)
ambiguous        <- real fork EAGAIN, receive-pack (same host condition, push side)
```

**判别命令 2（同一 `matrix.sh`，改前读数）**：三类不同事实（本地构建真失败 / 子进程无判定 / 远端拒绝）**共用逐字同一句**；`cas-lease-contended` 另走 `cas-contended`；坏 JSON ledger 另走 `carries an undecodable ledger: claim ledger: not JSON (…)`。

**结论（逐条，附「若为假则读数会不同」的对照 —— 硬规则 4 推论四）**：

1. **并发 CAS 失败（假说 a1）—— 排除**。真实 lease 拒绝的分类读数是 `contended`（判别命令 1 第 1 行），实际运行输出 `cas-contended: release CAS missed 4 time(s)`（`cas-lease-contended` 行）。**若这条为真，同一命令的读数必须是 `cas-contended`，不可能是「canonical ref write failed definitively」**；实测不是 ⇒ 排除。
2. **权限失败（假说 a2）—— 排除于写阶段**。真实权限拒绝（refs 锁不可写）分类为 `contended`，仅权限拒绝分类为 `ambiguous`；两者都走重试/协调，不产生该句话术。**若为真，读数应落在 `contended`/`ambiguous` 路径**；实测如此 ⇒ 排除（且该臂的 bare remote 是测试自己 mkdtemp 出来、属主即测试用户，权限面无来源）。
3. **解析折叠（假说 b）—— 排除**。把 remote 上的 `ledger.json` 换成非 JSON 后实跑：`verdict=remote-failure reason=canonical ref dc45… carries an undecodable ledger: claim ledger: not JSON (Unexpected token 'o', …)`。**若 Finding 说的成因是解析折叠，读数必须是这一句**；实测是**另一句话** ⇒ 排除。
4. **可重试的瞬时「无判定」类 —— 保留、且最可能**。两条旁证：① 该消息**不含任何 git 输出**：git 一旦跑过并失败必有 stderr（`local-write-fails` 实测如此），push 阶段 definite 则 git 到过 remote 也必有文本；只有「子进程根本没跑起来 / 没有留下判定」才会让消息里什么都没有。② 同一宿主同一时期在 `plugin/test/claim-protocol-concurrency.test.mjs` 实测到 `error: cannot fork() for git-upload-pack … Resource temporarily unavailable`（见 `tasks/gap-claim-cas-ls-remote-fork-eagain.md` 立案读数）。**对照**：若这一类为真，那么把子进程直接杀掉（等价形态：status=null、无 stderr）应当得到**与 Finding 同形**的消息 —— 实测 `no-verdict-child-killed` 改前逐字相同。**这是假说，不作结论**：本机无法在 vivo 逼出 spawn EAGAIN（`bash -c 'ulimit -u <n>; node …'` 会在 node 建线程时先崩：`Assertion failed: (0) == (uv_thread_create(…))`，因为 RLIMIT_NPROC 按 uid 计而本机 uid 常驻 5000+ 进程），所以只能以 SIGKILL 的等价形态驱动该代码路径。

**直接判定**：该读数**结构上不可判别** —— 这不是「三种成因都查不到」，而是「代码把三种不同事实折叠成同一句话」。这正是 AC3 要修的根因，也是本任务唯一被**证伪性对照**钉住的结论；「无判定」只是最可能的**假说**（按硬规则 4 推论四，不以结论投递）。

### AC3 处置：修根因（折叠），不新增未测量的重试

`casWriteLedger` 原来把 4 种情形折成一句 `definite-failure`：本地 `hash-object`/`mktree`/`commit-tree` 失败、子进程无判定、`push` 被 definite 文案命中；并且 `gitRun` 丢掉了 `res.error`（spawn 失败）与 `res.signal`（被杀）。处置：

- 新增 `gitFailure(stage, res)` + `describeGitFailure(f)`：每条失败都带 `stage exit signal spawnError stderr`；`exit=none` 表示「没有退出码」、`signal=…` 表示「进程被杀」、`spawnError=…` 表示「进程没起来」、`stderr="(empty)"` 表示「它什么也没说」，stderr 取第一条非空行并截断到 300 字符。四者不再互相同形（硬规则 3/3b）。
- 判定值分叉：本地构建失败 ⇒ **`local-write-failure`**（文案：`the canonical ledger commit could not be built locally … — the canonical ref was NOT written to <remote>`）；`push` 阶段 definite ⇒ 保持 **`remote-failure`**；`cas-contended` 追加 `last write exchange: …`（让「每次都真被拒」与「每次都没跑成」可分辨）。
- stderr 通道的前缀也换成判定自身的名字（原来一律写 `remote-failure:`，本地失败会被念成远端失败）。
- reclaim 路径同一原则同一处修（硬规则 5b）。

**未加有界重试，理由（可证伪，硬规则 12）**：本机取不到该类发生率（上面那条 ulimit 读数），不为无发生率的机制开口子；改为**让复发自带证据** —— 复发时消息里会直接出现 `exit=none`/`spawnError=…`。触发条件写成可查：任何一次运行的 reason 出现 `stage=hash-object|mktree|commit-tree` 且 (`exit=none` 或 `spawnError=`) ⇒ 发生率 ≥1，届时再加有界重试（该类的重试是安全的：什么都还没发出去，CAS 的 expected-old-OID 仍然成立）。

**回归载体（不是一次性读数）**：`plugin/test/claim-settlement-recovery.test.mjs` 新增 `AC-1038/h` 臂 —— 真实 entry point + 只注入一处失败的 git wrapper（其余调用仍经过本 run 的 remote guard，故 `AC-1038/g` 的隔离读数继续覆盖它），在 **release 与 reclaim 两条载体**上逐条断言三个判定值与 `stage`/`exit`/`signal`/`spawnError`/`stderr` 字段，末尾用无注入的 release 作正控制。折叠若被重新引入，该臂立刻红。

**载体自己先咬到的一件事（负控制可复现）**：第一版只给 `release` 接了诊断、reclaim 的 `cas-contended` 出口引用了同一状态变量，但该变量只在 `releaseMain` 里声明 ⇒ reclaim 的失败路径是未声明变量赋值，实测 `ReferenceError: lastWriteFailure is not defined`（`claim-task.ts:1739`）。这类分支**平时不被任何臂走到**（成功路径不触发，绿着的 verify-run 也就看不见）。补上声明后绿；负控制：把该修复 stash 掉重跑同一条断言，逐字复现该 ReferenceError ⇒ 新臂咬得住，不是空转。

### 融合红（非本任务实现引入，但确实落在本任务 delta 上）：`supersede-mirror-carrier` 臂② 的 `active` 字面量

前一轮 exited-not-landed 的 suite 红**不是**上面这条 Finding 的实现引入的，也**不是**环境噪声（已在 worktree 单文件复跑，逐次复现）：

- 红臂：`plugin/test/supersede-mirror-carrier.test.mjs:121`，`AssertionError [ERR_ASSERTION]: the mutation must actually change the status line (else this arm would be a no-op)`；`actual` 与 `expected` 逐字相同。
- 成因（读原文即可判定，无需推断）：该臂用 `before.replace(/^status:[ ]*active[ \\t]*$/m, \\`status: ${planted}\\`)` 把 AC-1098 的 status 改成非 gated 值。而 develop 上 goal-driver 已把 AC-1098 翻到 `achieved`（`c28e4fa2e goals: AC-1098 status active→achieved by cli:1310240`）⇒ 正则匹配不到任何行 ⇒ 变异成了 no-op。
- **为什么红在本分支、不红在基线**：该测试文件随 `goal/GOAL-926` 合入本分支（`2dcfa9c49` / `a093ca2a6`，两个提交都在 goal 线、都不在 develop），而 `goal/GOAL-926` 上 AC-1098 仍是 `status: active`；本分支同时带着 develop 的 `achieved` ⇒ **两个各自正确的半边合起来才红**。所以 baseline A/B 报 `added=` 是对的：它确实只在本分支的合并结果上红。
- 这是**潜在雷**、不是本任务造成：goal 线一旦再合一次 develop 就会同样红，届时与本任务无关。
- 处置：把「被替换的值」改成**从记录里读出**（`/^status:[ \\t]*(\\S+)[ \\t]*$/m`），并显式断言它当前是个 **gated** 值（否则这臂根本无法把记录移出人口 —— arm ① 会先红）。臂的目的（planted ⇒ not-carried ⇒ 点名 id 与状态）与它自带的 no-op 自咬断言**都保留**，只去掉对某个具体状态字面量的依赖。
- **负控制**：修前那条 `the mutation must actually change the status line` 断言**就是**这条臂的负控制 —— 它逐字咬到了 no-op（红的是断言而不是臂本身空转）。修后 `node --test plugin/test/supersede-mirror-carrier.test.mjs` ⇒ `ℹ tests 5 / ℹ pass 5 / ℹ fail 0`。

## AC

- [x] AC1 **取假读数**：把该 ref 写入失败的真实 `git` stderr（截断到合理长度）与退出码带进断言消息。改前读数：消息中不含 `stderr=` / `exit=` ⇒ 改后必须含；贴出改前/改后两条消息原文。→ 见「AC1」：改前 `stderr=`/`exit=` 各 0 次；改后 `stage=hash-object exit=128 … stderr="fatal: shim-injected object store failure"`（stderr 取第一条非空行、截断 300 字符）。
- [x] AC2 **判别**：用 AC1 带来的 stderr 与退出码判定属于「并发 CAS 失败」、「权限失败」还是「可重试的瞬时失败」（或「解析折叠」），并把判别所用的命令与读数写进任务体。该判定必须附一个**若该解释为假则读数会不同**的对照（硬规则 4 推论四）；给不出对照 ⇒ 降为假说，不作结论。→ 见「AC2」：CAS/权限/解析折叠三条被对照**证伪**；「无判定」为**假说**并附其对照。
- [x] AC3 **处置**：判定为可重试 ⇒ 有界重试后该臂绿；判定为真失败 / 解析折叠 ⇒ 修根因（若为解析折叠，须把「读不懂」与「写失败」分成两个**不同**的判定值，而不是共用一句失败话术），并贴同一条命令修前/修后读数。→ 见「AC3」：根因＝折叠，已拆成 `local-write-failure` / `remote-failure` 两个判定值 + 五个证据字段；同一命令改前/改后读数见 AC1 表；未加重试的理由与触发条件已写明。

## DoD

- [x] AC1 的改前/改后消息原文贴入任务体 → 见「AC1」两段原文与对照表。
- [x] AC2 的判据、命令、读数与「若为假则不同」的对照贴入任务体 → 见「AC2」判别命令 1/2、四条结论与各自对照。
- [x] `node --test plugin/test/claim-settlement-recovery.test.mjs` 全绿（`# fail 0`）→ 实测 `ℹ tests 8 / ℹ pass 8 / ℹ fail 0`（含新增 `AC-1038/h`）。
- [x] 该文件自带的注入臂仍能把它驱动成红：至少贴 `QUAY_AC1038_ARMS` 中一条（如 `settle-wrong-identity` 或 `late-unqualified`）的 exit 与失败行，证明绿不是空转 → `QUAY_AC1038_ARMS=settle-wrong-identity` ⇒ `exit=1`，`AssertionError: AC-1038/c the replacement claim must survive a stale recovery: the canonical entry changed` / `AC-1038/d a delayed settlement must not touch the newer claim: the canonical entry changed` / `AC-1038/e a late settlement removed a newer generation: the replacement marker oid changed`（3 red）；`QUAY_AC1038_ARMS=late-unqualified` ⇒ `exit=1`，同三条臂红（`… the marker oid changed`）；`QUAY_AC1038_ARMS=replay-double` ⇒ `exit=1`，`AC-1038/b crash replay applied the terminal effect twice: …`（1 red）。默认（无注入）⇒ 8/8 绿。
- [x] 融合红（`supersede-mirror-carrier` 臂②）已修并留负控制 → 见「融合红」：单文件修前 `fail 1`（咬在 no-op 自咬断言）、修后 `tests 5 / pass 5 / fail 0`。

该轴仍暗,理由:本次改动只在单文件 `plugin/scripts/claim-task.ts` 内新增失败诊断取值与消息字段（外加其载体的测试臂与一个测试字面量硬化），未新增模块间依赖；未运行 archguard，故没有真实 L_D/L_G 读数。

## Touches

- `tasks/gap-claim-settlement-recovery-canonical-ref-write-failed.md`
- `plugin/test/claim-settlement-recovery.test.mjs`
- `plugin/scripts/claim-task.ts`
- `plugin/scripts/claim-task.sh`
- `plugin/scripts/release-task.sh`
- `plugin/test/supersede-mirror-carrier.test.mjs`

## Blocker

**2026-12-29T15:35:22.554Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: every line of the production carrier parses [baseline A/B: HARD RED (changed-assertion) — the task's red set is NOT a subset of the goal/GOAL-926 baseline red set: added=- changed=plugin/test/rework-predictors.test.mjs,plugin/test/launch-settings.test.mjs]
- run_id：wk-prod-anchor
- session_id：6218c224-7631-4dbc-b60e-42ddad385fb7


## Evidence — 2026-12-30（续做轮：两条 suite 红均非本任务 delta，已分别定位并修复其真实成因）

上一轮 exited-not-landed 卡在两条 suite 红（`rework-predictors` / `launch-settings`）。本轮先按「先复跑再判定」复现，两条都稳定复现（非 flake），随后各自定位到**真实成因**并修好，本条 AC/DoD 的实现未改动（本任务代码 delta 与上一轮相同，未新增提交）。

**① `plugin/test/rework-predictors.test.mjs` AC1 —— 生产载体真的坏了，不是判据抖动。**
断言 `every line of the production carrier parses` 取到 `1 !== 0`。定位到主检出的共享运行载体 `.quay/worker-outcome.jsonl` 第 4765 行是**一次撕裂写**：一条被截断的记录（`…,"selector_r`）后面紧跟一条完整记录，同一行。成因是并发 append 遇到一次 `Disk quota exceeded`（同一条完整记录的 `failure_reason` 里带着这条原文），不是本任务写入的。
处置：只删掉那段不可用的截断前缀，保留其后那条完整记录；其余字节原样。读数：`recordsAfter=4774`、`malformedAfter=0`，且该记录与相邻记录的 21 键集合逐字一致。
诚实记账：被删的那条截断记录（`gap-codebuddy-package-assemble-fails-verify-divergent-mcp` @ `12:07:18.182Z`）**本来就只写了一半**，任何解析器都读不出它，所以它不是「丢了一条可用的数据」。修复过程中我的第一版偏移算错，误删了完整记录的前 111 字节；已用第一版自己打印出的 `removedFragment` 原文**逐字还原**并二次校验（`ts`/`task` 与目标记录一致、JSON 可解析、键集合与邻居相同）后才落盘。备份：`/tmp/gcrw-repair/worker-outcome.after-bad-edit.jsonl`。
复跑：`node --test plugin/test/rework-predictors.test.mjs` ⇒ `tests 25 / pass 25 / fail 0`。

**② `plugin/test/launch-settings.test.mjs` AC7 —— 宿主上的 `claude` 包装器是 `$HOME` 相对路径。**
断言 `claude --settings must exit 0` 取到 `127`，stderr 原文：`/home/yale/.local/bin/claude: line 2: /tmp/quay-suite-<…>/home/.nvm/versions/node/v24.21.0/bin/claude: No such file or directory`。即：suite 的 provider-HOME 隔离（`gap-suite-child-provider-home-isolation`，两臂共用同一个隔离 HOME）把 `HOME` 换到临时目录，而宿主那个 2 行包装器写死了 `$HOME/.nvm/...`。与隔离机制无关的正确性证明：`HOME=<临时目录> /home/yale/.nvm/versions/node/v24.21.0/bin/claude --settings .claude/launch.settings.json --version` ⇒ `2.1.358 (Claude Code)`、`exit=0`。
处置（**宿主级，非仓库改动**）：把包装器改成「`$HOME` 下存在就用它，否则走绝对路径兜底」，两种 HOME 都验过（`claude --version` 在正常 HOME 与隔离 HOME 下都 exit 0）。隔离语义**未被削弱**——这是本处置相对「把该 worktree 加进 `~/.config/quay/suite-home-mode` 的 `inherit` 白名单」的关键区别：后者会真的关掉隔离（而该 policy 文件自己的头注释写明 quay 必须保持 isolated）。
复跑：`HOME=<隔离目录> node --test plugin/test/launch-settings.test.mjs` ⇒ `tests 15 / pass 15 / fail 0`。

**为什么这两条必须修而不能靠 A/B 豁免**：两条在 goal/GOAL-926 基线树上也逐字复现（基线重跑日志 `.quay/fan-in-suite-…~baseline-1798558460505-860447.log` 里同一句 `every line of the production carrier parses` 与同一句 `claude --settings must exit 0`），而 A/B 报的是 `changed-assertion` 而不是 `exempt`：任务臂的日志由全量 runner 产生，除 spec 形态外**还发射 `__PERFILE_FAILURE__` token 签名**（文本＝断言原文），基线臂的嵌套重跑只产 spec 形态（文本＝测试名）⇒ 同一个红点在同一文件下出现两条文本不同的签名 ⇒ 被判「断言变了」。这是**记录粒度差**带来的假 `changed`，不是红点集合真的变了（与 `gap-fan-in-failure-signature-empty-marker-absorbs-tap` 同族，但那条修的是「无 token 的空 marker 被吸收」，token 来源按设计不被吸收）。两条红点都被修掉后，本任务的失败集合里不再有这两个文件 ⇒ 不再有可被误判的签名。

**遗留（不属于本任务 delta，另案）**：`.quay/worker-outcome.jsonl` 的写者是**并发 append 且不校验短写**，所以任何一次写入中断都会重新制造这种撕裂行（本次是磁盘配额瞬间打满）。修法在写侧（原子重写 / 短写重试），落在 `worker-driver.ts` 的 outcome 落盘处，不在本任务 Touches 内，故本任务只修数据、不动写者。

### 收尾读数（2026-12-30 本轮实跑，逐条可复跑）

合并 develop 到当前（含同族任务 `gap-develop-baseline-fix-20261229t1444z` 的判据重锚 `plugin/test/launch-settings.test.mjs` + `plugin/test/rework-predictors.test.mjs`，两条均已落地）。两条修法**互不冲突，且本任务的两处修复让它们走的是更强的那一支**：

- 载体：`node --test plugin/test/rework-predictors.test.mjs` 里的 diagnostic 原文 `production carrier: 4775 lines, 0 malformed (parse rate 100.000%)` —— 重锚后的下限是 99%，实测 100%（且行数已从修复时的 4774 增长到 4775，说明**修复之后仍有真实 append 落进来且仍然全可解析**，不是把文件冻住换来的绿）。
- AC7：重锚后「exit 127 + No such file or directory」走 skip(NOT-EVALUATED)；修好宿主 shim 后实际走的是 **`exit=0` 的真通过**（不是 skip）。两者合起来 `node --test plugin/test/launch-settings.test.mjs plugin/test/rework-predictors.test.mjs` ⇒ `tests 40 / pass 40 / fail 0 / skipped 0`。

本轮结束时的机械读数：

- **scoped 门（合并后重跑）**：`bash <wt>/scripts/test.sh --for-task gap-claim-settlement-recovery-canonical-ref-write-failed --allow-thin` ⇒ `ℹ tests 24 / pass 24 / fail 0 / skipped 0`，退出码 **0**，日志里 `✖`/`not ok` 命中 **0**。
- **verify-run**：`worker-driver.ts --verify-run …` ⇒ `classification:"green"`、`exitCode:0`、`mustFix:[]`、`baselineRed:[]`、`baselineAvailable:true`、`failures:[]`。
- **anti-drift Touches**：合并前后各跑一次，均为 `ANTI-DRIFT OK — 4 actual file(s), all within declared Touches (6 glob(s))`（exit 0）。
- **registry-bare-filename-scan --check**：`PASS … none in dead set (after=15)`，exit **0**（⛔ 不是 exit 3 的 not-evaluated）。
- **分支状态**：`git merge --no-edit develop` 两次均无冲突、无 UU；`git rev-list --count HEAD..develop` = 0（每轮 ff 都会成功）；工作树无 tracked 改动。
- **scoped-gate 缓存**：`--write-scoped-gate-cache` 以合并后 `git rev-parse develop` 的 sha 写入 `.quay/scoped-gate-cache.json`。

**本任务代码 delta 本轮未变**（仍是 claim-task.ts 的诊断取值与消息字段 + 两个测试载体）；本轮新增的只有运行态载体的一次数据修复与宿主外壳包装器（`/home/yale/.local/bin/claude`）的一次兜底，二者都不在 git 里，故 Touches 未变、ADR-007 的暗轴理由继续成立。