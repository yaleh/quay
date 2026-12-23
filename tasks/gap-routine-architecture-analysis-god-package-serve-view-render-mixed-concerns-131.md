---
id: gap-routine-architecture-analysis-god-package-serve-view-render-mixed-concerns-131
title: "architecture-analysis: serve-render.ts is 1310 lines / 41 exports mixing
  four responsibilities its own symbol list separates cleanly — markdown
  rendering (renderMarkdown 605, inlin"
status: ready
labels:
  - gap
  - routine-filed
  - architecture-analysis
parent: null
children: []
extra: {}
---
## Finding
serve-render.ts is 1310 lines / 41 exports mixing four responsibilities its own symbol list separates cleanly — markdown rendering (renderMarkdown 605, inlineMarkdown 731, linkifyEntities), HTML shell/table helpers (tableWrap 63, escapeHtml), three CSS theme blocks (pageStyles 78, modernistStyles, detailStyles, shellStyles) and pagination (DEFAULT_PAGE_SIZE) — inside serve/view, the package with repo-max fanIn 573 / fanOut 200 / 90 entities / cycleCount 0; it is the last unexecuted step of the roadmap recorded by done task gap-routine-architecture-analysis-god-package-serve-view-fanin-516 ('finally serve-render.ts page chrome').

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798026681094` · ts `2026-12-23T11:51:21.094Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-package-serve-view-render-mixed-concerns-1310-lines`
- 观测符号：`renderMarkdown`、`inlineMarkdown`、`tableWrap`、`pageStyles`、`modernistStyles`、`shellStyles`、`escapeHtml`、`linkifyEntities`
- 涉及文件：
- `packages/quay/src/serve/view/serve-render.ts:605`
- `packages/quay/src/serve/view/serve-render.ts:731`
- `packages/quay/src/serve/view/serve-render.ts:63`
- `packages/quay/src/serve/view/serve-render.ts:78`
- kind：`god-package`
- verdict：`confirmed`

## Requested action
extract serve/view/markdown.ts (renderer + inline/linkify) and serve/view/styles.ts (theme CSS consts) leaving serve-render.ts as page chrome, then re-run the directory-cycle guard and archguard get_package_metrics on 26b300e9 to show serve/view fanOut drops without adding a package with a new inbound/outbound pair.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-package-serve-view-render-mixed-concerns-1310-lines` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-23T11:51:21.094Z

## Disposition

### 1. 复核：finding 逐字命中，是同一 subject 的最后一段

`grep 'god-package-serve-view-render-mixed-concerns-1310-lines' .quay/routine-findings.jsonl` 逐字命中两条：
finding 记录（suggestedAction = 本任务 `## Requested action`、symbols 8 个、verdict `confirmed`）与 filing 记录
（`accepted:true, state:done-only, matchedKey:package:packages/quay/src/serve/view`）。该 subject 此前只在
已 done 的 `gap-routine-architecture-analysis-god-package-serve-view{,-7368b251,-fanin-516}` 下出现过，后者
把「先拆 serve-i18n.ts → 再拆 serve-dashboard.ts → 最后 serve-render.ts page chrome」记为后续增量——
本任务执行最后一段。

### 2. 处置：按 requested action 修掉（文件级 god-file），并且证据可核

新增两个 sibling 叶子模块（内容逐字搬移，非重写；diff 只增/删不含改写）：

- `packages/quay/src/serve/view/markdown.ts`（199 行）—— `html` / `escapeHtml` 两个 HTML 原语 +
  `RenderMarkdownOpts` / `linkifyEntities` / `renderMarkdown` / `inlineMarkdown`。⛔ 它不 import
  `./serve-render.ts`（leaf 方向单向：serve-render → markdown），否则成 value cycle。
  `escapeHtml` 与 markdown 同行的理由：markdown 转义就是它，留在 serve-render 会强制反向边。
- `packages/quay/src/serve/view/styles.ts`（508 行）—— `pageStyles` / `modernistStyles` / `detailStyles` /
  `shellStyles` + `WEBUI_MODERNIST_CSS` 加载器（只 import `node:fs`；CSS 资产路径未变，两文件同目录）。
- `packages/quay/src/serve/view/serve-render.ts` **1310 → 638 行**，职责收敛为 page chrome：站点 nav /
  mobile chrome / 语言切换 / identity card / buildHref+DEFAULT_PAGE_SIZE / `tableWrap` / `obsNote` /
  plugin version 读取 + 被移动符号的 re-export。
- **re-export seam**：serve-render.ts 重新导出 markdown/styles 的全部公开名（与 `htmlLangTag`、标签字典
  同一条 seam）⇒ 18 个页面的 `../view/serve-render.ts` import 一行未改，`serve/index.ts` 与
  `serve-handlers.ts` 的 `export *` 照旧。
- 唯一必要重锚：3 个 source-grep 测试的函数→文件映射改到新家（`webui-modernist-sync` 的
  modernistStyles/detailStyles→styles.ts、renderMarkdown→markdown.ts；`serve-ac102`/`serve-ac96` 的
  zero-hex 判定改为扫三个 render 模块；`gap-git-graph-…-stubs-not-anchored` AC7 的裸 `main{max-width:900px}`
  改读 styles.ts，判据值本身不变）。

### 3. 验证（实跑，非断言）

| 判据 | 结果 |
|---|---|
| `tsc --noEmit -p packages/quay/tsconfig.json` | exit 0 |
| `node --test packages/quay/test/directory-cycle.test.mjs`（目录环守卫重跑） | 13/13 pass |
| 相关渲染测试（webui-modernist-sync + git-graph AC7 + no-entity-links + list-table-wrap） | 38/38 pass |
| `serve-ac102-modernist-views` + `serve-ac96-responsive-two-form` | 10/10 pass |
| `import-graph-check.ts . --json` | valueSccs=0 typeSccs=0 reverseEdges=0 files=778 edges=2469 verdict ok |
| `archguard-runner.ts --root .` | PASS — 全 scope entitySccCount=0 directoryCycleCount=0 |
| scoped 门（driver fan-in 的同一条 argv，merge develop 后实跑） | `scripts/test.sh --for-task … --allow-thin` exit 0，108 tests / 0 fail |
| 预构建 dist（该门的真实前置） | `worker-fan-in.ts ensurePrebuiltDist` → `fresh-build`（buildDistMs=638），⛔ 不手搓 build 命令 |
| anti-drift Touches（fan-in 的硬前置） | PASS — 7 actual file(s)，全部在 8 条 declared Touches 内 |

### 4. 包级读数（archguard get_package_metrics，before/after 同仪器）

⚠️ finding 点名的 `26b300e9` **不在本仓库对象库**（`git cat-file -t 26b300e9` → Not a valid object name），
故以同一 src scope 在本轮基线 `567452eee`（scope `b3eb08bd`，1741 entities）与修复后 `b373ad52b`
（scope `54939547`，1741 entities）各测一次：

| 读数 | before | after |
|---|---|---|
| serve/view fanIn | 573 | 573 |
| serve/view fanOut | 198 | 198 |
| serve/view cycleCount | 0 | 0 |
| 包总数 / 包关系数 | 37 / 170 | 37 / 170 |

**诚实交代**：requested action 预期的「serve/view fanOut drops」**没有发生，且结构上不该发生**——抽取落在
同一包内，包的外部依赖集合不变（`markdown.ts`/`styles.ts` 只依赖 `node:fs`，serve/view 早已依赖它）。
同时「没有新增包、没有新的 inbound/outbound 对」这一半被证实（37→37 包、170→170 关系，两个新模块是
同包文件不是包）。本轮真实、可核的收益是**文件级**：1310 行的 kitchen-sink 变成 638 行 page chrome +
两个单一职责叶子；这是本 finding 的 symbol 列表自己分离出的四类职责中的前两类。

### 5. 复发预期

`concept_recurs_after_merge`：serve-render.ts 若再被同一 routine 观测，其行数已不再进入 1310 级
（638），因此以「1310 lines / four responsibilities」为判据的那条不会再命中；若 routine 改以包级
fanIn/fanOut 为判据，则读数与 finding 时相同（573/198），由 rate 闸兜底——这与前序任务的结论一致，
不是「已注意到」：本轮落了一个逐字可 diff 的文件级修复 + 上述两组暗轴读数。

### 6. ADR-007 暗轴读数（本轮 worktree 实测，非引用）

- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 files=780 edges=2472
- L_G archguard-runner: entitySccCount=0 directoryCycleCount=0 scopes=6 entities=1741 relations=5574

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `god-package-serve-view-render-mixed-concerns-1310-lines`（routine `architecture-analysis`，runId `architecture-analysis-1798026681094`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/serve/view/serve-render.ts`
- `packages/quay/src/serve/view/markdown.ts`
- `packages/quay/src/serve/view/styles.ts`
- `packages/quay/test/gap-git-graph-cross-column-edges-drawn-as-fixed-stubs-not-anchored.test.mjs`
- `packages/quay/test/serve-ac102-modernist-views.test.mjs`
- `packages/quay/test/serve-ac96-responsive-two-form.test.mjs`
- `packages/quay/test/webui-modernist-sync.test.mjs`
- `tasks/gap-routine-architecture-analysis-god-package-serve-view-render-mixed-concerns-131.md`
