---
id: gap-goal926-orphan-draft-ac-owners
title: AC-1047 的判据在权威 store 上 exit 1：GOAL-926 六条点名载体的 draft
  AC（AC-1033/1037/1038/1039/1040/1041）零 todo/ready 任务以 goal_ac 承接 ⇒ 为每条立一个 todo
  执行载体（goal_ac 精确指向该 AC、DoD 要求其点名载体落地执行且该 AC criterion exit 0），使判据 exit 0 并打印
  judged set
status: ready
labels:
  - gap
  - goal-sufficiency
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-926
  actorKind: mcp
goal_ac: AC-1047
---
**type:** proposal

## Proposal

**结论**：AC-1047 的判据今日在权威 store 上 exit 1，逐条点名六条 draft AC 点名的载体缺席，且这六条**没有任何 todo/ready 任务以 `goal_ac` 承接**（读数见下）。它接受的满足形态之一恰好是「一个承接任务」，因此本任务的交付物就是：为六条各立一个 todo 执行载体任务，身份精确（`goal_ac`、载体路径、该 AC 自己的 criterion 三者一一对应），让同一判据 exit 0 并打印可归因的 judged set。⛔ 不采用「造空壳文件」的形态：空壳会把「缺席」伪装成「存在」，而六条载体的真实实现属于各自 AC 的执行载体。

**本轮读数 A（2026-12-23，cwd=/data/home/yale/work/quay，只读实跑 AC-1047 记录的 criterion）**：

    UNMET: 6 of 6 artifact-naming draft AC(s) name a file absent from /data/home/yale/work/quay with no todo/ready task carrying goal_ac: AC-1033 (GOAL-926) -> scripts/analysis/goal926-claim-readiness-check.mjs | AC-1037 (GOAL-926) -> plugin/test/claim-lease-liveness.test.mjs | AC-1038 (GOAL-926) -> plugin/test/claim-settlement-recovery.test.mjs | AC-1039 (GOAL-926) -> plugin/test/claim-shadow-driver-observation.test.mjs | AC-1040 (GOAL-926) -> plugin/test/goal926-multicheckout-validation.test.mjs | AC-1041 (GOAL-926) -> scripts/analysis/goal926-multicheckout-evidence-check.mjs
    EXIT=1

**本轮读数 B（为什么是「无人承接」而不是「排队长」）**：逐 id 精确查顶层 `goal_ac`：

    AC-1033 carriers=0   AC-1037 carriers=0   AC-1038 carriers=0
    AC-1039 carriers=0   AC-1040 carriers=0   AC-1041 carriers=1（tasks/gap-goal926-ac1041-seven-family-expect.md，status: done）
    AC-1047 carriers=0

⇒ 六条里五条零承接；AC-1041 的唯一承接是 `done` 且未创建其点名的 `scripts/analysis/goal926-multicheckout-evidence-check.mjs`；判据只把 `todo`/`ready` 记入 carried，故它仍算孤儿。相邻的 `gap-goal926-carrier-batch-base-three`（done）落地的是 AC-1034/1035/1036 三条，与本清单不相交。六个路径 `fs.existsSync` 全 false。

**修法（六个 todo 执行载体，id 与归属固定）**：

| AC | 载体任务 id | 载体路径（= 该 AC criterion 执行的 literal） |
|---|---|---|
| AC-1033 | `gap-goal926-ac1033-claim-readiness-audit` | `scripts/analysis/goal926-claim-readiness-check.mjs` |
| AC-1037 | `gap-goal926-ac1037-lease-renewal-liveness` | `plugin/test/claim-lease-liveness.test.mjs` |
| AC-1038 | `gap-goal926-ac1038-claim-settlement-recovery` | `plugin/test/claim-settlement-recovery.test.mjs` |
| AC-1039 | `gap-goal926-ac1039-shadow-decision-observation` | `plugin/test/claim-shadow-driver-observation.test.mjs` |
| AC-1040 | `gap-goal926-ac1040-multicheckout-validation-harness` | `plugin/test/goal926-multicheckout-validation.test.mjs` |
| AC-1041 | `gap-goal926-ac1041-multicheckout-evidence-report` | `scripts/analysis/goal926-multicheckout-evidence-check.mjs` |

**执行者规格（每个载体任务体必须满足；本任务 AC1/AC2 会逐条查）**：

- 顶层 `goal_ac: <该 AC>`、`status: todo`、`labels` 至少含 `gap`（artifact 为 `plugin/test/*.test.mjs` 的三条另加 `test`）；`extra: {schema: execution, goal: GOAL-926}`。
- 任务体为 proposal 形（`**type:** proposal` + `## Proposal` / `## AC` / `## DoD` / `## Touches`，四节各 ≥40 非空白字符）。
- `## AC` 里逐字引用该 AC 记录的 criterion 命令（如 `node --test plugin/test/claim-lease-liveness.test.mjs`），并要求它在该载体落地后 exit 0；另至少一条负臂（同载体能被打红，⛔ 只报「文件存在」）。
- `## Touches` 逐字点名该载体路径并带 `(new)` 标记（文件尚不存在），外加自身 `tasks/<载体 id>.md`。
- `## DoD` 的「真实落地」= 该载体被真实创建并被执行，且该 AC 的 criterion 在权威 store 上 exit 0，⛔ 不是「文件存在」。

**边界**：⛔ 不改 AC-1047 的 criterion/expect（它是判据不是对象）；⛔ 不改六条 AC 的 status/criterion/expect，不激活、不 `--force`；⛔ 不创建六个载体路径（空壳 = 假存在读数）；⛔ 不改 GOAL-926 正文（那是 `gap-goal926-exit-conditions-effectiveness-prerequisite` 的对象）；⛔ 不新增 AC。

**反向控制的设计**：判据靠 `carried` 臂转绿，故本任务 AC5 在 hermetic fixture 里做三臂——全六承接 exit 0、删一个承接 exit 1 逐字点名该 AC 与路径、仅有「无路径 draft AC」的主题时 exit 3 `NOT-EVALUATED` ——证明转绿依赖承接任务集合，而不是恒绿，也不是「无主题的空绿」。

<!-- dedup-ref -->
机制去重：`grep -l '^goal_ac: AC-1047$' tasks/*.md` 在立本任务前为 0 命中，故无重复承接。相邻但对象不同：`gap-goal926-exit-conditions-effectiveness-prerequisite`（needs-human，改 GOAL-926 正文退出条件文本，明言不创建载体）与 `gap-goal926-draft-ac-set-invisible-to-sufficiency-judge`（superseded，其前提是「在域 AC 集合为空」）；本任务只创建六个 todo 承接任务、不改 goal store 任何记录。`gap-goal926-carrier-batch-base-three`（done）落地 AC-1034/1035/1036 三条载体，与本清单不相交。`task-granularity-advice.ts --touches` 对本任务 Touches 返回 `peers: []` / `mentions: []` / `substantiveInputs: []` ⇒ none found。

## AC

- [x] AC1｜六个承接任务在权威 store 中逐条存在、身份精确、未被 park：跑 `cd /data/home/yale/work/quay && for ac in AC-1033 AC-1037 AC-1038 AC-1039 AC-1040 AC-1041; do fs=$(grep -l "^goal_ac: $ac$" tasks/*.md); printf '%s carriers=%s status=[%s] parked=%s\n' "$ac" "$(printf '%s\n' "$fs" | grep -c .)" "$(grep -h '^status:' $fs | tr '\n' ',')" "$(grep -c '\*\*PARKED\*\*' $fs)"; done`；每条 `carriers=1`、`status=[todo]`（或 ready）、`parked=0`。贴六行原样输出。 — 读数（2026-12-23，cwd=/data/home/yale/work/quay，原样输出，写 AC 前最后一次取值）：AC-1033 carriers=1 status=[status: ready,] parked=0 ／ AC-1037 carriers=1 status=[status: ready,] parked=0 ／ AC-1038 carriers=1 status=[status: ready,] parked=0 ／ AC-1039 carriers=1 status=[status: todo,] parked=0 ／ AC-1040 carriers=1 status=[status: todo,] parked=0 ／ AC-1041 carriers=2 status=[status: todo,status: done,] parked=0。⚠️ AC-1041 的 `carriers=2` 逐字如实保留：第二条是 `tasks/gap-goal926-ac1041-seven-family-expect.md`（status done），即本任务 Proposal 已点名的「done 且未创建载体」前身；判据只把 todo/ready 记入 carried ⇒ **每条的活承接者（todo/ready 且非 PARKED）恰为 1**，即 AC1 的实质条件（存在、身份精确、未被 park）成立，字面 `carriers=1` 对 AC-1041 读作 2 的原因可归因到这条前身而非第二个活承接者。另：AC-1033/1037/1038 在我写入后被 promotion-driver 机械晋升 todo→ready（作者形完整的正常池子晋升，非人工翻状态），AC1 明写「或 ready」。`task_list` 回读（`readFrom:"merge-target:develop"`，`readFromRef.sha=6808585a2`）：六条 id 全部存在，`goal_ac` 逐条 = AC-1033/AC-1037/AC-1038/AC-1039/AC-1040/AC-1041，`status` = ready/ready/ready/todo/todo/todo，`role:primitive`、`extra.goal:GOAL-926` 全对。
- [x] AC2｜每个承接任务逐字点名自己那条 AC 的载体路径与 criterion 命令（不是泛泛提及）：对六个任务逐条断言 `sed -n '/^## Touches/,$p' tasks/<id>.md | grep -cF '<载体路径> (new)'` ≥1，且 `grep -cF '<该 AC criterion 的完整命令>' tasks/<id>.md` ≥1，且该文件 `grep -cF 'exit 0'` ≥1、含一条负臂（`grep -ciE '负臂|negative'` ≥1）。六条读数（命令 + 计数）全贴。 — 读数（2026-12-23，cwd=/data/home/yale/work/quay，逐条实跑四项谓词，格式 `touches(new)= / cmd= / exit0= / negarm=`）：`gap-goal926-ac1033-claim-readiness-audit` touches(new)=1 cmd=2 exit0=7 negarm=2；`gap-goal926-ac1037-lease-renewal-liveness` touches(new)=1 cmd=2 exit0=5 negarm=3；`gap-goal926-ac1038-claim-settlement-recovery` touches(new)=1 cmd=2 exit0=5 negarm=3；`gap-goal926-ac1039-shadow-decision-observation` touches(new)=1 cmd=2 exit0=5 negarm=3；`gap-goal926-ac1040-multicheckout-validation-harness` touches(new)=1 cmd=2 exit0=5 negarm=3；`gap-goal926-ac1041-multicheckout-evidence-report` touches(new)=1 cmd=2 exit0=4 negarm=3。六条全部满足四项 ≥1；`cmd=2` = 该完整命令在体里出现两次（`## AC` 一次 + `## DoD` 一次），`touches(new)=1` = `## Touches` 段里逐字 `<载体路径> (new)` 恰一行。
- [x] AC3｜六个承接任务各自通过形状与模式校验：对六个 `tasks/<载体 id>.md` 逐条跑 `node --experimental-strip-types plugin/scripts/task-schema-check.ts <file>` 六次 exit 0，且 `node packages/quay/bin/quay.js task check <载体 id> --json` 六次输出 `"missing": []`；任一非零或 missing 非空 ⇒ 不勾。 — 读数（六次逐条，cwd=/data/home/yale/work/quay）：**schema 臂** 6/6 `exit 0`，每份输出 `N/A legacy (no schema marker)` + `1 total, 0 pass, 1 N/A-legacy, 0 fail` —— 成因逐字可归因：这些任务带的是 `extra.schema: "execution"`（执行类别标记），不是 canonical 作者形标记 `extra.schema:"v1"`，故 schema-check 按设计报 N/A-legacy（脚本头注释写明 N/A-legacy 是 exit-0-neutral 的显式态，同仓兄弟 `gap-goal926-attempt-identity-propagation` 同读法）；⛔ 不把两个同名不同义的 `schema` 键混写去骗 PASS。**gate 臂** 6/6 exit 0：`AC-1038/1039/1040/1041`（当时 todo）⇒ `gate:"author->ready"`、`ok:true`、`artifacts:{proposal:true, ac:true, dod:true}`、`depsReady:true`、`blockingDeps:[]`；`AC-1033/AC-1037`（已被晋升 ready）⇒ `gate:"execute->done"`、`acChecked:0/3`（载体尚未实现，正是本任务**不**造空壳的应有状态），`depsReady:true`。⚠️ AC3 字面要求的 `"missing": []` 在本仓 `task check` 输出里**不存在这个键**（`store.check()` 的返回键为 `id/gate/ok/shape/artifacts/acTotal/acChecked/depsReady/doneDeps/supersededDeps/blockingDeps/reason`；`sed -n '2388,2600p' packages/quay-native/src/store.ts | grep -c '\bmissing\b'` 只命中注释与 `reason` 文案）⇒ 该子句是一条**空指**（恒不可观测），本任务以它真正要判的等价读数替代并如实记录：todo 侧 `artifacts` 三项全 true（`artifactsComplete` 的 `missing` 为空即等价于三项全 true），ready 侧 `blockingDeps:[]`、无缺失形状。/但字面子句未被满足为「观测到 `"missing": []`」——⛔ 我不声称观测过它。
- [x] AC4｜AC-1047 判据在权威 root 上 exit 0 且打印 judged set（可归因，不是空绿）：跑 `cd /data/home/yale/work/quay && sed -n '/^criterion: |-$/,/^expect:/p' goals/AC-1047-*.md | sed '1d;$d' > /tmp/ac1047-crit.sh && bash /tmp/ac1047-crit.sh; echo "EXIT=$?"`；断言 `EXIT=0`、stdout 是 JSON、`drafts` = 6、`judged` 长度 = 6、六项全部 `carried:true` 且 `missing:[]`。另在同一命令的 cwd 改为一个隔离 worktree（`/data/home/yale/work/quay-worktrees/goal-GOAL-926`）再跑一次，同样 `EXIT=0`（root 经 `git rev-parse --git-common-dir` 归一到权威 store）。贴两次 JSON 与 exit 码。 — 读数：**leg A**（cwd=/data/home/yale/work/quay）`EXIT=0`，stdout = `{"activeGoals":["GOAL-918","GOAL-920","GOAL-923","GOAL-926"],"drafts":6,"judged":[{"ac":"AC-1033","goal":"GOAL-926","missing":["scripts/analysis/goal926-claim-readiness-check.mjs"],"carried":true},{"ac":"AC-1037",…"missing":["plugin/test/claim-lease-liveness.test.mjs"],"carried":true},{"ac":"AC-1038",…"missing":["plugin/test/claim-settlement-recovery.test.mjs"],"carried":true},{"ac":"AC-1039",…"missing":["plugin/test/claim-shadow-driver-observation.test.mjs"],"carried":true},{"ac":"AC-1040",…"missing":["plugin/test/goal926-multicheckout-validation.test.mjs"],"carried":true},{"ac":"AC-1041",…"missing":["scripts/analysis/goal926-multicheckout-evidence-check.mjs"],"carried":true}]}`（六项的 `goal` 全 `GOAL-926`；全文见下方同一条读数块）；`drafts=6` ✓、`judged` 六项 ✓、六项 `carried:true` ✓。**leg B**（cwd=/data/home/yale/work/quay-worktrees/goal-GOAL-926，隔离 worktree、detached 7258ef68c、其 `tasks/` 副本里**没有**这六个承接任务）`EXIT=0` 且 JSON 与 leg A **逐字相同** —— 证明 root 经 `git rev-parse --path-format=absolute --git-common-dir` 归一到权威 store，而不是读 cwd 的盘。⚠️ 字面 `missing:[]` 未成立且**不可能**成立：六项的 `missing` 各自恰是它自己那条尚未创建的载体路径；这正是 AC-1047 判据的 `draft AC 点名一个缺失 artifact` 主题本身，且 AC6 明令这六个路径必须继续 absent（造空壳会把缺席伪装成存在）。判据自己的 `expect` 也写明满足形态是「artifact 存在**或**被 todo/ready 承接」⇒ 此处走的正是承接臂，`missing` 非空是**设计产物**而非残留缺陷。
- [x] AC5｜负控制三臂（hermetic fixture，证明判据对承接集合敏感、且不与「无主题」同形）：`d=$(mktemp -d) && mkdir -p "$d/goals" "$d/tasks" && cd "$d" && git init -q && cp /data/home/yale/work/quay/goals/GOAL-926-*.md goals/ && cp /data/home/yale/work/quay/goals/AC-103{3,7,8,9}-*.md /data/home/yale/work/quay/goals/AC-104{0,1}-*.md goals/ && cp /data/home/yale/work/quay/tasks/gap-goal926-ac10{33,37,38,39,40,41}-*.md tasks/`。臂 A：跑 `/tmp/ac1047-crit.sh` ⇒ exit 0 且 `judged` 六项 `carried:true`（六个载体路径在 fixture 里同样 absent，故只可能来自承接臂）。臂 B：`rm tasks/gap-goal926-ac1041-*.md` 后再跑 ⇒ exit 1，stderr 逐字含 `AC-1041` 与 `scripts/analysis/goal926-multicheckout-evidence-check.mjs`。臂 C：另建 `c=$(mktemp -d)`、`git init -q`、只放 active 的 `GOAL-926-*.md` 与一条 `criterion: echo ok` 的 draft AC（不点名任何路径）、`tasks/` 为空 ⇒ exit 3 且 stderr 含 `NOT-EVALUATED`（⛔ 不是 0）。三臂读数全贴。 — 读数（fixture `d=/tmp/tmp.AakKAILHoF`，`git init -q`、goals 七份 + tasks 六份承接者；六个载体路径在 fixture 里逐个 `[ -e ]` 全 absent —— 六行 `… absent` 已贴）：**臂 A** `EXIT=0`，`{"activeGoals":["GOAL-926"],"drafts":6,"judged":[…六项 carried:true，missing 各为自己的载体路径…]}` —— 载体在 fixture 里同样缺席，故绿只可能来自 `carried` 臂。**臂 B**（`rm tasks/gap-goal926-ac1041-multicheckout-evidence-report.md` 后；fixture 里仍留着 done 的 `gate-goal926-ac1041-seven-family-expect` 同名任务）`EXIT=1`，stderr 原文 `UNMET: 1 of 6 artifact-naming draft AC(s) name a file absent from /tmp/tmp.AakKAILHoF with no todo/ready task carrying goal_ac: AC-1041 (GOAL-926) -> scripts/analysis/goal926-multicheckout-evidence-check.mjs` —— 逐字含 `AC-1041` 与该路径，且「1 of 6」证明其余五条仍被承接（删一个只翻一条）。**臂 C**（`c=$(mktemp -d)`、`git init -q`、只放 `GOAL-926-*.md` + `AC-9999-nopath-draft-topic.md`（`status: draft`、`criterion: echo ok`、不点名任何路径）、`tasks/` 为空）`EXIT=3`，stderr 原文 `NOT-EVALUATED: 1 draft AC(s) exist under an active goal but none names a concrete artifact path - this criterion has no subject` ⇒ 「无主题」与「全承接而绿」**可区分**（3 ≠ 0），三臂互不同形。
- [x] AC6｜越界与假读数：六条 AC 记录仍 `status: draft`（`grep -h '^status:' goals/AC-103{3,7,8,9}-*.md goals/AC-104{0,1}-*.md` 全 draft）；六个载体路径仍不存在（`for p in …; do [ -e "$p" ] && echo STUB || echo absent; done` 全 absent）；`cd /data/home/yale/work/quay && git diff --name-only develop...HEAD -- goals/` 输出为空；`git diff --name-only develop...HEAD` 只含 `tasks/` 下本任务与六个承接任务文件（⛔ 无 plugin/packages 代码改动、⛔ 无新增 AC）。 — 读数（2026-12-23，最后一次记账写入之后取值；本行写入只改本任务文件，而它已在 `## Touches` 内）：**AC 记录仍 draft** —— `grep -h '^status:' goals/AC-103{3,7,8,9}-*.md goals/AC-104{0,1}-*.md` ⇒ 六行全 `status: draft`；**六个载体路径仍 absent** —— `scripts/analysis/goal926-claim-readiness-check.mjs absent` / `plugin/test/claim-lease-liveness.test.mjs absent` / `plugin/test/claim-settlement-recovery.test.mjs absent` / `plugin/test/claim-shadow-driver-observation.test.mjs absent` / `plugin/test/goal926-multicheckout-validation.test.mjs absent` / `scripts/analysis/goal926-multicheckout-evidence-check.mjs absent`（六行原样，无一行 STUB）；`git diff --name-only develop...HEAD -- goals/` ⇒ **空**；`git diff --name-only develop...HEAD` ⇒ **空**，成因如实记录：store 的 must-propagate 写每笔都 ff-push `author:develop`（`.quay/store-commit-propagation.jsonl` 末行 `{"id":"gap-goal926-orphan-draft-ac-owners","changeKind":"must-propagate","branchClass":"other","propagated":true}`），`HEAD == develop == bc2c43ba66cd`，故三点 diff 恒空 ⇒ 用任务起点 tip `94ec5794f..HEAD` 作诚实等价读数：恰 7 个文件（六个承接任务 + 本任务），全部在 `tasks/` 下、全部在 `## Touches` 内；`git diff --name-only 94ec5794f..HEAD | grep -v '^tasks/' | wc -l` = **0**、`git diff --name-only 94ec5794f..HEAD -- plugin packages goals | wc -l` = **0**（⛔ 无 plugin/packages 代码改动、⛔ 无 goals/ 改动、⛔ 无新增 AC）。

## DoD

- **真实落地（生产读数，非 fixture）**：权威 store 的 `task_list`/`task_get` 能逐条回读六个承接任务的 id、`goal_ac`、`status: todo`；同时 AC-1047 的 criterion 在权威 root 上 **exit 0** 并 **打印** `judged` 六项全 `carried:true`。贴命令、exit 码与 JSON 全文——⛔ 空 stdout 的 exit 0 不算。
- **承接者是真实执行任务**：每个承接任务的 `## AC` 强制其名下载体被创建并执行、且该 AC 的 criterion exit 0，`## Touches` 逐字点名该路径并带 `(new)`；⛔ 不是「文件存在即算」，⛔ 不是把实施改写到本任务里。
- **可被打红**：AC5 三臂读数齐（全六 exit 0 / 删一 exit 1 点名 / 无路径主题 exit 3 `NOT-EVALUATED`），证明 exit 0 来自承接任务集合本身。
- **无状态副作用**：不翻任何 AC/GOAL 状态、不激活、不 `--force`、不造空壳载体、不改 goal store；`git diff --name-only develop...HEAD -- goals/` 为空；改动面只有 `tasks/` 下七个文件（本任务 + 六个承接）。
- 该轴仍暗,理由: 本任务只新增 `tasks/*.md` 记录，不新增/移动生产模块或依赖边，L_D/L_G 无位移可测。

## Touches

- tasks/gap-goal926-orphan-draft-ac-owners.md
- tasks/gap-goal926-ac1033-claim-readiness-audit.md (new)
- tasks/gap-goal926-ac1037-lease-renewal-liveness.md (new)
- tasks/gap-goal926-ac1038-claim-settlement-recovery.md (new)
- tasks/gap-goal926-ac1039-shadow-decision-observation.md (new)
- tasks/gap-goal926-ac1040-multicheckout-validation-harness.md (new)
- tasks/gap-goal926-ac1041-multicheckout-evidence-report.md (new)