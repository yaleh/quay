---
id: gap-ac350-criterion-stale-serve-split-paths
title: AC-350 判据 stale：serve/ 拆分迁走 serve-sessions.ts/serve.ts，判据仍点名旧路径 ⇒ ENOENT
  恒红；判据移到真承载者 + 缺失带 CAUSE + 负控制
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-350
depends_on:
  - gap-worktree-prebuild-dist-contract
---
## Proposal

**本轮逐字实测（2026-12-05）**：AC-350 现为 `achieved`，但 goal-driver 2026-12-04T17:10:42Z 的复核为 **fail**——判据 exit 1，stderr 是 `ENOENT: no such file or directory, open 'packages/quay/src/serve-sessions.ts'`（一段 Node 堆栈，不是 `CAUSE=`）。把判据从 `goals/AC-350-*.md` 的 `criterion: |-` 块逐字取出、以 cwd=仓库根重跑 ⇒ 复现同一 ENOENT，exit 1。

**成因：合法重构迁走了承载者，不是保证回退。** 2026-10-09 立 AC-350 时两个消费者在扁平 `src/` 下：`src/serve-sessions.ts`（web 控制面）与 `src/serve.ts`（宿主，`ALL_SERVICE_NAMES` 的消费者）。其后两次 serve/ 拆分把它们迁走：`e7e84366a`（move the serve* surface into src/serve/）与 `199063c46`（split src/serve/ into cohesive subpackages）。现在它们在 `packages/quay/src/serve/io/serve-sessions.ts:20`（`from "../../driver-control.ts"`）与 `packages/quay/src/serve/serve.ts:51`（`from "../driver-vocab.ts"`）。判据的 `need` 表仍钉着 `["serve-sessions.ts", … ./driver-control.ts]` / `["serve.ts", … ./driver-vocab.ts]` ⇒ `fs.readFileSync` 直接 ENOENT。

**保证本身仍然成立（本轮逐面实测，不是推断）**：

| 面 | 读数 |
|---|---|
| core-root（顶层 `src/*.ts`）→ `./cli/` | 0 条 |
| core-root → `./fan-in/` | 0 条 |
| `runDriver` / `runDriverAsync` / `resolveDriverInvocation` | 唯一在 `src/driver-control.ts`（:180 / :211 / :126） |
| `KINDS` / `ALL_SERVICE_NAMES` | 唯一在 `src/driver-vocab.ts`（:35 / :79） |
| `driver-vocab.ts` 的 import | 0（零依赖叶模块保持） |
| 五个消费者改口 | `serve/io/serve-sessions.ts:20`、`cli/server.ts:55`、`cli/driver.ts:54`、`cli/help.ts:19`、`serve/serve.ts:51` 全部 import core 模块 |
| `cli/driver.ts` 的 `probeInstruments` | 仍在（:329 调用） |
| `enum-surface-parity-check` | `ok:true status:"pass"`、`notEvaluated:[]`、`violations:[]` |
| `import-graph-check` | `verdict.ok:true`、`valueSccs:[]`、baseline 未抬升 |

**修法已在本轮预验证**：把 `need` 表的两条路径与相对 import 改成当前形态、并在读取前加 `fs.existsSync` 守卫后，判据在 `bash` 与 `/bin/sh`（dash，真实接受侧）下均 **exit 0**。三条负控制在 `src` 的临时副本上实测均取假且带成因：注入 `./cli/` 边 ⇒ `CAUSE=core-root-still-imports-cli`；删掉消费者文件 ⇒ 新 `CAUSE=consumer-file-missing`；把消费者 import 改指向 ⇒ `CAUSE=consumer-not-converged`。

**为什么上一轮的修复没顶住**：`gap-goal033-driver-control-and-vocab-to-core`（done）把实现做对了——保证从 2026-10-09 起一直成立到今天。它顶不住的是**判据把五个消费者的文件路径钉成字符串**：任何合法搬动（这里是 serve/ 拆分）都会在不动保证的前提下把判据变假。这与 `gap-ac157-catalog-carrier-moved-criterion-stale`（承载者搬迁）、`gap-ac152-filter-carrier-renamed-criterion-stale`（符号改名）是同一类，不是本轮实现的问题。

<!-- dedup-ref -->
同类先例：`gap-ac157-catalog-carrier-moved-criterion-stale` / `gap-ac152-filter-carrier-renamed-criterion-stale` / `gap-ac208-criterion-address-retired-goal-store-shim`。本任务只修 AC-350 这一条判据与其 pin，不重做它们的通用机制；本条无前置阻塞。

**两个修法的取舍**：

- ✗ 在旧路径重建 `src/serve-sessions.ts` / `src/serve.ts` 作为 shim：拒绝。那会逆转两次 serve/ 拆分的成果（正是它们消掉了 god-package），且判据只是在测量一个为喂判据而存在的文件（硬规则 4）。
- ✗ 把判据改成恒真 / 删掉消费者面：拒绝。那会把「保证还成立」变成不可测量。
- ✓ **判据移到真承载者**（当前路径 + 当前相对 import 深度），并补上今天缺的两件事：消费者文件缺失时给 `CAUSE=consumer-file-missing`（硬规则 3b：可区分「文件搬走了」与「读懂了但没改口」），以及一个 suite 侧 pin——从判据自身抽出 `need` 路径并断言它们存在（下一次搬动时测试先红）。

**范围**：只改 AC-350 的 criterion（经 Provider ABI 写 `goals/AC-350-*.md`）+ 新增一个 pin 测试 + 本任务文件。⛔ 不改任何产品代码（保证已成立）；⛔ 不改 GOAL-033 body 里 2026-10-09 的实测快照（改写即篡改当时的测量）；⛔ 不碰 gate/ fan-in/ kernel/。

## Plan

1. **改判据（走 Provider ABI，⛔ 不手搓 `goals/*.md`）**：`quay goal write AC-350 --criterion "<下面的全文>"`；⛔ 不传 `--origin`（保留 provenance；`goal.ts:850` 只在显式传入时 patch origin）。**两个 root 都写、文本逐字相同**：主检出（`--root /data/home/yale/work/quay`，goal-driver 实际读的那棵树）与任务 worktree（分支 delta 的承载者，pin 测试在自己的树里读它）。新判据全文：

```sh
set -u
root=$(git rev-parse --show-toplevel 2>/dev/null) || { echo "NOT-EVALUATED: not inside a git repository" >&2; exit 3; }
cd "$root"
src=packages/quay/src
[ -f "$src/driver-control.ts" ] || { echo "NOT-EVALUATED: $src/driver-control.ts not landed on this tree yet" >&2; exit 3; }
[ -f "$src/driver-vocab.ts" ] || { echo "CAUSE=driver-vocab-not-in-core — $src/driver-vocab.ts not found while driver-control.ts exists" >&2; exit 1; }
[ ! -e "$src/cli/driver-vocab.ts" ] || { echo "CAUSE=old-vocab-still-present — $src/cli/driver-vocab.ts must be gone, not kept as a second copy or shim" >&2; exit 1; }
node -e '(()=>{const fs=require("fs"),path=require("path");const src=process.argv[1];
const live=(t)=>t.split("\n").filter(l=>{const s=l.trim();return !(s.startsWith("//")||s.startsWith("*")||s.startsWith("/*"))}).join("\n");
const hits=(t,re)=>{const m=live(t).match(re);return m?m.length:0};
const reCli=/(?:\bfrom|\bimport\s*\()\s*[\x22\x27]\.\/cli\//g;
const reFan=/(?:\bfrom|\bimport\s*\()\s*[\x22\x27]\.\/fan-in\//g;
const reCtl=/(?:\bfrom|\bimport\s*\()\s*[\x22\x27]\.\.\/config\.ts[\x22\x27]/g;
const ts=(d)=>fs.readdirSync(d).filter(f=>f.endsWith(".ts")).map(f=>path.join(d,f));
const walk=(d)=>fs.readdirSync(d,{withFileTypes:true}).flatMap(e=>e.isDirectory()?walk(path.join(d,e.name)):e.name.endsWith(".ts")?[path.join(d,e.name)]:[]);
const rd=(f)=>fs.readFileSync(f,"utf8");
let cli=0,fan=0,ctl=0;const cliList=[];
for(const f of ts(src)){const t=rd(f);const c=hits(t,reCli);if(c){cli+=c;cliList.push(f)}fan+=hits(t,reFan)}
for(const f of ts(path.join(src,"cli")))ctl+=hits(rd(f),reCtl);
const neg=hits("import { runDriver } from \x22./cli/driver.ts\x22;\n",reCli);
if(ctl<1){console.error("CAUSE=predicate-blind — control import ../config.ts matched 0 times in cli/*.ts, the scanner cannot be trusted");process.exit(1)}
if(neg!==1){console.error("CAUSE=predicate-blind — an injected ./cli/ import line was not detected");process.exit(1)}
if(cli!==0){console.error("CAUSE=core-root-still-imports-cli — "+cli+" edge(s) in "+cliList.join(","));process.exit(1)}
if(fan!==0){console.error("CAUSE=new-root-to-fan-in-edge — "+fan+" core-root import(s) of ./fan-in/ (the instrument decoration must stay in cli)");process.exit(1)}
const all=walk(src);const def=(re)=>all.filter(f=>re.test(rd(f)));
const one=(re,want,label)=>{const d=def(re);if(d.length!==1||d[0]!==path.join(src,want)){console.error("CAUSE=not-single-definition — "+label+" defined in ["+d.join(",")+"], expected only "+want);process.exit(1)}};
one(/^export function runDriver\(/m,"driver-control.ts","runDriver");
one(/^export function runDriverAsync\(/m,"driver-control.ts","runDriverAsync");
one(/^function resolveDriverInvocation\(/m,"driver-control.ts","resolveDriverInvocation");
one(/^export const KINDS\s*=/m,"driver-vocab.ts","KINDS");
one(/^export const ALL_SERVICE_NAMES\s*=/m,"driver-vocab.ts","ALL_SERVICE_NAMES");
if(/^\s*import\b/m.test(rd(path.join(src,"driver-vocab.ts")))){console.error("CAUSE=vocab-leaf-gained-imports — driver-vocab.ts must stay zero-import (quay --help load cost)");process.exit(1)}
const need=[["serve/io/serve-sessions.ts",/from\s*[\x22\x27]\.\.\/\.\.\/driver-control\.ts[\x22\x27]/],["cli/server.ts",/from\s*[\x22\x27]\.\.\/driver-control\.ts[\x22\x27]/],["cli/driver.ts",/from\s*[\x22\x27]\.\.\/driver-control\.ts[\x22\x27]/],["cli/help.ts",/from\s*[\x22\x27]\.\.\/driver-vocab\.ts[\x22\x27]/],["serve/serve.ts",/from\s*[\x22\x27]\.\.\/driver-vocab\.ts[\x22\x27]/]];
for(const [f,re] of need){const p=path.join(src,f);if(!fs.existsSync(p)){console.error("CAUSE=consumer-file-missing — "+f+" does not exist on this tree; the consumer moved, so update the criterion path (⛔ do not re-create the old file as a shim)");process.exit(1)}if(!re.test(live(rd(p)))){console.error("CAUSE=consumer-not-converged — "+f+" does not import the core module");process.exit(1)}}
if(!/\bprobeInstruments\(/.test(live(rd(path.join(src,"cli/driver.ts"))))){console.error("CAUSE=decoration-left-cli — cli/driver.ts no longer calls probeInstruments");process.exit(1)}
})()' "$src" || { echo "CAUSE=structural-scan-red — the scan above printed the specific CAUSE" >&2; exit 1; }
esp=$(node --experimental-strip-types plugin/scripts/enum-surface-parity-check.ts --root "$root" --json 2>/dev/null)
node -e '(()=>{let d;try{d=JSON.parse(process.argv[1])}catch{console.error("CAUSE=enum-surface-check-unreadable — no JSON from enum-surface-parity-check");process.exit(1)}if(d.ok!==true||d.status!=="pass"||(d.notEvaluated||[]).length!==0){console.error("CAUSE=enum-surface-not-pass — status="+d.status+" notEvaluated="+JSON.stringify(d.notEvaluated)+" violations="+JSON.stringify(d.violations));process.exit(1)}})()' "$esp" || { echo "CAUSE=enum-surface-check-red — see the CAUSE line above" >&2; exit 1; }
igc=$(node --experimental-strip-types plugin/scripts/import-graph-check.ts --json 2>/dev/null)
node -e '(()=>{let d;try{d=JSON.parse(process.argv[1])}catch{console.error("CAUSE=import-graph-check-unreadable — no JSON");process.exit(1)}if(!d.verdict||d.verdict.ok!==true){console.error("CAUSE=import-graph-ratchet-regressed — verdict="+JSON.stringify(d.verdict));process.exit(1)}})()' "$igc" || { echo "CAUSE=import-graph-check-red — see the CAUSE line above" >&2; exit 1; }
oos=$(git diff --name-only develop...HEAD -- packages/quay/src/gate packages/quay/src/fan-in packages/quay/src/kernel)
[ -z "$oos" ] || { echo "CAUSE=out-of-scope-edit — this goal must not touch gate/ fan-in/ kernel/: $(echo $oos | tr '\n' ' ')" >&2; exit 1; }
echo "PASS: core-root imports nothing from cli/ (and gained no fan-in edge); driver-control.ts / driver-vocab.ts are the single definitions; all five consumers converged; enum-surface + import-graph checks pass; gate/fan-in/kernel untouched"
```

2. **读回核对**：`quay goal show AC-350 --json` 取出的 criterion 必须含 `serve/io/serve-sessions.ts` 与 `serve/serve.ts`，且旧 token `["serve-sessions.ts"` / `["serve.ts"` 的 `grep -c` 均为 0（非恒零配套干跑：`grep -c 'serve/io/serve-sessions.ts'` = 1）。
3. **加 suite 侧 pin** `plugin/test/ac350-criterion-paths.test.mjs`（首行 `// @test-group engine`；参考 `plugin/test/ac341-post-merge-promotion-events-dialect.test.mjs` 的「读搬运后的真实判据、不复制」纪律）：
   - 在 REPO_ROOT 找**恰好一个** `goals/AC-350-*.md`（0 或 >1 ⇒ fail，防承载者再被改名）；
   - 从 `criterion:` 块标量里抽 `const need=[...]` 的路径对（正则取 `["<path>",`），断言**恰好 5 条**；
   - 每条路径 `packages/quay/src/<path>` 必须存在，且文件内 import 了对应 core 模块（`driver-control.ts` 或 `driver-vocab.ts`）；
   - 抽路径的纯函数用 fixture 字符串单测，含一条指向不存在路径的臂 ⇒ 返回该缺失路径（证明抽取与判定都能取假）；
   - ⛔ 不在测试里再抄一份路径清单——路径只从判据来，否则就是第三份漂移源。
4. **负控制（真载体，`cp` 备份/恢复，⛔ 不用 `git checkout`，⛔ 不跑 `git checkout -- .`）**：(a) 把 `src/serve/io/serve-sessions.ts` 临时改名 ⇒ 判据 `CAUSE=consumer-file-missing`；(b) 往顶层 `src/*.ts` 注入一条 `import ... from "./cli/driver.ts"` ⇒ `CAUSE=core-root-still-imports-cli`；(c) pin 测试用「消费者被搬走」的 fixture 树 ⇒ 测试红。每步恢复后判据 exit 0、pin 绿。
5. **跑门**：`quay goal gate AC-350 --json` ⇒ pass；`node --test plugin/test/ac350-criterion-paths.test.mjs` ⇒ 0 fail；`bash scripts/test.sh --for-task gap-ac350-criterion-stale-serve-split-paths --allow-thin` ⇒ exit 0；`node plugin/scripts/task-schema-check.ts tasks/gap-ac350-criterion-stale-serve-split-paths.md` ⇒ exit 0。

## Acceptance Criteria

- [x] AC1 判据取真：`quay goal show AC-350 --json` 取出 criterion 逐字落盘后以 `/bin/sh` 执行 ⇒ exit 0；`quay goal gate AC-350 --json` ⇒ `verdict: "pass"`（贴两读数）
- [x] AC2 判据点名真承载者：读回 criterion 含 `serve/io/serve-sessions.ts` 与 `serve/serve.ts`；旧 token `["serve-sessions.ts"` / `["serve.ts"` 的 `grep -c` 均为 0（配套干跑：`grep -c 'serve/io/serve-sessions.ts'` = 1）
- [x] AC3 缺失可诊断（硬规则 3b）：`cp` 备份后临时移动 `packages/quay/src/serve/io/serve-sessions.ts` ⇒ 判据 exit 1 且 stderr 含 `CAUSE=consumer-file-missing — serve/io/serve-sessions.ts`；恢复后 `md5sum` 一致、判据 exit 0（两侧读数）
- [x] AC4 结构面可取假：`cp` 备份后往顶层 `packages/quay/src/*.ts` 注入 `import { x } from "./cli/driver.ts";` ⇒ 判据 exit 1 且 `CAUSE=core-root-still-imports-cli`；恢复后 exit 0（两侧读数）
- [x] AC5 两个检查器不回退：`enum-surface-parity-check --json` ⇒ `ok:true status:"pass" notEvaluated:[]`；`import-graph-check --json` ⇒ `verdict.ok:true`（贴读数）
- [x] AC6 pin 测试：`node --test plugin/test/ac350-criterion-paths.test.mjs` ⇒ 0 fail；「消费者被搬走」fixture 臂确实取假（贴两向读数）
- [x] AC7 经 Provider ABI 写入且 provenance 保留：`quay goal show AC-350 --json` 的 `origin` 与改前逐字相同（`人 2026-10-09 裁定：调查并推进 core-root<->core-cli 最小依赖环切片`）；主检出与 worktree 两个 root 的 criterion 文本逐字相同
- [x] AC8 任务形状与 scoped 门：`node plugin/scripts/task-schema-check.ts tasks/gap-ac350-criterion-stale-serve-split-paths.md` ⇒ exit 0；`bash scripts/test.sh --for-task gap-ac350-criterion-stale-serve-split-paths --allow-thin` ⇒ exit 0

## Definition of Done

AC-350 在 goal-driver 下一轮由 fail 翻 **pass**（读 `.quay/goal-round.jsonl` 该 AC 的 verdict，不是读状态字段），且达成靠的是**判据移到真承载者 + 缺失带成因 + 负控制可红**：旧路径 token 归零，`consumer-file-missing` 与 `core-root-still-imports-cli` 两条负控制都在真载体上实测取假，pin 测试在真判据上绿、在「消费者被搬走」fixture 上红。⛔ 不是把判据改成恒真；⛔ 不是重建旧扁平文件当 shim；⛔ 本任务没有产品代码改动——它的命题是测量修复，保证本来就成立。

## Evidence（执行轮，2026-12-05，worktree `/home/yale/work/quay-worktrees/gap-ac350-criterion-stale-serve-split-paths`）

判据经 Provider ABI 写入两个 root（`quay goal write AC-350 --criterion … --root <root>`，两处 md5 同为 `5b2e4058836acdaa7ad08785d0e8cfbf`；origin 逐字保留）。`quay goal gate AC-350 --json`（cwd=主检出）⇒ `verdict: "pass"`、`cause: null`、`reason: "acceptance passed (exit 0)"`、stderr 空；写入前同一条判据 exit 1 + ENOENT `packages/quay/src/serve-sessions.ts`（该判据能取假，不是恒真）。

- 负控制①（AC3，真载体 `cp`/`mv` 备份恢复）：移走 `packages/quay/src/serve/io/serve-sessions.ts` ⇒ exit 1、`CAUSE=consumer-file-missing — serve/io/serve-sessions.ts …`；恢复后 md5 `590baa837d8bb119c62741f904ac0165` 两侧一致、判据 exit 0。
- 负控制②（AC4）：向 `packages/quay/src/version.ts` 注入 `import { x } from "./cli/driver.ts";` ⇒ exit 1、`CAUSE=core-root-still-imports-cli — 1 edge(s) in packages/quay/src/version.ts`；恢复后 md5 `17ce25b50d1654475f972d1c6cff3727` 两侧一致、exit 0。
- 检查器（AC5）：`enum-surface-parity-check --json` ⇒ `ok:true status:"pass" notEvaluated:[] violations:[]`；`import-graph-check --json` ⇒ `verdict.ok:true`（valueSccs=[]、typeSccs=[]、reverseEdges=[]）。
- pin 测试（AC6）：`node --test plugin/test/ac350-criterion-paths.test.mjs` ⇒ 7 pass / 0 fail；fixture 臂「消费者被搬走」⇒ `consumer-file-missing`、「未改口」⇒ `consumer-not-converged`、「无已知 core 模块」⇒ `consumer-core-unknown` 三向取假。
- 门（AC8）：`task-schema-check` exit 0（N/A legacy）；`test.sh --for-task … --allow-thin` exit 0。
- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 (files=643 edges=1856 valueEdges=1692 typeEdges=164; baseline not raised)

- DoD 读数（`.quay/goal-round.jsonl`）：round 4 `ts=2026-12-04T17:40:20.555Z`、`headSha=48333ac9…` 的 `frozenFailing.failing` 已**不含** AC-350（round 3 `ts=17:23:24.359Z` 的同一列表含 AC-350、判定 `violated`）⇒ 该轮起 AC-350 不再失败。对应的显式 verdict 见 `.quay/gate-events.jsonl`：`2026-12-04T17:10:42.913Z` fail（ENOENT `serve-sessions.ts`）⇒ `2026-12-04T17:28:33.856Z` pass（`acceptance passed (exit 0)`）。

### 续做轮（2026-12-07，suite 红根因定位与恢复；worktree 落后 develop 445 提交）

上一轮 `exited-not-landed` 的 suite 红**不是本任务 delta 引起的**，而是 **worktree 的预构建 dist 过期**：`packages/quay/test/helpers/cli-entry.mjs` 在 `dist/quay.js` 的 mtime < 最新 `src/|bin/` `.ts` 的 mtime 时回退到 `bin/quay.ts`，于是 `packages/quay/test/server-status-web-control-same-pid.test.mjs` 的 AC4 `QUAY_CLI.endsWith(".js")` 恒红。改前实测：`resolveCliEntry` ⇒ `status: "stale-fallback"`，distMtime `2026-12-04T18:58:33Z` < srcNewest `2026-12-06T14:13:50Z`。

恢复动作与读数：
- `git merge develop`（445 提交，无冲突）⇒ `behind=0`；本分支 delta 仍只有 `plugin/test/ac350-criterion-paths.test.mjs`（`git diff --stat develop HEAD` = 1 file changed, 212 insertions）。
- worktree 内跑 `packages/quay/scripts/build-dist.mjs` + `packages/quay-native/scripts/build-dist.mjs` + `plugin/scripts/sync-vendor.sh --sync-dist` ⇒ `resolveCliEntry` 返回 `dist/quay.js`（`status: "bundle"`）。
- 复跑原红文件：`node --test packages/quay/test/server-status-web-control-same-pid.test.mjs` ⇒ **14 tests / 14 pass / 0 fail**（含 AC4「the built dist bundle is a working unified server too」）。
- 机制侧覆盖：develop 现已含 `plugin/scripts/worker-fan-in.ts` 的 `ensurePrebuiltDist`（fan-in 在 scoped 门/全量 suite 前重建 dist）与 `plugin/scripts/prebuilt-dist-preflight.sh`（missing/stale 记为 exit 3 的**具名前置**，不再伪装成测试红）⇒ 同类失败由机制承担，不是靠本轮手工 build 兜。
- AC1/AC2/AC7 复验：`goal show AC-350 --json` ⇒ criterion 含 `serve/io/serve-sessions.ts` 与 `serve/serve.ts`；旧 token 计数 `0`/`0`，`serve/io/serve-sessions.ts` 计数 `1`；`origin` 逐字保留（`人 2026-10-09 裁定：调查并推进 core-root<->core-cli 最小依赖环切片`）。判据经 `/bin/sh` 执行 ⇒ exit 0；`goal gate AC-350 --json` ⇒ `verdict: "pass"`、`cause: null`、`reason: "acceptance passed (exit 0)"`。
- AC3 复验（真载体 `mv` 备份恢复）：移走 `packages/quay/src/serve/io/serve-sessions.ts` ⇒ exit 1、`CAUSE=consumer-file-missing — serve/io/serve-sessions.ts …`；恢复后 md5 `590baa837d8bb119c62741f904ac0165` 两侧一致、判据 exit 0。
- AC4 复验（`cp -p` 备份恢复）：向 `packages/quay/src/version.ts` 追加 `import { x } from "./cli/driver.ts";` ⇒ exit 1、`CAUSE=core-root-still-imports-cli — 1 edge(s) in packages/quay/src/version.ts`；恢复后 md5 `17ce25b50d1654475f972d1c6cff3727` 两侧一致、判据 exit 0。
- AC5/AC6 复验：`enum-surface-parity-check --json` ⇒ `ok:true status:"pass" notEvaluated:[] violations:[]`；`import-graph-check --json` ⇒ `verdict.ok:true`（`valueSccs:0 typeSccs:0 reverseEdges:0`）；`node --test plugin/test/ac350-criterion-paths.test.mjs` ⇒ 7 pass / 0 fail。
- AC8 复验：`task-schema-check` ⇒ exit 0（N/A legacy）；`bash scripts/test.sh --for-task gap-ac350-criterion-stale-serve-split-paths --allow-thin` ⇒ **exit 0**（scoped 静态检查全绿 + 7/7 测试）；`anti-drift-touches-check --merge-target develop` ⇒ OK（1 actual file，全在 Touches 内）；`dark-axis-record-check` ⇒ `RECORDED`。

## Touches

- goals/AC-350-结构与范围护栏-core-root-对-cli-的-import-归零且不新增-core-root-fan-in-边-d.md
- plugin/test/ac350-criterion-paths.test.mjs
- tasks/gap-ac350-criterion-stale-serve-split-paths.md

## Blocker

**2026-12-06T14:28:54.878Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: the CLI entry under test is the prebuilt bundle (got /data/home/yale/work/quay-worktrees/gap-ac350-criterion-stale-serve-split-paths/packages/quay/bin/quay.ts)
- run_id：wk-prod-anchor
- session_id：b575965e-cff7-4903-a703-db91fcfab4c2
- **已解除（2026-12-07 续做轮）**：根因是 worktree 的预构建 dist 过期（`cli-entry.mjs` 回退 `.ts`），不是本任务 delta；merge develop + 重建 dist 后原红文件 14/14 绿，且 develop 的 `ensurePrebuiltDist` / `prebuilt-dist-preflight.sh` 已在机制上覆盖该类失败。详见上一节「续做轮」。