---
id: gap-meta-extraction-prompt-schema
title: Extraction prompt-schema constant is declared twice, so report validate
  can never evaluate a real report
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1007
---
## Finding
EXTRACTION_PROMPT_SCHEMA (section-contract.ts:56 = 'quay-section-extract-prompt/v1') and TASK_SEMANTIC_PROMPT_SCHEMA (task-semantic-service.ts:90 = 'quay-task-semantic-extract-prompt/v1') name the same thing differently; validateReport compares report.contract to the first while the extraction plane writes the second, and all 200 sampled production cache objects carry the second, so versionsConsistent is permanently false and every real report reads 'built under a different contract version than this code'.

本轮读数（divergences[1].reason）= `"acceptance failed (exit 1) — UNMET: report validate --json returned status=1: the report is READABLE and validate definitively rejects it (state=ok, evaluated=false) — the report was built under a different contract version than this code"`，采于 2026-12-21T00:17:18Z，由 meta-driver 机械采集。
涉及机制关键词：`EXTRACTION_PROMPT_SCHEMA`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --experimental-strip-types --input-type=module -e "import fs from 'node:fs';import {EXTRACTION_PROMPT_SCHEMA,EXTRACTION_CONTRACT_VERSION,CANONICALIZATION_VERSION} from './packages/quay/src/semantic/section-contract.ts';import {TASK_SEMANTIC_PROMPT_SCHEMA} from './packages/quay/src/semantic/task-semantic-service.ts';let CACHE=null;for(const r of ['.quay/semantic-cache/objects','/data/home/yale/work/quay/.quay/semantic-cache/objects']){try{if(fs.readdirSync(r).filter(f=>f.endsWith('.json')).length>0){CACHE=r;break}}catch(e){}}if(CACHE===null){console.error('NOT-EVALUATED: no production semantic cache is readable from this checkout');process.exit(3)}const files=fs.readdirSync(CACHE).filter(f=>f.endsWith('.json')).sort().slice(0,200);const tally=new Map();for(const f of files){let o;try{o=JSON.parse(fs.readFileSync(CACHE+'/'+f,'utf8'))}catch(e){continue}tally.set([o.servedModel,o.promptSchema,o.extractionContract,o.canonicalizationVersion].join('|'),(tally.get([o.servedModel,o.promptSchema,o.extractionContract,o.canonicalizationVersion].join('|'))||0)+1)}if(tally.size===0){console.error('NOT-EVALUATED: no cache object was readable in '+CACHE);process.exit(3)}const top=[...tally.entries()].sort((a,b)=>b[1]-a[1])[0];const p=top[0].split('|');const bad=[];if(EXTRACTION_PROMPT_SCHEMA!==TASK_SEMANTIC_PROMPT_SCHEMA)bad.push('prompt schema declared twice: section-contract='+EXTRACTION_PROMPT_SCHEMA+' vs task-semantic-service='+TASK_SEMANTIC_PROMPT_SCHEMA);if(p[1]!==EXTRACTION_PROMPT_SCHEMA)bad.push('production cache is written under promptSchema='+p[1]+' but the validator requires '+EXTRACTION_PROMPT_SCHEMA+' => every real report validates as built under a different contract version');if(p[2]!==EXTRACTION_CONTRACT_VERSION)bad.push('extractionContract '+p[2]+' != '+EXTRACTION_CONTRACT_VERSION);if(p[3]!==CANONICALIZATION_VERSION)bad.push('canonicalizationVersion '+p[3]+' != '+CANONICALIZATION_VERSION);if(bad.length){console.error('UNMET: '+bad.join(' | '));process.exit(1)}console.log(JSON.stringify({promptSchema:p[1],objects:top[1],sampled:files.length}))"` ⇒ One prompt-schema constant serves the extractor, the cache namespace and report validate, and it matches what the production cache is already written under — so report validate can reach evaluated:true instead of rejecting every real report at the versions arm.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `packages/quay/src/semantic/section-contract.ts`
- `packages/quay/src/semantic/task-semantic-service.ts`
- `packages/quay/src/report/report-service.ts`
- `tasks/gap-meta-extraction-prompt-schema.md`
- `plugin/scripts/task-semantic-routine.ts`
- `plugin/test/fixtures/semantic-report-plane-baseline.json`
- `plugin/test/goal920-prompt-schema-single-definition.test.mjs`

## Dark axis (ADR-007)

- 该轴仍暗,理由:本任务只把同包内一个常量的两处声明收敛为一处（semantic 契约核 + 报告校验臂），不产生 L_D/L_G 架构读数，架构轴未被本任务测量。

## Evidence

- AC 判据本体实跑（cwd=本 task worktree）：exit 0，stdout `{"promptSchema":"quay-task-semantic-extract-prompt/v1","objects":200,"sampled":200}`；生产 cache 全部 785 个 object 的 (promptSchema, extractionContract, canonicalizationVersion) 一致（判据按 sorted 取前 200）。
- 判据负控（同一命令，把 `EXTRACTION_PROMPT_SCHEMA` 改回 `quay-section-extract-prompt/v1`）：exit 1，stderr `UNMET: production cache is written under promptSchema=quay-task-semantic-extract-prompt/v1 but the validator requires quay-section-extract-prompt/v1 …`；恢复常量后复跑 exit 0。
- 生产报告端到端（用修复后的代码 validate 本工作区最新 run `rep-20261220T192335Z-871f42`，--json）：`state:"ok"`, `intact:true`, `versions.consistent:true`, `evaluated:true`, citations 31739/31739 valid, exit 0；修复前 versions 臂恒为 false。
- 新见证 `plugin/test/goal920-prompt-schema-single-definition.test.mjs` 3/3 pass；把常量改回旧字面量后 arm C 转红（负控），恢复后复绿。
- 既有相关测试（goal920-report-stale-namespace / semantic-report-plane-baseline / task-semantic-routine / semantic-warmup-batching / quay-semantic-section-contract / quay-semantic-fingerprint / report-state-vocabulary / quay-report-* 等）105 项全绿；baseline 按其文件头的 RECORD 流程重录，与旧 fixture 的 diff 只有 6×normalizedSectionKey 与 6×normalizedObjectId（均由被统一的命名空间派生）。
