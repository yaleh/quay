---
id: AC-1115
title: Every semantic doc→develop round in the carrier must record one terminal
  outcome, so a fallback round that ends silently cannot read as a round still
  in flight
status: achieved
kind: criterion
goal: GOAL-927
criterion: "node -e 'const
  fs=require(\"fs\"),path=require(\"path\"),cp=require(\"child_process\");const
  NL=String.fromCharCode(10);let
  root;try{root=path.dirname(cp.execFileSync(\"git\",[\"rev-parse\",\"--path-fo\
  rmat=absolute\",\"--git-common-dir\"],{encoding:\"utf8\",stdio:[\"ignore\",\"\
  pipe\",\"ignore\"]}).trim())}catch(e){console.error(\"NOT-EVALUATED: workspace
  root unresolvable via git rev-parse --git-common-dir:
  \"+e.message);process.exit(3)}const
  f=path.join(root,\".quay\",\"doc-develop-sync.jsonl\");let
  lines;try{lines=fs.readFileSync(f,\"utf8\").trim().split(NL)}catch(e){console\
  .error(\"NOT-EVALUATED: sync carrier unreadable at \"+f+\"
  (\"+e.code+\")\");process.exit(3)}const win=lines.slice(-200);const T=new
  Set([\"doc-develop-sync-semantic-resolved\",\"doc-develop-sync-semantic-take-\
  develop-refused\",\"doc-develop-sync-semantic-take-develop-refused-debounced\
  \",\"doc-develop-sync-semantic-take-develop-failed\",\"doc-develop-sync-seman\
  tic-align-failed\",\"doc-develop-sync-semantic-ff-failed\"]);const
  NONTERMINAL=new Set([\"doc-develop-sync-semantic-conflict\"]);let
  begins=0,terminals=0,open=0,orphanTerminals=0,lastBegin=-1,lastTerminal=-1;co\
  nst unknown=new Set();for(let i=0;i<win.length;i++){let
  r;try{r=JSON.parse(win[i])}catch(e){continue}const
  ev=String(r.event||\"\");if(ev===\"doc-develop-sync-semantic\"){begins++;open\
  ++;lastBegin=i}else
  if(T.has(ev)){terminals++;lastTerminal=i;if(open>0)open--;else
  orphanTerminals++}else
  if(ev.indexOf(\"doc-develop-sync-semantic-\")===0&&!NONTERMINAL.has(ev))unkno\
  wn.add(ev)}if(begins+terminals===0){console.error(\"NOT-EVALUATED: no semantic
  sync event in the last \"+win.length+\" carrier lines at
  \"+f);process.exit(3)}if(unknown.size>0){console.error(\"NOT-EVALUATED: the
  criterion vocabulary is stale - the carrier holds semantic event name(s) this
  criterion does not classify, so their rounds can be counted neither as begun
  nor as ended: \"+Array.from(unknown).join(\", \")+\" (in the last
  \"+win.length+\" carrier lines at \"+f+\")\");process.exit(3)}const
  trailingInFlight=open===1&&lastBegin>lastTerminal;const
  unattributed=open-(trailingInFlight?1:0);if(unattributed!==0){console.error(\
  \"UNMET: \"+unattributed+\" semantic doc->develop round(s) began with no
  recorded terminal in the same window (\"+begins+\" begin(s); \"+terminals+\"
  terminal event(s) among
  resolved/take-develop-refused/take-develop-refused-debounced/take-develop-fai\
  led/align-failed/ff-failed; \"+orphanTerminals+\" terminal(s) belong to a
  round begun before the window) - such a round is indistinguishable from one
  still in flight, so its outcome cannot be
  attributed\");process.exit(1)}console.log(JSON.stringify({window:win.length,b\
  egins:begins,terminals:terminals,orphanTerminals:orphanTerminals,open:open,tr\
  ailingInFlight:trailingInFlight}))'"
expect: A passing run means every semantic doc→develop round in the last 200
  carrier lines was paired with its own recorded terminal — one of the five
  names the writer emits today (resolved, take-develop-refused,
  take-develop-failed, align-failed, ff-failed; since
  gap-meta-semantic-round-terminal-invariant a debounced refusal round ends on
  take-develop-refused itself, marked `debounced:true`) — plus the RETIRED
  per-round name `doc-develop-sync-semantic-take-develop-refused-debounced`,
  which is what debounced rounds wrote before that change and which the
  append-only carrier still holds (31 of them when this criterion was fixed); at
  most one trailing round may still be in flight (its begin is the last semantic
  event). A round whose terminal is missing exits 1 with the unattributed count,
  and a semantic event name this criterion does not classify exits 3
  (NOT-EVALUATED) instead of being counted either way.
origin: "syncHealth this round: semanticBegin=21 against terminals
  semanticResolved=4 + semanticTakeDevelopRefused=2 + semanticAlignFailed=0 +
  semanticFfFailed=0 (semanticTakeDevelopFailed=0 too) — 21 rounds entered the
  fallback and only those 6 left a recorded outcome, while lastDocToDevelop
  reads \"ok\" and ongoingTakeDevelopRefusal reads \"none\";
  docToDevelopEvents=54 with docToDevelopFailed=17 shows the same round-failure
  layer. No live AC judges this carrier: the only two that did,
  goals/AC-183-sync-fresh-window-not-ff-benign.md and
  goals/AC-187-synchealth-not-ff-benign-ahead-only-vs-behind-meta-driver.md, are
  status: retired, and the mechanism's owner tasks
  (tasks/gap-meta-synchealth-doc-to-develop-outcome-invisible.md,
  tasks/gap-meta-doc-develop-sync-semantic-take-develop-failed.md) are status:
  done — the reading exists, nothing enforces it. The criterion resolves the
  carrier at the workspace root via git --git-common-dir rather than
  process.cwd(), so it is decidable from any worktree and does not become the
  gitignored-.quay-carrier trap of AC-1110."
activatedAt: 2026-12-30T15:52:34.638Z
statusLog:
  - at: 2026-12-30T15:52:34.638Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-30T22:44:46.711Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-30T15:52:34.637Z
---
