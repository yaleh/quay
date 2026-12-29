---
id: GOAL-932
title: Quay 独立领域历史分析：共享报告运行管理、THSR领域策略与单向消费契约
status: active
kind: goal
origin: 本会话用户2026-12-30直接批准按Q1合同→Q2–Q4
  task-only→Q5–Q7完整域→Q8真实评估→Q9发布执行，并要求正式查重/空闲ID检查/写后ABI读回。Cloudpit单向依赖Quay；本Goal不把peer转述当授权，不操作Cloudpit任务。
activatedAt: 2026-12-29T17:52:43.572Z
statusLog:
  - at: 2026-12-29T17:52:43.572Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
---
## 命题

Quay 对自己管理的 Task、Goal/AC、Commit、生命周期/验收事件和 worker 执行事实形成独立可生成、可查询、可验证的领域历史分析。保留一套既有 report 运行管理，新增有明确 kind/schema 的领域分析策略，复用现有 THSR 领域算法而不是长期保留两个权威生成器。完整不可变领域分析是权威，PEC 图/四视图是可选可重建派生，不是报告发布的前置。Cloudpit 单向消费公共契约，自己的会话语义、应用分析/分组、用户授权和Web交互不进入Quay运行前提。

## 范围

Q1（AC-1101）：独立领域合同、可机读能力与代表性正反样本；未知kind明确拒绝，不让旧CLI忽略flag后启动错误生成器。Q2（AC-1102）：明确corpus/依赖闭包及来源权威的冻结快照；task status的merge-target ref和body等工作树来源不冒充同一ref；保留原始证据范围/hash、各source截点及缺失/截断。Q3（AC-1103）：共享report执行器的有限analyzer接缝，持久kind/计划与预算、取消/恢复/分片/provenance；旧claims默认schema/latest保持原义。Q4（AC-1104）：Quay独立task-only抽取和主题/关系/发展/openItems合成，多成员和多证据不丢，不依赖Cloudpit源码/服务/profile。

Q5（AC-1105）：复用既有task/goal历史与worker读取器，补齐Goal/AC/Commit/事件/attempts来源及分析输入；执行终态、fan-in、Task done、Goal achieved独立；只输出有作用域的不透明session关联，不解析会话内容。Q6（AC-1106）：跨run身份、unresolved和旧THSR无损兼容；原kind/方向/证据保留；PEC可选派生，缺席/错误不阻塞权威报告发布。Q7（AC-1107）：CLI-first公共plan/run/status/show/query/evidence/validate/cancel及有界分页，kind-scoped latest/缓存，scope/hash/cursor与证据安全。Q8（AC-1108）：实现后真实项目运行与独立语义评估，冻结回复可重放，不能仅凭fixture/schema/hash证明质量。Q9（AC-1109）：真实独立build/release与干净安装headless验证，源码/发布/安装/部署证据分开。

## 执行顺序

Q1先落实公共合同和正反样本；Q2–Q4形成明确标注的task-only可用切片；随后Q5–Q7补齐本Goal声明的领域；再执行Q8真实运行/评估与Q9发布验证。代码实现、真实模型评估、发布各有独立任务与AC。任务全部通过本仓库ABI和既有promotion/worker drivers推进，不另开平行执行系统，不停别的在飞工作。AC判据载体由各任务实现，载体未落地前保持draft并由goal-driver按真实能力激活，不造占位绿。任务派发不依赖AC必须active。

## 边界与兼容

分析corpus与Cloudpit显示window独立：改变显示窗/分页/选中/导航为零模型只读操作，不静默改变生成输入。plan是零模型预检和可绑定输入；run消费明确的plan/snapshot，不在用户确认后偷偷换语料。源/适配不支持、未评估、未导入、截断与已评估0分开。报告引用完整性不等于语义解释正确。主题不是Goal别名或强制树层级，不自动创建/激活任务，不自动结案residual。相同任务/证据锚点集合不能自动证明两个语义主题相同。

旧GOAL-920仍承担原claims/运行/兼容义务，本Goal不静默删除其原Web UI或其它退出条件；后续不扩建第二Cockpit。已achieved的GOAL-923/929/931及done PEC-001..013只复用，不为新增需求重开。PEC-001/010中保持THSR长期平行的旧归属约定，在本新增领域能力范围内由本次人的方向取代；历史产物、证据和旧读取兼容保留，不改历史事实。已存在的图/claim-residual库要组合复用而非重复造。公共合同不被PEC19键或lanes五泳道视觉合同绑死，lanes旧契约保持兼容。

跨仓只以发布capability、schema与合同样本验收连接；本仓depends_on只填本仓真实任务ID。Cloudpit M7验其实际resolver选中的安装Quay，不能以本仓源码CLI冒充；Cloudpit M5只有在M2–M4和发布能力具备后退役旧生成。Cloudpit A的用户接受不能由worker代签，且不是Quay领域运行前置。Quay不认识Cloudpit路由/UI session ID/认证票据，不回调Cloudpit。

## 非目标

不新增driver kind，不新造第二报告调度器/模型网关，不默认更改已有transport/model/角色权限；不引入费用/用户/租户预算账本，工作量估计和执行保护不是计费系统。不按显示时间窗裁剪默认corpus；不把旧claims补造为themes；不在自动测试/fan-in中真实调用模型或嵌套build；不以缺资源为完成，不擅自重启产品服务，不修改其它人的未提交工作。

## 退出条件

1. AC-1101..AC-1109逐项有可运行判据并由真实证据通过；不以任务合并代替AC/Goal达成。
2. Q4 task-only切片必须明确其它source未覆盖，AC-1104通过绝不单独关闭本Goal；Goal只有完整声明范围的Q5–Q7及Q8/Q9证据具备才可achieved。
3. 无Cloudpit检出/服务/profile仍可通过Quay发布入口独立plan、生成、读、查证据和验证；旧claims和latest行为不被新kind污染。
4. 至少有实现后的真实项目领域分析产物、来源/模型/快照绑定和独立语义审阅；fixture、重放与schema检查是必要非充分证据，资源缺失保持unfinished。
5. 发布安装验证独立于源码merge；Quay实际build步骤产出的artifact与验收消费同一digest，不在测试或fan-in内嵌build。
6. 权威分析保留多标签成员、原关系kind/方向/多证据、发展/openItems与unknown；可选PEC缺席/失败不作为报告发布阻塞。