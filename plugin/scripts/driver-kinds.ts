// plugin/scripts/driver-kinds.ts — Layer 0 · kind registry 数据表（从 driver-runtime.ts 迁出）。
//
// 为什么单独成文件（gap-routine-architecture-analysis-god-module-driver-runtime-5262-lines）：
// driver-runtime.ts 是一个 5000+ 行的 god module；**读**这张表的两个簇（载体观测 / 版本读数）本来
// 就只依赖它，把它放在同一文件里让那两个簇无法成为叶子模块。数据表是纯数据（零 import），
// 因此搬出去之后两个新模块可以 import 它而不产生任何反向边。
//
// ⛔ 单一真相源不变：driver-runtime.ts 仍**再导出**本文件的全部四个符号，历史 import 面
// （cli/driver.ts、start-drivers.ts、六个 driver、plugin/test/*）的名字与身份都不变。
//
// ⚠️ 构建侧联动：packages/quay/scripts/build-plugin-dist.mjs 的 scanPluginSelfReferences() 从
// 这张表的 `driver: "<name>.ts"` 字段派生「哪些 driver 脚本要进 dist 入口集」。该扫描原来只读
// driver-runtime.ts ⇒ 表搬走后它必须跟着改成扫全部 plugin/scripts/*.ts（已同轮修改），
// 否则六个 driver 会静默地从 shipped artifact 里消失。

/** 驱动 kind 标识（promotion/worker = 任务处理型，继承 0+1a；outer = 例程型，继承 0+1b——AC143 承接
 *  outer 的纯机械 A/B 段；quality = 例程型（AC144，1b）——均无任务池/无选择/无 verify）。 */
export type DriverKind = "promotion" | "worker" | "outer" | "quality" | "meta" | "goal";

/** 一个 kind 的 registry 条目（KIND_* 八张 bash 表 → 一个 TS 数据结构）。 */
export interface KindSpec {
  /** driver .ts 文件名（相对 <root>/plugin/scripts/）。 */
  driver: string;
  /** 状态文件前缀（<prefix>.pid / <prefix>-supervisor.pid / <prefix>-supervisor.log …）。 */
  prefix: string;
  /** 支持的动词（__supervise 是内部模式，非用户动词）。 */
  verbs: readonly string[];
  /** cap 旗标名（promotion=--cap；worker=--concurrency）。 */
  capFlag: string;
  /** 是否透传 --interval（promotion 是定时驱动；worker 常驻选择环无 --interval）。 */
  hasInterval: boolean;
  /** 是否透传 --reconcile-interval（仅 worker 常驻选择环有边沿触发+无地板的问题）。 */
  hasReconcile: boolean;
  /** --pid-file 语义：true=驱动自写自己的 pid（单值覆盖）；false=in-flight 子进程 pid（append）。 */
  pidSelf: boolean;
  /** run-id 前缀（缺省 run_id = <prefix>-<epoch>）。 */
  runPrefix: string;
  /** 载体文件（相对 .quay/）。⛔ 顺序【不是】主载体优先级——status 的 carrier_path 取
   *  「实际存在的第一个」（见 carrierStats 的 primaryPath）：registry 表把 outcome 排在 round 前，
   *  但只有同时写两个名字的 workspace 才两个都有；只写新名字的项目取首个会报一个不存在的路径。 */
  carriers: readonly string[];
  /** 载体记录的时间戳键（缺省 ts；quality 的判词载体用 judgedAt——gap-meta-carrierstats）。 */
  tsKey?: string;
  /** 控制态文件（相对 .quay/；drain 写它、驱动判停读它）。 */
  controlFile: string;
}

/** 8 张 bash registry 表 → 单一 TS 数据表（AC139-2 单一真相源）。 */
export const DRIVER_KINDS: Record<DriverKind, KindSpec> = {
  promotion: {
    driver: "promotion-driver.ts",
    prefix: "promotion-driver",
    verbs: ["start", "stop", "drain", "resume", "status", "restart", "liveness"],
    capFlag: "--cap",
    hasInterval: true,
    hasReconcile: false,
    pidSelf: true,
    runPrefix: "pm-prod",
    carriers: ["promotion-outcome.jsonl", "promotion-round.jsonl"],
    controlFile: "promotion-control.json",
  },
  worker: {
    driver: "worker-driver.ts",
    prefix: "worker-driver",
    verbs: ["start", "stop", "drain", "resume", "status", "restart", "liveness"],
    capFlag: "--concurrency",
    hasInterval: false,
    hasReconcile: true,
    pidSelf: false,
    runPrefix: "wk-prod",
    carriers: ["worker-outcome.jsonl", "worker-round.jsonl"],
    controlFile: "worker-control.json",
  },
  // AC143：outer 例程型 kind（继承 Layer 0 + 1b，⛔ 非 1a 任务处理型）。无 cap 概念（例程是「读→报」
  // 不是「spawn 执行者」），capFlag 仅为 registry 字段齐整（⛔ 生产不传 --cap 给 outer）。carriers 单一：
  // 每轮无条件写一条 round 记录（含 facts），AC1 生产载体。
  outer: {
    driver: "outer-driver.ts",
    prefix: "outer-driver",
    verbs: ["start", "stop", "drain", "status", "restart", "liveness"],
    capFlag: "--cap",
    hasInterval: true,
    hasReconcile: false,
    pidSelf: true,
    runPrefix: "ot-prod",
    carriers: ["outer-round.jsonl"],
    controlFile: "outer-control.json",
  },
  quality: {
    driver: "quality-gate-driver.ts",
    prefix: "quality-driver",
    verbs: ["start", "stop", "drain", "resume", "status", "restart", "liveness"],
    capFlag: "", // 例程型 kind 无任务池 ⇒ 无 cap（driverArgvForKind 仅在 opts.cap 非空时拼 capFlag）
    hasInterval: true,
    hasReconcile: false,
    pidSelf: true,
    runPrefix: "qg-prod",
    carriers: ["quality-round.jsonl"],
    tsKey: "judgedAt",
    controlFile: "quality-control.json",
  },
  // meta：机制演进复核（例程型，继承 Layer 0 + 1b）。唯一例程 = meta-review：跑 active goal 各 AC 的
  // criterion → 机械算 divergence → 【读数变了/给了 focus/到地板】才派语义半（事件触发 + 定时器地板，
  // 08-23 SPEC §5 的机械形态）。无任务池 ⇒ 无 cap（同 quality/outer）。
  meta: {
    driver: "meta-driver.ts",
    prefix: "meta-driver",
    verbs: ["start", "stop", "drain", "resume", "status", "restart", "liveness"],
    capFlag: "",
    hasInterval: true,
    hasReconcile: false,
    pidSelf: true,
    runPrefix: "mt-prod",
    carriers: ["meta-driver-round.jsonl"],
    controlFile: "meta-control.json",
  },
  // goal（gap-goal-driver-mechanical-ring，G6）：goal 机械环例程型 kind（继承 Layer 0 + 1b，同
  // quality/meta）。每轮对每个 active GOAL 跑其 AC 的 criterion → verdict → 写 evidence、I2 推导
  // flip achieved、I3 判陈旧三态、I4 查分歧，一条 Fact[] 写 .quay/goal-round.jsonl。无任务池 ⇒
  // 无 cap（同 quality/outer/meta）。
  goal: {
    driver: "goal-driver.ts",
    prefix: "goal-driver",
    verbs: ["start", "stop", "drain", "resume", "status", "restart", "liveness"],
    capFlag: "",
    hasInterval: true,
    hasReconcile: false,
    pidSelf: true,
    runPrefix: "gl-prod",
    carriers: ["goal-round.jsonl"],
    controlFile: "goal-control.json",
  },
};

export const KNOWN_KINDS = Object.keys(DRIVER_KINDS) as DriverKind[];
