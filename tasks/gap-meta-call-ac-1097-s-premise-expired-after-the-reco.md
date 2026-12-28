---
id: gap-meta-call-ac-1097-s-premise-expired-after-the-reco
title: "AC-1097's premise expired after the record it indicted was fixed: retire
  the superseder or re-anchor it, and clear the one-way mirror it left on an
  achieved AC"
status: needs-human
labels:
  - meta-human-call
  - meta-driver
parent: null
children: []
extra: {}
goal_ac: AC-1097
---
**PARKED**（2026-12-28，meta-driver 机械立案；等人工裁定，见 ## Finding）：行首标记是机械停放信号——ready-pool-check.isParked 据此把本任务排除出待派池。本任务的 AC 只能由人勾（worker 结构上做不到），放进派发池只会每轮空烧一个 worker 会话。⛔ 本标记不表示任何人已作出裁定。

## Unpark
- **unpark 检查（只读、可直接跑）**：`grep -q '^## 人的裁定' tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md && echo ruled` —— 输出 `ruled` 即表示裁定已写进本任务体的 `## 人的裁定` 段；届时删掉上面的 PARKED 行并按 ## AC 处置。

## Finding
AC-1097 (draft, GOAL-927) declares supersedes AC-1074 on the strength of a violation in goals/AC-1096-*.md that the store no longer carries. Should a person (a) retire AC-1097 as premise-expired, (b) re-anchor its criterion on a record that still carries a folded inner timeout, and — under either — write the reciprocal field so AC-1074 stops reading as 'declared-replaced by an unmet draft'?

**要人裁决的是什么**：AC-1097's premise expired after the record it indicted was fixed: retire the superseder or re-anchor it, and clear the one-way mirror it left on an achieved AC
**选项与代价**：(1) Retire AC-1097 and clear the one-way mirror (AC-1074.superseded-by) so AC-1074 stays achieved with no declared successor. Cost: the stricter 'read the whole population, including YAML-folded timeouts' rule is dropped, and AC-1074's detector keeps passing on a store it cannot fully see. (2) Re-anchor AC-1097 on a record that genuinely carries a folded inner timeout, then activate it. Cost: someone must first produce such a record (or accept exit-3 'no subject'), and AC-1074 stays 'achieved with an unmet declared successor' until it lands. (3) Activate AC-1097 as written. Cost: it becomes an AC that no store change can ever satisfy — a permanently red active AC with a stale premise baked into its criterion.
**为什么机器不能自决**：readings.divergences[5]: AC-1074 is `achieved` while its declared superseder AC-1097 reads status=draft, verdict=fail, direction:one-way, handler.state=absent, repeatCount=3 (three rounds of 'person-only' advice with no channel). The AC-1097 record's own criterion says its subject is 'goals/AC-1096-*.md:22 carries an inner 180000ms spawn while the record declares no timeoutMs', but goals/AC-1096-no-goal-931-ac-recorded-achieved-may-be-refuted-by-its-own-c.md declares `timeoutMs: 120000` and `grep -c 180000` on it returns 0, and AC-1074's own criterion reads verdict=pass over the same store this round. AC-1098's criterion (in this round's readings.criteria, verdict=fail) independently reports the same one-way declaration. Retiring or re-anchoring a goal RECORD is a person action per the readings' own disposition for achieved-but-superseder-unmet, so a machine must not settle it.
**若机器自行选错，什么难以撤销**：Both outcomes rewrite the evidence record of an ACHIEVED AC, and the project treats achieved AC records as the proof of what was established. Retire AC-1097 and an achieved rule keeps a one-way declaration forever; re-anchor it and AC-1074 returns to 'achieved with an unmet successor' on a new premise; activating it as-is creates an AC no store change can satisfy. A wrong choice has to be unwound through the goal store's history (statusLog/activation records), not by re-running a check — that is why it is not cheap to reverse.
**实测依据**：`divergences[5].handler.state` = "absent"（meta-driver 机械采集于 2026-12-28T20:23:11Z）

**互相矛盾的既有立场（逐字引用，已机械核对确实存在于对应文件）**：
- `goals/AC-1074-an-ac-whose-criterion-waits-internally-longer-than-the-gate.md`：「Exit 0 only when every AC record that lets its own criterion wait longer」
- `goals/AC-1097-判据总体的读取不得依赖原始-frontmatter-文本-被-yaml-行折叠拆开的内部-timeout-声明仍必须进入.md`：「声明仍必须进入预算判定总体，否则判定器对自己的主体保持绿」

## AC（draft）
- [ ] 人在上述选项中作出选择，并把选择写进本任务体的 `## 人的裁定` 段（若以 DIR 记录该裁定，同时在该段写一行指向该 DIR）—— 上面 unpark 检查读的就是这一段
- [ ] 依该选择产生的后续工作已立案或已落地（⛔ 不以「已回答」本身充当完成）

## DoD（draft）
- [ ] 裁定已记录在可被后续读到的正本里，⛔ 不只存在于本任务的对话中
- [ ] 上面两条互相矛盾的立场中，落败的一方已被就地更正或标注，⛔ 不留着继续制造同一次冲突

## Touches
- `goals/AC-1074-an-ac-whose-criterion-waits-internally-longer-than-the-gate.md`
- `goals/AC-1097-判据总体的读取不得依赖原始-frontmatter-文本-被-yaml-行折叠拆开的内部-timeout-声明仍必须进入.md`
- `goals/AC-1096-no-goal-931-ac-recorded-achieved-may-be-refuted-by-its-own-c.md`
- `tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md`