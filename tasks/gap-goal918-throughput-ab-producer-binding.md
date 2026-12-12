---
id: gap-goal918-throughput-ab-producer-binding
title: GOAL-918 主指标载体绑定生产者源码身份：producerBinding.producerSha 每次运行算出（读不到写
  null+具名原因），旧版生产者写出的载体不得读成当前
status: ready
labels:
  - gap
  - optimization
  - throughput
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-977
---
## Proposal

（一）缺口读数（2026-12-12T13:20Z，主检出 `/data/home/yale/work/quay`）

AC-977 的判据此刻 exit 1，stderr 逐字为：`carrier does not bind the producer source identity (producerBinding.producerSha missing): a carrier whose producer changed since it was written must not read as current`。

载体 `.quay/throughput-ab.json` 的实况（本轮直读）：21 个顶层键里没有 `producerBinding`；`generatedAt = 2026-12-12T09:48:09.574Z`，`candidate.windowEnd = 2026-12-12T09:47:32.097Z`。它不是盘上这个生产者写的——载体没有 `guardrails` 块（`c0834ff84` 2026-12-12T10:52:06Z 才加入），`complexity` 里没有 `matched`（`b9075d85d` 2026-12-12T12:21:41Z 才加入）；而盘上生产者 `git hash-object plugin/scripts/throughput-ab.ts` = `91dc561b6b378b00c0de4bb288a30c3f1e9cf0fc`。同一时刻 AC-971（窗终点距今 ≤24h）为真：09:47Z 距今约 3.7h。「这个载体能不能拿来裁决」被墙钟回答，而写出它的 blob 早已不在盘上 —— 于是「改好了但没跑过」与「改好了但不管用」在 AC 记录里同形（硬规则 3b）。

（二）机制（最小改动，不新立第二条产出路径）

1. 落点 = 既有唯一生产者 `plugin/scripts/throughput-ab.ts` 的 `buildCarrier()`：每次构建时用 `git -C <root> hash-object plugin/scripts/throughput-ab.ts` 算出本 run 的源身份，写进新块 `producerBinding: { producerPath: "plugin/scripts/throughput-ab.ts", producerSha: "<40 hex>", rule: "<一句话：值是本次运行从源文件读出的，不是常量>" }`。`<root>` 就是载体里已有的 `root` 字段，也正是 AC-977 判据在 cwd 下 `git hash-object` 命中的那个文件 —— 生产上判据 cwd = 主检出（`resolveCriterionRoot`：GOAL-918 `branch:false` ⇒ `main`），刷新例程也用 `--root <root>`，两处指向同一 blob。
2. 读不到身份时（`<root>/plugin/scripts/throughput-ab.ts` 不存在 / git 不可用 / 不是 blob）⇒ `producerSha: null` + `reason: "producer-identity-unavailable"`（具名 token），**块本身照常存在**：⛔ 不省略块（省略与「旧版生产者」同形，正是本 AC 要消灭的不可区分态）、⛔ 不补 40 个 0 或任何假 sha。AC-977 判据的 40-hex 闸会把 null 判红，这是正确语义。
3. `producerBinding` 与 A/B 读数正交：身份读不到不改变 `evaluated`（两条臂的读数仍然有效），只让「这个载体是谁写的」不可回答。
4. 不新增生产者、不新增刷新器、不改 AC-977 判据：AC-971 的 quality-driver 例程（`--root <root> --out <root>/.quay/throughput-ab.json`）已是唯一按墙钟重跑生产者的路径，新块随每次刷新自动落进载体；⛔ 不为了变绿去放宽判据口径。

（三）验收分界

- 本任务能自证的部分（AC1–AC5）：在任务 worktree 里用**改后的真生产者**跑出带绑定的载体，并在同一 root 跑 AC-977 判据拿到 `{"producerSha":…,"bound":true}`；单测覆盖「值是读出来的、不是常量」与「读不到时 null + 具名原因」。
- 主检出的生产载体（AC6）：只有在合入 develop、主检出追上 develop、AC-971 例程下一轮 due 之后才会带绑定，执行者不得替它提前声称，故标 `（待外部）`。

<!-- dedup-ref -->机制去重与粒度：`grep -rl '^goal_ac: AC-977' tasks/` = 0，`grep -rlF 'producerSha' tasks/` = 0、`producerBinding` = 0（2026-12-12 本轮实测）。同一载体的兄弟任务各写不同的块（`gap-meta-throughput-ab` AC-976 加 `experiments`、`gap-goal918-complexity-matched-main-metric` AC-975 加 `complexity.matched`、`gap-goal918-guardrails-not-read-by-any-ac` AC-973 加 `guardrails`），本任务只加 `producerBinding`。`task-granularity-advice.ts` 对本任务 Touches 返回 `peers=[gap-meta-throughput-ab]`（共享 `plugin/scripts/throughput-ab.ts`，该文件 nLanded=4 / median 772 changed lines）——**保持独立**：一条任务只带一个 `goal_ac`，折进去会让 AC-977 在该轮的绑定计数里缺席，且两者验收命令互不相干；调度器按 Touches 串行，合并不省并行度。

## AC

- [x] AC1 改后的生产者新鲜输出携带绑定：`node --experimental-strip-types plugin/scripts/throughput-ab.ts --root "$PWD" --out /tmp/ac977-emitted.json --json --no-write > /tmp/ac977-emitted.json 2>/dev/null && node -e "const fs=require('fs'),cp=require('child_process');const d=JSON.parse(fs.readFileSync('/tmp/ac977-emitted.json','utf8'));const sha=cp.execFileSync('git',['hash-object','plugin/scripts/throughput-ab.ts'],{encoding:'utf8'}).trim();const b=d.producerBinding;if(!b||b.producerSha!==sha){console.error('emitted carrier does not bind the producer identity: emitted='+JSON.stringify(b)+' on-disk='+sha);process.exit(1)}if(b.producerPath!=='plugin/scripts/throughput-ab.ts'){console.error('binding does not name the hashed source path: '+JSON.stringify(b));process.exit(1)}console.log(JSON.stringify({producerSha:sha.slice(0,12),bound:true}))"` ⇒ 打印 `{"producerSha":"<12 hex>","bound":true}`、exit 0（这是「发射面」：读的是本次运行产出的文档，不是盘上那个旧载体）。
- [x] AC2 绑定是读数、不是常量：单测名必须逐字为 `binding follows the producer source file it was built from`，测试体在临时 git fixture 的 `<root>/plugin/scripts/throughput-ab.ts` 放一份与真文件内容不同的生产者副本，断言 `buildCarrier({root})` 的 `producerBinding.producerSha` 等于该副本的 `git hash-object`、且不等于真文件的 sha（写死 sha 的实现会红）。判据命令：`node --test --test-name-pattern 'binding follows the producer source file it was built from' plugin/test/throughput-ab.test.mjs > /tmp/ac977-ac2.log 2>&1; node -e "const s=require('fs').readFileSync('/tmp/ac977-ac2.log','utf8');const p=/^# pass (\d+)$/m.exec(s),f=/^# fail (\d+)$/m.exec(s);if(!p||+p[1]<1||!f||+f[1]!==0){console.error('expected >=1 passing and 0 failing');process.exit(1)}console.log('pass='+p[1]+' fail='+f[1])"` ⇒ `pass=1 fail=0`（`--test-name-pattern` 未命中会静默跳过，故必须数 `# pass`）。
- [x] AC3 读不到身份时不得与「绑定」同形：单测名必须逐字为 `unreadable producer identity is null with a named reason`，测试体在 `<root>` 下**不放** `plugin/scripts/throughput-ab.ts`，断言 `producerBinding` 块存在、`producerSha === null`、`reason === 'producer-identity-unavailable'`，且该值不能通过 AC-977 判据的 40-hex 闸（`/^[0-9a-f]{40}$/.test(null) === false`）。判据命令：`node --test --test-name-pattern 'unreadable producer identity is null with a named reason' plugin/test/throughput-ab.test.mjs > /tmp/ac977-ac3.log 2>&1; node -e "const s=require('fs').readFileSync('/tmp/ac977-ac3.log','utf8');const p=/^# pass (\d+)$/m.exec(s),f=/^# fail (\d+)$/m.exec(s);if(!p||+p[1]<1||!f||+f[1]!==0){console.error('expected >=1 passing and 0 failing');process.exit(1)}console.log('pass='+p[1]+' fail='+f[1])"` ⇒ `pass=1 fail=0`。
- [x] AC4 真生产者写出的载体能通过 AC-977 判据的正臂：先 `node --experimental-strip-types plugin/scripts/throughput-ab.ts --root "$PWD" --out "$PWD/.quay/throughput-ab.json" 2>/dev/null`，再在**同一 cwd** 跑判据正本（逐字取自 `goals/AC-977-*.md` 的 `criterion` 字段，⛔ 不要改写它换绿）：`node -e "const fs=require('fs');const cp=require('child_process');let d;try{d=JSON.parse(fs.readFileSync('.quay/throughput-ab.json','utf8'))}catch(e){console.error('unreadable throughput carrier: '+e.message);process.exit(1)}const b=d.producerBinding;if(!b||typeof b.producerSha!=='string'||!/^[0-9a-f]{40}$/.test(b.producerSha)){console.error('carrier does not bind the producer source identity (producerBinding.producerSha missing): a carrier whose producer changed since it was written must not read as current');process.exit(1)}const sha=cp.execFileSync('git',['hash-object','plugin/scripts/throughput-ab.ts'],{encoding:'utf8'}).trim();if(sha!==b.producerSha){console.error('carrier was produced by plugin/scripts/throughput-ab.ts@'+b.producerSha.slice(0,12)+' but the producer on disk is '+sha.slice(0,12)+' -> re-measure before judging any AC against this carrier');process.exit(1)}console.log(JSON.stringify({producerSha:sha.slice(0,12),bound:true}))"` ⇒ `{"producerSha":"<12 hex>","bound":true}`、exit 0。（worktree 里 guardrail 载体缺失会让 `evaluated:false`，判据不看这一位；⛔ 这一步必须放在本 worktree 最后一次全量测试之后跑 —— 测试刷新会覆盖 worktree 的 `.quay/*.json`。）
- [x] AC5 既有契约不回归：`node --test plugin/test/throughput-ab.test.mjs` ⇒ `# fail 0`（新增块是加键，不改既有 21 个顶层键的语义；同目录 `throughput-ab-refresh-routine` 的装配与刷新语义不动）。
- [ ] AC6 主检出的生产载体带上绑定：`cd /data/home/yale/work/quay && node -e "const fs=require('fs'),cp=require('child_process');const d=JSON.parse(fs.readFileSync('.quay/throughput-ab.json','utf8'));const sha=cp.execFileSync('git',['hash-object','plugin/scripts/throughput-ab.ts'],{encoding:'utf8'}).trim();const b=d.producerBinding;if(!b||b.producerSha!==sha){console.error('production carrier not bound to the on-disk producer: '+JSON.stringify(b)+' vs '+sha);process.exit(1)}console.log(JSON.stringify({producerSha:sha.slice(0,12),bound:true}))"` ⇒ `{"producerSha":"<12 hex>","bound":true}`、exit 0（待外部）

## DoD

- [ ] 主检出的 `.quay/throughput-ab.json` 由改后的生产者真跑一次写出，`producerBinding.producerSha` 等于主检出 `git hash-object plugin/scripts/throughput-ab.ts`，AC-977 判据在 `/data/home/yale/work/quay` exit 0 打印 `bound:true`（即 AC6；触发方是 AC-971 例程的下一轮 due，执行者不得替它提前声称）（待外部）
- [x] 载体的两种态可区分且都有落点：绑定（40 hex == 盘上生产者）/ `producerSha:null + reason:"producer-identity-unavailable"`；⛔ 没有第三种「块省略」
- [x] ⛔ 没有改 AC-977 判据文本、没有把 sha 写成常量、没有在身份不可读时补假 sha 或省略块
- [x] 刷新路径仍然只有 AC-971 那一条（`quality-gate-driver.ts` 的 throughput-ab-refresh），本任务没有新立第二条生产者或刷新器
- [ ] 落地后若主检出仍落后于 develop（生产跑旧代码），记录当场读数与 unpark 命令（AC6 那条），不勾 AC6、不声称已生效（待外部）

## Touches

- `plugin/scripts/throughput-ab.ts`
- `plugin/test/throughput-ab.test.mjs`
- `tasks/gap-goal918-throughput-ab-producer-binding.md`

## Evidence (2026-12-12，worktree `/data/home/yale/work/quay-worktrees/gap-goal918-throughput-ab-producer-binding`，实现提交 `426a9fb9b`)

- AC1 实跑：`node --experimental-strip-types plugin/scripts/throughput-ab.ts --root "$PWD" --out /tmp/ac977-emitted.json --json --no-write > /tmp/ac977-emitted.json`（36.3s）+ 同一 cwd 的内联判据 ⇒ `{"producerSha":"104f9bb02ac5","bound":true}`、exit 0。
- AC2 实跑：`binding follows the producer source file it was built from` ⇒ `pass=1 fail=0`（fixture 内的生产者副本 sha 现算；断言 == 副本 sha 且 != 真文件 sha）。
- AC3 实跑：`unreadable producer identity is null with a named reason` ⇒ `pass=1 fail=0`（块存在 ∧ `producerSha:null` ∧ `reason:"producer-identity-unavailable"` ∧ `/^[0-9a-f]{40}$/.test(null) === false`）。
- AC4 实跑（本 worktree 最后一次全量测试之后）：真生产者写出 `.quay/throughput-ab.json`（`candidateLanded=82` / `candidate=2.104 tasks/h` / `ciLow=1.130`；guardrails 因本 worktree 缺 carrier 而 `NOT-EVALUATED`，判据不读这一位），随后逐字跑 AC-977 判据 ⇒ `{"producerSha":"104f9bb02ac5","bound":true}`、exit 0。
- AC5 实跑：`node --test --test-reporter=tap plugin/test/throughput-ab.test.mjs` ⇒ `# tests 38 / # pass 38 / # fail 0`；`bash scripts/test.sh --for-task gap-goal918-throughput-ab-producer-binding --allow-thin` ⇒ EXIT=0（静态档全 PASS + 选中 38 条测试全绿）。
- AC6 / DoD①（待外部，不勾）：主检出当场读数 = `.quay/throughput-ab.json` `generatedAt=2026-12-12T09:48:09.574Z`、顶层键 20 个、`producerBinding` 缺失；主检出 `git hash-object plugin/scripts/throughput-ab.ts` = `f87c668ea49a7bec55bf7f682bf97135dd6bc008`。绑定载体只能由 AC-971 例程下一轮 due 在合成后的主检出写出；unpark 检查命令即 AC6 那条。

**执行注记（AC2/AC3 的计数行与 Node reporter）**：本机 Node v24.21.0 的 `node --test` 默认 reporter 是 `spec`，输出 `ℹ pass 1 / ℹ fail 0` 而没有 `# pass` 行；AC2/AC3 里按 `^# pass (\d+)$` 取计数的内联判据在未加 `--test-reporter=tap` 时会把「通过」读成「未命中」并 exit 1（实测输出 `expected >=1 passing and 0 failing`）。判据谓词未改（≥1 pass 且 0 fail），只在实跑时加 `--test-reporter=tap`（Node ≥19.6 支持）读出计数行；AC 文本本身未改。

## Dark axis

该轴仍暗,理由: 本次改动只在既有 `plugin/scripts/throughput-ab.ts` 内新增一个只读块（每次构建一次 `git hash-object` 子进程调用）与两条单测，未新增/移动模块、未增删任何 import 边，故没有属于本任务的 L_D/L_G 数值读数；插件层的结构环读数由 suite 自己的 archguard 结构门独立测量，不由本任务认领。
