---
id: AC-997
title: The -h task object is retired only after a complete landing map
status: achieved
kind: criterion
goal: GOAL-921
criterion: "node -e \"const fs=require('fs');const
  cp=require('child_process');const p='.quay/task-id-h-landing-map.json';let
  m;try{m=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('landing
  map unavailable: '+e.message);process.exit(3)}const bad=[];const
  terms=Array.isArray(m.terms)?m.terms:[];if(terms.length===0)bad.push('no_term\
  s');for(const t of terms){if(!m.map||typeof
  m.map[t]!=='string'||!m.map[t].trim())bad.push('unmapped:'+t)}if(fs.existsSyn\
  c('tasks/-h.md'))bad.push('file_present');const
  tracked=cp.execFileSync('git',['ls-files','tasks/-h.md'],{encoding:'utf8'}).t\
  rim();if(tracked)bad.push('still_tracked');let
  refs='';try{refs=cp.execFileSync('git',['grep','-l','--','tasks/-h.md','--','\
  .',':!goals',':!tasks'],{encoding:'utf8'}).trim()}catch(e){if(e.status!==1)th\
  row
  e}if(refs)bad.push('refs:'+refs.split(String.fromCharCode(10)).join('|'));if(\
  bad.length){console.error('retirement not proven:
  '+bad.join(';'));process.exit(1)}console.log(JSON.stringify({terms:terms.leng\
  th,map:m.map}))\""
expect: 退役必须先有落点映射再有删除：`.quay/task-id-h-landing-map.json` 的 terms
  非空且每个词条都映射到非空正本路径；`tasks/-h.md` 不在工作树、也不在 git 索引；除 goals/ 与 tasks/
  之外的代码/文档/测试里对该路径的引用数为 0（命中须逐条打印，不得只看计数）。任一不成立即失败，不得以「文件已删」单独算完成。
origin: 2026-12-18 核实：`tasks/-h.md` 自 2026-10-31 起被 git 跟踪，其自身 Finding 明确写着它是
  CLI `-h` 帮助标志被当成任务 id 实体化的产物（空 body、只自触）；spy 日志显示
  `propagateDocBranchToDevelop` 的 `statusAtRef` 正在对该 id 执行 `git show
  develop:tasks/-h.md`。
activatedAt: 2026-12-18T04:54:18.904Z
statusLog:
  - at: 2026-12-18T08:46:06.279Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
---
