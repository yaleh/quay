---
id: gap-claim-cas-ls-remote-fork-eagain
title: "claim CAS 臂在宿主 fork 争用下红：`ls-remote of the test remote must succeed:
  cannot fork()`"
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Finding

`plugin/test/claim-protocol-concurrency.test.mjs` 的臂 `AC2 ambiguous CAS: an applied-but-unacknowledged write is reconciled from the canonical ref — one admission, one push, one marker` 在该轮 CI 红样本中失败（约 49% 的失败样本里出现该臂），失败信息逐字：

```
AssertionError [ERR_ASSERTION]: ls-remote of the test remote must succeed: error: cannot fork() for git-upload-pack '…/shared.git': Resource temporarily unavailable
```

失败点在该测试**自己的 fixture git 调用路径**上（`ls-remote` 的 helper），不在被测的 claim 判定逻辑里。

同一时期容器侧实测读数：

- `pids.current` 峰值 ≈ 205 / `pids.max` 4096；`pids.events: max 0`（该窗口内从未因上限拒绝 fork）
- 容器 `Max processes = unlimited`；宿主 `ulimit -u = 1011265`
- `memory.current` 1–4 GiB / 64 GiB；`cpu.pressure` `avg300` ≤ 0.22%

⇒ 以上读数只**排除**「容器 pids 上限」这一条解释。**成因待判定**（硬规则 4 推论四）：「宿主与其它租户共用、瞬时 fork 争用导致 EAGAIN」目前只是假说，本任务不把它当结论；判别它需要 AC2/AC3 的负控制与 20 次复跑的零计数共同支撑。

粒度判定：separate —— 与其他各条红各自独立的测试文件与独立验收。

## AC

- [ ] AC1 **取假读数**：在该 fixture 的 git 调用路径上对 EAGAIN（stderr 含 `cannot fork` 或 `Resource temporarily unavailable`）做**有界**重试（明确的次数上限；耗尽后仍原样 fail）之后，`node --test plugin/test/claim-protocol-concurrency.test.mjs` 连跑 20 次，`ls-remote ... must succeed` 这条断言触发 **0** 次。改前读数：本任务立案的这次命中即为改前的非零读数 ⇒ 改后必须变成 0/20。
- [ ] AC2 **负控制（不能把真错误重试成通过）**：把同一重试路径指向一个**不存在的 remote**，重试耗尽后该臂仍然报红并给出 `ls-remote ... must succeed`；贴出该次运行的 exit 与 stderr 原文。
- [ ] AC3 **谓词范围控制**：把重试谓词刻意放宽为「重试一切错误」⇒ AC2 的负控制必须转为**通过**（证明负控制能区分两种谓词）；还原后负控制重新 fail。三段读数贴进 DoD。
- [ ] AC4 重试次数上限、被重试的错误判别（哪些 stderr 才算 EAGAIN）在代码里可读，且 20 次运行里没有一次把非 EAGAIN 的错误吞掉（以 AC3 的三段读数为证）。

## DoD

- [ ] AC1 的 20 次 `node --test` 摘要逐次贴入任务体（每次的 `# pass` / `# fail`，以及是否出现 `must succeed`）
- [ ] AC2 与 AC3 的负控制读数（含「放宽谓词」的三段读数：改前 fail → 放宽后 pass → 还原后 fail）逐字贴入任务体
- [ ] `node --test plugin/test/claim-protocol-concurrency.test.mjs` 全绿（`# fail 0`），且 20 次复跑中该断言零命中

## Touches

- `tasks/gap-claim-cas-ls-remote-fork-eagain.md`
- `plugin/test/claim-protocol-concurrency.test.mjs`
