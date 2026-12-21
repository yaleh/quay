---
id: gap-goal923-exit-conditions-2-6-transport-and-containment-uncovered
title: GOAL-923 充分性 insufficient 跨整轮未变：退出条件②要求 extraction/report 的 run manifest
  能读出 transport、退出条件⑥要求「自动化测试不调用真实模型」并覆盖「错 role」负臂，而在域 7 条 AC 对 `真实模型`/`错
  role`/`servedModel` 零命中、`transport` 只落在冷启动一条（生产语义 round manifest 12 次真实调用零
  provenance，报告 run 仍以 `synthesis.role="task-worker"` 借用身份）⇒ 提 option (a)：新加一条
  AC（候选 AC-1022）
status: superseded
labels:
  - gap
  - defect
  - goal-sufficiency
parent: null
children: []
extra:
  schema: execution
  superseded: true
  superseded_at: 2026-12-22
  superseded_reason: 旧提案按原文已不可采纳：候选 id AC-1022 已被 GOAL-918 占用（achieved
    2026-12-20T23:00Z），当前最大 AC-1044；在域 AC 已从 7 条增至 8 条（AC-1013..AC-1019 +
    AC-1024 全 achieved）；生产 role 已修为 report-synthesizer / semantic-extractor（run
    9937f0）。
  superseded_by:
    - gap-goal923-transport-provenance-enforceable-ac
  actorKind: mcp
---
**type:** proposal

## Proposal

**结论｜本任务提的是 option (a)：给 GOAL-923 加**一条**新 AC（候选 AC-1022），把退出条件②的 `transport` 与退出条件⑥的两个未承接半边——「自动化测试不调用真实模型」与「错 role」负臂——变成每轮可跑、且每条都能取假的读数。⛔ 不改退出条件文本（这两句没有要求超出本目标的东西）；⛔ 本任务不写 goal store、⛔ 不翻任何 GOAL/AC 状态、⛔ 不建 AC。**

**触发读数（本任务生成轮当场取，逐字）**

```
.quay/goal-sufficiency-followup.json  entries["GOAL-923"] =
  { key: "2300ea4bf29097c25b724faaae88cd023172d00120740b1bfe2e313eb86d0961",
    since: "2026-12-20T05:09:05.254Z", filedAt: "2026-12-20T05:27:30.310Z" }   ← filedAt 由本次 spawn 写入
elapsed_since_first_observed_ms = 1105056（≈18.4 min）

.quay/goal-round.jsonl 该 GOAL 的两条 fact 逐字：
  ts=2026-12-20T05:09:27.743Z  {"name":"goal-sufficiency","value":{"sufficiency":{"goal":"GOAL-923","verdict":"insufficient"}},
                                "state":"verified","reason":"sufficiency=insufficient（在域 AC 7 条）"}
  ts=2026-12-20T05:27:55.900Z  同上（verdict=insufficient，在域 AC 7 条）
```

负控制（同一抽取谓词，证明它不是恒读 insufficient）：`.quay/goal-round.jsonl` 全量 `goal-sufficiency` fact **372** 条，按 goal/verdict 分组 = `GOAL-918/covered` **172** · `GOAL-920/insufficient` **168** + `not-evaluated` **4** · `GOAL-921/covered` **25** + `not-evaluated` **1** · `GOAL-923/insufficient` **2**。

**在域 AC 集合（直接量，不是轮首快照）**：`grep -l '^goal: GOAL-923' goals/AC-*.md` → **7** 条，`status` 全为 `active`：

```
AC-1013 active | AC-1014 active | AC-1015 active | AC-1016 active
AC-1017 active | AC-1018 active | AC-1019 active
```

### 一、当前未被覆盖的那句话（逐字）

`goals/GOAL-923-….md:37`，`## 退出条件` 第 2 条逐字：

> 2. extraction/report 的 run manifest 能读出 job/role/model/transport；role 不再是 job 的唯一线索。

`goals/GOAL-923-….md:41`，`## 退出条件` 第 6 条逐字：

> 6. 自动化测试不调用真实模型；负臂覆盖缺 role、错 role、deterministic/空报告晋升等形态。

**未被覆盖 = 三处，均可逐字指认：**

1. 第 2 条的 **`transport`**：只有 AC-1019 提到 transport，且只覆盖**冷启动 warmup 的 run manifest/journal**；recurring extraction 的 round manifest 与 report 的 run manifest 都没有任何 AC 要求 transport。
2. 第 6 条的 **`自动化测试不调用真实模型`**：7 条 AC 的判据形状全部是「一个测试文件 + 绿即通过」，没有任何一条数过 launcher 的调用次数，也没有任何一条读载体上的 transport 来分辨「真实调用」与「注入 seam」。
3. 第 6 条的 **`错 role`**：`缺 role` 由 AC-1014 / AC-1015 / AC-1018 承接、`deterministic/空报告晋升` 由 AC-1017 承接，**`错 role` 零承接**。

**为什么不是 option (b)（不改退出条件）**：这三处就是 `## 命题` 逐字「不再借用 `meta-driver`（meta 复核/探针）或 `task-worker`（任务执行）的身份」与 `## 范围` S2 逐字「run manifest/journal 记录 `job`/`role`/`declaredModel`/`servedModel`/`transport`；job 由调用方声明，不从 role 名推断」、S6 逐字「自动化测试零真实模型调用；负臂覆盖缺 role、错 role、deterministic/空报告晋升、旧载体等形态」的验收面本身。删掉它们，「role 分离」就只剩「profiles.yml 里多两行」：一次真实调用可以继续借 `task-worker` 的身份、一个测试可以继续静默打到真模型、一份载体可以继续说不出它是怎么跑出来的。

### 二、为什么现有 AC 集合不覆盖它（零计数 + 命中样本 + 负控制 + 结构读数 + 活读数）

**谓词 × 7 条在域 AC 全文**（title + criterion + expect + origin；`grep -ohF "<词>" | wc -l`）：

| 谓词 | 在域 7 条 AC 命中 | 说明 |
|---|---|---|
| `真实模型` | **0** | 没有任何 AC 读「这次调用是不是真的」 |
| `real model` | **0** | 同上 |
| `错 role` | **0** | 负臂只覆盖缺 role 与 deterministic/空报告晋升 |
| `wrong role` | **0** | 同上 |
| `servedModel` | **0** | 目标 S2 点名的字段，7 条 AC 一次没读 |
| `transport` | 3（**全在 AC-1019**） | 命中样本：冷启动 warmup 载体；**recurring round manifest 与 report run manifest 零覆盖** |
| `role 缺失` | 2（`AC-1014:19` / `AC-1015:19`） | 正样本：`缺 role` 已被承接 |
| `deterministic` | 2（全在 `AC-1017`） | 正样本：`deterministic/空报告晋升` 已被承接 |

负控制（**同一批谓词打在已知含这些词的样本上**，证明它们不是在数空串）：同样的 `grep -ohF` 打在目标正文 `goals/GOAL-923-….md` 上 = `transport` **3** · `servedModel` **1** · `真实模型` **2** · `错 role` **2**。⇒ **退出条件写着它们，7 条 AC 一次没读它们。**

**结构读数：7 条 AC 的判据形状（逐条读过 `criterion:`）**：AC-1014/1015/1016/1017/1018/1019 都是「文件存在 → `node --test --test-reporter=tap <一个文件>` → 绿 ⇒ exit 0」；AC-1013 是「两份 carrier 含两个 role 名 + 一个测试绿」。**没有一条数 launcher 调用、没有一条读生产载体上的 provenance、没有一条驱动 role/job 错配** ⇒「一个测试真调了模型」与「一个测试用了注入 seam」在判据上同形（硬规则 3b：读不懂伪装成合格）。

**活读数一：一个真的调到 launcher 的测试仍然全绿。** 本任务当场把一个失败垫片放进 PATH（垫片记录 argv 后 `exit 99`）：

```
# 正样本：今天的三条 replay 套件
$ AC1022_MARKER=$D/log/invocations.log PATH=$D/bin:$PATH node --test --test-reporter=tap \
    plugin/test/quay-report-claude-map-reduce-replay.test.mjs \
    plugin/test/quay-report-latest-complete-only.test.mjs \
    plugin/test/semantic-warmup-drain.test.mjs
# tests 7 / # pass 7 / # fail 0        exit=0
marker: absent (0 invocations)

# 负控制：一个故意 spawn `claude` 的测试
$ AC1022_MARKER=$D/log/invocations.log PATH=$D/bin:$PATH node --test --test-reporter=tap $D/spawns-claude.test.mjs
# tests 1 / # pass 1 / # fail 0        exit=0
$ cat $D/log/invocations.log
-p hello                                 ← 1 次真实 launcher 调用，测试仍是绿的
```

⇒「自动化测试不调用真实模型」今天**事实上成立**，但**没有任何判据能取假**：把上面那条负控制测试并进套件，7 条 AC 一条都不会红（硬规则 4 推论三：「能解释」不是「被检验」）。顺带记录：`plugin/test/quay-report-claude-map-reduce-replay.test.mjs` 已有一条 subtest「C no real model is called: every seam here is injected, and report/ has ONE gated spawn site」——但它是**静态断言**（数 spawn 站点），不是运行期调用读数，所以「有一个测试真的打出去了」它看不见。

**活读数二：生产上的载体今天说不出「谁在跑、怎么跑」。**

```
$ .quay/semantic-cache/routine/manifest.json
  roundId=tsr-1797742561686-u96u2m  state=completed
  usage={"modelCalls":12,"turns":12,"durationMs":62726,"costUsd":0.416614,"notes":[]}
  top-level keys=[counts,endReason,endedAt,items,last,pass,resumed,roundId,schema,shard,startedAt,state,updatedAt,usage,wallMs,workspaceRoot]
  provenance key present? False
  ⇒ 12 次真实付费调用，载体上没有 job / role / declaredModel / servedModel / transport

$ .quay/reports/runs/rep-20261220T050529Z-2cb334/run.json
  phase=running  synthesis={"source":"model","role":"task-worker","limits":{...}}
  provenance key present? False   modelCalls=6
  call0={kind:"map",attempt:1,status:"ok",servedModel:"v4.1flash",declaredModel:"v4.1flash",launcher:"claude-fjdac"}
  call0 keys=[actualTokens,attempt,callId,claims,declaredModel,endedAt,estimatedTokens,inputKey,kind,launcher,level,promptChars,reason,servedModel,startedAt,status,terminal,wallMs]
  ⇒ 生产上正在借 task-worker 的身份；每条调用有 launcher/servedModel/declaredModel，**没有 transport**

$ .quay/reports/runs/rep-20261220T051451Z-98a1f1/run.json
  phase=failed  synthesis.role="task-worker"  modelCalls=23
  ⇒ 一次失败的 report 运行同样以借用身份收场
```

**代码读数（机制现状，逐行）**
- `plugin/scripts/task-semantic-routine.ts:152` `export const EXTRACTION_ROLE = "meta-driver";` —— recurring extraction 的 job 身份靠 role 名反推。
- `packages/quay/src/report/report-model-call.ts:52` `export const REPORT_MODEL_ROLE = "task-worker";`，`:441` `"--role", options.role ?? REPORT_MODEL_ROLE` —— report 借任务执行的 role。
- `packages/quay/src/report/report-run-store.ts:126-131`（`SynthesisPlan{source,role,limits}`）、`:141-163`（`ModelCallRecord` 有 `declaredModel`/`servedModel`/`launcher`，**无 `transport`**）、`:181-203`（`RunManifest` 无 provenance 块）—— report 侧载体形状。
- `plugin/scripts/task-semantic-manifest.ts:95-121`（`RoundManifest`）—— 语义侧载体连 `role` 都没有。
- `plugin/scripts/report-model-host.ts:69-72` —— `launchArgv` 与 `runAsync` 都是**注入的**（注释逐字「injected so the tests never need a real profile」/「injected so the tests never spawn anything」）⇒「注入态」是一个能被写进载体的真实取值，不是新机制。

### 三、为什么加这一条 AC 能收口（机制已在，缺的是「读数」与三条负臂）

- **载体已存在**：两份 JSON 载体（round manifest / report run manifest）都在写；`ModelCallRecord` 已逐次记录 `declaredModel`/`servedModel`/`launcher`，**只差 `transport`** 与一个 job/role 的单一写入点。
- **注入 seam 已存在**：语义侧 `resolveLauncher`（`plugin/test/semantic-warmup-*.test.mjs` 里已是 `fake-launcher`）、report 侧 `launchArgv` + `runAsync` ——「错 role」与「注入态」都能零真实模型驱动。
- **缺的三件**：①`transport` 字段与值域（`claude-code` / `injected` / `replay` / `unknown`+具名 reason）；②一条**数 launcher 调用次数**的 witness（垫片 + 断言 0 次）；③一条**错 role fail-closed** 的 witness。
- **本 AC 一并收掉第 2 条的后半句**：载体显式记录 `job` 后，「role 不再是 job 的唯一线索」就有了读数。

### 四、拟加的 AC（逐字，供人审；候选 id AC-1022 —— 现最大是 AC-1021，两条 draft 都属 GOAL-920）

⚠️ 字段位置（`provenance` 块）与值域是**提案**，不是圣旨：实现方若换载体形状，criterion 同步改，`expect` 的语义（正臂 + 三条负臂 + 三态）必须保持不变。

```yaml
id: AC-1022                    # 候选；由人指定/改
title: GOAL-923 的 run 载体必须如实记录 transport（claude-code vs injected），使「自动化测试不调用真实模型」可被证伪；role 与 job 错配时 fail-closed
kind: criterion
goal: GOAL-923
status: active                 # 由人激活
criterion: |
  set -u
  R="${AC1022_ROOT:-.}"
  W="$R/plugin/test/semantic-report-plane-containment.test.mjs"
  if [ ! -f "$W" ]; then
    echo "NOT-EVALUATED: the containment witness $W is absent — neither the zero-real-model arm nor the wrong-role arm is measured" >&2
    exit 3
  fi
  verdict=0
  OUT=$(node --test --test-reporter=tap "$W" 2>&1) || {
    echo "UNMET: the containment witness $W is red — a test reached the real launcher, or a mismatched role was accepted" >&2
    printf '%s\n' "$OUT" | grep -E '^not ok' >&2
    verdict=1
  }
  for arm in transport-is-recorded-not-omitted injected-run-cannot-read-as-claude-code zero-real-model-invocations-under-a-failing-launcher wrong-role-for-job-fails-closed; do
    printf '%s\n' "$OUT" | grep -q -- "# Subtest: $arm" || {
      echo "UNMET: the witness never exercises the '$arm' arm — that clause is asserted, not measured" >&2
      verdict=1
    }
  done
  node - "$R" <<'JS'
  const fs=require('fs'),path=require('path');
  const R=process.argv[2]||'.';
  const JOB_ROLE={'semantic-extraction':'semantic-extractor','report-map-reduce':'report-synthesizer'};
  const BORROWED=new Set(['meta-driver','task-worker','fix-worker']);
  const TRANSPORTS=new Set(['claude-code','injected','replay','unknown']);
  const bad=[],ne=[],read=[];
  const rd=(p)=>{try{return JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){return null}};
  function check(label,m){
    if(!m){ne.push(label+': no carrier');return null}
    const p=m.provenance;
    if(!p||typeof p!=='object'){ne.push(label+': carrier predates the provenance block — a carrier written before the change is not a reading of it');return null}
    for(const k of ['job','role','declaredModel','transport'])if(typeof p[k]!=='string'||p[k].trim()===''){bad.push(label+': provenance.'+k+' is missing/empty — the carrier cannot say what ran');return p}
    const job=p.job,role=p.role;
    if(!JOB_ROLE[job]){bad.push(label+': job='+JSON.stringify(job)+' is outside the two batch jobs');return p}
    if(BORROWED.has(role)){bad.push(label+': role='+JSON.stringify(role)+' is a BORROWED identity — the job must not run under another plane\'s role');return p}
    if(role!==JOB_ROLE[job]){bad.push(label+': job='+job+' ran under role='+JSON.stringify(role)+' (its own role is '+JOB_ROLE[job]+')');return p}
    if(!TRANSPORTS.has(p.transport)){bad.push(label+': transport='+JSON.stringify(p.transport)+' is outside claude-code|injected|replay|unknown');return p}
    if(p.transport==='unknown'&&!(typeof p.reason==='string'&&p.reason.trim())){bad.push(label+': transport=unknown without a named reason');return p}
    read.push(label+'|'+job+'|'+role+'|'+p.transport);return p;
  }
  const sm=rd(path.join(R,'.quay/semantic-cache/routine/manifest.json'));
  if(!sm)ne.push('semantic-round: no .quay/semantic-cache/routine/manifest.json');
  else check('semantic-round',sm);
  let runs=[];try{runs=fs.readdirSync(path.join(R,'.quay/reports/runs')).sort().reverse()}catch(e){ne.push('report-run: no .quay/reports/runs directory')}
  if(runs.length){
    let seenModel=false;
    for(const id of runs){
      const m=rd(path.join(R,'.quay/reports/runs',id,'run.json'));if(!m)continue;
      if(((m.synthesis||{}).source)!=='model')continue;
      seenModel=true;check('report-run '+id,m);break;
    }
    if(!seenModel)ne.push('report-run: no run manifest with synthesis.source="model" — the report plane has produced no model run to read');
  }
  const real=read.filter(x=>x.endsWith('|claude-code'));
  if(!real.length)ne.push('no production carrier reads transport=claude-code — no real Claude Code call has been recorded since the provenance block landed');
  if(bad.length){console.error('UNMET: '+bad.join(' | '));process.exit(1)}
  if(ne.length){console.error('NOT-EVALUATED: '+ne.join(' | '));process.exit(3)}
  console.log(JSON.stringify({carriers:read,realTransports:real.length}));
  JS
  g=$?
  if [ "$g" -eq 1 ]; then verdict=1; fi
  if [ "$g" -eq 3 ] && [ "$verdict" -eq 0 ]; then verdict=3; fi
  exit "$verdict"
expect: |
  退出 0 意味着 GOAL-923 退出条件②的 transport 半边与退出条件⑥的两个未承接半边都被**读数**（不是断言）证明，且每条都能取假：

    1. 正臂 · 载体必须说出「谁在跑、用哪个模型、怎么跑」。semantic round manifest 与最新 model report run manifest
       都带 `provenance{job,role,declaredModel,transport}`；`job` 属于两个 batch job
       （`semantic-extraction` / `report-map-reduce`），`role` 必须是该 job 自己的 role
       （`semantic-extractor` / `report-synthesizer`），`transport` ∈ `claude-code|injected|replay|unknown`
       且 `unknown` 必须附具名 reason。⛔ 字段缺失/空串不是「不知道」，是 UNMET。
       载体显式记录 `job` 之后，退出条件②「role 不再是 job 的唯一线索」同时有了读数。

    2. 负臂 A · 自动化测试零真实模型调用是可取假的。witness 在 PATH 前置一个会记录 argv 的 `claude` 垫片后
       驱动两条 batch 路径，断言垫片调用次数 = 0；任一测试真的打到 launcher ⇒ witness 红 ⇒ exit 1。
       测试写出的载体 `transport` 必须是注入态，⛔ 不得读作 `claude-code`
       （subtest `injected-run-cannot-read-as-claude-code`）。

    3. 负臂 B · 错 role。job 以不属于它的 role 驱动（含借用 `meta-driver` / `task-worker` / `fix-worker`）
       ⇒ fail-closed 且错误具名，不写任何载体、不静默回退（subtest `wrong-role-for-job-fails-closed`）。

    4. 三态：witness 文件缺失 / 生产载体是**旧载体**（无 provenance 块）/ 没有任何载体读出
       `transport=claude-code` ⇒ exit 3（not-evaluated，⛔ 不是 pass）；role 借用、job 与 role 错配、
       transport 缺字段或越界、witness 红、witness 少一条具名臂 ⇒ exit 1。
       本 AC 只收上述三处；不退休 AC-1013..AC-1019，也不改动任何现有 AC 的判据。
```

### 五、当场干跑（红臂 / 绿臂 / 13 个变异臂；同一份 criterion 字节，md5 `7715fc6e78c19a19d164056dd4892c5a`，63 行）

```
A  诚实世界（两份载体都带 provenance，witness 四条臂全绿） .............. expect=0 got=0
   {"carriers":["semantic-round|semantic-extraction|semantic-extractor|claude-code",
                "report-run rep-ok|report-map-reduce|report-synthesizer|claude-code"],"realTransports":2}
C1 provenance.transport 缺失 .......................................... expect=1 got=1
C2 provenance.transport 空串 .......................................... expect=1 got=1
C3 role="meta-driver"（借用身份） ..................................... expect=1 got=1
C4 job=semantic-extraction 却 role="report-synthesizer"（错 role） .... expect=1 got=1
C5 report run role="task-worker"（借用身份） .......................... expect=1 got=1
C6 report run 是旧载体（无 provenance 块） ............................ expect=3 got=3
C7 witness 文件缺失 ................................................... expect=3 got=3
C8 witness 红 ......................................................... expect=1 got=1
C9 witness 少一条具名臂 ............................................... expect=1 got=1
C10 transport="unknown" 但无 reason ................................... expect=1 got=1
C11 两份载体都是 injected（没有真实读数） ............................. expect=3 got=3
C12 没有 report runs 目录 ............................................. expect=3 got=3
（13/13 与预期一致；A/C1..C12）
```

**真仓读数（红/未评估臂，逐字）**

```
$ AC1022_ROOT=. bash criterion.sh
NOT-EVALUATED: the containment witness ./plugin/test/semantic-report-plane-containment.test.mjs is absent — neither the zero-real-model arm nor the wrong-role arm is measured
EXIT=3

$ node prodscan.cjs .        # 只跑生产载体那一段
NOT-EVALUATED: semantic-round: carrier predates the provenance block — a carrier written before the change is not a reading of it |
  report-run rep-20261220T053015Z-4184f5: carrier predates the provenance block — a carrier written before the change is not a reading of it |
  no production carrier reads transport=claude-code — no real Claude Code call has been recorded since the provenance block landed
EXIT=3
```

⇒ criterion **不是恒红**：同一个字符串在诚实世界读 exit 0，在真仓读 exit 3（not-evaluated，不是 pass），13 个变异臂各读 1/3。

### 六、边界（诚实）

- 本 AC 只收退出条件②的 `transport` 半边 + 退出条件⑥的 `自动化测试不调用真实模型` 与 `错 role` 两处。**`servedModel`（目标 S2 点名的第五个字段）不在本判据里**——它今天在生产载体上已存在（`ModelCallRecord.servedModel`），但把它变成硬判据需要裁定「launcher 未报告 servedModel 时算什么」，属于本轮之外的语义决定（见 Needs-Human ③）。
- 退出条件②的 `job`/`role` 由 AC-1014 / AC-1015 承接、退出条件③④⑤由 AC-1016 / AC-1017 / AC-1018 承接；本提案不复述它们的判据。
- **采纳后的现实代价**：本 AC 转绿要求生产载体里真的出现一次 `transport=claude-code` 的读数（一次真实 Claude Code 调用，语义 round 或 report model run 各可），⛔ 自动化测试不得代跑。在此之前它读 exit 3 —— 这是正确的 not-evaluated，不是缺陷。
- 字段位置（`provenance` 块放在 manifest 顶层）与值域写法是提案；`expect` 的语义不变即可改。
- 本任务无代码路径：⛔ 不新增 `plugin/scripts/*`、⛔ 不改 `goals/*.md`、⛔ 不建 AC；产物是一份可被人直接采纳或驳回的 AC 提案 + 当场干跑读数。

<!-- dedup-ref -->
机制去重（只作可追溯，不作前置）：本目标现有 9 条 execution 任务分别映射 AC-1013…AC-1019（`gap-semantic-report-roles-carrier` 已 ready，其余 8 条 todo），它们都**不**改变 AC 集合；本仓库中没有任何在飞任务提议为 GOAL-923 新增或修订 AC / 退出条件（`grep -rl 'GOAL-923' tasks/*.md` 的 9 条全部是 execution 任务）。

## AC

- [ ] AC1｜**触发读数与负控制在场。** 贴 `.quay/goal-sufficiency-followup.json` 的 `entries["GOAL-923"]`（key/since/filedAt）、该 GOAL 最近两条 `goal-sufficiency` fact 逐字（ts 与 `在域 AC 7 条`），并贴同一谓词的 372 条分组负控制（918/172 · 920/168+4 · 921/25+1 · 923/2）。
- [ ] AC2｜**未覆盖的那两句话逐字在场，且零覆盖有计数、有命中样本、有负控制。** §一 逐字引用 `goals/GOAL-923-….md:37` 与 `:41`；§二 贴 8 个谓词 × 7 条在域 AC 的计数表、`role 缺失`/`deterministic` 的命中样本，以及同一批谓词打在目标正文上的负控制命中数（transport 3 / servedModel 1 / 真实模型 2 / 错 role 2）。
- [ ] AC3｜**活读数证明差距在生产上成立。** 贴垫片正样本（三套 replay 套件 7 pass / 0 invocations）与负控制（故意 spawn 的测试 1 pass / 1 invocation，逐字 `-p hello`）；贴生产语义 round manifest（12 次调用 / costUsd 0.416614 / 无 provenance 键）与两个 model report run（`phase=running` 6 calls、`phase=failed` 23 calls，`synthesis.role="task-worker"`，`ModelCallRecord` 无 transport）。
- [ ] AC4｜**拟加 criterion 当场干跑：红臂、绿臂、13 个变异臂逐字。** 真仓 exit 3（witness 缺失）+ 生产扫描段 exit 3（三句 named reason）+ 诚实世界 exit 0 + C1..C12 各 exit 1/3，且 §四 的 criterion 字节 md5 与本节一致（`7715fc6e78c19a19d164056dd4892c5a`）。
- [ ] AC5｜**不改任何状态。** `git status --porcelain goals/` 为空；本任务未写 goal store、未创建/激活任何 AC；生成轮只新增本任务文件，未修改任何其它 `tasks/*.md`。

## DoD

一条可被人直接采纳或驳回的 AC 提案：逐字包含未覆盖的退出条件②（`transport`）与退出条件⑥（`自动化测试不调用真实模型` + `错 role`）、8 个谓词 × 7 条在域 AC 的零覆盖计数与负控制、生产上的活读数与代码读数、可直接跑的完整 criterion 与 expect，以及 13 臂当场干跑读数。采纳后由人（或 `quay goal` CLI）创建并激活 AC-1022，再由后续实现任务把 `provenance{job,role,declaredModel,transport}` 写进两份 manifest 的单一写入点、让 `transport` 区分 `claude-code` 与注入 seam、让 role/job 错配 fail-closed，并跑一次真实 Claude Code 调用让生产载体出现 `transport=claude-code`（⛔ 本任务不实现）。若人驳回，须同时给出「退出条件②/⑥改措辞」或「这两处由哪条 AC 承接」的裁定，否则本目标会继续停在 `insufficient`。

## Evidence

**E1 — 触发读数与负控制（AC1）**：见 §Proposal 开头三块逐字引用。`filedAt=2026-12-20T05:27:30.310Z` 由本次 spawn 写入；本轮 `date -Is` = 2026-12-20T13:27+08:00（=05:27Z），`.quay/goal-round.jsonl` 末条 GOAL-923 fact ts=`2026-12-20T05:27:55.900Z`（同一时刻，读数新鲜）。

**E2 — 谓词计数与负控制（AC2）**

```
$ for w in '真实模型' 'real model' '错 role' 'wrong role' 'transport' 'servedModel' 'role 缺失' 'deterministic'; do
    printf '%-14s %s\n' "$w" "$(grep -ohF "$w" goals/AC-1013-*.md … goals/AC-1019-*.md | wc -l)"; done
真实模型 0 / real model 0 / 错 role 0 / wrong role 0 / transport 3 / servedModel 0 / role 缺失 2 / deterministic 2

$ grep -ohF 'transport' goals/GOAL-923-*.md | wc -l      → 3     (负控制：谓词不是空串)
$ grep -ohF 'servedModel' goals/GOAL-923-*.md | wc -l    → 1
$ grep -ohF '真实模型' goals/GOAL-923-*.md | wc -l        → 2
$ grep -ohF '错 role' goals/GOAL-923-*.md | wc -l         → 2
$ grep -l '^goal: GOAL-923' goals/AC-*.md | wc -l         → 7     (status 全 active)
```

**E3 — 生产活读数与代码读数（AC3）**：见 §二 的垫片正/负样本两段与两份载体逐字块，以及 `task-semantic-routine.ts:152`、`report-model-call.ts:52/:441`、`report-run-store.ts:126-131/:141-163/:181-203`、`task-semantic-manifest.ts:95-121`、`report-model-host.ts:69-72` 的逐行引用。

**E4 — criterion 身份（AC4）**：`wc -l criterion.sh` → 63；`md5sum criterion.sh` → `7715fc6e78c19a19d164056dd4892c5a`；§四 的 `criterion:` 与 E5/E6 干跑的是同一份字节。

**E5 — 真仓臂（AC4，not-evaluated）**

```
$ AC1022_ROOT=. bash criterion.sh
NOT-EVALUATED: the containment witness ./plugin/test/semantic-report-plane-containment.test.mjs is absent — …
EXIT=3
```

**E6 — 13 臂干跑（AC4；每个世界独立 tmp 副本，逐臂复跑同一份 criterion）**

```
green 0 | ws-drop-transport 1 | ws-empty-transport 1 | ws-borrowed-role 1 | ws-job-role-mismatch 1
ws-report-borrowed 1 | ws-legacy-report 3 | ws-no-witness 3 | ws-red-witness 1 | ws-missing-arm 1
ws-unknown-no-reason 1 | ws-injected-only 3 | ws-no-report-runs 3        （expect 与 got 13/13 一致）
```

**E7 — 状态未动（AC5）**

```
$ git status --porcelain goals/
(空)
```

## Needs-Human

阻碍原因：GOAL-923 充分性 `insufficient` 跨整轮未变（在域 AC 7 条，全部 `active`），退出条件②的 `transport` 与退出条件⑥的「自动化测试不调用真实模型」「错 role」三处零覆盖；生产上正在以 `synthesis.role="task-worker"` 借用身份跑 report（`rep-20261220T050529Z-2cb334` 6 calls / `rep-20261220T051451Z-98a1f1` 23 calls），语义 round manifest 12 次真实调用零 provenance。

要人裁定的三件事：
① **采纳 / 驳回候选 AC-1022**（`id`、`criterion`、`expect` 三处可改；§四 是逐字可跑文本，`criterion` 已 13 臂干跑）。
② **若采纳**，须裁定 `provenance` 块的落点与 `transport` 值域：本提案把 `provenance{job,role,declaredModel,transport}` 放在两份 manifest 的**顶层**，值域 `claude-code|injected|replay|unknown`；若实现方要换形状（例如逐 attempt 记录），`expect` 的语义必须保持不变。
③ **`servedModel` 是否一并写入判据**（目标 S2 点名的第五个字段）：它在 report 侧载体上已存在、在语义侧 round manifest 上不存在；把它变硬判据需要裁定「launcher 未报告 servedModel 时算什么」，本提案把它留在判据之外并在此显式记账。
若驳回，须同时给出「退出条件②/⑥改措辞」或「这两处由哪条 AC 承接」的裁定——否则本目标会继续停在 `insufficient`。

## Touches

- tasks/gap-goal923-exit-conditions-2-6-transport-and-containment-uncovered.md

⛔ 无测试文件、⛔ 不新增 `plugin/scripts/*`：本任务无代码路径（产物是提案文本与 13 臂干跑读数，读数是 criterion 各臂当场干跑，不进套件）。⛔ 不改 `goals/*.md`：本任务不写 goal store，采纳与否是人。实现落点在 §三/§六 点名（两份 manifest 的 provenance 单一写入点 + `transport` 字段 + role/job 错配 fail-closed），归后续实现任务。
