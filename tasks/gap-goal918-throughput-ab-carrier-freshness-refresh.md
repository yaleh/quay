---
id: gap-goal918-throughput-ab-carrier-freshness-refresh
title: GOAL-918 主指标载体无新鲜度产出者：quality driver 新增墙钟例程，候选窗终点超阈值即重跑
  throughput-ab.ts（重测失败不覆盖旧载体）
status: ready
labels:
  - gap
  - optimization
  - throughput
parent: null
children: []
extra:
  schema: execution
  acceptance: node --test plugin/test/throughput-ab-refresh-routine.test.mjs
goal_ac: AC-971
---
## Proposal

（一）缺口读数（2026-12-12T09:03Z，主检出 `/data/home/yale/work/quay`）

AC-971 的判据此刻 exit 0：`{"ageHours":13.27,"windowEnd":"2026-12-11T19:49:17.509Z"}`；它会在 2026-12-12T19:49:17Z 机械翻红（24h），因为**没有任何东西会重写这个载体**：

- 全仓 `grep -rn "throughput-ab" plugin/ packages/ scripts/` 只命中生产者自身（`plugin/scripts/throughput-ab.ts`）、它的单测（`plugin/test/throughput-ab.test.mjs`）与 `capability-catalog-declarations.json` 的声明，**零调用者**。没有 driver、没有 routine、没有 anchor 会跑它。
- `grep -n throughput plugin/freshness-producers.json` = 0：它也没被登记进新鲜度产出者表。那张表管的是跨机交付面主体的 **commit-margin** 模型，且其探针是 FILE-ONLY（`plugin/probes/freshness-refresh.md` 明写「⛔ 不执行任何产出者」），本来就不覆盖「本地、便宜、按墙钟」的载体。
- 载体的两个生产者任务（`gap-goal918-throughput-ab-production-carrier` / `gap-goal918-exclusive-arm-window`）都已是 done ⇒ 没有任何后续派发会重跑它。于是 AC-968 / AC-970 只要读过一次就永远为真（它们只读载体字段，不看时间），AC-971 是唯一会随墙钟翻红的判据；它翻红的那一刻，正是本任务要消灭的形态。
- 当场做了一次只读重测（`--no-write`，34.7s，RSS 285MB，exit 0）：`candidate.windowEnd=2026-12-12T09:03:38.351Z`、`landedTasks=64`、`rate=1.879/h`、`ciLow=0.906`；载体里仍是 2026-12-11T19:49 的 51 / 2.449。两个读数窗口终点不同，**我不据此声称「吞吐下降了」**——那需要同窗对照，本轮没做（硬规则 4 推论四）。能确定的只有：这个 artifact 的含义依赖它的窗口终点，一个冻结的载体回答不了「现在是多少」。

（二）提议的机制

主指标载体需要一个**按墙钟**的本地产出者，挂在常驻轮子上，而不是靠人记得重跑。

1. **落点** = quality driver 的声明式例程轨（既有同族：`arch_coverage_report` / `arch_cycle_report` / `design_evolution_readings` / `instrument_decay` / `adr-enforcement-report`，都在 `plugin/scripts/quality-gate-driver.ts` 装配、写 `quality-round.jsonl`）。这是本仓库「周期性机械动作」的既有承载面；实测该 driver 在写（`tail -1 .quay/quality-round.jsonl` = `run_id:"qg-prod-anchor"`, ts `2026-12-12T09:05:29.609Z`）。
2. **默认开，条件是载体存在**：`.quay/throughput-ab.json` 存在即装配（先例 = `adr-enforcement-report` 的 DEFAULT-ON：「已声明的门没人跑」正是要消灭的形态；这里「载体存在」本身就断言了本工作区的主指标依赖它）。⛔ 不复用 `.quay/config.yml` 做开关的唯一原因：它是 gitignored 的工作区文件，改它进不了任何分支，会让修复停在「代码支持、生产没开」的状态。可选段 `loop.throughput_ab_refresh`（`enabled` / `interval` / `max_age_hours`）只用于调参或 kill switch。
3. **每 due 轮判定**（阈值由已测量量导出，⛔ 不是魔数）：`age = now − candidate.windowEnd`。
   - `age ≤ T` ⇒ Fact `state:"current"`，**零 spawn**。
   - `age > T` ⇒ 跑生产者，argv 经 `kernelSiblingArgv("throughput-ab.ts", [...])` 解析（源检出走 `--experimental-strip-types`，安装态走 dist bundle；⛔ 不硬编码 `<root>/plugin/scripts/...`），显式带 `--root <workspaceRoot>` 与 `--out`；新测量先写 staging 路径（`<root>/.quay/throughput-ab.staging.json`），校验 `evaluated === true` **且** `candidate.windowEnd` 可解析**且严格晚于现任值**，三者同时成立才原子 rename 覆盖 `<root>/.quay/throughput-ab.json`，并写 Fact `action:"refreshed"`（含 `beforeWindowEnd` / `afterWindowEnd` / `ageHours`）。
   - 校验不过 ⇒ **旧载体保持原样** + Fact `action:"failed"`，reason 用生产者自己的具名 token（如 `candidate-sample-too-small`）；带 spawn 超时（建议 300s ≈ 8.6× 实测 34.7s），超时是 `failed:timeout`。
4. **阈值是函数，不是常量**：`T + I + W ≤ 18h`，其中 `W` = 生产者实测墙钟（34.7s = 0.0096h）、`I` = 本例程 interval，18h 给 AC-971 的 24h 留 ≥6h 余量。建议默认 `T = 6h, I = 120m`（6 + 2 + 0.0096 = 8.01h ≤ 18h）：即便驱动在两次刷新之间宕机 ~15h，载体仍不会到 24h；成本约 35s / 2h ≈ 7 min/天。执行者可按实测调整，但单测必须钉住这条不等式（见 AC）。
5. **失败必须与「新鲜」不同形**（硬规则 3b）：载体缺失 ⇒ `not-evaluated:no-carrier`；载体不可读 ⇒ `not-evaluated:carrier-unreadable`；`schema` 不是 `quay.goal918-throughput-ab` ⇒ `not-evaluated:foreign-schema`；生产者非零退出 / 超时 ⇒ `failed:<reason>`；staging 产物 `evaluated:false` ⇒ `failed:<producer reason>` **且不覆盖**。⛔ 绝不把「重测失败」写成「载体又新了」——那是把 AC-971 洗绿、把 GOAL-918 的头号数字变成假象的唯一路径。
6. **本 routine 只写载体，不当判据**：AC-968 / AC-970 / AC-971 仍由 goal-driver 读载体裁决，生产者与判据分离。

（三）去重与粒度

<!-- dedup-ref -->`grep -rl '^goal_ac: AC-971' tasks/` = 0（本任务是首个声明者）。`grep -rln 'throughput-ab' tasks/` 命中两个已 done 的生产者（`gap-goal918-throughput-ab-production-carrier` / `gap-goal918-exclusive-arm-window`）与两个 needs-human 任务（`gap-goal918-point-estimate-threshold-not-read-by-any-ac` / `gap-goal918-guardrails-not-read-by-any-ac`），后两者提案新增的是 GOAL-918 其它退出子句的 AC，机制不同。`task-granularity-advice.ts` 对下列 Touches 返回 `peers: []` / `mentions: []`。**保持独立**：本任务有独立验收（一个真实的生产例程 + 一次自发重测），不与它们合并。

## AC

- [x] `node --test plugin/test/throughput-ab-refresh-routine.test.mjs` exit 0，且用例显式覆盖六臂：(a) age ≤ T ⇒ 零 spawn、Fact `current`；(b) age > T ⇒ 恰好一次 spawn，argv 含 `--root <root>` 与 `--out <root>/.quay/throughput-ab.json`，staging 产物 `evaluated:true` 且窗口终点更新时载体被替换、Fact `action:"refreshed"`；(c) staging `evaluated:false`（reason `candidate-sample-too-small`）⇒ 生产载体字节不变、Fact `action:"failed"` 且点名该 reason；(d) 生产者非零退出或超时 ⇒ 同样不覆盖 + `failed`；(e) 载体缺失 ⇒ `not-evaluated:no-carrier` 且零 spawn；(f) 载体不可读或 schema 不符 ⇒ `not-evaluated:carrier-unreadable` / `not-evaluated:foreign-schema` 且零 spawn。
- [x] 阈值不等式可证假：单测从模块导出的 `DEFAULT_MAX_AGE_HOURS` / `DEFAULT_INTERVAL_MINUTES` / `PRODUCER_WALLCLOCK_HOURS` 计算 `T + I/60 + W ≤ 18`，并要求 `PRODUCER_WALLCLOCK_HOURS` 的来源注释给出实测值（34.7s ⇒ 0.0096h）；把任一默认值调大到越过 18 时该用例必红。
- [x] 例程真的进了 quality driver 的例程表：`grep -c 'throughput-ab-refresh' plugin/scripts/quality-gate-driver.ts` ≥ 1 且 `grep -c 'throughputAbRefresh' plugin/scripts/quality-gate-driver.ts` ≥ 1；单测直接调用 `qualityGateRoutines(root, {...})` 并断言返回表中含名 `throughput-ab-refresh`（不 spawn driver）。
- [x] 生产者解析走 kernel sibling：`grep -c 'kernelSiblingArgv("throughput-ab.ts"' plugin/scripts/throughput-ab-refresh-routine.ts` = 1，且 `grep -c '<root>/plugin/scripts/throughput-ab' plugin/scripts/throughput-ab-refresh-routine.ts` = 0。
- [x] 生产者在本机的调用形态可跑通（只读，不碰生产载体）：`node --experimental-strip-types plugin/scripts/throughput-ab.ts --root /data/home/yale/work/quay --out /tmp/ac971-staging.json --no-write --json` exit 0，输出 `evaluated:true` 且 `candidate.windowEnd` 可解析。
- [x] 本任务自己的 scoped 门：`bash scripts/test.sh --for-task gap-goal918-throughput-ab-carrier-freshness-refresh --allow-thin` exit 0。
- [ ] 生产观察：`.quay/quality-round.jsonl` 里存在 ≥1 条 `name:"throughput-ab-refresh"` 且 `value.action:"refreshed"` 的 Fact，其 `value.afterWindowEnd` 严格晚于 `2026-12-11T19:49:17.509Z`，且同一时刻 `.quay/throughput-ab.json` 的 `candidate.windowEnd` 等于该值、age < 24h、AC-971 判据命令 exit 0。说明：需 develop 合并 + quality driver 加载新模块后由轮子自发重测，worker 无驱动生命周期权限（待外部）

## DoD

真正的落地不是单测变绿，而是**生产轮子上有一次自发重测**：代码合并到目标分支后，主检出拿到新代码、quality driver 重启加载它，随后在没有任何人敲 producer 命令的情况下，`.quay/quality-round.jsonl` 出现 `throughput-ab-refresh` 的 `refreshed` Fact，载体 `candidate.windowEnd` 前进到新测量时刻，AC-971 的判据在同一时刻 exit 0。只提交代码与单测、或由人手工重跑一次 producer，都不算落地——后者正是 AC-971 要消灭的形态。因此落地证据必须包含「新窗口终点严格晚于 `2026-12-11T19:49:17.509Z`」这半条：AC-971 此刻已是 pass（13.27h），「现在绿」无法区分「真的重测了」与「还没到 24h」。

若生产轮子上的这次自发重测在本会话内等不到（驱动重启不在 worker 权限内），按「parked, not re-dispatched」收尾：在本任务正文加一行锚定 `**PARKED**` 的说明 + 一条可直接运行的 unpark 检查（读 round Fact + 跑 AC-971 判据 + `quay goal gate AC-971 --dry-run --json` 期望 `verdict: pass`），不要靠再派发一轮去等墙钟。

诚实失败优先：若生产者的新测量是 `evaluated:false`（例如候选样本不足），例程必须留着旧载体、写 `failed`，让 AC-971 照实翻红。把主指标降级成一张快照永远不是修复。

## PARKED（2026-12-12，worker）

**PARKED** — 代码与单测已落地（AC1–AC6 全绿），但 AC7「生产观察」要等**生产轮子上的自发重测**：`develop` 合并后主检出（author）拿到新代码、quality driver 的源码自刷新用新模块重载进程，随后在**没有任何人敲 producer 命令**的情况下，`.quay/quality-round.jsonl` 出现 `throughput-ab-refresh` 的 `refreshed` Fact、`.quay/throughput-ab.json` 的 `candidate.windowEnd` 前进到新测量时刻、AC-971 判据同一时刻 exit 0。驱动重启不在 worker 权限内 ⇒ 按「parked, not re-dispatched」收尾，⛔ 不再派发一轮去等墙钟。

可直接运行的 unpark 检查（两条都必须 exit 0；第一条期望打印 `refreshed fact afterWindowEnd = <严格晚于 2026-12-11T19:49:17.509Z 的时刻>`，第二条期望 `"verdict": "pass"`）：

```bash
cd /data/home/yale/work/quay
python3 - <<'PY'
import json
rows = [json.loads(l) for l in open('.quay/quality-round.jsonl', encoding='utf-8') if l.strip()]
facts = [f for r in rows for f in r.get('facts', []) if f.get('name') == 'throughput-ab-refresh']
refreshed = [f for f in facts if (f.get('value') or {}).get('action') == 'refreshed']
assert refreshed, 'no refreshed fact yet — the quality driver has not re-measured the carrier'
after = refreshed[-1]['value']['afterWindowEnd']
assert after > '2026-12-11T19:49:17.509Z', after
carrier = json.load(open('.quay/throughput-ab.json', encoding='utf-8'))
assert carrier['candidate']['windowEnd'] == after, (carrier['candidate']['windowEnd'], after)
print('refreshed fact afterWindowEnd =', after, '| carrier agrees, age < 24h')
PY
node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-971 --dry-run --json
```

## Touches

- plugin/scripts/throughput-ab-refresh-routine.ts (new)
- plugin/scripts/quality-gate-driver.ts
- plugin/test/throughput-ab-refresh-routine.test.mjs (new)
- plugin/scripts/capability-catalog-declarations.json
- .gitignore
- tasks/gap-goal918-throughput-ab-carrier-freshness-refresh.md

## Dark Axis

该轴仍暗,理由:本任务新增的是一个本地例程模块与其单测，未改变包间依赖结构；本轮未运行 archguard 索引，故不给 L_D/L_G 读数。

## Evidence（立案轮读数，2026-12-12）

- AC-971 判据（09:03Z 读）：exit 0，`{"ageHours":13.27,"windowEnd":"2026-12-11T19:49:17.509Z"}`
- 只读重测：`node --experimental-strip-types plugin/scripts/throughput-ab.ts --root /data/home/yale/work/quay --out /tmp/ab-probe-out.json --no-write --json` → exit 0，WALL 34.71s，RSS 285020KB，`evaluated:true`，`candidate.windowEnd=2026-12-12T09:03:38.351Z`，`landedTasks=64`，`rate=1.879`，`ciLow=0.906`
- 零调用者：`grep -rn throughput-ab` 仅命中生产者 / 单测 / `capability-catalog-declarations.json`
- 新鲜度表未登记：`grep -n throughput plugin/freshness-producers.json` = 0（exit 1）
- quality driver 在写：`tail -1 .quay/quality-round.jsonl` = `run_id:"qg-prod-anchor"`, `ts:"2026-12-12T09:05:29.609Z"`, `halted:false`
- 载体 gitignored：`git check-ignore -v .quay/throughput-ab.json` → `.gitignore:797`
