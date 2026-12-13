---
id: gap-ac978-throughput-round-witness-falsifiability
title: AC-978 的生产轮次见证自身从未被测过：承重字面量 throughput-ab-refresh-round 两侧无绑定、2×interval
  口径无取假臂、「周期产出」只读最后一条回合 —— 补可证假的判据夹具与回合间隔连续性读数
status: ready
labels:
  - gap
  - mechanism
  - throughput
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-978
---
## Proposal

**（一）立案读数（2026-12-13T00:02Z，主检出 `/data/home/yale/work/quay`）**

AC-978 判据逐字执行 ⇒ exit 0：

```json
{"ts":"2026-12-12T22:51:27.752Z","action":"failed","producerIdentity":"mismatch","ageMinutes":71.5,"intervalMinutes":120,"roundFacts":16}
```

`.quay/quality-round.jsonl` 里有 16 条 `name:"throughput-ab-refresh"` ∧ `value.mode:"throughput-ab-refresh-round"` 的 Fact（`run_id:"qg-prod-anchor"`，逐轮 pid 各异）⇒ 例程确实在生产轮子上跑，这条 green 成立。**本任务不为它翻红**，而是补它依赖、却从未被测过的三处见证面。

**（二）三处未测面（本轮实测）**

1. **承重字面量无绑定。** 判据靠三组字面量认对象：`name:'throughput-ab-refresh'`、`value.mode:'throughput-ab-refresh-round'`、`action ∈ {current,refreshed,failed}`。`grep -rn 'throughput-ab-refresh-round' plugin/test/ | wc -l` = **0**；例程侧该串仅以字面量出现在 `plugin/scripts/throughput-ab-refresh-routine.ts:404`（类型）与 `:469`（值），未导出常量。⇒ 任一侧改名，判据落 exit 1「no ... fact on the carrier」，**「机制改名」与「机制停摆」同形**（硬规则 3b）。
2. **2×interval 口径无取假臂。** 判据的出口本轮以构造载体逐臂实跑（临时 cwd + 判据原文）：recent(30min/120min)→**0**；stale(300min/120min)→**1**；无匹配 Fact→**1**；缺 `intervalMinutes`→**3**；`action:"disabled"`→**3**；另 `intervalMinutes:100000` + 300min 前回合→**0**（上限自证）。这些读数只存在于本会话，仓里没有任何东西会重复它们 —— 判据从不被观测为假，它的 green 不携带信息（硬规则 4）。
3. **「周期产出」子句只读最后一条回合的墙钟年龄。** 生产载体 16 条回合的相邻间隔实测（分钟）：`[30.2,10.8,29.7,123.3,30,14.8,19.5,36.8,5.6,50.5,6.2,98.8,68.7,137.6,120.7]`，max 137.6 ≤ 2×120 = 240。判据标题声称「被周期产出」，但它只读一行的年龄：**单条新鲜回合与「每 2h 真跑一轮」同形**。「回合间隔不越 2×interval」这半条没有任何判据或测试读出。

**（三）机制（只补见证，不新建第二条产出路径）**

1. 新增 `plugin/test/ac978-throughput-round-witness.test.mjs`（`// @test-group engine`）：
   - **判据取假夹具**：从 `goals/AC-978-*.md` 抽出 `criterion:` 的 plain-scalar 折行文本（本轮实测：折行后 1212 字符，与 `quay goal get AC-978 --json` 的 `criterion` **逐字节相等**），在临时 cwd 以 `bash -c` 执行构造的 `.quay/quality-round.jsonl`，断言五臂 0/1/1/3/3。
   - **负控制（判据真被读，⛔ 不是恒绿断言）**：criterion 副本中 `iv*2`→`iv*20` 后 stale 夹具必须 exit 0；副本中承重字面量被替换后 recent 夹具必须 exit 1。
   - **字面量两侧绑定**：① 行为侧 —— 直接调 `runThroughputAbRefreshRound({root:<空临时根>})`，断言返回 Fact 的 `name` / `value.mode` 与判据文本中两个字面量一致（读行为，⛔ 不 grep 源码）；② 判据侧 —— `goals/AC-978-*.md` 恰一个载体、折行后以 `node -e "` 开头且以 `"` 结尾（解不出 ⇒ 红，⛔ 不跳过）。
   - **已知上限的钉子（⛔ 非背书）**：`intervalMinutes` 由被判的同一 Fact 自带（见（二）2 最后一臂）。该臂把这条自证上限钉成可重放读数；AC 口径若收紧，本测试变红以提示重锚。
2. **生产回合间隔连续性读数**（只读，AC 的另一半）：读主检出 `.quay/quality-round.jsonl`，取最近 12 条测量回合（与判据同一消费面：`mode` / `action` / `intervalMinutes` / 行级 `ts`），要求 `maxGapMinutes ≤ 2×intervalMinutes`（**复用判据自己的容差，⛔ 不新设阈值**）。载体不可读或回合 < 2 ⇒ exit 3（not-evaluated，⛔ 不伪装成通过）。
3. **不碰被见证的机制**：不编辑 `goals/AC-978-*.md`、不改 `plugin/scripts/throughput-ab-refresh-routine.ts` 与 `plugin/scripts/throughput-ab.ts` 的产出行为、不新建第二条刷新路径。

**（四）粒度与去重**

<!-- dedup-ref --> `grep -rlE '^goal_ac: *AC-978' tasks/*.md | wc -l` = **0**（本任务是首个声明者）；`grep -rln 'AC-978' tasks/*.md | wc -l` = 0。邻居各管不同的面、都不替代本条：`gap-ac972-throughput-routine-witness-anchor`（done，AC-972：tracked probe spec 的见证面）、`gap-goal918-throughput-ab-carrier-freshness-refresh`（done，AC-971：墙钟例程本身）、`gap-meta-runthroughputabrefreshround` / `gap-meta-throughput-ab-refresh` / `gap-goal918-throughput-ab-producer-binding`（done，AC-977：生产者身份与写入门）、`AC-979`（draft，尚无任务：failed 轮 vs 产出载体的动作语义区分）。本条只做**判据可证假性 + 回合间隔连续性**，机制不同、验收命令互不相干。**保持独立（kept separate）**：独立验收 + 不触碰同一实现文件。`task-granularity-advice.ts --touches plugin/test/ac978-throughput-round-witness.test.mjs --json` ⇒ `peers: []`, `mentions: []`（本轮实跑）。

## AC

- [ ] AC1 判据取假夹具与两侧绑定：`node --test --test-reporter=tap plugin/test/ac978-throughput-round-witness.test.mjs > /tmp/ac978-witness.log 2>&1; node -e "const s=require('fs').readFileSync('/tmp/ac978-witness.log','utf8');const p=/^# pass (\d+)$/m.exec(s),f=/^# fail (\d+)$/m.exec(s);if(!p||+p[1]<9||!f||+f[1]!==0){console.error('expected >=9 passing and 0 failing; got pass='+(p&&p[1])+' fail='+(f&&f[1]));process.exit(1)}console.log('pass='+p[1]+' fail='+f[1])"` ⇒ exit 0（≥9 个用例 = 五个判据出口臂 + 两处负控制 + 两处字面量绑定 + 一处自证上限钉子），用例名逐字覆盖：recent→0、stale→1、无匹配 Fact→1、缺 intervalMinutes→3、disabled→3。
- [ ] AC2 连续性读数可证假（三个负向夹具）：AC3 的同一段程序对三份构造载体实跑 —— 两回合间隔 300min（>2×120）⇒ exit 1 且 stderr 含 `cadence broken`；单回合 ⇒ exit 3 且含 `fewer than 2 measurement rounds`；载体路径不存在 ⇒ exit 3 且含 `carrier unreadable`。三个 exit code 与各自首行 stderr 贴进任务正文。
- [ ] AC3 生产回合间隔连续性（读真载体）：`node -e "const fs=require('fs');const C=process.argv[1]||'/data/home/yale/work/quay/.quay/quality-round.jsonl';let lines;try{lines=fs.readFileSync(C,'utf8').split('\n')}catch(e){console.error('not-evaluated: carrier unreadable '+C+' — '+e.code);process.exit(3)}const rows=[];for(const l of lines){if(!l.includes('throughput-ab-refresh'))continue;let r;try{r=JSON.parse(l)}catch(e){continue}const f=(r.facts||[]).find(x=>x&&x.name==='throughput-ab-refresh');if(!f||!f.value||f.value.mode!=='throughput-ab-refresh-round')continue;if(!['current','refreshed','failed'].includes(f.value.action))continue;const ts=Date.parse(r.ts),iv=f.value.intervalMinutes;if(!Number.isFinite(ts)||!Number.isFinite(iv)||iv<=0)continue;rows.push({ts,iv})}if(rows.length<2){console.error('not-evaluated: fewer than 2 measurement rounds on the carrier ('+rows.length+')');process.exit(3)}rows.sort((a,b)=>a.ts-b.ts);const w=rows.slice(-12),g=[];for(let i=1;i<w.length;i++)g.push((w[i].ts-w[i-1].ts)/60000);const iv=w[w.length-1].iv,b=2*iv,mx=Math.max(...g);if(!(mx<=b)){console.error('cadence broken: max gap '+mx.toFixed(1)+'min over the last '+w.length+' rounds exceeds 2x the declared '+iv+'min interval ('+b+'min)');process.exit(1)}const s=g.slice().sort((a,b)=>a-b);console.log(JSON.stringify({rounds:w.length,maxGapMinutes:+mx.toFixed(1),medianGapMinutes:+s[Math.floor(s.length/2)].toFixed(1),intervalMinutes:iv,boundMinutes:b,lastTs:new Date(w[w.length-1].ts).toISOString()}))"` ⇒ exit 0 并打印 `rounds ≥ 12`、`maxGapMinutes ≤ boundMinutes`、`boundMinutes = 240`、`intervalMinutes = 120` 的整行 JSON；把该行与执行时刻贴进任务正文。
- [ ] AC4 本任务自己的 scoped 门：`bash scripts/test.sh --for-task gap-ac978-throughput-round-witness-falsifiability --allow-thin` ⇒ exit 0。

## DoD

- [ ] 判据本身被判定，两向读数都在正文：AC1 的臂表（5 个出口 + 2 处负控制 = 判据原文绿臂 vs 变异红臂）实跑打印；⛔「测试存在」不算落地。
- [ ] 生产面被读，夹具不冒称生产：AC3 的真载体读数（回合数 / max & median 间隔 / 判据自带的 2×interval 容差 / lastTs）与 AC2 三个负向夹具的 exit code 一并贴进正文。
- [ ] 被见证的机制未被改动：`git diff --name-only develop...HEAD` 只列 `plugin/test/ac978-throughput-round-witness.test.mjs` 与 `tasks/gap-ac978-throughput-round-witness-falsifiability.md`（⛔ 不含 `goals/`、`plugin/scripts/throughput-ab-refresh-routine.ts`、`plugin/scripts/throughput-ab.ts`）。
- [ ] 新测试文件带 `// @test-group engine`（suite glob `plugin/test/*.test.mjs` 已覆盖），scoped 门结果以 AC4 收尾。

## Touches

- `plugin/test/ac978-throughput-round-witness.test.mjs`
- `tasks/gap-ac978-throughput-round-witness-falsifiability.md`

## Dark Axis

该轴仍暗,理由:本任务只新增一个测试文件与一条只读读数命令，不新增模块、包或导入边 ⇒ L_D/L_G 无增量读数；本轮未运行 archguard，故不给出数值。

## Blocker

**2026-12-13T00:33:25.726Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: audit must be clean: [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/select-tests-for-touches.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：91ca2d0e-c9d2-470c-8f89-74bc2ce1028d
