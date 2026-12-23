---
id: AC-1046
title: GOAL-923 的 run provenance 必须记录 `servedModel`（launcher
  实际服务的模型；多值按去重集合或单值+具名规则，不得静默丢弃差异），不得以 `declaredModel` 别名顶替
status: achieved
kind: criterion
goal: GOAL-923
criterion: |-
  set -u
  R="${AC1046_ROOT:-.}"
  W="$R/plugin/test/semantic-report-served-model.test.mjs"
  if [ ! -f "$W" ]; then
    echo "NOT-EVALUATED: the served-model witness $W is absent — declared≠served and the no-silent-drop rule are asserted nowhere" >&2
    exit 3
  fi
  verdict=0
  OUT=$(node --test --test-reporter=tap "$W" 2>&1) || {
    echo "UNMET: the served-model witness is red" >&2
    printf '%s\n' "$OUT" | grep -E '^not ok' >&2
    verdict=1
  }
  for arm in served-model-is-read-off-the-stream-not-the-declared-alias missing-served-model-is-null-with-a-named-reason differing-served-models-are-not-silently-dropped semantic-round-provenance-carries-servedModel report-run-provenance-carries-servedModel; do
    printf '%s\n' "$OUT" | grep -q -- "# Subtest: $arm" || {
      echo "UNMET: the witness never exercises the '$arm' arm — that clause is asserted, not measured" >&2
      verdict=1
    }
  done
  node - "$R" <<'JS'
  const fs=require('fs'),path=require('path');
  const R=process.argv[2]||'.';
  const bad=[],ne=[],read=[];
  let nonEmpty=0;
  const rd=(p)=>{try{return JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){return null}};
  const isStr=(s)=>typeof s==='string'&&s.trim()!=='';
  /** shape: non-empty string | null + named reason | non-empty DEDUP array of non-empty strings */
  function shapeOk(label,p){
    if(!('servedModel' in p)){bad.push(label+': provenance has no servedModel key — the alias cannot stand in for the served model');return null}
    const s=p.servedModel;
    if(Array.isArray(s)){
      if(s.length===0){bad.push(label+': servedModel=[] — an empty set says nothing');return null}
      if(!s.every(isStr)){bad.push(label+': servedModel array has a null/empty member: '+JSON.stringify(s));return null}
      if(new Set(s).size!==s.length){bad.push(label+': servedModel array is not a dedup set: '+JSON.stringify(s));return null}
      return new Set(s);
    }
    if(s===null){
      if(!isStr(p.servedModelReason)){bad.push(label+': servedModel=null without a named reason (「未报告」与「没去读」不同形)');return null}
      return new Set();
    }
    if(!isStr(s)){bad.push(label+': servedModel must be a non-empty string, a dedup array, or null+reason; got '+JSON.stringify(s));return null}
    return new Set([s]);
  }
  const sm=rd(path.join(R,'.quay/semantic-cache/routine/manifest.json'));
  if(!sm)ne.push('semantic-round: no .quay/semantic-cache/routine/manifest.json');
  else{
    const p=sm.provenance;
    if(!p||typeof p!=='object')ne.push('semantic-round: carrier predates the provenance block');
    else{
      const got=shapeOk('semantic-round',p);
      if(got){if(got.size)nonEmpty++;read.push('semantic-round='+JSON.stringify(p.servedModel))}
    }
  }
  let runs=[];try{runs=fs.readdirSync(path.join(R,'.quay/reports/runs')).sort().reverse()}catch(e){ne.push('report-run: no .quay/reports/runs directory')}
  if(runs.length){
    let seen=false;
    for(const id of runs){
      const m=rd(path.join(R,'.quay/reports/runs',id,'run.json'));if(!m)continue;
      if(((m.synthesis||{}).source)!=='model')continue;
      seen=true;
      const label='report-run '+id;
      const p=m.provenance;
      if(!p||typeof p!=='object'){ne.push(label+': carrier predates the provenance block');break}
      const got=shapeOk(label,p);
      if(!got)break;
      if(!Array.isArray(m.modelCalls)){ne.push(label+': no per-call modelCalls[] — the no-silent-drop rule has nothing to be checked against');break}
      const S=new Set(m.modelCalls.map((c)=>c&&c.servedModel).filter(isStr));
      if(S.size===0){
        if(got.size>0)bad.push(label+': provenance reports servedModel but NO per-call record does — the reading has no source');
      }else if(S.size===1){
        const only=[...S][0];
        if(got.size===0)bad.push(label+': every call reports servedModel='+JSON.stringify(only)+' but provenance says null+reason');
        else if(got.size>1||!got.has(only))bad.push(label+': provenance set '+JSON.stringify([...got])+' ≠ per-call set '+JSON.stringify([...S]));
      }else{
        if(got.size===S.size&&[...S].every((x)=>got.has(x))){/* dedup set == per-call set */}
        else if(got.size===1&&S.has([...got][0])&&isStr(p.servedModelRule)){/* single + named rule */}
        else bad.push(label+': '+S.size+' distinct per-call served models '+JSON.stringify([...S])+' but provenance records '+JSON.stringify(p.servedModel)+(isStr(p.servedModelRule)?' (rule present)':' (no servedModelRule)')+' — differences must be a dedup set, or one value + a named servedModelRule');
      }
      if(got.size)nonEmpty++;
      read.push(label+'='+JSON.stringify(p.servedModel));
      break;
    }
    if(!seen)ne.push('report-run: no run manifest with synthesis.source="model"');
  }
  if(!nonEmpty)ne.push('no production carrier reports a non-empty servedModel — null+reason everywhere is the shape of never having looked');
  if(bad.length){if(ne.length)console.error('CONTEXT: '+ne.join(' | '));console.error('UNMET: '+bad.join(' | '));process.exit(1)}
  if(ne.length){console.error('NOT-EVALUATED: '+ne.join(' | '));process.exit(3)}
  console.log(JSON.stringify({carriers:read,nonEmpty}));
  JS
  g=$?
  if [ "$g" -eq 1 ]; then verdict=1; fi
  if [ "$g" -eq 3 ] && [ "$verdict" -eq 0 ]; then verdict=3; fi
  exit "$verdict"
expect: |-
  退出 0 意味着 GOAL-923 退出条件②的 `model` 半边（范围 S2 逐字五个字段：`job`/`role`/`declaredModel`/`servedModel`/`transport`）在 `servedModel` 上被读数证明，且每条都能取假：

  1. 形状：两平面 run manifest 顶层 `provenance.servedModel` 必须是 (a) 非空字符串，(b) `null` + 具名 `servedModelReason`，或 (c) 非空、无重复、成员均非空的**去重集合**（数组）。键缺失 ⇒ UNMET（键缺席与「launcher 未报告」不同形）；`""` / 空数组 / 含重复或空成员的数组 ⇒ UNMET；`null` 无 reason ⇒ UNMET（「未报告」与「没去读」不同形）。
  2. 读法与来源：非空值必须是 launcher stream 报告的模型（`result.modelUsage` 键 → 最后一条 `assistant.message.model` → `system/init.model`），⛔ 不得用 `declaredModel` 代入；semantic round manifest 必须显式记录（与 `declaredModel` 并列），使语义抽取的缓存命名空间可追溯、不误标。
  3. report 平面不得静默丢弃差异：顶层 `provenance.servedModel` 与逐 call `modelCalls[].servedModel` 对账——令 S = 逐 call 去重非空集合：|S|=0 ⇒ provenance 必须 `null`+reason（provenance 有值而逐 call 全无 ⇒ UNMET「no source」）；|S|=1 ⇒ provenance 必须是该值或 `[该值]`（写 `null`+reason ⇒ UNMET）；|S|≥2 ⇒ provenance 必须是 == S 的去重集合，**或** 单值 ∈ S 且带非空 `servedModelRule` 明确记录规则（两者任一；单值无 rule、集合漏项、集合重复 ⇒ UNMET）；逐 call 明细必须保留。
  4. witness `plugin/test/semantic-report-served-model.test.mjs` 必须绿且具名包含五臂：`served-model-is-read-off-the-stream-not-the-declared-alias`、`missing-served-model-is-null-with-a-named-reason`、`differing-served-models-are-not-silently-dropped`、`semantic-round-provenance-carries-servedModel`、`report-run-provenance-carries-servedModel`；witness 缺失 ⇒ exit 3；witness 红或缺臂 ⇒ exit 1。
  5. 至少一个生产载体读出非空 `servedModel`；两平面全部 `null`+reason ⇒ exit 3（「从没读过」的形状，不是测量）。
  6. ⛔ 不改 latest 晋升规则（AC-1004 / AC-1017）；⛔ 不改模型选择（Phase 1 两个 role 仍继承 `llm-default`）；⛔ 不以 `declaredModel` 代入 served 值。
origin: 用户 2026-12-23 裁定：采纳 `gap-goal923-served-model-provenance-uncovered` 的
  option (a)，批准新增并激活 AC-1046。以 GOAL-923 正文 S2
  的五个字段（job/role/declaredModel/servedModel/transport）为准；servedModel 必须作为一等
  provenance 字段记录，不能只作为 latest 晋升前提存在。semantic round manifest 的 provenance 必须与
  declaredModel 并列记录 servedModel；report 平面保留逐 call servedModel 并在顶层 provenance
  汇总，若单次 run 出现多个不同 servedModel 按去重集合记录（或按裁定允许的单值 + 具名 servedModelRule 规则，且保留完整逐
  call 明细，不得静默丢弃差异）。同步 docs/references/semantic-report-planes.md §1 四词→五词。
activatedAt: 2026-12-23T00:25:12.547Z
statusLog:
  - at: 2026-12-23T14:02:38.409Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
---
