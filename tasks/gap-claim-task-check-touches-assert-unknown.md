---
id: gap-claim-task-check-touches-assert-unknown
title: "`AC2: --check-touches` 断言红，但失败信息不含被比较的读数"
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Finding

`plugin/test/claim-task.test.mjs` 的臂 `AC2: --check-touches refuses a candidate whose ## Touches overlap an in-flight peer; disjoint passes` 在 8 次 CI 样本中出现 2 次失败，信息逐字：

```
AssertionError: Expected values to be strictly equal
actual: 1, expected: 0
```

观测读数：

- 该文件内**没有**任何 `setTimeout` / 固定 sleep 构造（命中 0）⇒ 这不是靠调 sleep 就能解释的形态，但也**不等于**它是真缺陷。
- 断言是裸 `assert.equal(<量>, 0)` 形式，失败消息**不携带被比较对象的 identity**：从这段输出无法判断「哪一路 check 判成了 1」、也无法判断被比较的是什么（硬规则 3b 的形态——读不出与判定为假在输出上同形）。

**成因待判定**：可能是该臂真实的偶发缺陷（例如 in-flight peer 集合的读写之间存在真实竞态、或临时目录/锁残留），也可能是与时间无关但与运行环境相关的窗口。本任务不预先认定其中一种，先取读数再判定。

粒度判定：separate —— 与其他各条红各自独立的测试文件与独立验收。

## AC

- [ ] AC1 **取假读数**：把该臂的裸比较改为携带两侧完整对象（实际值、期望值，以及产出该值的 check 名与其输入）的断言消息；随后用一次最小注入把该 check 强制返回 1，失败消息必须能读出被比较对象的 identity。改前读数：消息里除 `actual/expected` 外无对象内容 ⇒ 改后必须出现（例如 `check=<name>`、`in-flight peers=[…]` 这类可读字段）。改前/改后两条消息原文都贴出。
- [ ] AC2 **复跑定位**：`node --test plugin/test/claim-task.test.mjs` 至少连跑 5 次，逐次贴读数（该臂 green/red、总 `# fail`），据此写出判定：真缺陷（给出根因与修法）或窗口（给出窗口的判别证据）。
- [ ] AC3 **判定与处置一致**：判定为窗口时**只**调整预算/超时并贴改前改后读数（⛔ 不改断言语义、⛔ 不降检、⛔ 不加 sleep 掩盖）；判定为真缺陷时修根因并贴同一条命令修前/修后的读数。

## DoD

- [ ] AC1 的改前/改后消息原文贴入任务体（并贴出注入的那一次红运行的完整失败行）
- [ ] AC2 的 5 次读数与判定结论（含判别所用命令与读数）贴入任务体
- [ ] `node --test plugin/test/claim-task.test.mjs` 全绿（`# fail 0`）
- [ ] 本任务的 diff 与 AC2 的判定一致（改的是预算，还是根因，二者可核）

## Touches

- `tasks/gap-claim-task-check-touches-assert-unknown.md`
- `plugin/test/claim-task.test.mjs`
- `plugin/scripts/claim-task.sh`
- `plugin/scripts/claim-task.ts`
