// goal-body-sections.ts — GOAL body 的 `## ` 节切分与「退出条件 / 范围 / 业务目标」谓词（唯一一份切分正则）。
//
// MIGRATED OUT of goal-driver.ts (tasks/gap-routine-architecture-analysis-god-module-goal-driver-7643-lines):
// 两个判官模块（goal-sufficiency-judge.ts / goal-objective-judge.ts）与入口文件里的
// `buildSufficiencyFollowupPrompt` 都读它 ⇒ 落成一片叶子，避免任一方把入口文件再 import 回来
// （那会与 goal-driver.ts 的 re-export 闭成值环）。
//
// ⛔ 切分与谓词语义逐字未改（纯搬移）：`## ` 是唯一一份切分正则、标题后只允许水平空白（`\s*` 会吞空行）
//    的理由都随注释搬来。

/** 一个被抽出的节：`heading` = 标题行去掉前导 `##`/空白后的**逐字**文本（含标题自带的后缀限定语，
 *  如 `范围（docs/design/… §7 阶段2）`——判官要能看到限定语本身，见 `scopeSections`），
 *  `text` = 标题后至下一 `## ` 标题（或结尾）的节体，已 trim。 */
export interface BodySection {
  heading: string;
  text: string;
}

/** 把 body 按 `## ` 标题切分成节（**唯一**一份切分正则；⛔ 不抄第二份——两份漂移是下一个「读不到」
 *  缺陷的源头，同 `regex-escape.ts` 收拢十二条逐字重复体的理由）。
 *
 *  `heading` = 标题行去掉前导 `##`/尾随水平空白后的文本；`text` = 标题后至下一 `## ` 标题（或结尾）的
 *  节体，已 trim。**按哪种标题取节**由各调用方的谓词决定（逐字 / 前缀 / 段级），本函数不认识「退出条件」。
 *
 *  ⛔ 标题后只允许水平空白，不用 `\s*`——`\s` 含 \n，会把「标题后紧跟的空行 + 下一节标题」吞进标题
 *  匹配，导致空节被误判为「有内容」（原 `exitConditionsText` 注释的同一理由）。 */
export function splitSections(body: string): BodySection[] {
  const re = /##[ \t]+([^\r\n]*?)[ \t]*\r?\n([\s\S]*?)(?=\r?\n##[ \t]|$)/g;
  const out: BodySection[] = [];
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) {
    out.push({ heading: m[1].trim(), text: m[2].trim() });
    // 空匹配不可能出现（每个匹配至少吃掉标题行 + 换行），但显式防御死循环。
    if (re.lastIndex === m.index) re.lastIndex += 1;
  }
  return out;
}

/** 取 body 里标题逐字等于 `heading`（`allowHeadingSuffix` 打开时改为**前缀**匹配）的全部节。
 *
 *  `allowHeadingSuffix` 用于 `范围`（真实标题几乎都带后缀：`## 范围（docs/…）` / `## 范围与非目标`），
 *  逐字匹配在这种情况下**结构上读不到这一节**，正是本任务要修的缺陷原样重现（同
 *  `task-status-drift-check.ts` 的 `## Acceptance Criteria (runnable — …)` 那个实例）。
 *
 *  ⚠️ 退出条件**不走本函数**：`## 统一指标与退出条件` 把限定语放在**前面**，前缀模式同样读不到，
 *  故它走段级谓词 `isExitConditionsHeading`（见下）。 */
function extractSections(body: string, heading: string, opts: { allowHeadingSuffix?: boolean } = {}): BodySection[] {
  return splitSections(body).filter((s) =>
    opts.allowHeadingSuffix === true ? s.heading.startsWith(heading) : s.heading === heading,
  );
}

/** 合并标题里连接两个并列块的**段分隔符**（`## 统一指标与退出条件` 的 `与`、`## 退出条件、范围` 的 `、` …）。 */
const HEADING_SEGMENT_SEP = /[与和及、,，/／]/;

/** 一个 `## ` 标题是否**就是**（或**并列含有**）`segment` 这一节（本文件两处按名取节共用**一份**谓词：
 *  `退出条件` 与 `业务目标`；⛔ 不抄第二份）。
 *
 *  接受（以 `退出条件` 为例）：`退出条件`、`退出条件（终态）`、`统一指标与退出条件`、`退出条件与元机制回读`。
 *  ⛔ 拒绝：`教训回读（不是退出条件）`、`非退出条件`——含 token 但**不是**这一节，所以按「段」判：
 *  以分隔符切开、剥掉段尾的括号限定语后，**某一段逐字等于** `segment`。直接用 `includes("退出条件")`
 *  会把本仓 GOAL-909/910 的真实标题 `## 教训回读（不是退出条件）` 读成退出条件节。
 *
 *  WHY（2026-12-11 cross-project dogfood `c1-0lg3ed`，本仓 GOAL-918 实例）：旧实现要求标题逐字
 *  等于 `退出条件`，`## 统一指标与退出条件` 结构上读不到 ⇒ `hasExitConditions` 返回 false ⇒
 *  `goalSufficiencyVerdict` 在**读任何在域 AC 之前**就 `return "insufficient"`（硬规则 3b 的镜像
 *  形态：不是把「读不懂」伪装成合格，而是把「写下了」读成「没写」，目标静默卡死）。
 *  ⛔ 三态语义不变：本谓词只扩大「这一节在哪」的识别面；判不出仍取 insufficient，方向不变。 */
export function headingCarriesSegment(heading: string, segment: string): boolean {
  return heading
    .split(HEADING_SEGMENT_SEP)
    .map((seg) => seg.trim().replace(/[（(][\s\S]*$/, ""))
    .some((seg) => seg === segment);
}

/** `## 退出条件`（含合并/带限定语形态）的标题谓词，见 `headingCarriesSegment`。 */
function isExitConditionsHeading(heading: string): boolean {
  return headingCarriesSegment(heading, "退出条件");
}

/** 取 body 的 `## 退出条件` 节文本（标题后至下一 `## ` 标题或结尾；节体 trim）。无该节 / 节体空 ⇒ ""。
 *  多个命中取**第一个**（与本次改动前 `all[0]` 的行为一致）。标题识别见 `isExitConditionsHeading`。 */
export function exitConditionsText(body: string): string {
  const all = splitSections(body).filter((s) => isExitConditionsHeading(s.heading));
  return all.length > 0 ? all[0].text : "";
}

/** body 是否含非空的 `## 退出条件` 节（标题存在且节体有非空白内容——「写下了」，⛔ 不是「只有标题」）。 */
export function hasExitConditions(body: string): boolean {
  return exitConditionsText(body).length > 0;
}

/** 取 body 里全部 `## 范围…` 节（标题前缀匹配 ⇒ 带后缀的标题也算，见 `extractSections`）。
 *  只收**节体非空**的节（空节不携带任何「该目标有几块」的信息，进 prompt 只会占位）。
 *
 *  WHY（本任务的机制缺口）：`buildSufficiencyPrompt` 原先把 `goal_title` + `## 退出条件` + 在域 AC
 *  三样喂给充分性判官。而本仓/靶子仓的退出条件刻意写成**不写死数字**的结构性自指句式（「本目标名下未被
 *  superseded 的全部 criterion 状态为 achieved」）——它对任意数量的在域 AC 都同样成立，本身**不携带**
 *  「这个目标应该有几块」的信息。那个信息实际写在 `## 范围` 节，而判官看不到这一节 ⇒ 判官能否识别
 *  「当前只有 1 条 AC，还不够」完全依赖**标题是否恰好写得够详细**，没有任何结构性保障。 */
export function scopeSections(body: string): BodySection[] {
  return extractSections(body, "范围", { allowHeadingSuffix: true }).filter((s) => s.text.length > 0);
}
