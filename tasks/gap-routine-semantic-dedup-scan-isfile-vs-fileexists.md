---
id: gap-routine-semantic-dedup-scan-isfile-vs-fileexists
title: "semantic-dedup-scan: Same `try { return fs.statSync(p).isFile() } catch
  { return false }`; the name fileExists misstates the predicate (regular-file
  test) and red-on-omission-audit"
status: ready
labels:
  - gap
  - routine-filed
  - semantic-dedup-scan
parent: null
children: []
extra: {}
---
## Finding
Same `try { return fs.statSync(p).isFile() } catch { return false }`; the name fileExists misstates the predicate (regular-file test) and red-on-omission-audit.ts:68 is NOT a member (it is existsSync on a joined path).

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797437202012` · ts `2026-12-16T16:06:42.012Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|isfile-vs-fileexists`
- 观测符号：`isFile`、`fileExists`
- 涉及文件：
- `plugin/scripts/archguard-runner.ts:238`
- `plugin/scripts/capability-catalog.ts:256`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
merge

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|isfile-vs-fileexists` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-16T16:06:42.012Z

## 处置（disposition）

复核结论：**成立**（kind `byte-identical-body` / verdict `real-duplication`）。两处具名 helper 的函数体逐字相同：
`archguard-runner.ts#isFile` 与 `capability-catalog.ts#fileExists`。finding 的三条附带判断逐条复核：

- `red-on-omission-audit.ts:68` **不是成员** —— 确认其 body 是 `fs.existsSync(path.join(root, rel))`，谓词不同，本任务不动它。
- `fileExists` 这个名字**确实与谓词不符** —— `existsSync` 对目录、对悬空符号链接都答 true，而函数体答的是「是不是 regular file」。
- 处置动作 = **merge**（同 Requested action）：一个实现，两个调用方。

修复（任务分支 commit `6a2ae6d08`）：

- 唯一实现落在**既有** plugin-tree 叶子 `plugin/scripts/fs-path.ts`（该文件已是同类 finding 的共享谓词正本，无新增脚本 ⇒ capability-catalog 无需新声明），命名 `isRegularFile(p: string): boolean` —— 名字说出谓词，而不是像 `fileExists` 那样说出一个不存在的存在性判定。
- 两个私副本删除，改为 import：`archguard-runner.ts`（3 个调用点 `isFile` → `isRegularFile`）、`capability-catalog.ts`（5 个调用点 `fileExists` → `isRegularFile`）。
- ⛔ 未动 inline 同形谓词（`suite-bucket-select.ts` / `suite-evidence-report.ts` / `packages/quay/src/kernel/glob-expand.ts` 等 `filter`/箭头体内的 `try { return fs.statSync(p).isFile() } catch { return false }`）：它们是**调用位置的谓词**，不是重复声明，且不在本 finding 的主体文件里 —— 一并改动会把本任务扩成一次跨文件重构。
- 防复发：`plugin/test/fs-path.test.mjs` 新增 ③ POSITION —— 以**声明级**正则（参数名 backref，改名也命中）断言扫描面（`plugin/scripts/` + 每个 `packages/*/src/`）内只有 `plugin/scripts/fs-path.ts` 声明该 body，出现第三份即红并**点名文件**；另加行为臂（目录 / 悬空符号链接 / 缺路径 / 不可解析路径均为 false，指向常规文件的符号链接为 true）。
- `plugin/scripts/capability-catalog-declarations.json` 的 `fs-path.ts` QUESTION 补记第二条共享谓词（不漏记一条能力）。

实跑读数（任务 worktree 内）：

- `node --test plugin/test/fs-path.test.mjs` → `tests 5 / pass 5 / fail 0`。
- **负控制**：向 `plugin/scripts/` 注入一份改名副本（`fileExistsAgain`, 参数名 `abs`）后重跑同一测试 → ③ 红，输出 `declarations found: ["plugin/scripts/fs-path.ts","plugin/scripts/zz-negative-control-tmp.ts"]`；删除该临时文件后复绿（证明该判据能取假，不是恒真臂）。
- `node --experimental-strip-types plugin/scripts/capability-catalog.ts` → exit 0，`summary: 474 scripts | 474 declared | 0 unclassified | 467 ship`。
- `node --test plugin/test/capability-catalog.test.mjs` → 18 pass / 0 fail；`node --test plugin/test/archguard-structural-gate-fan-in.test.mjs` → 12 pass / 0 fail；`node --test plugin/test/git-lens-selfcheck.test.mjs` → 3 pass（archguard-runner 的新 import 在该测试的 derived closure 里被自动覆盖）。
- `registry-bare-filename-scan.ts --check` → PASS（无 bare-pinned 死集命中）。

ADR-007 暗轴记录：
该轴仍暗,理由:本次是同一 plugin leaf 内的重复谓词合并（L_D/L_G 依赖结构层未被本变更触及），没有可比的真实结构读数可取，故不虚报 cycles=0 之类的数字。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `isfile-vs-fileexists`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797437202012`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/archguard-runner.ts`
- `plugin/scripts/capability-catalog.ts`
- `plugin/scripts/fs-path.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/test/fs-path.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-isfile-vs-fileexists.md`
