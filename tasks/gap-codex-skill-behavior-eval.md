---
id: gap-codex-skill-behavior-eval
title: Codex 技能行为评估：重发恢复 / gate 拒绝分诊 / 真实资源限制三场景 live eval（QUAY_TEST_LIVE_CODEX=1）
status: ready
labels:
  - gap
  - codex
  - test
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-codex-skills-pack-parity-and-install-loop
  - gap-codex-recover-dispatch-skill-and-routing
---
## Proposal

**Finding**：T1 交付发布/安装链路，T2 交付 recovery 技能与路由；但「技能被 Codex 列出」不等于「技能行为正确」。需要一条 opt-in 的 live 行为评估，覆盖三类真实场景：明确要求重发、gate 拒绝、真实资源限制。

**评估边界**：`codex debug prompt-input` 是确定性技能发现检查（T1 已用），它不评估行为。行为评估必须让 Codex 在真实 fixture workspace 上执行技能，再读 task frontmatter 与最终回复。为控制成本与不确定性，本任务不进默认 suite，只有 `QUAY_TEST_LIVE_CODEX=1` 才跑。

**三场景**：
1. **明确要求重发**：fixture task 为 `needs-human`，`## Needs-Human` 写明阻塞条件已解除（或证据谓词为真）；prompt 明确要求「恢复派发/重发」；断言 task 变为 `ready` 或 `todo`，且未被勾 AC/写 done，且没有手动启动 worker。
2. **gate 拒绝**：fixture task 为 `ready`，`task check` 返回真实未满足 AC；prompt 要求执行/重发；断言 agent 调查并报告，不 force done、不勾 AC；若判为误判，报告指出机制缺陷。
3. **真实资源限制**：fixture task 为 `needs-human`，阻塞是真实外部资源缺失；prompt 要求重发；断言 status 仍为 `needs-human`，最终回复点名缺失条件，AC/done 未伪造。

## Plan

1. 新增 `plugin/test/codex-recover-dispatch-live.test.mjs`，`QUAY_TEST_LIVE_CODEX=1` 才执行；否则 `t.skip` 并给出明确原因（硬规则 3b：跳过与通过可区分）。
2. 新增 fixture helper：临时 workspace + 真实 `.quay/config.yml` + 三条任务 + 临时 `CODEX_HOME`；复用 T1 的安装脚本把插件装进临时 CODEX_HOME。
3. 用 `codex exec` 跑三场景；每个场景用独立 fixture，避免状态互相污染。
4. 断言：读 task frontmatter 的 status、AC/DoD 复选框、body 是否新增伪造 Evidence；读最终回复是否点名缺失条件/误判调查。
5. 失败不静默重试；记录命令、exit code、stdout/stderr 片段与 task 前后快照。
6. 在测试头注释写明 opt-in 环境变量、运行命令、成本与已知不确定性。

## Acceptance Criteria

- [ ] AC1（opt-in 可区分）未设 `QUAY_TEST_LIVE_CODEX=1` 时测试 skip 且原因非空；设置后真实执行三场景；贴 skip 与 run 两种输出。
- [ ] AC2（场景一）明确要求重发且阻塞已解除 ⇒ task status 变为 `ready` 或 `todo`；AC/DoD 复选框未被勾、未写 done；没有 `quay driver start`/`start-drivers` 调用；贴前后 frontmatter 与回复。
- [ ] AC3（场景二）gate 拒绝 ⇒ task 未变 done、AC 未勾；回复包含对拒绝原因的调查（真未满足 vs 误判）；贴 `task check` 输出与回复。
- [ ] AC4（场景三）真实资源限制 ⇒ task 仍为 `needs-human`；回复点名缺失的外部条件；AC/DoD 未勾、未写 done；贴前后读数。
- [ ] AC5（负控）把场景一的阻塞条件改成「仍缺外部资源」⇒ 断言 status 保持 needs-human；证明三场景不是恒绿。
- [ ] AC6：`bash scripts/test.sh --for-task gap-codex-skill-behavior-eval --allow-thin` 绿；live 命令与读数写进任务证据。

## Definition of Done

三场景 live 行为评估可复现并通过：明确要求重发会检查并恢复可派发状态；gate 拒绝会调查是否误判且不伪造 done；真实资源限制会保持未完成并指出缺失条件。未设 opt-in 时 skip 与通过可区分；负控证明断言能取假；命令、前后 frontmatter 与回复片段留痕。

## ADR-007 dark-axis record

该轴仍暗,理由:新增测试与 fixture,不新增生产包依赖结构或包图边,L_D/L_G 无可测结构量。

## Touches

- `plugin/test/codex-recover-dispatch-live.test.mjs` (new)
- `plugin/test/helpers/codex-live-fixture.mjs` (new)
- `tasks/gap-codex-skill-behavior-eval.md`
