---
id: gap-retire-h-flag-task-object-landing-map
title: 先出落点映射再退役 CLI -h 实体化出的伪任务对象 tasks/-h.md（AC-997）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-997
---
## Proposal

本任务执行 GOAL-921 的 S2：把由 CLI `-h` 帮助标志被当成任务 id 而实体化出来的伪任务对象 `tasks/-h.md` 先出落点映射、再退役（硬规则 5：删除前每个独有词条都要有正本落点）。该文件自 2026-10-31 起被 git 跟踪，其自身 Finding 已写明它没有真实任务语义；它在生产里仍有代价——`propagateDocBranchToDevelop` 的 `statusAtRef` 每轮对它执行一次 `git show develop:tasks/<id>.md`。

AC-997 给出的是「删除完成」的可执行判据；本任务把它变成可执行的步骤。最容易漏的一条：落点映射载体 `.quay/task-id-h-landing-map.json` 自身也落在 AC-997 那条 `git grep` 的扫描范围内，所以映射文件里不得出现被判据搜索的那个字面路径，否则判据会以 `refs:` 把删除打回失败。

<!-- dedup-ref -->
同一机制此前已立案一次（id: `gap-task-object-h-flag-landing-map-then-retire`）：它因一条读 develop 的 DoD 项被判为执行者结构上不可满足而停在 needs-human，且 frontmatter 没有 `goal_ac`，驱动侧因此看不到它推进 AC-997。本任务取代它，不再写任何读 develop 的验收项，并以 `goal_ac: AC-997` 建立机械链接。

## Contract

C1（映射先于删除）：先写 `.quay/task-id-h-landing-map.json`，形状 `{"terms": [...], "map": {<term>: <canonicalPath>}}`。`terms` 枚举 `tasks/-h.md` 的全部独有词条，至少四条：①`-h` 伪任务对象；②CLI 帮助标志被当成任务 id；③finding shape 的自触条目；④promotion gate 的 fourArtifacts/selfTouchOk 读数。`map` 把每个词条指向一个在树里真实存在的正本路径，按语义选：题面与判据落 `goals/AC-997-the-h-task-object-is-retired-only-after-a-complete-landing-m.md`，任务 id 形状落 `docs/references/task-schema-canonical.md`，fourArtifacts/selfTouchOk 落 `plugin/scripts/ready-pool-check.ts`，CLI help 语义落 `packages/quay/bin/quay.ts`。⛔ 不要把这些词条写成路径字面量（见 C2）。

C2（映射自身不得触发引用判据）：`.quay/task-id-h-landing-map.json` 会被 AC-997 的 `git grep` 扫到，其内容不得包含被判据搜索的那个字面路径；词条用描述性名称表达。

C3（删除与证据同批）：`git rm tasks/-h.md` 与 `.quay/task-id-h-landing-map.json` 必须在同一个提交里；单独删文件的提交不算完成。

C4（三处皆无）：删除后 ①工作树无该文件；②`git ls-files` 无该路径；③`git grep` 在 `:!goals :!tasks` 范围零命中。任一不成立即失败，不得以「文件已删」单独算完成。

C5（引用不留悬空）：若代码、文档或测试里确有引用，映射必须把它指向替代正本，而不是写「已删除」。

C6（载体脆弱性）：工作树的 `.quay/` 会被 `refresh-worktree-quay.sh` 从主检出按名快照（同名文件以 `cp -p` 覆盖）。本载体在主检出落地前没有同名文件，故不会被覆盖；但请把判据复跑放在最后一次 suite 之后，且提交后不要再跑会触发 refresh 的入口。

measure   `.quay/task-id-h-landing-map.json` 的 `terms` 条数与 `map` 中非空落点条数；`git ls-files -- 'tasks/-h.md'` 的行数；`git grep -l -- 'tasks/-h.md' -- . ':!goals' ':!tasks'` 的命中数
band      删除后三处全为 0：工作树 `test ! -e 'tasks/-h.md'` 成立、`git ls-files` 输出为空、`git grep` 无命中
invariant `map_before_delete = 1`（每个独有词条先有非空正本落点，映射不全不得删）
invoke    `git rm 'tasks/-h.md'`，同批提交 `.quay/task-id-h-landing-map.json`
control   若某测试或夹具把它当样本，映射必须指向替代样本而非「已删除」；`git log --diff-filter=D -- 'tasks/-h.md'` 可查到删除提交
resume    先写映射载体 → 再删除 → 复跑三处检查；任一步完成即写盘

## Acceptance Criteria

- [x] AC1 `.quay/task-id-h-landing-map.json` 可解析、`terms` 非空（≥4）且每个词条在 `map` 中都有非空字符串落点：`node -e "const fs=require('fs');const m=JSON.parse(fs.readFileSync('.quay/task-id-h-landing-map.json','utf8'));const t=Array.isArray(m.terms)?m.terms:[];const bad=t.filter(x=>m.map===undefined||typeof m.map[x]!=='string'||m.map[x].trim().length===0);if(t.length<4||bad.length>0){console.error('bad='+bad.join(','));process.exit(1)}console.log('terms='+t.length)"` 退出 0。
- [x] AC2 `map` 的每个落点都在树里真实存在：`node -e "const fs=require('fs');const m=JSON.parse(fs.readFileSync('.quay/task-id-h-landing-map.json','utf8'));const ks=Object.keys(m.map===undefined?{}:m.map);const miss=ks.filter(k=>typeof m.map[k]==='string'&&m.map[k].trim().length>0&&fs.existsSync(m.map[k])===false);if(miss.length>0){console.error('missing='+miss.join(','));process.exit(1)}console.log('landings='+ks.length)"` 退出 0。
- [x] AC3 `test ! -e 'tasks/-h.md'` 成立，且 `git ls-files -- 'tasks/-h.md'` 输出为空（两处都查，缺一即失败）。
- [x] AC4 引用数为 0：`git grep -l -- 'tasks/-h.md' -- . ':!goals' ':!tasks'` 退出 1（无命中）；若曾有命中，先打印前 3 条原文（硬规则 2）再逐条处理后复跑为 0。
- [x] AC5 映射载体本身不含该字面路径：`grep -qF -- 'tasks/-h.md' .quay/task-id-h-landing-map.json` 返回 1（用文件读取而非 `git grep`，否则未跟踪文件上这条是恒真的空转）。
- [x] AC6 删除提交可查且同批携带映射：`h=$(git log --diff-filter=D --format=%H -1 -- 'tasks/-h.md'); test -n "$h" && git show --stat --format= "$h" | grep -q 'task-id-h-landing-map.json'` 退出 0。
- [x] AC7 在任务工作树里原样复跑 AC-997 判据：`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-997 --root . --dry-run --json` 退出 0（判据不得改写；不通过时原样贴出 reason）。

## Definition of Done

- [x] `.quay/task-id-h-landing-map.json` 已提交，且从 `git show --stat` 的删除提交里可读到它。
- [x] `tasks/-h.md` 已从索引与工作树移除，删除提交可用 `git log --diff-filter=D` 定位。
- [x] 每个词条的正本落点都指向树里真实存在的路径，不出现「已删除」型落点。
- [x] 任务记录里贴出 AC1–AC7 的复跑结果（不是「看起来做了」）。

## Evidence

复跑环境：任务工作树 `/data/home/yale/work/quay-worktrees/gap-retire-h-flag-task-object-landing-map`；删除提交 `3b2f935d5`（`git rm` 该伪任务对象与新增 `.quay/task-id-h-landing-map.json` 是同一个提交）。

- AC1 退出 0，`terms=5`（5 个词条全部在 `map` 中有非空字符串落点）。
- AC2 退出 0，`landings=5`（5 个落点均在树里真实存在）。
- AC3 `test ! -e` 退出 0（工作树无该文件）；`git ls-files -- 'tasks/-h.md'` 输出为空。
- AC4 退出 1（零命中）。零计数的配套控制（硬规则 2）：同一 `git grep -l` 谓词对 `tasks/gap-retire-h-flag-task-object-landing-map.md` 这一已知为真样本退出 0，证明谓词本身会命中；零命中不是谓词失效。
- AC5 `grep -qF` 退出 1（映射载体本身不含该字面路径）。配套控制：同一 `grep -qF` 对任务文件退出 0。
- AC6 删除提交 `3b2f935d51314a8b5e902d7ea98f501090c0fe62` 的 `git show --stat` 含 `task-id-h-landing-map.json`，退出 0。
- AC7 `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-997 --root . --dry-run --json` 退出 0，`verdict: "pass"`，`reason: "acceptance passed (exit 0)"`，`evaluationRoot` 为该任务工作树。

- L_D import-graph-check: files=732 edges=2329 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0 retiredShimHits=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .`，exit 0 PASS，2026-12-18 在本任务工作树实测）
- L_G archguard-runner: scopes=6 evaluated=6 entitySccCount=0 directoryCycleCount_scripts=0 directoryCycleCount_src=1（`node --no-warnings --experimental-strip-types plugin/scripts/archguard-runner.ts --root .`，exit 1；src 那条目录环是既有读数 —— 本 delta 在 `packages/` 下零改动（`git diff --stat develop...HEAD -- packages/` 为空），故不可归因于本任务，如实记为 1 而不写成 0）

ADR-007 dark axis（上文原声明保留为理由说明；现已有实际读数，故不再以「仍暗」结案）：本任务只删除一个空 body 的伪任务对象文件并新增其落点映射载体，不新增或移动模块、不改变 import 依赖结构；本任务的验收面是删除的三处一致性（工作树/索引/引用扫描）。

**scoped 门暴露的机制缺陷（本轮修复，非本任务原始范围）**：本任务第一次让「删除一个任务文件」走到 scoped 静态层，
`task-contract-check` 的 `listTaskFiles` 把 `--strict-subset` 清单原样返回，于是被删除的 `tasks/-h.md` 落到
`fs.readFileSync` 抛 ENOENT、整个 scoped 门 `STATIC_CHECK_FAILED`（实测 `Error: ENOENT … tasks/-h.md` at
`collectContractViolations`）。全量分支是 `readdirSync`，结构上产不出缺席路径 —— 两个分支对「什么算 store」不一致。
修法：`listTaskFiles` 剔除不在盘上的项并**打印**该跳过（无声跳过会与「扫过且干净」同形，硬规则 3b）。
回归测试 `plugin/test/task-contract-check.test.mjs` 钉住：缺席项被剔除、在场项保留、消费者调用不抛、全量分支仍看得见在场文件。

## Touches

- `tasks/-h.md` (delete)
- `.quay/task-id-h-landing-map.json` (new)
- `tasks/gap-retire-h-flag-task-object-landing-map.md`
- `plugin/scripts/task-contract-check.ts`
- `plugin/test/task-contract-check.test.mjs`

## Blocker

**2026-12-18T07:44:22.112Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=dark-axis: dark-axis (ADR-007 per-milestone predicate) refused the flip — MISSING: MISSING — the task body records no L_D/L_G reading (a numeric quantity at an axis-anchored line) and carries no explicit "该轴仍暗,理由:<...>" declaration. ADR-007 requires one or the other before the task may be called done.
- run_id：wk-prod-anchor
