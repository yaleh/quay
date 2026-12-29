---
id: gap-codebuddy-package-assemble-fails-verify-divergent-mcp
title: "`verify: a divergent package-root .mcp.json reds` 红在「the repo's own
  package must assemble」"
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Finding

`plugin/test/codebuddy-plugin-package.test.mjs` 的臂 `verify: a divergent package-root .mcp.json reds (one MCP declaration, not two)` 在 8 次 CI 样本中出现 2 次失败，信息逐字：

```
AssertionError: the repo's own package must assemble:
```

冒号后面为空。观测读数：

- 失败点在测试**开头那次装配调用**（`the repo's own package must assemble`），而不是被测断言给出了错误判定——即"验证器判错"这一层根本没走到。
- 该文件内的 `run()` 已经返回 `{ status, json, stdout, stderr }`（`:43-50`），但这条断言只把 stdout/stderr 拼在冒号后，失败时两者为空 ⇒ 装配为什么失败从消息里不可知（硬规则 3b：读不出与判定为假同形）。
- 该文件有意保持 hermetic（不读写真实的 `~/.codebuddy`，`:13-15`），因此装配失败不是在操作者机器态上发生的。

**成因待判定**：仓库状态（`.codebuddy` / codebuddy-package 目录、符号链接在 checkout 里的形态、临时目录）还是装配实现本身（`codebuddy-plugin-package.ts` 的 build/verify 路径）。本任务不预先认定其中一种。

粒度判定：separate —— 与其他各条红各自独立的测试文件与独立验收。

## AC

- [ ] AC1 **取假读数**：装配失败时把子进程的 `status`、截断后的 `stderr`（以及 `stdout` 尾部）带进断言消息。改前读数：消息正文为空 ⇒ 改后：用一次必然失败的装配（例如 `--out` 指向不可写或不存在的父目录）驱动该断言，消息里必须出现 `exit=<n>` 与非空 `stderr=`；贴出改前/改后两条消息原文。
- [ ] AC2 **复跑判定**：用同一条装配命令在干净 checkout 上复跑 ≥5 次（例如 `git worktree add` 出的独立目录，或断言前先把包目录清到已知态），贴命令、exit、stdout/stderr 摘要；据此判定是仓库状态还是装配实现的问题，并把判别依据写进任务体——判别须能取假：注入一个会让"仓库状态"这一解释为假的条件（例如把 `.codebuddy`/包目录整个移走后重跑），读数必须按判定改变。
- [ ] AC3 **处置**：按 AC2 的判定修（仓库态敏感 ⇒ 让装配对仓库态显式报出"缺什么"而不是空消息失败；实现问题 ⇒ 修实现），贴同一命令修前/修后读数。

## DoD

- [ ] AC1 的改前/改后消息原文贴入任务体（含那次"必然失败的装配"的完整命令与输出）
- [ ] AC2 的 ≥5 次复跑读数、判别依据与"若为假则不同"的对照贴入任务体
- [ ] `node --test plugin/test/codebuddy-plugin-package.test.mjs` 全绿（`# fail 0`），且下一次真实装配失败会自带原因（以 AC1 的改后消息为证）

## Touches

- `tasks/gap-codebuddy-package-assemble-fails-verify-divergent-mcp.md`
- `plugin/test/codebuddy-plugin-package.test.mjs`
- `plugin/scripts/codebuddy-plugin-package.ts`
