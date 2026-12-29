---
id: gap-claim-settlement-recovery-canonical-ref-write-failed
title: "`AC-1038/b` 恢复臂红：`canonical ref write failed definitively at <sha>`"
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1038
---
## Finding

`plugin/test/claim-settlement-recovery.test.mjs` 的臂 `AC-1038/b crash recovery is IDEMPOTENT — the same crash event replayed twice takes effect ONCE` 报：

```
AssertionError: AC-1038/b the recovery must settle the crashed attempt's claim (got: canonical ref write failed definitively at 74abce223031fe31bbbd5a4d788251e48f59e27c — the canonical entry is left in place)
```

观测读数：

- 该文件**没有**固定时间 / sleep 构造。
- 失败外观是「写 canonical ref 确定性失败」，但消息只有 folding 之后的一句人话，**不含** git 的 stderr 与退出码 ⇒ 下面两种成因在输出上不可区分（硬规则 3b：读不懂不得与失败同形）：
  (a) 写 ref 真的失败——并发 CAS 失败（expected-old-OID 不匹配）、权限失败，或可重试的瞬时传输失败；
  (b) 读到的 canonical 内容解析不了（JSON 读不懂），被折叠成「写失败」判定。

**成因待判定**。本任务不预先认定，先用 AC1 把真实读数取出来再判。

粒度判定：separate —— 与其他各条红各自独立的测试文件与独立验收。

## AC

- [ ] AC1 **取假读数**：把该 ref 写入失败的真实 `git` stderr（截断到合理长度）与退出码带进断言消息。改前读数：消息中不含 `stderr=` / `exit=` ⇒ 改后必须含；贴出改前/改后两条消息原文。
- [ ] AC2 **判别**：用 AC1 带来的 stderr 与退出码判定属于「并发 CAS 失败」、「权限失败」还是「可重试的瞬时失败」（或「解析折叠」），并把判别所用的命令与读数写进任务体。该判定必须附一个**若该解释为假则读数会不同**的对照（硬规则 4 推论四）；给不出对照 ⇒ 降为假说，不作结论。
- [ ] AC3 **处置**：判定为可重试 ⇒ 有界重试后该臂绿；判定为真失败 / 解析折叠 ⇒ 修根因（若为解析折叠，须把「读不懂」与「写失败」分成两个**不同**的判定值，而不是共用一句失败话术），并贴同一条命令修前/修后读数。

## DoD

- [ ] AC1 的改前/改后消息原文贴入任务体
- [ ] AC2 的判据、命令、读数与「若为假则不同」的对照贴入任务体
- [ ] `node --test plugin/test/claim-settlement-recovery.test.mjs` 全绿（`# fail 0`）
- [ ] 该文件自带的注入臂仍能把它驱动成红：至少贴 `QUAY_AC1038_ARMS` 中一条（如 `settle-wrong-identity` 或 `late-unqualified`）的 exit 与失败行，证明绿不是空转

## Touches

- `tasks/gap-claim-settlement-recovery-canonical-ref-write-failed.md`
- `plugin/test/claim-settlement-recovery.test.mjs`
- `plugin/scripts/claim-task.ts`
- `plugin/scripts/claim-task.sh`
- `plugin/scripts/release-task.sh`
