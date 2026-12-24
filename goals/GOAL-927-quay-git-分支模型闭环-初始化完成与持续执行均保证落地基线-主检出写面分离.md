---
id: GOAL-927
title: Quay Git 分支模型闭环：初始化完成与持续执行均保证落地基线、主检出写面分离
status: active
kind: goal
origin: 用户 2026-12-24 在会话 quay init 的 author/develop 分支保障中，先确认 develop
  必须建立且主检出异于 develop，随后明确授权按已讨论的 1 Goal / 5 AC / T0–T5 方案创建并激活 Goal/tasks。实证来源为
  2026-12-17 pitlane 两次 fan-in dirty-tree 失败与 off-baseline 成功对照、本次第三方 0.39.0
  init 记录及当前源代码只读核查。
activatedAt: 2026-12-24T08:12:32.921Z
branch: true
---
## 命题

对使用 Git worktree/fan-in 的执行模式，quay init 报告完整成功时，refs/heads/develop 必须可解析为 commit，主检出必须在另一条可解析为 commit 的本地工作分支，且关系通过既有兼容性判断。author 是默认约定而非协议名。持续执行的新工作准入必须消费同一完整判断，不能把未建立、违反、未评估与满足混同。

## 范围

A（AC-1052）：完整模型统一只读判断，覆盖 unborn master/main/develop、缺基线、on-baseline、detached/读取失败及合法默认/自定义/保留工作分支。B（AC-1053）：fresh/rebuild/合法配置重跑/branch-model-only 的最终后置保证；授权的初始化闭集提交后一次收敛；未授权首个提交则保留脚手架但以未完成和非成功退出说明，不无条件 ready。C（AC-1054）：CLI 与 MCP/Web 激活规则一致，安全修复后重判，拒绝 restart/resume 不先破坏原运行或 halted 状态。D（AC-1055）：常驻晋升与 worker 准入轻量只读复核，失效后不开始新工作，恢复后可继续。E（AC-1056）：从真实构建并安装的插件入口到隔离真实任务 worktree→验证→fan-in 的独立可核验证据。

## 隔离与执行

采用 branch: true；产品实现和验收机件先集成到 goal/GOAL-927，不自动合回 develop、不发布、不部署到其他项目、不重启其他项目。任务顶层 goal_ac 绑定实际负责的 AC，使调度/fan-in 使用 Goal 落点。T0 为 gap-branch-model-acceptance-carrier；T1 为 gap-branch-model-complete-invariant，依赖 T0；T2 为 gap-init-success-requires-established-branch-model，依赖 T1；T3 为 gap-driver-activation-requires-established-branch-model，依赖 T1；T4 为 gap-driver-admission-rechecks-branch-model，依赖 T3；T5 为 gap-branch-model-shipped-entry-e2e，依赖 T2 与 T4。具体任务契约只存在于任务体，Goal 不复制其全部 AC/DoD。

## 判据启用与证据纪律

AC-1052..AC-1056 初始 draft：它们指向 T0 将交付的 scripts/analysis/goal927-branch-model-acceptance.mjs 五个 arm。当前未写出的机件不冒充可评估判据；不得强制激活、不得伪造恒红/恒绿 stub、不得复用原本已绿的 suite 充当新契约。T0 须实际运行旧实现，给出可归因 red 与非空正负控制，机件自身测试可绿而产品验收为红；之后由既有 Goal driver 在真实载体可用时评估并激活 AC。Task done/merge、AC achieved 与 Goal achieved 独立判断；本次激活仅表示启动工作，不宣称目标达成。draft 尚未启用需可见，不通过伪造已启用状态消除读数。

## 非目标

不默认 git add -A 或替用户提交全树，不清除/夹带无关暂存与工作树内容；不修改 fan-in clean-tree 安全边界，不重设计 doc↔develop 语义同步，不以分支切换声称 index 隔离，不强迫既有项目改名 author。不给激活增加 full suite、通用健康门或 untracked-file veto。不自动切换常驻回合中的用户分支，不 stash/清文件，不杀掉已准入/在飞/fan-in 工作。不声称本准入检查消除一切人为并发 Git 变更的竞态。发布、生产部署、其他 workspace 改动及 Goal 分支合回均需另行决定。

## 退出条件

AC-1052、AC-1053、AC-1054、AC-1055、AC-1056 均须由各自真实执行的 criterion 达成；不得以子任务 done 或分支已合并替代。完整矩阵和结果绑定被测源码/产物身份及本轮场景/运行，缺失、陈旧、未执行、篡改证据不得通过；真实机制运行须发生在对应实现之后。最终由独立派发审计者重读 Git 事实与运行载体，至少一条真实隔离任务完成 worktree→验证→fan-in，主检出保持 off-develop 且保留不冲突脏文件。真实 build 只作为单独产物步骤，测试消费预构建产物、不嵌套 build。Goal 分支是否合回 develop 与发布由用户后续决定。