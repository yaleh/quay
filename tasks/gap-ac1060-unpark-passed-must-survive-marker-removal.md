---
id: gap-ac1060-unpark-passed-must-survive-marker-removal
title: 停车臂的 unpark-passed 缺可证伪前提：成功条件就是「仍 PARKED」的命令被报成已解停——pass 必须能在「标记移除后仍
  exit 0」上取假（AC-1060）
status: ready
labels:
  - gap
  - defect
  - meta-driver
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1060
---
## Finding

**缺陷（身体 PARKED 臂的 pass 谓词缺一条可证伪前提）**：`plugin/scripts/needs-human-parking-recheck.ts:912` 的 `checkParkedOne` 用「声明的命令 exit 0（声明点名 token 时还要求输出含它）」就直接铸 `unpark-passed`。于是一条**成功条件本身就是「任务仍停着」**的声明，满足的正是这个谓词：本轮 `tasks/gap-meta-rundraftcommitmentreadingpass.md:153` 声明 ``grep -q '^\*\*PARKED\*\*' tasks/gap-meta-rundraftcommitmentreadingpass.md && echo still-parked``（标记在 ⇒ exit 0），生产载体 `.quay/needs-human-parking-recheck.json`（`at=2026-12-24T20:28:51.911Z`）把它记成 `{state:"unpark-passed", exitCode:0, output:"still-parked"}`，meta-driver 随即把它当成一条「可以解停」的可处置项转给人。

**判据侧现状（改前红，2026-12-25 在主检出实跑）**：AC-1060 的 criterion（读该载体、对每条 `unpark-passed` 把任务体复制一份**去掉 `**PARKED**` 行**到临时根再跑它的命令，要求仍 exit 0）**exit 1**：
`UNMET: 1 unpark-passed report(s) whose own command cannot tell blocked from unblocked: gap-meta-rundraftcommitmentreadingpass: declared unpark check exits 1 on a copy with the PARKED marker removed, yet the arm reports unpark-passed (command: grep -q '^\*\*PARKED\*\*' tasks/gap-meta-rundraftcommitmentreadingpass.md && echo still-pa)`。

**为什么既有的两处修复都没覆盖它**：`gap-meta-checkparkedone`（done）杀掉的是另外两种假 pass——声明自己 `已废弃` 掉的代码段（引用被当活判据）、以及裸 shell 赋值（硬规则 4 的恒真恒等式）；两者都是在命令**文本**上取判定。本条命令两者都不是：command-shaped、非赋值、无 token 约束。`gap-meta-parkedunparkstate`（done）修的是终态任务的标记残留（谁能被处置），不是 pass 语义。⇒ pass 谓词本身还没有可证伪性检验。
<!-- dedup-ref --> 与上面两条**分开立案**（同区域、不同机制）：`gap-meta-checkparkedone` 判「这段代码段是不是活判据」，`gap-meta-parkedunparkstate` 判「这条标记还有没有动作可做」，本条判「这条命令的 exit 0 能不能为假」——三者的验收面互不覆盖，合并会让任一机制的回归都伪装成另一条已修好。

**修法（在既有读取器里加前提，⛔ 不新建并行探测器、⛔ 不新增第五态）**：铸 `unpark-passed` 之前，必须先证明这条检查的 exit 0 **能取假**——把任务体按「去掉每个线首 `**PARKED**` 行」写一份到新建的临时根 `tasks/<id>.md`，以该临时根为 cwd 用同一条命令再跑一次，要求那次也 exit 0（声明点名了 token 时，输出也要含它）；两次都成立才允许 `unpark-passed`。第二次运行不是读数时记 `not-evaluated`（既有取值，硬规则 3b：我们有命令跑过了，但没有能解释它的判定），note 逐字点名失败方向；⛔ 不得记成 `unpark-still-blocked`（那是我们没有的判定）。这正是 AC-1060 的 criterion 对**每条已报 pass** 提的同一个问题——臂自己在报之前答掉它，载体就再也不会出现「命令无法区分停/解停」的 pass。

- 复用（⛔ 不手搓）：第二次执行仍走 `runAcceptanceCapture`（本仓库唯一的限时 runner），并与第一次一样在 `judgeCriterionCapability` 的 read-only 放行**之后**；临时根的创建/清理用 `fs.mkdtempSync`/`rmSync`，不引入 `child_process`。
- 成本有界：第二次运行只发生在「本来会报 pass」的极少数条目上，且与第一次共用 `timeoutMs` 上限。
- 剥除谓词与 criterion 同形（`line.trim().startsWith("**PARKED**")`）；若 `isParked` 认的标记形态这条谓词没剥掉，副本里仍写着「停着」⇒ 资格判失败 ⇒ `not-evaluated`，即**失败安全方向**（⛔ 永不产生假 pass）。

**接受下来的后果（写在这里，免得下一轮当成新 bug 再立案）**：只读**外部世界**的检查（如 `git merge-base --is-ancestor <sha> develop && echo landed`）在标记被移除的隔离临时根里跑不起来（那里没有 git 仓库）⇒ 它读 `not-evaluated` 而不是 `unpark-passed`，note 必须说明这一点。这是本 AC 语义的直接含义：「解停」是被写进任务体的**裁定**，能在这套判据下成立的是读任务自己裁定面的检查。生产方的主导形态本来就长这样——`meta-driver.renderHumanCallBody` 渲染的是 ``grep -q '^## 人的裁定' tasks/<id>.md && echo ruled``，两个方向都取值，AC1 的 `p-genuine` 臂就是钉它，防止本任务用「永不报 pass」蒙过判据。

**只读纪律不放宽**：不写 `status`、不删标记、不改被误报任务的任务体。那条任务体里的检查本身写反了（它导出的结论是「仍停着」），由人按 `quay:quay-recover-dispatch` 改写成读裁定面——解停仍是人/manager 的动作。

## AC

- [x] AC1 判据探针（改前红、改后绿，同一个探针）：`node --no-warnings --experimental-strip-types .quay/ac1060-falsifiability-probe.mjs`（执行体见下节，逐字）exit 0，末行 JSON 为 `{"inverted":"not-evaluated","genuineBeforeRuling":"unpark-still-blocked","genuineAfterRuling":["p-genuine"],...}`：反转命令 `grep -qE ^[*][*]PARKED … && echo still-parked` **不在** `entries`、状态为 `not-evaluated`；同一 run 里生产方真实形状（`grep -qE ^##.人的裁定 … && echo ruled` + `输出 \`ruled\``）在裁定写入前是 `unpark-still-blocked`、写入后是 `unpark-passed` 且进 `entries`。**改前**同一探针 exit 1，报 `p-inverted: a command whose exit 0 IS the still-parked state is reported unpark-passed (output="still-parked\n\n")`（2026-12-25 主检出实跑，已记入 Evidence）⇒ 判据能取假。
- [x] AC2 四态与分区不变（⛔ 不新增态、⛔ 不靠「永不报 pass」满足 AC1）：同一 fixture run 断言 `counts` 的键恰为四个既有取值、`sum(counts) === parked_total`、且 `unpark-passed + unpark-still-blocked ≥ 1`（确实判定过至少一条声明）。
- [x] AC3 生产载体上绿（真板，不是 fixture）：`node --experimental-strip-types plugin/scripts/needs-human-parking-recheck.ts --root . --json` 落出的 `.quay/needs-human-parking-recheck.json` 经 AC-1060 的 criterion 复跑 **exit 0**，贴出 `{"unparkPassed":N,"judged":M,"clearedArmGreen":true}` 且 `M ≥ 1`；同一次读数里 `gap-meta-rundraftcommitmentreadingpass` 以 `not-evaluated` **具名**出现并贴出它的 note。改前同一 criterion 在同一板上 exit 1（Finding 里的 UNMET 行）⇒ 红绿成对、不是夹具自证。
- [x] AC4 机件复用（位置判定，非注释）：`grep -cE '\b(spawnSync|execFileSync)\(' plugin/scripts/needs-human-parking-recheck.ts` = 0 且 `grep -cE '^\s*import .*child_process' plugin/scripts/needs-human-parking-recheck.ts` = 0（第二次执行值得走 `runAcceptanceCapture`），并在同一次 run 里验证 write-capable 声明仍被 `judgeCriterionCapability` 在**两次**执行之前拒绝（现有 AC2(f) 的 canary 臂仍绿即为证）。
- [x] AC5 只读纪律未放宽：AC3 的 run 之后 `sha256sum tasks/gap-meta-rundraftcommitmentreadingpass.md` 与 run 前逐字相同（run 前基线 `5c7b72db2d8693fd749eca326f130eb369ed899c3777bba35964f398c7c07bde`）、`grep -c '^\*\*PARKED\*\*' tasks/gap-meta-rundraftcommitmentreadingpass.md` 仍 = 1（⛔ 不删标记、⛔ 不写 status、⛔ 不改任务体）。
- [x] AC6 测试钉双向且既有臂不回归：`node --no-warnings --experimental-strip-types --test plugin/test/needs-human-parking-recheck.test.mjs` exit 0，新增 `AC2(n)`（反转命令 ⇒ `not-evaluated` / 生产方真实形状 ⇒ `unpark-passed`，两臂同一 run），AC2(a)-(m) 全绿。

## 判据探针（AC1/AC2 的执行体，逐字保存为 `.quay/ac1060-falsifiability-probe.mjs`）

```js
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
const { scanParkedUnpark } = await import(new URL("../plugin/scripts/needs-human-parking-recheck.ts", import.meta.url));
const root = fs.mkdtempSync(path.join(os.tmpdir(), "unpark-falsifiable-"));
const mk = (id, declaration) => ["---", `id: ${id}`, `title: fixture ${id}`, "status: ready", "---", "", "**PARKED**（2026-12-25, fixture — the blocking record is still in force）", "", "## Proposal", "", "Fixture body for the falsifiability arm of the body-PARKED reader (well over forty non-whitespace characters).", "", "## Unpark", "", declaration, ""].join("\n");
const invId = "p-inverted";
const genId = "p-genuine";
const invDecl = `- **unpark 检查（只读、可直接跑）**：\`grep -qE ^[*][*]PARKED tasks/${invId}.md && echo still-parked\``;
const genDecl = `- **unpark 检查（只读、可直接跑）**：\`grep -qE ^##.人的裁定 tasks/${genId}.md && echo ruled\` —— 输出 \`ruled\` 即表示裁定已写进任务体`;
const bad = [];
try {
  fs.mkdirSync(path.join(root, "tasks"));
  const invFile = path.join(root, "tasks", `${invId}.md`);
  const genFile = path.join(root, "tasks", `${genId}.md`);
  fs.writeFileSync(invFile, mk(invId, invDecl));
  fs.writeFileSync(genFile, mk(genId, genDecl));
  const first = scanParkedUnpark(root, { timeoutMs: 10000 });
  const inv = first.tasks.find((t) => t.id === invId);
  const gen = first.tasks.find((t) => t.id === genId);
  if (inv.state === "unpark-passed") bad.push(`${invId}: a command whose exit 0 IS the still-parked state is reported unpark-passed (output=${JSON.stringify(inv.output)}) — the pass cannot be falsified`);
  else if (inv.state !== "not-evaluated") bad.push(`${invId}: expected not-evaluated (no verdict obtainable), got ${inv.state}`);
  if ((first.entries || []).some((e) => e.id === invId)) bad.push(`${invId}: still in the actionable entries`);
  if (gen.state !== "unpark-still-blocked") bad.push(`${genId}: before the ruling the genuine check must read unpark-still-blocked, got ${gen.state}`);
  fs.appendFileSync(genFile, "\n## 人的裁定\n\n- 2026-12-25 人裁定：解除停放，可以续做（fixture）。\n");
  const second = scanParkedUnpark(root, { timeoutMs: 10000 });
  const gen2 = second.tasks.find((t) => t.id === genId);
  if (gen2.state !== "unpark-passed") bad.push(`${genId}: a check that passes on the marker-stripped copy AND today must be reported — got ${gen2.state}`);
  if (!(second.entries || []).some((e) => e.id === genId)) bad.push(`${genId}: missing from actionable entries`);
  const keys = Object.keys(second.counts);
  if (keys.length !== 4) bad.push(`counts must stay four states, got ${keys.join(",")}`);
  const sum = Object.values(second.counts).reduce((a, b) => a + b, 0);
  if (sum !== second.parked_total) bad.push(`counts must partition parked_total: sum=${sum} parked_total=${second.parked_total}`);
  if ((second.counts["unpark-passed"] || 0) + (second.counts["unpark-still-blocked"] || 0) < 1) bad.push("the arm judged no declared check — blanket suppression satisfies nothing");
  if (bad.length) { console.error(`UNMET: ${bad.join(" | ")}`); process.exit(1); }
  console.log(JSON.stringify({ inverted: inv.state, genuineBeforeRuling: gen.state, genuineAfterRuling: second.entries.map((e) => e.id), counts: second.counts }));
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
```

## DoD

- **真落地**：AC-1060 的 criterion 在**生产载体**上 exit 0——该载体是每轮活消费者 promotion-driver（`scanParkingBoard → writeParkingReading`）写出的那份，而不是只在夹具上成立；同一条 criterion 在改前（模块与载体都改前）exit 1 的对照已贴在 Finding/Evidence 里。夹具两臂是必要不充分，⛔ 不是落地。
- **修的是既有读取器**：`checkParkedOne` 的 pass 谓词多一条可证伪前提；⛔ 不新建并行探测器、⛔ 不新增第五态、⛔ 不把「读不懂/取不到判定」映射成 `unpark-still-blocked`（硬规则 3b）。
- **解停动作仍归人**：被误报的任务体及其声明检查未由本任务改写；它的续做走 `quay:quay-recover-dispatch`（人裁定），标记删除与 status 翻转仍是人/manager 的动作。
- **门与套件**：`plugin/test/needs-human-parking-recheck.test.mjs` 全绿，且 `scripts/test.sh --for-task gap-ac1060-unpark-passed-must-survive-marker-removal`（scoped 静态检查分层）通过后落地。

## Touches
- `plugin/scripts/needs-human-parking-recheck.ts`
- `plugin/test/needs-human-parking-recheck.test.mjs`
- `plugin/scripts/task-file-bypass-check.ts`
- `tasks/gap-ac1060-unpark-passed-must-survive-marker-removal.md`

## Evidence

- 改前判据红（2026-12-25，主检出，`node -e` 逐字跑 AC-1060 的 criterion）：`UNMET: 1 unpark-passed report(s) whose own command cannot tell blocked from unblocked: gap-meta-rundraftcommitmentreadingpass: declared unpark check exits 1 on a copy with the PARKED marker removed, yet the arm reports unpark-passed (command: grep -q '^\*\*PARKED\*\*' tasks/gap-meta-rundraftcommitmentreadingpass.md && echo still-pa)`，`EXIT=1`。
- 改前载体读数（`.quay/needs-human-parking-recheck.json`，`at=2026-12-24T20:28:51.911Z`）：`counts={unpark-passed:1, unpark-still-blocked:1, no-unpark-check:2, not-evaluated:0}`，`entries[0]={id:"gap-meta-rundraftcommitmentreadingpass", command:"grep -q '^\\*\\*PARKED\\*\\*' tasks/gap-meta-rundraftcommitmentreadingpass.md && echo still-parked", exitCode:0, output:"still-parked\n\n", state:"unpark-passed"}`。
- 改前探针红（上面 §判据探针 的执行体，同一主机实跑）：`UNMET: p-inverted: a command whose exit 0 IS the still-parked state is reported unpark-passed (output="still-parked\n\n") — the pass cannot be falsified | p-inverted: still in the actionable entries`，`EXIT=1`——两条 UNMET 都只落在反转臂上，`p-genuine` 的两臂当时已通过 ⇒ 探针测的正是本缺陷，不是别的。
- 任务体基线（AC5 用）：`sha256(tasks/gap-meta-rundraftcommitmentreadingpass.md)=5c7b72db2d8693fd749eca326f130eb369ed899c3777bba35964f398c7c07bde`，`grep -c '^\*\*PARKED\*\*'` = 1。

## Delivery

该轴仍暗,理由:本任务只改一个既有只读读取器的 pass 谓词及其单测，不新增模块/依赖边，L_D/L_G 结构面与改前相同，本 worker 会话未取得新的 archguard 读数。

### Verification (2026-12-25, worktree gap-ac1060-unpark-passed-must-survive-marker-removal)

- AC1/AC2: `.quay/ac1060-falsifiability-probe.mjs`（逐字取自任务体）在构造工作树 exit 0，末行 `{"inverted":"not-evaluated","genuineBeforeRuling":"unpark-still-blocked","genuineAfterRuling":["p-genuine"],"counts":{"unpark-passed":1,"unpark-still-blocked":0,"no-unpark-check":0,"not-evaluated":1}}`；四态键数 4、`sum(counts)===parked_total`、`unpark-passed+unpark-still-blocked=1 ≥ 1`。
- AC3: 在合并 develop 后的构造工作树跑 `node --experimental-strip-types plugin/scripts/needs-human-parking-recheck.ts --root . --json` 落出 `.quay/needs-human-parking-recheck.json`（counts `{"unpark-passed":0,"unpark-still-blocked":1,"no-unpark-check":2,"not-evaluated":1}`，`gap-meta-rundraftcommitmentreadingpass` 具名为 `not-evaluated`，note 点名「on a copy with every line-start **PARKED** line removed it exited 1」），随后 AC-1060 的 criterion 在同一根 exit 0：`{"unparkPassed":0,"judged":1,"clearedArmGreen":true}`。同一判据对生产板（主检出 `tasks/`，3782 个任务文件，`--root /data/home/yale/work/quay --json` 只读）得到的同形读数亦 criterion exit 0（`judged=1`），故不是夹具自证。注意：载体由本会话调用同一读数落盘；落地后每轮 promotion-driver 的 `writeParkingReading` 会重写同一路径。
- AC4: `grep -cE '\b(spawnSync|execFileSync)\(' plugin/scripts/needs-human-parking-recheck.ts` = 0；`grep -cE '^\s*import .*child_process'` = 0；第二次执行仍走 `runAcceptanceCapture`，且在 `judgeCriterionCapability` 放行之后；AC2(f) canary 臂在同一套件内仍绿。
- AC5: 主检出 `sha256sum tasks/gap-meta-rundraftcommitmentreadingpass.md` = `5c7b72db2d8693fd749eca326f130eb369ed899c3777bba35964f398c7c07bde`（与 run 前基线逐字相同），`grep -c '^\*\*PARKED\*\*'` = 1，`status: needs-human` 未动。
- AC6: `node --no-warnings --experimental-strip-types --test plugin/test/needs-human-parking-recheck.test.mjs` → `tests 35 / pass 35 / fail 0`，新增 AC2(n) 双绿（反转命令 ⇒ not-evaluated 且不入 entries；生产方真实形状 ⇒ 裁定前 unpark-still-blocked、裁定后 unpark-passed），AC2(a)-(m) 全绿。
- 门: `scripts/test.sh --for-task gap-ac1060-unpark-passed-must-survive-marker-removal --allow-thin` 首次红于 `task-file-bypass-check`（新增的 temp-root `tasks/<id>.md` 副本写入被粗粒度位置探测器记为新 bypass）⇒ 按既有 disposition（workflow-journal.ts / shell-exec-bench.ts 同族）在 `plugin/scripts/task-file-bypass-check.ts` 的 ALLOWLIST 里显式登记 `expected: 1` 与理由（写的是 `mkdtempSync` 临时根、⛔ 不是 live store），并把该文件加入本任务 `## Touches`；重跑 `--gate` PASS（`no new task-file bypass — 46 hit(s)`），scoped 门转绿。
