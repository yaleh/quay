---
id: AC-985
title: GOAL-918 的判据集不得再把测量丢给未声明的期限：任何 spawn `node --test` 的 AC 必须自带 record `timeoutMs`
status: superseded
kind: criterion
goal: GOAL-918
criterion: "node -e \"const fs=require('fs');const
  D=String.fromCharCode(45).repeat(3);const bad=[];let n=0;for(const f of
  fs.readdirSync('goals')){if(!/^AC-\\d+(-.*)?\\.md$/.test(f))continue;const
  t=fs.readFileSync('goals/'+f,'utf8');const lines=t.split('\\n');let
  end=lines.length;for(let
  i=1;i<lines.length;i++){if(lines[i].trim()===D){end=i;break}}const
  fm=lines.slice(1,end).join('\\n');if(!/^goal:
  GOAL-918$/m.test(fm))continue;if(!/node
  --test/.test(fm)&&!/(?:spawnSync|spawn|execFileSync|execFile|execSync|exec|fo\
  rk)\\(/.test(fm))continue;n++;const id=(fm.match(/^id:
  (AC-\\d+)$/m)||[null,f])[1];if(!/^timeoutMs:
  [1-9][0-9]*$/m.test(fm))bad.push(id)}if(bad.length){console.error('GOAL-918
  ACs whose criterion spawns a child process (a test run, a nested criterion, or
  a git/CLI probe) but declare no record timeoutMs (so the gate resolves the
  60000ms default and the host can silently kill the measurement):
  '+bad.join(','));process.exit(1)}console.log(JSON.stringify({checked:n,missin\
  g:0}))\""
expect: "Passes only when each GOAL-918 AC whose criterion spawns a test file
  declares its own record `timeoutMs`; because `resolveAcceptanceTimeout` gives
  the record top precedence above env and the 60000ms default, the gate's
  deadline stops being an undeclared default that a loaded host blows through.
  No numeric threshold is asserted — the value is set by whoever measures that
  criterion's cost. ⛔ SCOPE WIDENED (gap-meta-goal-record-timeout-coverage,
  2026-12-16): the scope is the STRUCTURAL property \"the criterion spawns a
  child process\", not the literal `node --test` invocation form. A literal
  token only covers criteria that spell out one command, so the most expensive
  criterion in the set — AC-987, which re-runs every achieved AC criterion
  through `goal show` + `bash -c` — matched neither token and stayed outside the
  repair set for 9 rounds, dying at the 60000ms default while this gate read
  pass. Scope after the widening: 20 GOAL-918 records (all of them declaring a
  record `timeoutMs`), including the criteria that only spawn `git hash-object`
  and the two that re-run other records criteria."
origin: "Readings this round: `criteria` AC-957, AC-960, AC-962, AC-982 (and
  draft AC-984) returned verdict `not-evaluated` with `cause:\"spawn\"` and
  `reason:\"gate spawn error: spawn timeout after 75000ms (SIGKILL)\"` — 6 of
  the round's 26 criteria lost — and AC-970, a pure `node -e` over one small
  JSON, died at the same bound, so the loss is the bound and not those
  criteria's own cost. The bound is `goalDriverChildTimeoutMs` = inner +
  `GOAL_DRIVER_SPAWN_GRACE_MS`; with no record `timeoutMs` the inner resolves to
  the 60000ms default
  (`packages/quay/src/domain/gate-run-options.ts:resolveAcceptanceTimeout`),
  while `GoalFrontmatter.timeoutMs` is the supported top-precedence knob
  (precedent: `goals/AC-908-….md` declares it)."
activatedAt: 2026-12-15T07:51:31.179Z
statusLog:
  - at: 2026-12-15T07:51:31.179Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-15T08:51:50.649Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
  - at: 2026-12-25T03:02:43.850Z
    from: achieved
    to: superseded
    actor: goal-cli
    reason: ""
superseded-by:
  - AC-1050
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-15T07:51:31.178Z
timeoutMs: 90000
---
