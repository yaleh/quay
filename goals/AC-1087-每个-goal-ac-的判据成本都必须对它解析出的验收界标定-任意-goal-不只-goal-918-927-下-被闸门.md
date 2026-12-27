---
id: AC-1087
title: 每个 goal AC 的判据成本都必须对它解析出的验收界标定——任意 goal（不只 GOAL-918/927）下，被闸门界杀死的 AC 若未声明
  timeoutMs、或实测跑过自己界的 60%，都必须转红
status: achieved
kind: criterion
goal: GOAL-920
criterion: >-
  # AC-1087 arm ① — any goal AC KILLED at its gate bound (verdict not-evaluated
  carrying a timeout /

  # SIGKILL / spawn reason) that declares no timeoutMs is RED. arm ② — any goal
  AC whose measured cost

  # reaches 60% of the bound IT resolves is RED. Both arms are judged over the
  WHOLE store off the

  # persisted full-history derivation .quay/goal-ac-cost-calibration.json, ⛔
  never a bounded ledger

  # window: the windowed form put every bound-kill event outside the tail it
  read, so arm ① could not

  # fire and a violation aged back to pass after ~400 unrelated events.

  node --no-warnings --experimental-strip-types
  plugin/scripts/goal-ac-cost-calibration-check.ts --root . --json
expect: 当且仅当每条有实测 goal-gate 耗时的 AC 都留出 ≥40% 余量（记录自带 timeoutMs，或对默认界不到 60%）时 exit
  0；任何被界杀死且未声明 timeoutMs、或跑过自己界 60% 的记录都会让它 exit 1，于是重判据无法在 pass 与「未测量」之间静默摆动。
origin: "本轮 readings：AC-1008 verdict=not-evaluated、cause=spawn、reason『gate spawn
  error: spawn timeout after 75000ms (SIGKILL)』，而 goals/AC-1008-*.md 的
  frontmatter 无 timeoutMs（timeSeries 同 AC 前 3 轮 pass ⇒
  成本漂移）。三条既有标定规则全部漏掉它：AC-1074 的判据只认 criterion 文本里自带的 `timeout:`>60000（AC-1008
  没有）；AC-1050 的判据过滤 `goal: GOAL-918`；AC-1059 的判据过滤 GOAL-927。⇒ GOAL-920
  的重判据没有任何界的标定约束。字段 `gate`/`item_id`/`verdict`/`payload.durationMs` 均为本轮
  criteria 里 AC-1050/AC-1073 已在用的同一载体字段。"
activatedAt: 2026-12-27T12:40:41.576Z
statusLog:
  - at: 2026-12-27T12:40:41.576Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-27T22:34:06.664Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-27T12:40:41.576Z
---
