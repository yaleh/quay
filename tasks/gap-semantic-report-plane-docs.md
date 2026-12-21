---
id: gap-semantic-report-plane-docs
title: 补齐 semantic/report 两平面的 help、profiles 注释与 docs 正本指针
status: ready
labels:
  - gap
parent: null
children: []
extra:
  goal: GOAL-923
  schema: execution
depends_on:
  - gap-semantic-report-roles-carrier
  - gap-semantic-extractor-role
  - gap-report-synthesizer-role
  - gap-model-batch-inventory
  - gap-report-promotion-single-rule
  - gap-profiles-upgrade-roles
  - gap-semantic-coldstart-plane-provenance
goal_ac: AC-1016
---
## Proposal

GOAL-923 S6：角色分离后需要一份可读的文档面，让 operator 知道 `semantic-extractor` / `report-synthesizer` 的定位、`semantic status` / `report status` / `driver status --all` 的控制面关系，以及「Phase 1 不合并、不 raw LLM」的边界。本任务只更新 help、profiles 注释与 `docs/references/`，⛔ 不把清单复制进 `CLAUDE.md`（该文件只放指针）。

## Plan

1. 更新 `packages/quay/src/cli/help.ts`：`quay semantic` 与 `quay report` 的帮助文本点名 `semantic-extractor` / `report-synthesizer`；`quay driver status --all` 说明 semantic/report 只读投影。
2. 更新 `plugin/.quay/profiles.yml` 与 `packages/quay/src/init.ts` 的注释：解释 `llm-default` 是 batch job profile，不是任务执行 profile；说明 Phase 1 不合并/不 raw。
3. 新增 `docs/references/semantic-report-planes.md`：两平面的 job/role/载体/控制面/晋升规则；引用正本文件，不复制命令清单。
4. 若新增 plugin script 需要声明，更新 `plugin/scripts/capability-catalog-declarations.json`；包内模块不需要。
5. ⛔ 不修改 `CLAUDE.md` 的清单；如必须加一句，只加指针。

## Acceptance Criteria

- [x] `node -e "const fs=require('fs');const h=fs.readFileSync('packages/quay/src/cli/help.ts','utf8');for(const s of ['semantic status','report status','semantic-extractor','report-synthesizer'])if(!h.includes(s)){console.error('missing '+s);process.exit(1)}"` exit 0。
- [x] `node -e "const fs=require('fs');const d=fs.readFileSync('docs/references/semantic-report-planes.md','utf8');for(const s of ['semantic-extractor','report-synthesizer','semantic status','report status'])if(!d.includes(s)){console.error('missing '+s);process.exit(1)}"` exit 0。

## DoD

- [x] help、profiles 注释、`docs/references/semantic-report-planes.md` 三处都说明两个 job role 与控制面；没有把清单复制进 CLAUDE.md。
- [x] 文档中的路径/命令都能在仓库里解析；没有与代码矛盾的 role 名。
- [x] 不改变生产行为；不新增 driver kind；不引入 raw LLM。

## Touches

- packages/quay/src/cli/help.ts
- packages/quay/src/init.ts
- packages/quay/src/init/profiles-carrier.ts
- plugin/.quay/profiles.yml
- docs/references/semantic-report-planes.md
- plugin/scripts/capability-catalog-declarations.json
- plugin/test/quay-init-characterization.test.mjs
- tasks/gap-semantic-report-plane-docs.md

## Evidence

- AC1 → exit 0（工作树内实跑）：`node -e "...help.ts..."` 对 `packages/quay/src/cli/help.ts` 的四个词条
  （`semantic status` / `report status` / `semantic-extractor` / `report-synthesizer`）全部命中，
  落点 = 本任务提交 bb8f48219 的 `help.ts` 两段 `── JOB / ROLE / CONTROL PLANE ──` 小节（:1135 / :1268）。
- AC2 → exit 0（工作树内实跑）：`docs/references/semantic-report-planes.md` 四个词条全部命中；
  该文件 146 行，仅引用路径与命令，不复制命令清单。
- DoD1 → `plugin/.quay/profiles.yml` 的 `llm-default:` 头注释与 `roles:` 段各加一段身份说明并指向
  `docs/references/semantic-report-planes.md`；`packages/quay/src/init.ts` 的 `upgradeProfilesCarrier`
  注释同语义。`git diff develop...HEAD --stat -- CLAUDE.md` 为空 ⇒ 未把清单复制进 CLAUDE.md。
- DoD2 → 文档引用的全部路径逐个 `[ -e ]` 实测存在（12/12），含 `profile-roles.ts` /
  `semantic-warmup-carriers.ts` / `report-run-store.ts` / `model-batch-inventory.ts` / `report/` /
  `semantic/`；命令 `quay semantic warmup status` / `quay report status` / `quay report latest` /
  `quay driver status --all` 均在 `help.ts` 与 `cli/*.ts` 内可解析。role 名对照
  `packages/quay/src/core/profile-roles.ts:21/86`（`semantic-extractor` / `report-synthesizer`），
  无矛盾。
- DoD3 → 本任务 diff 只含注释与文档（`help.ts` 字符串、`init.ts` / `init/profiles-carrier.ts` /
  `profiles.yml` 注释、新增 `docs/references/semantic-report-planes.md`），无控制流改动；
  `driver-kinds.ts` 键集仍为 `promotion/worker/outer/quality/meta/goal`（未新增 kind）；未引入 raw LLM /
  HTTP completion provider。
- 红→绿①（上一轮）：scoped 门首跑红在 `packages/quay/test/init.test.mjs`
  「profiles carrier: the inline template IS the shipped carrier byte-for-byte」——`profiles.yml` 的两处
  注释改动没有同步进 `packages/quay/src/init/profiles-carrier.ts` 的 `SHIPPED_PROFILES_TEMPLATE`
  （单一正本 + 可执行不变量，正是该测试存在的理由）。已同步两处注释；实测
  `generateProfilesContent("quay") === readFileSync(plugin/.quay/profiles.yml)` **equal: true**
  （两侧均 3846 字节）。
- 红→绿②（本轮，真因）：suite 红在 `plugin/test/quay-init-characterization.test.mjs` 的
  `.quay/profiles.yml moved.`——该文件按设计**哈希钉住** init 的 closed-set 输出，而本任务改的正是被
  发射的 `profiles.yml`（模板 + 镜像同步），所以那一行必须随改动一起重锚。实测复现：
  `node --test plugin/test/quay-init-characterization.test.mjs` → actual `90250ad7…` vs pinned
  `c993dd46…`。按文件自己的约定（"Re-anchoring after an INTENTIONAL change is a one-line, reviewable
  edit to the table below"）把该行重锚为 `90250ad7…` 并写清理由；重跑 4/4 pass。
  **交叉核对（"定向重锚"而非"整表刷新"的判据）**：`git diff develop...HEAD -- plugin/.quay/profiles.yml`
  去掉注释行后为空 ⇒ 只移动了注释行、YAML 键值零变化；其余五个 surface 文件哈希不变。
- L_G：该轴仍暗,理由:纯文档/注释任务，未改动模块依赖图（`packages/**` 只加帮助文本与注释），
  L_D/L_G 无增量可读；本任务的验证据点是文档可解析性与角色名一致性，不是架构读数。

## Blocker

**2026-12-21T13:56:26.791Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: .quay/profiles.yml moved. [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/quay-init-characterization.test.mjs,plugin/test/quay-init-characterization.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：0e311576-bc95-45da-94d5-b203e7909a25