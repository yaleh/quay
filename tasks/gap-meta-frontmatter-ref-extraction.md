---
id: gap-meta-frontmatter-ref-extraction
title: Scope AC-1110's runtime-carrier ref extraction to the criterion field so
  provenance prose cannot refute an achieved AC
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1110
---
## Finding
AC-1110 extracts .quay/<name>.<ext> tokens from each AC's entire frontmatter and requires them to exist at the goal worktree root, so AC-1061 is flagged red only because its origin prose cites .quay/gate-events.jsonl; its criterion reads no such carrier.

本轮读数（divergences.5.reason）= `"acceptance failed (exit 1) — UNMET: 1 of 4 in-scope AC(s) are achieved while their criterion cannot be evaluated at the root the gate judges them in, and carry no supersede declaration: AC-1061 reads .quay/gate-events.jsonl which is absent at the judging root /data/home/yale/work/quay-worktrees/goal-GOAL-926"`，采于 2026-12-30T17:16:59Z，由 meta-driver 机械采集。
涉及机制关键词：`frontmatter-ref-extraction`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node -e 'const cp=require("child_process");const g=JSON.parse(cp.execFileSync(process.execPath,["--no-warnings","--experimental-strip-types","packages/quay/bin/quay.ts","goal","show","AC-1110","--json","--root","."],{encoding:"utf8",maxBuffer:67108864}));const crit=typeof g.criterion==="string"?g.criterion:"";if(!crit.trim()){console.error("NOT-EVALUATED: AC-1110 criterion unreadable");process.exit(3)}const r=cp.spawnSync("sh",["-c",crit],{encoding:"utf8",maxBuffer:134217728});if(r.status!==0){console.error("UNMET: AC-1110 still red (exit "+r.status+"): "+String(r.stderr||"").slice(0,400));process.exit(1)}let j=null;try{j=JSON.parse(String(r.stdout||"").trim().split(String.fromCharCode(10)).pop())}catch(e){}if(!j||!(j.judged>=1)){console.error("UNMET: the repaired reading judged "+JSON.stringify(j)+" in-scope AC(s) - a narrowed-to-empty population passes vacuously");process.exit(1)}console.log(JSON.stringify({ac1110:"green",judged:j.judged}))'` ⇒ AC-1110's own criterion exits 0 on the live store and still reports judged>=1, i.e. it is green because prose-only refs no longer count, not because its population collapsed to zero.
  - 实测（E0，2026-12-31，cwd = 本任务 worktree）：`{"ac1110":"green","judged":30}`，**EXIT=0**。判据原文由 `goal show AC-1110 --json --root .` 现取，⛔ 未手抄（取回文本与写入文本逐字节相等 `byteEqual:true`，2785 B）。

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
  - 正臂 = E0（exit 0 / judged=30）与 E1（三个根各 exit 0 / judged=30）。
  - 取假臂 = E4：判据点名的载体真缺失 ⇒ exit 1 且按名点出（fixture AC-9002）；人口塌成 0 ⇒ exit 3；criterion 字段读不出 ⇒ exit 3；branch-mode 的载体只在主检出 ⇒ exit 1 并点名 `goal-<id>` worktree。修前旧判据在同一 fixture 上 exit 3。
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制
  - 修的是 AC-1110 判据本身（`goals/AC-1110-*.md` 的 `criterion` 字段），经 goal 写面落地：`c6fc6766a goals: AC-1110 field:criterion by cli:3013211`（`--root <task worktree>`，⛔ 未手改 `goals/*.md`）。
  - ⛔ 未新建解析器/第二份扫描器；⛔ 未改 `plugin/scripts/goal-driver.ts` 的 `declaredQuayCarriers`（它**故意取超集**——扫整条记录的所有字符串——多链接一个只读载体无害，漏链接才会让判据变红；两侧口径不同是设计，不是漂移）。

## Evidence（2026-12-31，worker 第 1 轮）

**E0 · 任务 AC 原文（live store）**

```
$ cd /data/home/yale/work/quay-worktrees/gap-meta-frontmatter-ref-extraction && <AC 原文，逐字>
{"ac1110":"green","judged":30}
EXIT=0
```

**E1 · 修后判据在三个根上都是绿的（判据文本由 `goal show` 现取，⛔ 不手抄）**

```
$ sh <AC-1110.criterion>   @ 本任务 worktree (…/gap-meta-frontmatter-ref-extraction)
{"judged":30,"undecidable":0}   EXIT=0
$ sh <AC-1110.criterion>   @ 主检出 /data/home/yale/work/quay
{"judged":30,"undecidable":0}   EXIT=0
$ sh <AC-1110.criterion>   @ 判据求值根 /data/home/yale/work/quay-worktrees/goal-GOAL-927
{"judged":30,"undecidable":0}   EXIT=0
```

**E2 · 修前基线（逐字复现 divergences.5.reason）**

```
$ sh <AC-1110.criterion，修前文本>   @ 本任务 worktree
UNMET: 1 of 4 in-scope AC(s) are achieved while their criterion cannot be evaluated at the root the gate judges them in, and carry no supersede declaration: AC-1061 reads .quay/gate-events.jsonl which is absent at the judging root /data/home/yale/work/quay-worktrees/goal-GOAL-926
EXIT=1
$ sh <AC-1110.criterion，修前文本>   @ 主检出
UNMET: 1 of 5 in-scope AC(s) …（同一条 AC-1061）
EXIT=1
```

**E3 · 人口形态：收窄后 30 条，收窄前 34 条，差额 4 条全是「只是提到」**

作用域 = `status=achieved` ∧ 属 active goal ∧ **`criterion` 字段**里带 `.quay/<name>.<ext>`：

```
criterion-scoped : 30   (GOAL-918=16, GOAL-920=14)
whole-frontmatter: 34
差额 4 条（criterion 里一个 .quay/ token 都没有）：
  AC-1061 goal=GOAL-926 whole=.quay/gate-events.jsonl,.quay/needs-human-parking-recheck.json crit=-
  AC-1069 goal=GOAL-927 whole=.quay/gate-events.jsonl crit=-
  AC-1072 goal=GOAL-927 whole=.quay/gate-events.jsonl crit=-
  AC-1110 goal=GOAL-927 whole=.quay/gate-events.jsonl crit=-
```

⇒ AC-1061 的 criterion 是 `node --test plugin/test/goal-criterion-runtime-carrier-root.test.mjs`，不读任何 `.quay/` 载体；它被点名只因 `origin` 散文提及。**散文不再能反驳一条 achieved AC。**
判据根解析取 `resolveCriterionRoot` 的口径（`packages/quay/src/core/goal-store-criterion-address.ts`）：branch-mode ∧ `goal/<id>` 还在 ⇒ 判据 worktree；否则 ⇒ 主检出。修后 30 条 in-scope 全部落在主检出（GOAL-918/920 均非 branch-mode），其声明载体 8 个文件在主检出全部存在（`throughput-ab.json`、`quality-round.jsonl`、`goal-round.jsonl`、`gate-events.jsonl`、`goal-ac-cost-calibration.json`、`report-goal-920.json`、`report-goal-920-coldstart.json`、`config.yml`）。

**E4 · 取假臂（fixture `/tmp/ac1110-fix`，逐个真跑）**

```
① 散文不再反驳（正控制）：AC-9000 的 criterion 读存在的 .quay/present.json；AC-9001 的 criterion 不读载体、
   origin 引不存在的 .quay/does-not-exist.json
   ⇒ 修后 {"judged":1,"undecidable":0} EXIT=0（AC-9001 未被点名）
   ⇒ 修前同一 fixture EXIT=3  ("no goal-branch worktree exists for any in-scope AC")
② 真缺失仍红（负控制）：再加 AC-9002，criterion 读不存在的 .quay/does-not-exist.json
   ⇒ UNMET: 1 of 2 in-scope AC(s) … AC-9002 reads .quay/does-not-exist.json which is absent at the judging root /tmp/ac1110-fix/repo   EXIT=1
③ 人口塌成 0 不是绿：只有散文引用
   ⇒ NOT-EVALUATED: no achieved AC of an active goal reads a .quay/ carrier in its criterion field, so this rule has no subject   EXIT=3
④ criterion 字段读不出（硬规则 3b）：achieved AC 无 criterion 字段
   ⇒ NOT-EVALUATED: achieved AC(s) carry no readable criterion field, so whether they read a .quay/ carrier cannot be decided: AC-9110   EXIT=3
⑤ 判据根优先级两向都取假（branch-mode，goal-GOAL-901 worktree 真登记）
   ⇒ 载体只在 goal worktree：{"judged":1,"undecidable":0} EXIT=0
   ⇒ 载体只在主检出：UNMET … absent at the judging root /tmp/ac1110-fix/ns2/goal-GOAL-901   EXIT=1
```

**E5 · criterion 字段抽取的等价性（硬规则 4c：声称「与 YAML 一致」就要当轮取一次真实读数）**

```
goals/ 下 435 条 AC 记录：「criterion 字段的原文区段」抽出的 .quay/ 引用集合
   vs  `yaml` 解析后 `.criterion` 值抽出的引用集合
⇒ { acRecords: 435, unreadableRegion: 0, refSetDiff: 0 }
```

⇒ 作用域收窄没有丢引用（不是「按位置扫原文」引入了漏读）。抽取按**位置**（`^criterion:` 起到下一个顶层键之前），⛔ 不按关键词；`criterion` 字段 435/435 全在行首。

**E6 · 实现落点（单一机制，无并行实现）**

- `goals/AC-1110-an-achieved-ac-whose-criterion-reads-a-gitignored-quay-carri.md` 的 `criterion` 字段：抽取面由「整条 frontmatter」收窄为「`criterion` 字段」；判据根由「只有 `goal-<id>` worktree 才算判」补全为 `resolveCriterionRoot` 的真实口径（否则收窄后 30 条 AC 全无 goal worktree ⇒ judged=0 ⇒ 变成恒 exit 3，等于把「不可判」换成「不可评估」）。
- ⛔ 未改 `plugin/scripts/goal-driver.ts`：`declaredQuayCarriers` 是 AC-1110 判据的**故意超集**（它的注释已写明「两者口径不同是设计，不是漂移」）。
- ⛔ supersede 逃逸分支原样保留（当前 store 下不可达：achieved ∧ 带 `superseded-by` 的记录实测 0 条——声明 supersede 时 status 会翻成 `superseded`，本就出类），故未顺手改动它（硬规则 12：无发生率的改动不并入）。

## ADR-007 暗轴记录

- L_D import-graph-check: files=867 edges=2885 valueEdges=2625 valueSccs=0 typeSccs=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --json`，exit 0）
- 该轴仍暗,理由: L_G 需要 archguard 的包/模块边界读数；本切片只改一条 goal 记录的 `criterion` 字段文本（外加本任务记录），未新增/移动任何包、文件或抽象，故未取该轴读数。

## Touches
- `goals/AC-1110-an-achieved-ac-whose-criterion-reads-a-gitignored-quay-carri.md`
- `tasks/gap-meta-frontmatter-ref-extraction.md`