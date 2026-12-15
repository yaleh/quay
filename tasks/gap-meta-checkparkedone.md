---
id: gap-meta-checkparkedone
title: unpark 判据把散文里引用的已废弃谓词当成可跑命令，且裸 shell 赋值恒 exit 0 ⇒ 假的 unpark-passed
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
parking 读数把 gap-prompt-compact-pilot 报成 unpark-passed（command=`realRetryDriven===true`, exitCode 0），而该任务体第 19/22 行自己写着这个谓词『已废弃』、真实入场条件（3–5 个 retry 密集可派任务）并不成立；`name=value` 是 bash 赋值，结构上不可能失败（硬规则 4），所以这个『通过』不是测量 —— readUnparkDeclaration 把 `## Unpark` 段里的第一个反引号代码跨当作命令，连『已废弃的旧谓词』这个引用也照跑。

本轮读数（parking.parked.entries）= `[{"id":"gap-ac255-worker-kind-explicit-stop-never-resumed","status":"done","state":"unpark-passed","command":"awk '/^criterion: \\|-/{f=1;next} /^expect:/{f=0} f{sub(/^  /,\"\");print}' goals/AC-255-*.md | bash && echo unparked","expectedOutput":"unparked","exitCode":0,"output":"unparked\n\n","note":"unpark check PASSES today (exit 0, output has \"unparked\") but the task is still PARKED"},{"id":"gap-prompt-compact-pilot","status":"todo","state":"unpark-passed","command":"realRetryDriven===true","expectedOutput":null,"exitCode":0,"output":"\n","note":"unpark check PASSES today (exit 0) but the task is still PARKED"}]`，采于 2026-12-15T09:43:41Z，由 meta-driver 机械采集。
涉及机制关键词：`checkParkedOne`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --experimental-strip-types --input-type=module -e "import fs from 'node:fs';import {checkParkedOne} from './plugin/scripts/needs-human-parking-recheck.ts';const bt=String.fromCharCode(96);const nl=String.fromCharCode(10);const real=fs.readFileSync('tasks/gap-prompt-compact-pilot.md','utf8');const a=checkParkedOne('gap-prompt-compact-pilot','todo',real);const b=checkParkedOne('bare-assignment','todo','## Unpark'+nl+nl+'- 解除停放：'+bt+'FOO===true'+bt+nl);const c=checkParkedOne('genuinely-blocked','todo','## Unpark'+nl+nl+'- 解除停放：'+bt+'false'+bt+nl);const bad=[];if(a.state==='unpark-passed')bad.push('a prose-cited DEPRECATED predicate still reports unpark-passed: '+JSON.stringify(a.command));if(b.state==='unpark-passed')bad.push('a bare shell assignment (always exit 0) is reported as a passing unpark check');if(c.state!=='unpark-still-blocked')bad.push('a genuinely failing unpark check no longer reads unpark-still-blocked: '+c.state);if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({real:a.state,bare:b.state,blocked:c.state}))"` ⇒ Neither a prose-cited deprecated predicate nor a bare shell assignment is reported as unpark-passed (they become no-unpark-check / not-evaluated), while a genuinely failing declared check still reads unpark-still-blocked — so the repair cannot be faked by never reporting a pass.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/needs-human-parking-recheck.ts`
- `plugin/test/needs-human-parking-recheck.test.mjs`
- `tasks/gap-meta-checkparkedone.md`

## Dark Axis
该轴仍暗,理由:本条只修既有 detector 的判定（readUnparkDeclaration / checkParkedOne），不新增模块、不改依赖边或并发行为，无 L_D / L_G 读数可采。