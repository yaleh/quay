---
id: gap-goal923-served-model-provenance-uncovered
title: GOAL-923 充分性 insufficient 跨整轮未变：退出条件②的 `model` 半边（范围 S2 逐字点名的
  `servedModel`）在域 8 条 AC 零命中，语义 round manifest 全文 0 次记录、报告只有逐 call 读数而顶层
  provenance 无此字段 ⇒ 提 option (a)：新加一条 AC（候选 AC-1046）
status: needs-human
labels:
  - gap
  - defect
  - goal-sufficiency
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-923
---
**type:** proposal

## Proposal

**结论｜option (a)：给 GOAL-923 加一条新 AC（候选 `AC-1046`），把退出条件②的 `model` 半边——`## 范围` S2 逐字点名的 `servedModel`——变成每轮可跑、且每条都能取假的读数。⛔ 不改退出条件文本；⛔ 不写 goal store；⛔ 不翻任何 GOAL/AC 状态。**

**触发读数（本任务生成轮当场取，逐字）**

```
.quay/goal-sufficiency-followup.json  entries["GOAL-923"] =
  { key: "91e255136d63511c61397d0a3cf61e1a0de7b927623fcecfcd5b832fec5bc979",
    since: "2026-12-22T16:23:49.998Z", filedAt: "2026-12-22T17:51:05.177Z" }   ← filedAt 由本次 spawn 写入
elapsed_since_first_observed_ms = 5235179（≈87.3 min）

.quay/goal-sufficiency-cache.json  同 key = { "verdict": "insufficient", "ts": "2026-12-22T16:09:59.913Z" }

.quay/goal-round.jsonl 最后一行（ts=2026-12-22T17:51:37.603Z）该 GOAL 的 fact 逐字：
  {"value":{"sufficiency":{"goal":"GOAL-923","verdict":"insufficient"}},"state":"verified",
   "reason":"sufficiency=insufficient（在域 AC 8 条）"}
```

负控制（同一抽取谓词全量打在 `.quay/goal-round.jsonl` 上，证明这不是恒读 insufficient）：`GOAL-918` covered **74** / insufficient **0**；`GOAL-920` covered **74** / insufficient **0**；`GOAL-923` insufficient **74** / covered **0**；`GOAL-926` insufficient **74** / covered **0**。

### 一、当前未被覆盖的那句话（逐字）

`goals/GOAL-923-….md:43`，`## 退出条件` 第 2 条逐字：

> 2. extraction/report 的 run manifest 能读出 job/role/model/transport；role 不再是 job 的唯一线索。

`goals/GOAL-923-….md:17`，`## 范围` S2 逐字（**这句也进判官输入**——`goal-sufficiency-judge.ts` 的 `scopeSections()` 把范围节原样喂给判官，且进 `sufficiencyCacheKey`）：

> S2：extraction/report 分别使用新 role；run manifest/journal 记录 `job`/`role`/`declaredModel`/`servedModel`/`transport`；job 由调用方声明，不从 role 名推断。

**未被覆盖 = 一个字段：`servedModel`。** 退出条件②的 `model` 在 S2 里被逐字拆成两半：`declaredModel`（argv 里的 `--model` 别名）与 `servedModel`（launcher 实际服务这次调用的模型）。8 条在域 AC 只承接了前一半（`declaredModel` 4 条）；`transport` 已由上一轮采纳的 AC-1045 补上；**`servedModel` 一条也没有。**

### 二、为什么现有 AC 集合不覆盖它（零计数 + 命中样本 + 负控制 + 活载体 + 代码锚点）

**谓词 × 8 条在域 AC 全文**（AC-1014/1015/1016/1017/1018/1019/1024/1045；AC-1013 已 superseded 不计。计数含 title + criterion + expect + body，即最强形态——连判官看到的判据文本也没有）：

| 谓词 | 在域 8 条 AC 命中 | 说明 |
|---|---|---|
| `servedModel` | **0** | S2 逐字点名的第五个字段，8 条 AC 一次没读 |
| `declaredModel` | 4（AC-1014 / 1015 / 1019 / 1045） | 正样本：`model` 的**前半**已被承接 |
| `transport` | 2（AC-1019 / 1045） | 正样本：上一轮 AC-1045 补的那一半 |

**负控制（同一谓词 `servedModel` 打在已知含/应含它的样本上，证明上面的 0 不是数空串）**：目标正文 `goals/GOAL-923-….md` **1**（S2 那一行）· `plugin/scripts/report-model-host.ts` **6** · `packages/quay/src/report/report-model-call.ts` **10** · `docs/references/semantic-report-planes.md` **1**（只在 §4 的 latest 晋升条件里出现，§1 的「四个身份词」没有它）· **`packages/quay/src/core/profile-roles.ts` 0** ← 缺口的准确座位：两个 job 的 provenance 类型里都没有这个字段。

**活载体读数（本任务当场读，逐字）**

```
.quay/semantic-cache/routine/manifest.json
  provenance = {"job":"semantic-extraction","role":"semantic-extractor","declaredModel":"v4.1flash","transport":"claude-code"}
  grep -c servedModel = 0                    ← 语义平面全文一次也没有
.quay/reports/runs/rep-20261221T150526Z-9937f0/run.json      （最新 synthesis.source="model" 的 run）
  modelCalls[0] = {job:"report-map-reduce",role:"report-synthesizer",kind:"map",status:"reused",
                   servedModel:"v4.1flash",declaredModel:"v4.1flash",launcher:null,...}
  grep -c servedModel = 52                   ← report 平面**逐 call** 已能读出
  top-level provenance = absent              ← AC-1045 定义的那个块还没有，块里也没有 servedModel 的位置
```

⇒ 缺口不是「两个平面都没有 servedModel」：report 平面逐 call 已有（AC-1004 的晋升判据读的就是它），**语义平面一次也没有**；而两平面的 `provenance` 块（AC-1045 即将落地的形状）都缺这个字段。S2 要的是「run manifest/journal 记录」，语义侧今天读不出来。

**代码锚点**

- `packages/quay/src/core/profile-roles.ts:62-83` `SemanticJobProvenance` / `semanticJobProvenance()` = `{job, role, declaredModel, transport}` —— **无 `servedModel`**。
- `packages/quay/src/core/profile-roles.ts:106-118` `ReportJobProvenance` / `reportJobProvenance()` = `{job, role, declaredModel}` —— 无 `transport`、无 `servedModel`。
- `plugin/scripts/report-model-host.ts:147-150` `servedModel`（逐字：「The model the launcher reported SERVING this call … ⛔ Never substituted with the declared `--model` alias: alias ≠ served model」）＋ `:223-250 servedModelOf()`（`result.modelUsage` 键 → 最后一条 `assistant.message.model` → `system/init.model`）—— **读数机制已存在**。
- `plugin/scripts/task-semantic-routine.ts:434-458 readModelStream()` 只解 body + usage（turns/durationMs/costUsd），**不读模型**；同文件里 13 次 `servedModel` 全部是 `loop.routines[].served_model` 这个**操作者声明的缓存命名空间**（`:202` / `:240-250` / `:492` …），⛔ 不是从 launcher stream 读出的观测值。⇒ 语义侧今天既没有观测机制接线，也没有块内字段。
- `docs/references/semantic-report-planes.md:24-34` 的「四个身份词」= job / role / declaredModel / transport，**不含 `servedModel`** —— 与目标 S2 的五个字段不一致；采纳本 AC 须同步改这份正本（见 §六①）。

### 三、为什么加这一条 AC 能收口

- **读数机制已在**（`servedModelOf`），缺的是①语义侧 `readModelStream()` 的一次接线②两个 `provenance` 块的一行——**不是新机制、不是新 driver kind、不改模型**。
- **不与 AC-1045 重复**：AC-1045 的 `expect` 逐字是 `provenance{job,role,declaredModel,transport}`；本 AC 只加 `servedModel`，并证明 `declaredModel` 别名不能顶替它。
- **不与 AC-1004 重复**：AC-1004 判的是报告**能否移动 latest**（`modelSynthesis.servedModel` 非空是必要条件之一）；本 AC 判的是**两平面 run provenance 的字段在场与读法**（含语义平面，AC-1004 不读语义平面）。
- **缺口可判**：判据读两份真实载体 + 一条具名双臂 witness，`ne`（未评估）与 `bad`（UNMET）分开报——空载体/旧载体不会与「合格」同形。

### 四、拟加的 AC（逐字，供人审；候选 id `AC-1046` —— 今日最大是 AC-1045）

⚠️ 字段名与「`null` + 具名 reason」的判法是**提案**，不是圣旨：实现方若换载体形状，criterion 同步改；`expect` 的语义（正臂 + 两条负臂 + 三态）必须保持不变。

```yaml
id: AC-1046                    # 候选；写入前复核仍空闲（今日最大 AC-1045）；若已被占用，停在 needs-human 报告，⛔ 不得静默改号
title: GOAL-923 的 run provenance 必须记录 `servedModel`（launcher 实际服务的模型），不得以 `declaredModel` 别名顶替
kind: criterion
goal: GOAL-923
status: active
criterion: |
  set -u
  R="${AC1046_ROOT:-.}"
  W="$R/plugin/test/semantic-report-served-model.test.mjs"
  if [ ! -f "$W" ]; then
    echo "NOT-EVALUATED: the served-model witness $W is absent — declared≠served is asserted nowhere" >&2
    exit 3
  fi
  verdict=0
  OUT=$(node --test --test-reporter=tap "$W" 2>&1) || {
    echo "UNMET: the served-model witness is red" >&2
    printf '%s\n' "$OUT" | grep -E '^not ok' >&2
    verdict=1
  }
  for arm in served-model-is-read-off-the-stream-not-the-declared-alias missing-served-model-is-null-with-a-named-reason semantic-round-provenance-carries-servedModel report-run-provenance-carries-servedModel; do
    printf '%s\n' "$OUT" | grep -q -- "# Subtest: $arm" || {
      echo "UNMET: the witness never exercises the '$arm' arm — that clause is asserted, not measured" >&2
      verdict=1
    }
  done
  node - "$R" <<'JS'
  const fs=require('fs'),path=require('path');
  const R=process.argv[2]||'.';
  const bad=[],ne=[],read=[];
  const rd=(p)=>{try{return JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){return null}};
  function check(label,m){
    if(!m){ne.push(label+': no carrier');return}
    const p=m.provenance;
    if(!p||typeof p!=='object'){ne.push(label+': carrier predates the provenance block');return}
    if(!('servedModel' in p)){bad.push(label+": provenance has no servedModel key (declaredModel="+JSON.stringify(p.declaredModel)+") — the alias cannot stand in for the served model");return}
    const s=p.servedModel;
    if(s!==null&&(typeof s!=='string'||s.trim()==='')){bad.push(label+': servedModel must be a non-empty string or null, got '+JSON.stringify(s));return}
    if(s===null&&!(typeof p.servedModelReason==='string'&&p.servedModelReason.trim())){bad.push(label+': servedModel=null without a named reason (「未报告」与「没去读」不同形)');return}
    read.push(label+'|declared='+JSON.stringify(p.declaredModel)+'|served='+JSON.stringify(s));
  }
  const sm=rd(path.join(R,'.quay/semantic-cache/routine/manifest.json'));
  if(!sm)ne.push('semantic-round: no .quay/semantic-cache/routine/manifest.json');else check('semantic-round',sm);
  let runs=[];try{runs=fs.readdirSync(path.join(R,'.quay/reports/runs')).sort().reverse()}catch(e){ne.push('report-run: no .quay/reports/runs directory')}
  if(runs.length){
    let seen=false;
    for(const id of runs){
      const m=rd(path.join(R,'.quay/reports/runs',id,'run.json'));if(!m)continue;
      if(((m.synthesis||{}).source)!=='model')continue;
      seen=true;check('report-run '+id,m);break;
    }
    if(!seen)ne.push('report-run: no run manifest with synthesis.source="model"');
  }
  if(!read.some(x=>!/\|served=null$/.test(x)))ne.push('no production carrier reports a non-empty servedModel — null+reason everywhere is the shape of never having looked');
  if(bad.length){if(ne.length)console.error('CONTEXT: '+ne.join(' | '));console.error('UNMET: '+bad.join(' | '));process.exit(1)}
  if(ne.length){console.error('NOT-EVALUATED: '+ne.join(' | '));process.exit(3)}
  console.log(JSON.stringify({carriers:read,realServed:read.filter(x=>!/\|served=null$/.test(x)).length}));
  JS
  g=$?
  if [ "$g" -eq 1 ]; then verdict=1; fi
  if [ "$g" -eq 3 ] && [ "$verdict" -eq 0 ]; then verdict=3; fi
  exit "$verdict"
expect: |
  退出 0 意味着 GOAL-923 退出条件②的 `model` 半边（范围 S2 逐字：`declaredModel` / `servedModel`）两半都有读数，且每条都能取假：

  1. 正臂 · 两平面 run manifest 的顶层 `provenance` 都有 `servedModel`：非空字符串（从 launcher 的 stream 读出：`result.modelUsage` 键 → 最后一条 `assistant.message.model` → `system/init.model`），或 `null` 且带具名 `servedModelReason`。键缺失 ⇒ UNMET（键缺席与「launcher 未报告」不同形）；`""` / 非字符串 ⇒ UNMET；`null` 无 reason ⇒ UNMET（「未报告」与「没去读」不同形）。两平面里至少一个生产载体读出非空 `servedModel`；全部 `null`+reason ⇒ exit 3（那是「从没读过」的形状，不是测量）。
  2. 负臂 A · 别名不可顶替：witness 用「argv `--model` 别名 ≠ stream 报告的模型名」的注入调用驱动，记录的必须是 stream 那个（subtest `served-model-is-read-off-the-stream-not-the-declared-alias`）；launcher 未报告时写 `null` + 具名 reason（subtest `missing-served-model-is-null-with-a-named-reason`）。
  3. 负臂 B · 两平面各自的写入点都被驱动：subtest `semantic-round-provenance-carries-servedModel` / `report-run-provenance-carries-servedModel`；witness 缺任一臂 ⇒ exit 1（写了一行断言 ≠ 被测量）。
  4. 三态不混：witness 缺失 ⇒ exit 3；witness 红 ⇒ exit 1；`ne`（未评估）与 `bad`（UNMET）分开报，前者只作 CONTEXT。
  ⛔ 不改 latest 晋升规则（AC-1004 / AC-1017）；⛔ 不改模型选择（Phase 1 两 role 仍继承 `llm-default`）；⛔ 不以 `declaredModel` 代入 served 值；⛔ 本 criterion 不声称测量「一次 run 多次调用报告不同 served model」的 per-run 语义（该形态留给实现，witness 只钉单模型形态）。
```

### 五、criterion 干跑（14 臂，本任务当场跑）

```sh
# 世界 = 一个 tmp 目录，内有 plugin/test/<witness> + .quay/… 载体；AC1046_ROOT 指过去
AC1046_ROOT=<world> bash <§四 criterion 原文>
```

| 世界 | expect | got |
|---|---|---|
| **真仓（本任务落地的树）** | 3 | **3** `NOT-EVALUATED: the served-model witness ./plugin/test/semantic-report-served-model.test.mjs is absent — declared≠served is asserted nowhere` |
| **真仓载体副本**（语义 manifest + `rep-20261221T150526Z-9937f0` 原样复制进 tmp，witness 就位） | 1 | **1** `UNMET: semantic-round: provenance has no servedModel key (declaredModel="v4.1flash")` + `CONTEXT: report-run rep-20261221T150526Z-9937f0: carrier predates the provenance block` |
| absent（无 witness 无载体） | 3 | 3 |
| green（正臂：两平面 `servedModel="v4.1flash"`） | 0 | 0 `{"carriers":[…],"realServed":2}` |
| witness-red（第一条臂抛错） | 1 | 1 |
| missing-arm（witness 只有 3 条臂） | 1 | 1（具名缺 `report-run-provenance-carries-servedModel`） |
| keyless（两平面 provenance 无 `servedModel` 键） | 1 | 1（两侧都点名「the alias cannot stand in」） |
| null-no-reason（一侧 `null` 无 reason） | 1 | 1 |
| null+reason everywhere（两平面都 `null`+reason） | 3 | 3（`realServed=0` ⇒ 「从没读过」的形状） |
| empty string（`servedModel="  "`） | 1 | 1 |
| semantic-only（语义非空、report `null`+reason） | 0 | 0 |
| report-predates-block（report 无 `provenance`） | 3 | 3 |
| semantic-predates-block（无语义 manifest） | 3 | 3 |
| alias-substituted-in-provenance（顶层 `servedModel == declaredModel`） | 0 | 0 ← **已记录的局限**：生产读数无法区分「别名代入」与「两者真的相同」（`v4.1flash` 两组都常相等）；该形态由 witness 臂 `served-model-is-read-off-the-stream-not-the-declared-alias` 承担，⛔ 不在本 criterion 的生产读数里假装能判 |

### 六、要人裁定的四件事

① **采纳 / 驳回候选 `AC-1046`**（`id` / `criterion` / `expect` 三处可改）。若采纳，须同时裁定 `docs/references/semantic-report-planes.md` §1 的「四个身份词」是否改成五个——今天它与目标 S2 的五个字段不一致（同一字段在目标与正本两处说法，⛔ 只改一处就是下一次漂移）。

② **`null` 的判法**：launcher 未报告 `servedModel` 时写 `null` + 具名 `servedModelReason`，⛔ 不写 `declaredModel` 别名、⛔ 不省略键、⛔ 不用空串。若人裁定换形状（如 `servedModel:{value,reason}`），criterion 跟着改，`expect` 的语义保持不变。

③ **落点合并**：AC-1045 的实现任务 `gap-goal923-transport-provenance-enforceable-ac`（`todo`）与本 AC 共享 `packages/quay/src/core/profile-roles.ts` / `plugin/scripts/task-semantic-routine.ts` / `packages/quay/src/report/report-run-store.ts` / `plugin/scripts/task-semantic-manifest.ts`。可（a）折进 AC-1045（改它 `expect` 一行，不必新增 AC）或（b）另立 AC-1046。⛔ 本提案不替人做这个合并决定。

④ **若驳回**，须同时给出「退出条件② / 范围 S2 的 `servedModel` 改措辞」或「这一字段由哪条 AC 承接」的裁定——否则本目标下一轮仍会读 `insufficient`，而这是它跨整轮未变的同一个原因。

<!-- dedup-ref -->
去重与合并候选（机制级，非症状级）：`gap-goal923-transport-provenance-enforceable-ac`（`status: todo`，承接已采纳 AC-1045 的实现）与 `gap-semantic-report-namespace-alignment`（`status: ready`）都共享 `plugin/scripts/task-semantic-routine.ts`；前者另共享 `report-run-store.ts` / `task-semantic-manifest.ts`（`task-granularity-advice.ts --touches …` 实跑 `peers[]` 就是这两条）。已 `superseded` 的 `gap-goal923-exit-conditions-2-6-transport-and-containment-uncovered` 在其 §六③ 逐字把 `servedModel` 留在判据之外并显式记账——本任务补的正是被记下的那一笔，⛔ 不是它的重复。合并决策：**separate**（本任务是提案、无代码路径；实现落点的合并由 §六③ 交人裁定）。

## AC

- [ ] AC1｜**触发读数与负控制在场（逐字）。** 贴 `.quay/goal-sufficiency-followup.json` 的 `entries["GOAL-923"]`（key / since / filedAt）、`.quay/goal-sufficiency-cache.json` 同 key（`verdict` / `ts`）、最新一条 `goal-sufficiency` fact（ts 与 `在域 AC 8 条`），以及 §Proposal 的负控制四行（918 covered 74 · 920 covered 74 · 923 insufficient 74 · 926 insufficient 74）。
- [ ] AC2｜**未覆盖那句话逐字在场，且零覆盖有计数、有命中样本、有负控制。** §一 逐字引 `goals/GOAL-923-….md:43` 与 `:17`；§二 贴 `servedModel` **0** / `declaredModel` **4** / `transport` **2** 的计数表；负控制 = 同一谓词在目标正文 **1**、`report-model-host.ts` **6**、`report-model-call.ts` **10**、`profile-roles.ts` **0**、`semantic-report-planes.md` **1**。
- [ ] AC3｜**活载体读数证明缺口在生产上成立。** 贴 `.quay/semantic-cache/routine/manifest.json` 的 `provenance` 原文（四键；`grep -c servedModel` = **0**）与 `rep-20261221T150526Z-9937f0/run.json` 的 `modelCalls[0]` 原文（`servedModel="v4.1flash"`；全文 **52** 次命中）＋ 顶层 `provenance` absent。
- [ ] AC4｜**§四 criterion 当场干跑：真仓 3、真载体副本 1、§五 12 个世界逐臂与 expect 一致。** 贴 14 条 `exit=` 读数，并贴 §四 criterion 原文的 `shasum -a 256` 与干跑脚本的 `shasum -a 256`（相等）。
- [ ] AC5｜**不改任何状态。** `git status --porcelain goals/` 为空；未创建/激活/退役任何 AC 或 GOAL；生成轮只新增本任务文件，未修改任何其它 `tasks/*.md`。

## DoD

真实落地 = **人作出裁定并留下可复核的记录**，不是「提案写得完整」：

- **采纳** ⇒ goal store 里出现 `AC-1046`（或 `AC-1045` 的 `expect` 被补上 `servedModel`），`quay goal show AC-1046 --json`（或 `AC-1045`）读回的 `criterion` 与 §四 逐字一致（candidate 号若已被占用则按人给定的新号），且 `docs/references/semantic-report-planes.md` §1 的「四个身份词」与目标 S2 对齐（五词），`git show develop:docs/references/semantic-report-planes.md | grep` 可见。
- **驳回** ⇒ 同一条裁定逐字给出「退出条件② / S2 改措辞」或「该字段由哪条 AC 承接」，并写进本任务的 `## Needs-Human` 裁决段。

⛔ 文件存在、任务体里有一段建议、criterion 干跑绿——都不是落地。

## Needs-Human

阻碍原因：这是**提案**，不是可派发实现；要人裁定 §六 ①②③④。⛔ 本任务不写 goal store、不建 AC、不翻任何状态；采纳后由人或后续实现任务落 `goals/AC-1046-*.md`（并在实现任务里同步 §二 点名的五处落点 + `plugin/test/semantic-report-served-model.test.mjs`）。

## Touches

- tasks/gap-goal923-served-model-provenance-uncovered.md

⛔ 无代码路径、⛔ 无测试文件：本任务只产出提案文本与 14 臂 criterion 干跑读数（干跑世界在 `/tmp/ac1046/`，不进仓、不进套件）。实现落点已在 §二/§三 逐文件点名（`packages/quay/src/core/profile-roles.ts`、`plugin/scripts/task-semantic-routine.ts`、`packages/quay/src/report/report-run-store.ts`、`plugin/scripts/task-semantic-manifest.ts`、`packages/quay/src/report/report-model-call.ts`、`docs/references/semantic-report-planes.md`、`plugin/test/semantic-report-served-model.test.mjs`），归采纳后的实现任务。