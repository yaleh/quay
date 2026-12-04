---
id: GOAL-916
title: 例程型驱动（goal/quality/meta）整体停摆 23 天无读数转红：谁、用哪条【循环外】通道报出来
status: draft
kind: goal
origin: >-
  【要裁定什么】当 goal/quality/meta 三类例程驱动由一个 anchor 承载、而该 anchor
  停摆时，谁是【不在这个循环里】的观测者？可选通道各自的代价是什么？

  【选项与代价】① systemd user unit 承载 anchor + OnFailure/PushNotification
  通告：成本=必须先有『有意停摆』标记，否则会把人刻意停掉的循环读成故障并自动重启（与『deliberately stopped service
  是运维决定』相抵）；② 在已独立常驻的 `quay serve` 进程里比对六类 kind
  的载体年龄，超阈值置红并推送：成本=仍要有人看/有人订阅，且多一处跨进程耦合（anchor 与 serve 同机失联时一起失效）；③ 不新增机制，由
  manager/人按周期核 `quay driver status`：成本=占人注意力，23 天这类静默停摆会重复。

  【实测依据】drivers.meta.staleSecs = 2003789（meta-driver 机械采集于 2026-12-04T01:35:32Z）

  【为什么不能机械决定】本轮读数：drivers.goal / quality / meta 的载体 staleSecs = 2,003,694 /
  2,003,544 / 2,003,789（约 23 天，lastTs 全停在 2026-11-10T21:0xZ），同一时刻 promotion /
  worker / outer 只有 22 / 9 / 28 秒 ⇒ 三个例程型 kind 整体停摆 23 天，而其间没有任何读数转红（AC-945
  在此期间仍判 pass）。`.quay/goal-control.json` 记 halted:false（mtime 2026-09-07 后未变）⇒
  这不是登记过的停摆。唯一观测者 meta-driver 自身就在停摆集合内（硬规则 4b：自产的量判不了自己是否活着）；独立通道一条已在 AC-147 被判
  superseded（『改由后续裁定由 driver 承接』）。发生次数：1 次 /
  本窗口（只能查到这一次载体级停顿；历史读数在停摆期间无人采集，无法给出更早的计数 ⇒ 不把它抬成阻塞前置）。

  【怎么关闭】认可某个选项 ⇒ goal-store write <id> --status active；否决 ⇒ 保持 draft 或标
  superseded。
---
## 背景
待裁定的方向问题：当 goal/quality/meta 三类例程驱动由一个 anchor 承载、而该 anchor 停摆时，谁是【不在这个循环里】的观测者？可选通道各自的代价是什么？
为何机器不能自决：本轮读数：drivers.goal / quality / meta 的载体 staleSecs = 2,003,694 / 2,003,544 / 2,003,789（约 23 天，lastTs 全停在 2026-11-10T21:0xZ），同一时刻 promotion / worker / outer 只有 22 / 9 / 28 秒 ⇒ 三个例程型 kind 整体停摆 23 天，而其间没有任何读数转红（AC-945 在此期间仍判 pass）。`.quay/goal-control.json` 记 halted:false（mtime 2026-09-07 后未变）⇒ 这不是登记过的停摆。唯一观测者 meta-driver 自身就在停摆集合内（硬规则 4b：自产的量判不了自己是否活着）；独立通道一条已在 AC-147 被判 superseded（『改由后续裁定由 driver 承接』）。发生次数：1 次 / 本窗口（只能查到这一次载体级停顿；历史读数在停摆期间无人采集，无法给出更早的计数 ⇒ 不把它抬成阻塞前置）。

## 范围与非目标
作用域：plugin/scripts/driver-runtime.ts, plugin/scripts/driver-anchor.ts, packages/quay/src/serve/serve.ts
选项与代价：① systemd user unit 承载 anchor + OnFailure/PushNotification 通告：成本=必须先有『有意停摆』标记，否则会把人刻意停掉的循环读成故障并自动重启（与『deliberately stopped service 是运维决定』相抵）；② 在已独立常驻的 `quay serve` 进程里比对六类 kind 的载体年龄，超阈值置红并推送：成本=仍要有人看/有人订阅，且多一处跨进程耦合（anchor 与 serve 同机失联时一起失效）；③ 不新增机制，由 manager/人按周期核 `quay driver status`：成本=占人注意力，23 天这类静默停摆会重复。
非目标：本记录只承载「要人作何选择」，不预先承诺任一选项的落地——选定后的落地作为后续工作另立案。

## 退出条件
认可某个选项 ⇒ goal-store write <id> --status active；否决 ⇒ 保持 draft 或标 superseded。