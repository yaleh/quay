---
id: gap-goal927-branch-model-acceptance-carrier
title: GOAL-927 五臂 acceptance 量具与 --bind 载体：实现
  scripts/analysis/goal927-branch-model-acceptance.mjs 并逐条激活 AC-1052..1056 与
  AC-1065/1066/1068/1069/1070
status: ready
labels:
  - gap
  - test
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-927
---
**type:** proposal

## Proposal

GOAL-927 已采纳五条新 AC（AC-1069 closure / AC-1070 matrix+bind / AC-1065 final audit / AC-1068 build separation / AC-1066 activation root），均为 draft；AC-1052..AC-1056 也仍 draft。它们共用的 `scripts/analysis/goal927-branch-model-acceptance.mjs` 今天 absent（AC-1067 红臂实测：五条具名 AC 的 carrier 只在 goal/GOAL-927 上解析，主检出缺席），因此五条退出 AC 无法激活，GOAL-927 每轮 insufficient。本任务实装这一份量具并逐条激活；⛔ 不改退出条件/阈值，⛔ 不造恒红/恒绿 stub。

## AC

- [ ] AC1｜量具实装：`scripts/analysis/goal927-branch-model-acceptance.mjs` 支持 `--arm invariant|init|activation|admission|shipped` 与 `--bind --reports docs/evidence/goal927/round`；九族读数逐条具名；同一脚本在 fixture 上绿、mutation 下红（贴 exit code 与首句）。
- [ ] AC2｜逐条判据实跑：从 goal store 取 AC-1052..AC-1056、AC-1065、AC-1066、AC-1068、AC-1069、AC-1070 的 criterion 各跑一次，贴 exit code；AC-1070 的 `--bind` 在报告目录缺失时 exit 3/1、在 fixture 上 exit 0。
- [ ] AC3｜逐条激活：对每条 AC 用 goal store 写 `status: active`；`goal show` 读回 active，`goal check --staleness` 不再报 `uncertifiable-executed-artifact`；贴 statusLog 与 capability 读数。
- [ ] AC4｜未越界：未改 GOAL-927 退出条件/任何 expect 阈值；`git diff --name-only develop...HEAD` 只含本任务 `## Touches` 的路径。

## DoD

真实落地 = 量具存在于树中、五个 `--arm` 与 `--bind` 都有真实 exit 读数、十条 AC 已逐条 active 且 capability 不再拒绝；⛔ 不以「AC 记录已创建」冒充激活，⛔ 不以 fixture 绿代替真实载体的红/绿。

## Touches

- scripts/analysis/goal927-branch-model-acceptance.mjs (new)
- scripts/analysis/goal927-branch-model-fixtures.mjs (new)
- docs/evidence/goal927/round/README.md (new)
- goals/AC-1052-完整-git-分支模型由统一只读判据判定-缺基线或无提交不能伪装满足.md
- goals/AC-1053-init-完整成功必然建立-develop-与独立主检出-未授权首个提交时如实未完成.md
- goals/AC-1054-cli-与-mcp-web-的-driver-激活入口统一要求完整分支模型并验证安全修复结果.md
- goals/AC-1055-常驻-driver-在分支模型失效后拒绝新的晋升与派发-修复后可恢复.md
- goals/AC-1056-打包安装入口与真实隔离任务链证明分支模型保证实际交付-证据独立可复核.md
- goals/AC-1065-goal-927-的终局判定必须由一次晚于实现-独立派发-读真实主检出与真实隔离任务落地的审计给出-夹具链与陈旧审计不得.md
- goals/AC-1066-goal-927-退出条件点名的每条-ac-必须已离开-draft-且判据须并排读出-它在自己的判据求值根上可判定-与.md
- goals/AC-1068-goal-927-的-真实-build-只作为单独产物步骤-测试消费预构建产物-不嵌套-build-必须由一条活在真实载.md
- goals/AC-1069-goal-927-退出条件点名的-ac-集合必须进入在域并各自由一次真实判据运行达成-子任务-done-与分支合并不能替.md
- goals/AC-1070-五臂证据矩阵的同轮同身份绑定与-实现先于运行-次序由单一判据判定.md
- tasks/gap-goal927-branch-model-acceptance-carrier.md
