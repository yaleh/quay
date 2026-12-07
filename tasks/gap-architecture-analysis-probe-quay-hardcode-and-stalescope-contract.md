---
id: gap-architecture-analysis-probe-quay-hardcode-and-stalescope-contract
title: architecture-analysis 探针规格两处契约漂移：objective 写死 quay codebase（DIR-056 AC3
  违规）+ stale-scope 规则引用不存在的 staleScope 字段
status: ready
labels:
  - gap
  - architecture-analysis
  - probe-spec
parent: null
children: []
extra:
  schema: execution
---
## Finding

`plugin/probes/architecture-analysis.md` 的 objective 与 stale-scope 规则各自与真实交付面不一致；两处都能用一条 grep 证伪。

**缺陷 1 — objective 写死了目标仓（DIR-056 AC3 的违规）。**
第 12 行逐字为 `You are a fresh-context architecture analyst. Analyze the quay codebase for structural issues: ...`。探针 prompt 的唯一构造点是 `plugin/scripts/probe-routine.ts:902-915` 的 `buildProbePrompt`：它只前置 `WORKSPACE: <workspace>`（:904），注释明写「objective 逐字来自 plugin/probes/<name>.md，不在此处改写方法」；`plugin/skills/loop-driver/SKILL.md:85` 也要求 objective 为 workspace-relative。七个 shipped 探针里只有这一个点名目标仓（其余用 "this workspace" 或不做目标点名）。
已发布版本 `~/.claude/plugins/cache/quay/quay/{0.31.1,0.32.0,0.33.0}/probes/architecture-analysis.md` 第 12 行逐字相同（实测 grep 命中三条）。
`tasks/exp5-DEFECT-DIR056-PROBE-SPEC-UNWIRED.md` 的 AC 第三条逐字要求「Probe objectives are workspace-relative (a consumer workspace probes its OWN build, not the hardcoded "quay codebase")」且已勾选；但该任务 Execution record 的「real fire」证据只用了 `self-validation` 探针，没有一条覆盖 architecture-analysis ⇒ 该勾选没有对应证据。
影响是潜在而非已发生：消费者仓 claudecodeui 2026-12-07 那轮 scan-round 的 notes 写明 `Target repo is claudecodeui (workspace root)`，`WORKSPACE:` 头起了作用。但消费者 `.quay/config.yml` 未声明 `loop.routines:`，`plugin/scripts/quality-gate-driver.ts:408` 会把这条默认探针无条件追加 ⇒ 所有第三方工作区都会跑到它。

**缺陷 2 — stale-scope 规则指向一个不存在的接口。**
同文件第 45 行写：`an answer carrying staleScope:true + evaluated:false is a REFUSAL`，并称「fixed in archguard (`resolveScopeWithManifest` refuses a stale implicit default; the answer now carries `scopeKey`/`generatedAt`/`staleScope`)」。
实测：`staleScope` 在 `/data/home/yale/work/archguard/src` 与已发布的 `~/.claude/plugins/npm-cache/node_modules/@yalehwang/archguard/dist`（0.1.45）均 0 命中。
archguard 的实际接口是 `scopeInfo.staleness`：`src/cli/query/engine-loader.ts:47` `StalenessStatus = 'fresh' | 'stale' | 'not-checked'`、`:56` `StalenessInfo`、`:113` `computeStaleness`；已发布 dist 里同样有 `computeStaleness`/`staleness`（`dist/cli/query/engine-loader.js:30`、`dist/cli/mcp/mcp-server.js:51`）。
另外 `resolveScopeWithManifest`（`engine-loader.ts:227`）无 scopeKey 时是「自动选最宽的 scope」，没有 stale 拒绝分支；同族任务 `tasks/gap-routine-architecture-analysis-archguard-default-scope-returns-30d-stale-snapsh.md` 的 Touches 所列 `/data/home/yale/work/archguard/src/cli/query/scope-freshness.ts` 在 archguard 仓从未存在（`find` 与 `git log --all --diff-filter=D` 均无）。
后果：按该规则写的判据永远取不到 `staleScope:true`（恒假），而真正的拒绝信号 `scopeInfo.staleness.status` 没有被要求 ⇒ 硬规则 3b 的「读不懂 ⇒ 伪装成合格」形态。

## AC

- [x] AC1 (runnable) `plugin/probes/architecture-analysis.md` 的 objective 不再写死目标仓：`grep -c 'quay codebase' plugin/probes/architecture-analysis.md` = 0，且 objective 首段含 `WORKSPACE:` 或等价的 workspace-relative 表述。把命令与其真实输出贴进本任务。
- [x] AC2 (runnable) 第 45 行的 stale-scope 规则改引 archguard 的真实接口：`grep -c 'staleScope' plugin/probes/architecture-analysis.md` = 0；`grep -n 'scopeInfo.staleness' plugin/probes/architecture-analysis.md` 非空；该段枚举 `fresh` / `stale` / `not-checked` 三值，且这三个值与已发布 dist 的 `StalenessStatus` 逐字一致（贴一条从 dist 取值的读数）。
- [x] AC3 (runnable, 负控制) `plugin/test/probe-spec-wiring.test.mjs` 新增一条按位置判定的守卫：读取 `plugin/probes/*.md` 的 objective，断言不出现指向特定仓库名的硬编码目标（至少覆盖 `quay codebase`）；在 worktree 里临时回退探针正文（`git checkout -- plugin/probes/architecture-analysis.md`）跑一次证明它红，恢复后证明它绿，两次输出都贴进本任务。
- [x] AC4 (runnable) 本任务的 `## Touches` 与实际改动文件一致，且 `node --test plugin/test/probe-spec-wiring.test.mjs` 全绿（贴输出）。

## DoD

- [x] 上述四条 AC 都有实际读数（grep 计数 + 测试输出），不是计划、意图或转述。
- [x] 负控制成立：守卫在未修复时红、修复后绿，两次读数都落盘在任务里。
- [x] 不夹带无关编辑：`plugin/probes/architecture-analysis.md` 之外只动测试与本任务文件。
- [x] 随插件发布才对消费者生效的那一步如实标注：记一条「发布后在新版本缓存路径 `~/.claude/plugins/cache/quay/quay/<new-version>/probes/architecture-analysis.md` 复跑 AC1/AC2 的 grep」为（待外部），发布本身由 release 流程负责，⛔ 不因此把本任务提前标 done。

## Evidence（2026-12-08，worker 会话实测读数）

### AC1 — objective 改为 workspace-relative

```
$ grep -c 'quay codebase' plugin/probes/architecture-analysis.md
0

$ sed -n '12p' plugin/probes/architecture-analysis.md
You are a fresh-context architecture analyst. Analyze the workspace named by the `WORKSPACE:` line of this prompt for structural issues: dependency cycles, god packages, code duplication. That path is the analysis target — a consumer workspace probes ITS OWN build, ⛔ never a repository named inside this probe spec.
```

### AC2 — 改引 archguard 的真实接口

```
$ grep -c 'staleScope' plugin/probes/architecture-analysis.md
0

$ grep -c 'scopeInfo.staleness' plugin/probes/architecture-analysis.md
1        # 第 45 行（`scopeInfo.staleness.status` / `scopeInfo.staleness.generatedAt` 同段多处）

$ node -e "…读 dist/cli/query/engine-loader.js 的 status 字面量集合…"
file: /home/yale/.claude/plugins/npm-cache/node_modules/@yalehwang/archguard/dist/cli/query/engine-loader.js
computeStaleness status literals: ["fresh","not-checked","stale"]
computeStaleness def line: 30
archguard dist version: 0.1.45
```

第 45 行枚举 `fresh` / `stale` / `not-checked`，与上面的 dist 集合逐个一致；源侧同值：`/data/home/yale/work/archguard/src/cli/query/engine-loader.ts:47` `StalenessStatus = 'fresh' | 'stale' | 'not-checked'`。

### AC3 — 按位置判定的守卫 + 两臂

新增测试 `default-assembled probe objectives name the WORKSPACE, never a hardcoded repository`（`plugin/test/probe-spec-wiring.test.mjs`）：谓词 `"<仓库名> codebase|repo"`，对 `DEFAULT_PROBE_ROUTINE_DECLS` 里每个探针的 objective（`readProbeSpec` 的 body）断言；集合读空即失败、且断言集合必须含 `architecture-analysis`（循环不可能靠「零个探针」恒绿）；另带谓词自身的正/负控制（修复前原文必须命中、workspace-relative 写法与产品名用法不得命中）。

守卫只覆盖**默认装配**面：`architecture-analysis` 是 `DEFAULT_PROBE_ROUTINE_DECLS` 里唯一一条，正是「每个第三方工作区都会跑到」的那条契约的适用范围。

红臂（逐字执行 `git checkout --` 回退探针正文）：

```
$ git checkout -- plugin/probes/architecture-analysis.md
$ node --experimental-strip-types --test plugin/test/probe-spec-wiring.test.mjs
✖ default-assembled probe objectives name the WORKSPACE, never a hardcoded repository (2.19132ms)
  AssertionError [ERR_ASSERTION]: architecture-analysis: objective must be workspace-relative (target comes from the WORKSPACE: line); found hardcoded analysis target "quay codebase"
ℹ tests 13
ℹ pass 12
ℹ fail 1
```

绿臂（恢复修复正文后，同一命令）：

```
$ node --experimental-strip-types --test plugin/test/probe-spec-wiring.test.mjs
✔ default-assembled probe objectives name the WORKSPACE, never a hardcoded repository (0.919669ms)
ℹ tests 13
ℹ pass 13
ℹ fail 0
```

### AC4 — Touches 与实际改动一致 + 定向测试全绿

实际改动文件：`plugin/probes/architecture-analysis.md`、`plugin/test/probe-spec-wiring.test.mjs`（+ 本任务文件经 Provider ABI 写入），与 `## Touches` 三条逐条一致。`node --test plugin/test/probe-spec-wiring.test.mjs` 13/13 全绿（输出见上）。

生产面读数（scoped 门，逐字同 fan-in 的 argv）：

```
$ bash scripts/test.sh --for-task gap-architecture-analysis-probe-quay-hardcode-and-stalescope-contract --allow-thin
EXIT=0
PASS — reattribution ratchet: 0 pure-S un-attributed test(s) (layer 1, blocking); 0 zombie entr(y|ies) (layer 3, blocking); 70 S-signal-multi un-attributed (layer 2, report-only)
PASS — valueSccs=0 ≤ 0, typeSccs=0 ≤ 0, reverseEdges=0 ≤ 0
ℹ pass 13 / ℹ fail 0
$ worker-driver.ts --verify-run …
{"classification":"green","exitCode":0,"mustFix":[],"failures":[]}
$ anti-drift-touches-check.ts --merge-target develop
ANTI-DRIFT OK: 2 actual file(s), all within declared Touches (3 glob(s))
```

### 同族实例（硬规则 5b：只报告，不越界）

`plugin/probes/self-validation.md:9`（"the quay codebase itself"）与 `plugin/probes/semantic-dedup-scan.md:12`（"for the quay repo"）是同一形态。二者都不在 `DEFAULT_PROBE_ROUTINE_DECLS` 中（`self-validation` 只在 quay 自己的 dev loop 里声明，`semantic-dedup-scan` 无自动装配），且本任务 DoD 明确限定「`plugin/probes/architecture-analysis.md` 之外只动测试与本任务文件」⇒ 未改动；守卫按默认装配面判定，因此不会对它们恒红。若要把契约扩到全部 shipped 探针，需另立任务并同步其 `## Touches`。

### 发布面（待外部）

发布后在新版本缓存路径 `~/.claude/plugins/cache/quay/quay/<new-version>/probes/architecture-analysis.md` 复跑 AC1/AC2 的 grep（现有缓存 `0.31.1` / `0.32.0` / `0.33.0` 仍是旧正文）——（待外部），发布本身由 release 流程负责，⛔ 不因此把本任务提前标 done。

## Dark-axis record（ADR-007）

- L_G：该轴仍暗,理由:本 diff 只改探针规格正文（markdown）与一条守卫测试的断言，产品模块的 import 边一条未增未删，L_G 的读数对象（directory SCC / god-package）对本 diff 结构性不适用；本 diff 真正可取假的读数是 AC3 守卫的红/绿两臂（已贴）。

## Touches

- `plugin/probes/architecture-analysis.md`
- `plugin/test/probe-spec-wiring.test.mjs`
- `tasks/gap-architecture-analysis-probe-quay-hardcode-and-stalescope-contract.md`
