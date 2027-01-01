---
id: gap-domain-history-pilot-checker-digests-live-workspaces
title: "domain-history: pilot checker 臂摘要真实工作区的 .quay 整树，导致 fan-in 间歇性红"
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1108
---
## Proposal

`plugin/test/domain-history-compact-pilot-checker.test.mjs` 的第 5 臂（"checking an existing campaign TWICE causes zero new invocation"）把**三个真实工作区**的整个 `.quay` 树递归做摘要，并在检查前后比较：

```js
for (const root of PRIVATE.workspaceRoots) { … walk(path.join(root, ".quay")) … }
const before = treeDigest(); … const afterFirst = treeDigest();
assert.equal(afterFirst, before, "the first check WROTE into the campaign's workspace");
```

`PRIVATE.workspaceRoots` 来自证据里的 campaign roots——也就是 `/data/home/yale/work/quay`、`/home/yale/work/wesep-js`、`/home/yale/work/plantuml-js` 这三个**活体项目**。routine 轮次、driver 的翻转提交、以及任何真实评估运行都会写这些目录，因此该断言**本质上取决于环境静止**。

它还有第二个活体依赖：

```js
assert.equal(runDirs.filter((name) => name.startsWith("rep-2026")).length, 3, `a new run was minted by checking: …`);
```

即"这几个工作区的 `rep-2026*` 运行目录恰好三个"。任何人在这些项目里跑过一次评估就会打破它。

**实测**：2027-01-01 本轮在这三个项目里跑了真实评估后，该臂在 **develop 上同样红**（不是本分支引入），并曾使 fan-in 的 `develop-red-set` 报 `reds: 1`，间歇性挡住其它任务的落地。

这是测试隔离违规（仓库自己的 test-isolation 契约対象），不是产品缺陷；但它每天在挡路。

## Plan

把该臂的判据改成**它真正想证明的性质**，而不是快照活体目录：

1. 「检查两次不写」→ 摘要范围限定到 checker **可能写**的路径（campaign bundle 目录 + `.quay/reports/latest.json`），⛔ 不再递归三个项目的整个 `.quay`。
2. 「没有 mint 新 run」→ 改为**前后运行目录清单不变**（`runInventory()` 前后比较），⛔ 不再断言"`rep-2026*` 恰好 3 个"。这比原断言更强：任何新旧 run 的增删都会被抓住，而不只是 2026 年的。
3. ⛔ 不删该臂、不降低其断言强度；替换后必须仍能取假：手工往任一 campaign 的 `.qay` 或 runs 目录写一个文件，臂必须红。

## AC

- [ ] `bash scripts/test.sh plugin/test/domain-history-compact-pilot-checker.test.mjs` 退出码 0，且第 5 臂仍在（标题含 `TWICE causes zero new invocation`）
- [ ] 该臂不再读取三个真实工作区的整个 `.quay` 树：`grep -c 'path.join(root, ".quay")' plugin/test/domain-history-compact-pilot-checker.test.mjs` 为 0，或该路径已被限定到子目录
- [ ] 负控制：在一次临时运行中向被摘要范围内写入一个文件后，该臂会红（把该读数记进任务体），证明改写后仍能取假
- [ ] `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` 退出码 0

## DoD

- [ ] 在**此评估运行过之后**（三个真实工作区里已有大量 `rep-2026*` / `rep-2027*` 目录）该臂仍绿——这是它过去做不到的
- [ ] 变更落在 develop，`task_check` 返回 `ok:true`
- [ ] 任务体记录 develop 上该臂红的原文与 `develop-red-set: reds 1` 的读数作为因果证据

## Touches

- plugin/test/domain-history-compact-pilot-checker.test.mjs
- tasks/gap-domain-history-pilot-checker-digests-live-workspaces.md