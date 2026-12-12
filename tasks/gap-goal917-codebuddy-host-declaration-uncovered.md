---
id: gap-goal917-codebuddy-host-declaration-uncovered
title: GOAL-917 充分性 insufficient 跨整轮未变：退出条件要「the final install/declaration
  design」且要求 selfcheck「prove only the declared task-management support」，而在域
  AC-954/955 的 criterion 都不读任何 host 声明 ⇒ 提 option (a)：新加一条 AC（候选 AC-956）要求
  CodeBuddy 声明落在 plugin/hosts.json 并被 host-parity-check 两臂判定
status: superseded
labels:
  - gap
  - defect
  - goal-sufficiency
parent: null
children: []
extra:
  schema: execution
---
**type:** proposal

## Proposal

**结论｜本任务提的是 option (a)：给 GOAL-917 加**一条**新 AC（候选 AC-956），要求 CodeBuddy 的 host 声明落在仓库唯一声明 `plugin/hosts.json` 并被 `host-parity-check` 判定（含一条能被打红的负臂），且 Phase 0 报告的首次落地不晚于该声明的首次落地。⛔ 不改退出条件文本（退出条件没有要求超出本目标的东西）；⛔ 本任务不写 goal store、⛔ 不翻任何 GOAL/AC 状态。**

**触发**：充分性判官对 GOAL-917 已给出 DETERMINATE `insufficient`，且跨过一整个 judge+look 周期未变（本任务生成时 `elapsed_since_first_observed_ms=770869`，约 12.8 分钟 = `sufficiencyStallWindowMs` 的 judge+interval 推导窗口）。逐字读数：

```
.quay/goal-sufficiency-followup.json
  entries["GOAL-917"] = { key: "46cf2e4ad26a278643355439d6e628522a1d57799c6f5c0658057768d4c93a0f",
                          since: "2026-12-10T04:09:24.898Z",
                          filedAt: null }        ← 此前无任何任务承接（本次 spawn 乐观写入 filedAt）
.quay/goal-round.jsonl  round 1  ts=2026-12-10T04:09:57.345Z  {"sufficiency":{"goal":"GOAL-917","verdict":"insufficient"}}
.quay/goal-round.jsonl  round 2  ts=2026-12-10T04:22:45.136Z  {"sufficiency":{"goal":"GOAL-917","verdict":"insufficient"}}
```

负控制（同一抽取谓词对其它对象命中，证明它不是恒零）：`.quay/goal-round.jsonl` 中**其它** goal 的 `goal-sufficiency` fact = **452** 条。

### 一、当前未被覆盖的那句话（逐字）

`goals/GOAL-917-…md` 的 `## 退出条件` 节逐字：

> AC-954 and AC-955 are both achieved from their runnable criteria and real readings. The Phase 0 evidence must precede the final install/declaration design; the final selfcheck must exercise the CodeBuddy MCP client from a nested workspace and prove only the declared task-management support. Task status and merge state are not substitutes for these readings.

**未被覆盖 = 其中两处：**

1. 逐字 `the final install/declaration design` —— 没有任何 AC 以「声明落地并被判定」为验收对象。
2. 逐字 `prove only the declared task-management support` 里的 `the declared` —— AC-955 确实写了 `declared`，但**没有任何 AC 要求这个声明存在**；`declared` 今天在仓库里没有指称对象（见第二节 R1–R4），所以这句话可被一个自检脚本的**本地清单**满足，与仓库的 host 契约（`plugin/hosts.json`）无关。

**为什么不是修订退出条件（option b 被排除）**：这两处不是超出本目标的要求 —— 它们就是 GOAL-917 的命题本体。逐字 `## 命题`：`CodeBuddy is an explicitly supported, interactive Quay task-management host through MCP only`；逐字 `## 范围`：`Declare CodeBuddy as interactive`、`Use MCP for Quay task management. Do not ship CodeBuddy execute, loop-driver, or drivers skills.`。去掉这两处，目标就只剩「两个探针脚本 + 一个自检脚本」，而 host 从未被声明过。

### 二、为什么在域 AC 集合不覆盖它（零覆盖，带负控制）

在域 AC 集合 = `{AC-954, AC-955}`（`goals/AC-*.md` 中 `goal: GOAL-917` 的全部）。逐文件计数：

```
$ for f in goals/AC-954-*.md goals/AC-955-*.md; do grep -Ec <predicate> $f; done
predicate        AC-954  AC-955
hosts\.json        0       0          ← 两条 AC 都不读仓库的 host 声明
host-parity        0       0
host-doctor        0       0
interactive        0       0
declar             1       1          ← 无一处要求声明存在
install            1       1          ← 两处都是禁令/来源说明，不是要求
```

- AC-954 的 `declar`/`install` 来自 `origin` 逐字：`this AC measures Phase 0 before the install and declaration design is locked` —— 它把「install and declaration design」**明确留给了后续**，而没有任何后续 AC 接住它。
- AC-955 的 `declar` 来自 `expect` 逐字 `expose the declared task-management tools`；`install` 来自逐字 `does not install into or rewrite the current user's CodeBuddy configuration`（禁令）。
- 负控制（同一谓词对已知有内容的样本干跑，证明谓词取得到非零）：`goals/GOAL-917-*.md` 上 `declar`=2、`install`=4、`interactive`=2。故上面的 0 不是恒零。

仓库态读数（今天，2026-12-10，本任务立案轮当场取）：

```
R1  node -e 'Object.keys(require("./plugin/hosts.json").hosts)'  => [ 'claude', 'codex', 'agy' ]   （无 codebuddy）
R2  node --experimental-strip-types plugin/scripts/host-parity-check.ts --json  => exit 0
      名字含 codebuddy 的 check = 0；负控制：codex. = 7、agy. = 4
R3  node --experimental-strip-types plugin/scripts/host-doctor.ts --host codebuddy --json  => exit 2
      逐字 stderr：unknown --host: codebuddy (expected claude | codex | agy)
      负控制：host-doctor --host codex --json => exit 0
R4  grep -rli codebuddy plugin/ packages/ AGENTS.md README.md | wc -l  => 0
      负控制（同一谓词对 codex，限 plugin/hosts.json + plugin/scripts/）=> 27 个文件
R5  plugin/hosts.json:57-59 逐字 { "name": "execute" }, { "name": "loop-driver" }, { "name": "drivers" } —— 三项都在 portableSkills 里
```

R2/R3/R5 合起来是本任务的核心缺口：**今天即使有人手写一条 `hosts.codebuddy`，也不会被任何检查器判定**（R2：0 条 codebuddy check；R3：doctor 连这个 host 都不认），而最省事的声明写法 `skills.set: "portable"` 会**直接把 execute / loop-driver / drivers 交给 CodeBuddy**（R5），与 GOAL-917 `## 非目标` 的逐字 `Do not add CodeBuddy as a driver` 冲突。也就是说：`the declared task-management support` 里的 `declared` 需要一个**声明词汇**（现有 `all`/`portable` 两档里没有「MCP-only / task-management-only」这一档），而这正是退出条件点名、却没有任何 AC 承接的「final declaration design」。

### 三、为什么加这一条 AC 能收口

- 它把「声明」从形容词变成**验收对象**：唯一声明处是 `plugin/hosts.json`（该文件自己的 `_comment` 逐字：`THE single source of truth for quay's per-host in-session capability contract`），criterion 直接读它。
- 它把「Phase 0 先于声明设计」变成**可执行次序**：Phase 0 报告的首次落地提交时间必须 ≤ CodeBuddy 声明首次落地提交时间（`git log --diff-filter=A` / `git log -S`）。这是退出条件第一句唯一的机器读数形态。
- 它把「prove only the declared task-management support」变成**两臂测量**：正臂 = 真实声明上 parity 的 codebuddy 检查为 `passed`；负臂 = 把 `hosts.codebuddy.skills` 改成 `{"set":"portable"}`（该集合逐字含三项执行 skill）后，检查器必须 `failed` + exit 1。**一个只会断言「entry 存在」的检查臂不能通过本 AC** —— 这直接排掉「声明无人判定」与「判定空转」两种同形失败（硬规则 3b）。
- 它给 AC-955 的 `the declared task-management tools` 一个指称对象，**不需要改 AC-955 一个字**。
- 它不安装、不读写 `~/.codebuddy`、不调用模型服务：criterion 只读仓库态，符合本目标 `## 非目标` 的隔离要求。

**边界（诚实）**：本 AC 覆盖「declaration + 它被判定」，不覆盖「installer 幂等 / 保留外部 MCP entry」的完整验收。那一半今天由 AC-955 的 criterion 在隔离 state 上实际跑通（自检要启动 server 就必须先把 MCP 注册写进隔离配置），更严格的幂等/保留断言目前只存在于执行任务 `gap-codebuddy-mcp-only-host-onboarding` 的任务级 AC2/AC3 里。若人认为 install 也必须成为 goal 级 criterion，那是**另一条** AC；本任务按「只提一条」的纪律不越界。

### 四、拟加的 AC（逐字，供人审；id 由人指定，候选 AC-956）

```yaml
id: AC-956            # 候选；由人指定
title: CodeBuddy 的 host 声明落在 plugin/hosts.json 并被判定（interactive、MCP-only、不含 execute/loop-driver/drivers，Phase 0 先于该声明）
kind: criterion
goal: GOAL-917
criterion: |
  node -e '
  const fs=require("node:fs"),cp=require("node:child_process"),os=require("node:os"),path=require("node:path");
  const fail=(m)=>{console.error("UNMET: "+m);process.exit(1)};
  const DECL="plugin/hosts.json", PHASE0="docs/evidence/codebuddy-phase0-measurement.json";
  // S1 — Phase 0 must precede the final declaration design.
  if(!fs.existsSync(PHASE0)) fail(PHASE0+" is absent — the final declaration cannot be accepted before the Phase 0 reading it must rest on");
  try{JSON.parse(fs.readFileSync(PHASE0,"utf8"))}catch(e){fail(PHASE0+" does not parse: "+e.message)}
  const git=(args)=>{const r=cp.spawnSync("git",args,{encoding:"utf8"});if(r.error||r.status!==0)return null;const t=Number(String(r.stdout).trim());return Number.isFinite(t)?t:null};
  const phase0At=git(["log","--diff-filter=A","--format=%ct","-1","--",PHASE0]);
  const declAt=git(["log","-Scodebuddy","--format=%ct","-1","--",DECL]);
  if(phase0At==null) fail(PHASE0+" has no first-add commit (is it committed?)");
  if(declAt==null) fail(DECL+" has no commit introducing a codebuddy declaration");
  if(phase0At>declAt) fail("the Phase 0 report first landed at "+phase0At+" but the CodeBuddy declaration at "+declAt+" — the evidence must precede the design");
  // S2 — the declaration itself.
  const decl=JSON.parse(fs.readFileSync(DECL,"utf8"));
  const cb=decl&&decl.hosts&&decl.hosts.codebuddy;
  if(!cb) fail(DECL+" carries no hosts.codebuddy declaration");
  if(cb.role!=="interactive") fail("hosts.codebuddy.role="+JSON.stringify(cb.role)+" (must be interactive)");
  if(!(cb.mcp&&(cb.mcp.kind||cb.mcp.config||cb.mcp.source||cb.mcp.packageMcp))) fail("hosts.codebuddy.mcp declares no MCP registration");
  const verify=String((cb.verify||{}).cmd||"");
  if(!verify.includes("plugin/scripts/codebuddy-stage1-selfcheck.sh")) fail("hosts.codebuddy.verify.cmd does not name the AC-955 selfcheck: "+JSON.stringify(verify));
  // S3 — the declaration must be JUDGED, and the judging arm must pass.
  const arm=(hostsOverride)=>{const argv=[process.execPath,"--experimental-strip-types","plugin/scripts/host-parity-check.ts","--json"];if(hostsOverride)argv.push("--hosts",hostsOverride);const r=cp.spawnSync(argv,{encoding:"utf8"});let rep=null;try{rep=JSON.parse(r.stdout)}catch{}return{status:r.status,rep,raw:(r.stdout||"")+(r.stderr||"")}};
  const A=arm(null);
  if(A.status!==0) fail("host-parity-check exit="+A.status+"\n"+A.raw);
  const cbs=((A.rep&&A.rep.checks)||[]).filter((c)=>/codebuddy/i.test(String(c.name)));
  if(!cbs.length) fail("host-parity-check emitted no codebuddy.* check — a declaration nothing judges is not a declaration");
  const bad=cbs.filter((c)=>c.state!=="passed");
  if(bad.length) fail("codebuddy parity arms not passed: "+bad.map((c)=>c.name+"="+c.state).join(", "));
  // S4 — the arm must be ABLE to go red: a declaration granting the portable set (which contains
  // execute / loop-driver / drivers, plugin/hosts.json:57-59) must be rejected.
  const mutated=JSON.parse(JSON.stringify(decl));
  mutated.hosts.codebuddy.skills={set:"portable"};
  const tmp=fs.mkdtempSync(path.join(os.tmpdir(),"codebuddy-decl-"));
  const mp=path.join(tmp,"hosts.json");
  fs.writeFileSync(mp,JSON.stringify(mutated,null,2));
  const B=arm(mp);
  const bcb=((B.rep&&B.rep.checks)||[]).filter((c)=>/codebuddy/i.test(String(c.name)));
  const bFailed=bcb.filter((c)=>c.state==="failed");
  try{fs.rmSync(tmp,{recursive:true,force:true})}catch{}
  if(B.status!==1||!bFailed.length) fail("negative control: a CodeBuddy declaration granting the portable set (execute/loop-driver/drivers) was NOT rejected — exit="+B.status+", failed codebuddy arms="+bFailed.length+"\n"+B.raw);
  process.stdout.write(JSON.stringify({phase0FirstAdd:phase0At,declarationFirstAdd:declAt,role:cb.role,verify,mcp:cb.mcp,parity:cbs.map((c)=>c.name+"="+c.state),negativeControl:{exit:B.status,failed:bFailed.map((c)=>c.name)}},null,2)+"\n");
  '
expect: |
  `plugin/hosts.json` 的 `hosts.codebuddy` 是 CodeBuddy 能力的唯一声明：`role: "interactive"`、一个指向 Quay MCP server 的 MCP 注册项、`verify.cmd` 就是 AC-955 的 `plugin/scripts/codebuddy-stage1-selfcheck.sh`；其声明的**交付 skill 面**不含 `execute`、`loop-driver`、`drivers`（`plugin/hosts.json:57-59` 证明 portable 集合逐字含这三项，故直接复用 `set: "portable"` 不满足本 AC），且 `docs/evidence/codebuddy-phase0-measurement.json` 的首次落地提交不晚于该声明的首次落地提交。该声明必须**被判定**：`host-parity-check --json` 报告里至少有一条名字含 codebuddy 的检查为 `passed`（今天 0 条 —— 声明无人判定与声明不存在同形），且该臂判的对象就是上面那条交付面，**不是**「entry 存在」这种恒真断言；该臂必须能被打红：把 `hosts.codebuddy.skills` 改成 `{"set":"portable"}` 的变异声明必须得到 `failed` + 退出 1。`not-evaluated` 不得与 `passed` 同形。本 AC 只判仓库态：不安装、不读写 `~/.codebuddy`、不调用模型服务。
```

**实现侧的一个已知前置缝（供人一并裁定，⛔ 不是本任务要实现的）**：S4 的负臂需要 `host-parity-check` 能把「另一份声明」当作输入。今天的读数是它**没有**这个缝：`node --experimental-strip-types plugin/scripts/host-parity-check.ts --json --hosts /tmp/x.json` ⇒ `EXIT=2`、逐字 `unknown argument: --hosts`。两种可以的形态：①加一个 `--hosts <path>` 覆写（其余路径仍相对 `--root` 解析，改动最小）；②若人不想给检查器加参数，则负臂必须由 `plugin/test/host-parity-check.test.mjs` 既有的 `--root` 夹具承载 —— 但那样它就只是测试证据，不是 criterion 可读的读数，会退化成「断言」而不是「测量」（硬规则 4 推论三），故本节推荐 ①。

### 五、与在飞任务的关系（⛔ 不是重复立案）

<!-- dedup-ref -->
- 逐文件扫 `^goal_ac:`：命中本 goal 的只有两条 —— `gap-codebuddy-mcp-phase0-probe`（`goal_ac: AC-954`，status `ready`，Phase 0 探针）与 `gap-codebuddy-mcp-only-host-onboarding`（`goal_ac: AC-955`，status `todo`，host 声明/安装/selfcheck 的**执行**任务）。
- 两者都只把**已有**的 AC 做出来，**都不碰 AC 集合、退出条件文本或 `goals/`**：立案前 `grep -rl 'GOAL-917' tasks/*.md` = 0（只命中 `goals/*.md` 自身）。所以本提案不是第三个执行任务，而是**判据集合**的改动提案。
- 人采纳后需要一次衔接决定（本任务不代做）：onboarding 任务已把「host 声明 + parity 覆盖 + doctor」写成任务级 AC，但它的 `goal_ac` 只有**一个**值 `AC-955`；新 AC 落地后，人或把 onboarding 的 `goal_ac` 改为新 AC、或另立一条严格聚焦「声明 + 判定」的任务 —— 这是人的选择，不是本任务的前提。
- 按机制词复扫（`sufficiency` / `退出条件` / `declaration` × `GOAL-917`）⇒ 零命中。
- 粒度读数（step 2b 仪器）：`task-granularity-advice.ts --touches tasks/gap-goal917-codebuddy-host-declaration-uncovered.md --json` ⇒ `peers: []`、`mentions: []`、`substantiveInputs: []`（本任务无源码面，故无 merge 候选；**none found**，kept separate）。

### 六、执行本提案时最容易踩的两处（给未来的执行者，不是本任务的验收项）

- `hosts.portableSkills` 同时是 **Codex 包的 include 列表**（`plugin/hosts.json` `_comment` 逐字：`⛔ THESE TWO LISTS ARE ALSO THE CODEX PACKAGE'S include/exclude`）。CodeBuddy 的 task-management-only 子集必须**另立一处**，⛔ 不能从 portable 里删掉那三项 —— 那会同时改掉 Codex/agy 的交付面，并打红 `codex.skillsDeclaration` 的「canonical plugin/skills 全分区」断言。
- `host-doctor.ts` 的 `--host` 词表（逐字用法行 `--host <id>   limit to one host: claude | codex | agy`）与 `capability-catalog-declarations.json` 里 host-doctor / host-readiness-probe 的声明组（per-host verdict 词表 `compatible|incompatible|not-evaluated`、`hosts[]` 形状、退出码 `0|1|3`）都是被声明的面。本 AC 的 criterion **不读 doctor**（doctor 属机器态，AC-955 与 onboarding 任务的 AC5 覆盖）；若实现轮扩了 doctor 的 host 词表，这些声明要一起对，否则静态层会红。

## AC

- [ ] AC1｜**触发读数在场且带负控制。** 贴 `.quay/goal-sufficiency-followup.json` 的 `entries["GOAL-917"]`（key/since/filedAt）与 `.quay/goal-round.jsonl` 中两条 `insufficient` fact 的轮次与时间戳；并贴「其它 goal 的 goal-sufficiency fact = 452 条」作为抽取谓词的负控制。
- [ ] AC2｜**未覆盖的那句话逐字在场，且零覆盖有读数 + 负控制。** `## Proposal` 一节逐字引用退出条件；贴 AC-954/AC-955 的六个谓词逐文件计数（`hosts.json`/`host-parity`/`host-doctor`/`interactive` 各 0）与 `declar`/`install` 两处命中的逐字来源；贴 GOAL-917 上同样谓词的非零计数（2/4/2）作为负控制。
- [ ] AC3｜**仓库态缺口有直接读数。** 贴 R1–R5 五条命令与逐字输出（hosts keys、parity 的 codebuddy=0 / codex=7 / agy=4、doctor `unknown --host: codebuddy`、全树 codebuddy=0 vs codex=27、portableSkills 的 57–59 行）。
- [ ] AC4｜**提议的 criterion 当场干跑，且今天是以具名 UNMET 退出（⛔ 不是崩溃、⛔ 不是语法错）。** 贴该 `node -e` 的逐字输出与 exit code；并贴 `host-parity-check --hosts` 今天 `EXIT=2` / 逐字 `unknown argument: --hosts`，说明负臂需要的声明覆写缝目前不存在（这是本 AC 要求实现的一部分，不是本任务要实现的）。
- [ ] AC5｜**不改任何状态。** `git status --porcelain goals/` 为空、`git diff -- goals/` 为空；本任务未写 goal store，未翻 GOAL-917 / AC-954 / AC-955 的任何 status 字段。

## DoD

真实产物 = **一条可被人直接采纳的 AC 提案**：任务体里逐字指名了退出条件中未覆盖的那一句，给出零覆盖读数与仓库态读数（各带负控制），给出可直接粘进 `goals/AC-*.md` 的 `criterion` / `expect` 文本，并且该 `criterion` 在今天的树上**可运行**、以具名 `UNMET:` 退出（证明它不是一段无法执行的期望）。⛔ 不是「写了一段待批的建议」：AC4 的干跑输出与 AC5 的 `goals/` 零改动是两条可复核的读数。状态由 `task_write` 置为 `needs-human`，等待人裁定 AC 集合；⛔ 本任务不代替人做这个裁定。

## Touches

- `tasks/gap-goal917-codebuddy-host-declaration-uncovered.md`

⛔ 无测试文件、不新增 `plugin/scripts/*`：本任务无代码路径（产物是提案文本与干跑读数），其读数是 AC1–AC5 的可执行谓词当场干跑，不进套件（同族先例 `gap-goal903-exit-conditions-unwritten-and-overreach`，同为 `goal-sufficiency` 提案任务）。
⛔ 不改 `goals/*.md`：本任务不写 goal store；采纳与否是人。

## Evidence（立案轮读数，2026-12-10）

**E1 — 提议的 criterion 当场干跑（AC4 主读数）**

```
$ node /tmp/ac956-criterion.js                 # 与 §四 criterion 逐字同体
UNMET: docs/evidence/codebuddy-phase0-measurement.json is absent — the final declaration cannot be accepted before the Phase 0 reading it must rest on
EXIT=1
$ node --experimental-strip-types plugin/scripts/host-parity-check.ts --json --hosts /tmp/does-not-matter.json
EXIT=2 ; stderr 逐字: unknown argument: --hosts          ← S4 负臂需要的声明覆写缝今天不存在
```

⇒ 今天它停在 S1（Phase 0 报告尚不存在），是**具名未满足**而不是崩溃/语法错；脚本全文件已被解析执行到该断言，故后续 S2–S4 的语法与 import 也是有效的。

**E2 — 零覆盖与负控制（AC2）**

```
$ for f in goals/AC-954-*.md goals/AC-955-*.md; do grep -Ec <pred> $f; done
                 hosts\.json  host-parity  host-doctor  interactive  declar  install
AC-954                0            0            0            0        1       1
AC-955                0            0            0            0        1       1
--- 负控制（同一谓词对已知有内容的样本）---
goals/GOAL-917-*.md: declar=2  install=4  interactive=2
```

**E3 — 仓库态缺口（AC3）**

```
hosts keys                      => [ 'claude', 'codex', 'agy' ]            (R1)
parity --json                   => exit 0; codebuddy check = 0; codex. = 7, agy. = 4   (R2)
doctor --host codebuddy         => exit 2; "unknown --host: codebuddy (expected claude | codex | agy)"   (R3)
doctor --host codex (负控制)     => exit 0
files mentioning codebuddy      => 0        codex (负控制) => 27           (R4)
hosts.json:57-59                => "execute", "loop-driver", "drivers" 全在 portableSkills   (R5)
```

**E4 — 触发读数（AC1）**

```
goal-round.jsonl: GOAL-917 goal-sufficiency facts = 2  (round1 04:09:57.345Z / round2 04:22:45.136Z, 均 insufficient)
goal-round.jsonl: 其它 goal 的 goal-sufficiency facts = 452   ← 负控制
goal-sufficiency-followup.json entries["GOAL-917"].since = 2026-12-10T04:09:24.898Z, filedAt=null（本次 spawn 前）
```


## Resolution（2026-12-12，人授权复核后放弃）

**判定：superseded —— 本提案的前提已消失，不需要新增 AC；未执行任何 goal store 写。**

- **GOAL-917 已于 2026-12-10/11 随 AC-954 / AC-955 达成**：`quay goal show GOAL-917 --json` 实读 `status: "achieved"`；`goals/AC-954-*.md`、`goals/AC-955-*.md`、`goals/AC-956-*.md` 三条均实读 `status: achieved`。
- **CodeBuddy 声明已落地**：`plugin/hosts.json` 现有 `hosts.codebuddy` —— `role: "interactive"`、`skills: {set: "none", delivery: "none"}`、`mcp.config: "~/.codebuddy/.mcp.json"`、`verify.cmd` 指向 `plugin/scripts/codebuddy-stage1-selfcheck.sh`。本任务立案轮读到的 `Object.keys(hosts) = [claude, codex, agy]` 已过期。
- **parity 已判 codebuddy**：`node --experimental-strip-types plugin/scripts/host-parity-check.ts --json` 实跑 exit 0，逐条输出 `codebuddy.packageFiles=passed`、`codebuddy.mcpOnly=passed`；本任务立案轮“名字含 codebuddy 的 check = 0”的核心缺口不存在了。
- **编号 AC-956 已被另一条无关 AC 占用**：`goals/AC-956-*` 的主题是 active AC 产物与 goal_ac-linked 任务的 Touches 授权，不是 host 声明；本提案从未被采纳为 AC，而 GOAL-917 已达成，也不再需要它。
- **未改动**：本任务从未写 goal store；`git status --porcelain goals/` 为空（复核时点 2026-12-12）。

⇒ 继续停在 needs-human 只会永久占位。若未来 CodeBuddy 的支持面需要重新验收，应针对当时的仓库态新立一条 finding，而不是复活本提案。