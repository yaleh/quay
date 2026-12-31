---
id: AC-1122
title: GOAL-933 不得全暗：该 active goal 至少一条 AC 必须已离开 draft，且其判据点名的仓库载体在求值根可解析
status: active
kind: criterion
goal: GOAL-933
criterion: "node -e 'const fs=require(\"fs\"),path=require(\"path\");let
  files;try{files=fs.readdirSync(\"goals\")}catch(e){console.error(\"NOT-EVALUA\
  TED: goals/ unreadable: \"+e.message);process.exit(3)}const rows=[];for(const
  f of files){if(!/^AC-.*[.]md$/.test(f))continue;const
  t=fs.readFileSync(path.join(\"goals\",f),\"utf8\");if(!/^goal:[
  \\t]*GOAL-933$/m.test(t))continue;const id=(t.match(/^id:[
  \\t]*(AC-[0-9]+)/m)||[])[1]||f;const st=(t.match(/^status:[
  \\t]*([A-Za-z-]+)/m)||[])[1]||\"(none)\";const c=(t.match(/^criterion:[
  \\t]*(.*)$/m)||[])[1]||\"\";const carriers=[...new
  Set(c.match(/[A-Za-z0-9_.@/-]+[.](?:mjs|cjs|js|ts)/g)||[])].filter(p=>p.index\
  Of(\"/\")>=0);rows.push({id:id,status:st,missing:carriers.filter(p=>!fs.exist\
  sSync(p))})}if(rows.length===0){console.error(\"NOT-EVALUATED: no AC record
  names GOAL-933, so the goal has no exit condition to
  read\");process.exit(3)}const
  live=rows.filter(r=>r.status!==\"draft\"&&r.missing.length===0);if(live.lengt\
  h===0){console.error(\"UNMET: all \"+rows.length+\" GOAL-933 AC(s) are
  unjudgeable — each is draft, or names a carrier that does not resolve at this
  root: \"+rows.map(r=>r.id+\"[\"+r.status+(r.missing.length?\",missing
  \"+r.missing.join(\",\"):\"\")+\"]\").join(\" | \")+\" — an active goal in
  this state cannot be measured, so no reader can tell it apart from one never
  started\");process.exit(1)}console.log(JSON.stringify({acs:rows.length,judgea\
  ble:live.map(r=>r.id)}))'"
expect: At least one AC of the active GOAL-933 is out of draft and every repo
  file its criterion names exists at the judging root, so the goal has at least
  one exit condition that can actually be measured.
origin: "`criteria` AC-1117/1118/1119/1120/1121 (all goal=GOAL-933) are
  status=draft with verdict=not-evaluated, cause=capability, reason
  'experiments/progress-path-repair/check.mjs does not resolve under the
  criterion's cwd', while `goals` lists GOAL-933 as status=active — so the whole
  exit set is dark; the divergence layer structurally cannot report this (its
  kinds cover only achieved/active ACs), and AC-1113 under GOAL-932 is the
  existing precedent for exactly this shape."
activatedAt: 2026-12-31T15:30:06.701Z
statusLog:
  - at: 2026-12-31T15:30:06.701Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-31T15:30:06.701Z
---
