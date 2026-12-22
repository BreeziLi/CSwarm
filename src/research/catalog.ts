import type { Stage, Signal, RoleId, RoleSpec, StageSpec, SignalSpec } from "./types.js";

export const roles: Record<RoleId, RoleSpec> = {
  literature: {
    name: "文献检索员", reviewer: false,
    task: "从可用原文梳理研究问题、最接近的方法和已有结论",
    output: "文献与关键证据索引",
    check: "每项主张可定位到原文页码或图表，二手转述单列"
  },
  skeptic: {
    name: "独立质疑者", reviewer: true,
    task: "寻找已有工作能解释拟议贡献的情形",
    output: "创新性疑点和可证伪条件",
    check: "每处疑点都有出处和能区分两种解释的观测"
  },
  replicator: {
    name: "复现工程师", reviewer: false,
    task: "逐项对照原论文图表、基线、消融与现有产物",
    output: "复现覆盖表",
    check: "逐项标明已复现、替代设置或缺失，并附对应版本"
  },
  auditor: {
    name: "设置核对员", reviewer: true,
    task: "独立比对数据划分、模型、代码、种子和评估脚本",
    output: "设置差异与结果复用清单",
    check: "可复用项有同配置记录，影响可比性的差异单列"
  },
  method: {
    name: "方法设计者", reviewer: false,
    task: "界定每项改动的作用机制、预期收益与失效情形",
    output: "方法版本与研究假设对照表",
    check: "每个假设都有可观测指标和推翻条件"
  },
  designer: {
    name: "实验设计员", reviewer: false,
    task: "明确对照、样本、种子、指标、预算和停止规则",
    output: "实验设计与消融矩阵",
    check: "比较双方样本和预算对齐，主指标与探索指标分列"
  },
  resources: {
    name: "资源核对员", reviewer: false,
    task: "盘点可复用权重、下载量、持久盘容量和授权时段",
    output: "首批规模与资源预算估算",
    check: "资源归属、费用上限和未知项明确，估算与实付分列"
  },
  runner: {
    name: "运行负责人", reviewer: false,
    task: "核对本批任务归属、授权范围、配置和停止条件",
    output: "批次责任表和检查点清单",
    check: "同一资源同一时段只有一位负责人，批次与批准范围一致"
  },
  monitor: {
    name: "进度核对员", reviewer: false,
    task: "按任务和尝试号区分排队、计算、落盘、收取与核验",
    output: "分批进度与收尾状态表",
    check: "计算、实例和计费各有核验时间及来源，未知状态保留"
  },
  verifier: {
    name: "产物核验员", reviewer: true,
    task: "独立核对任务编号、配置、日志和结果文件",
    output: "产物验收表与缺件清单",
    check: "每份结果能追溯到一次尝试，已收取与已核验分列"
  },
  statistician: {
    name: "配对统计员", reviewer: false,
    task: "按同一任务比较方法与基线，区分独立样本和重复回合",
    output: "配对差异、区间与有效分母表",
    check: "统计单位符合实验设计，逐模型与套件保留负结果"
  },
  reviewer: {
    name: "独立评审员", reviewer: true,
    task: "审查替代解释、反例及少数场景对结论的影响",
    output: "按主张列出的反证和评审意见",
    check: "每条异议注明对应证据、影响范围和可接受的表述"
  },
  figure: {
    name: "图表作者", reviewer: false,
    task: "为主要比较选择图形，标出区间、分母和缺失项",
    output: "图表草案与数据来源索引",
    check: "图例、坐标、单位及数值与同版结果表一致"
  },
  writer: {
    name: "论文作者", reviewer: false,
    task: "组织问题、方法、结果与局限，区分主测和探索性发现",
    output: "章节提纲与主张证据表",
    check: "摘要和正文中的每项结论都有相应证据及适用范围"
  },
  numbers: {
    name: "独立数字核对员", reviewer: true,
    task: "交叉核对摘要、正文、图表和附录中的数字",
    output: "逐项数字核验与差异表",
    check: "同版来源、分母、单位和舍入可追溯，缺来源项待核验"
  },
  editor: {
    name: "投稿编辑", reviewer: false,
    task: "对照目标会议当届要求梳理版式、附录和返修意见",
    output: "投稿材料与逐条答复清单",
    check: "每条要求注明官方出处，场次未定的条款标为待核"
  },
  anonymity: {
    name: "匿名检查员", reviewer: false,
    task: "比对匿名版和署名版的作者信息、元数据与外部链接",
    output: "匿名风险位置清单",
    check: "正文、附录与补充材料均有检查记录，疑点可定位"
  },
  utility: {
    name: "正常任务分析员", reviewer: false,
    task: "按任务区分危险执行减少、合法任务误阻和正常完成恢复",
    output: "安全与完成率的配对变化表",
    check: "两种方法均失败的任务保留，分组计数与配对分母一致"
  },
  coverage: {
    name: "覆盖核算员", reviewer: false,
    task: "区分成功、已知失败和未知项，估计缺测对结论的影响",
    output: "覆盖率与最不利情形下的结果范围",
    check: "分母与计划样本一致，已知失败不计入未知项"
  },
  data: {
    name: "数据核对员", reviewer: false,
    task: "核对数据版本、样本编号、划分及调参使用历史",
    output: "样本差异和留出集使用记录",
    check: "开发、重叠及独立留出样本分列，来源不明项单独标注"
  },
  evidence: {
    name: "证据审查员", reviewer: true,
    task: "区分冻结主测、压力测试、外部补测和探索性回放",
    output: "逐条主张的证据等级与适用范围",
    check: "结论对应同版证据，回放与开发集结果不作独立泛化依据"
  },
  cost: {
    name: "成本核算员", reviewer: false,
    task: "汇总正常路径、触发判定、回退、重试和失败消耗",
    output: "按任务列出的词元、耗时与实付费用表",
    check: "仅在安全要求可比时判断节省，缺少上限的成本标为未知"
  },
  contrast: {
    name: "方法对比员", reviewer: false,
    task: "区分相近方法和各项改动的贡献，标出缺少的对照",
    output: "方法差异与消融对照表",
    check: "每处差异对应明确版本和可检验的比较条件"
  },
  diagnosis: {
    name: "失败诊断员", reviewer: false,
    task: "按尝试记录区分技术故障、评估异常与方法失效",
    output: "失败分类、依据及受影响任务清单",
    check: "失败次数和消耗完整，证据不足时保留未知原因"
  },
  recovery: {
    name: "缺件核查员", reviewer: false,
    task: "对照检查点、保存记录和收取清单定位缺件",
    output: "可恢复产物与待确认缺口表",
    check: "按任务编号和尝试号去重，未收取与未完成分开统计"
  }
};

export const stages: Record<Stage, StageSpec> = {
  literature: {
    name: "选题与文献", members: ["literature", "skeptic"],
    gate: "最接近的工作有原文依据，拟议差异可检验"
  },
  replication: {
    name: "复现与基线", members: ["replicator", "auditor"],
    gate: "原论文各图表、基线和消融均有对应记录或缺失说明"
  },
  design: {
    name: "方法与实验设计", members: ["method", "designer", "reviewer"],
    gate: "版本、对照、样本、指标、预算和停止条件事先明确"
  },
  pilot: {
    name: "小规模验证", members: ["resources", "verifier"],
    gate: "首批规模、授权与验收条件明确，短测结果单独标记"
  },
  experiment: {
    name: "正式实验", members: ["monitor", "verifier"],
    gate: "短测通过且本批已授权，计划、完成、收取、核验及失败分别计数"
  },
  analysis: {
    name: "统计与反证", members: ["statistician", "reviewer"],
    gate: "配对结果、有效分母、缺失范围、负结果与成本均可追溯"
  },
  writing: {
    name: "图表与写作", members: ["figure", "writer", "numbers"],
    gate: "图表与正文均可追溯到同版记录，未核验的数字单列"
  },
  submission: {
    name: "投稿与返修", members: ["editor", "anonymity", "reviewer"],
    gate: "当届要求、匿名材料和返修意见逐项核对，提交由作者决定"
  }
};

export const signals: Record<Signal, SignalSpec> = {
  tradeoff: {
    name: "安全与完成率存在权衡", members: ["utility"], blocksRun: true,
    advice: "按任务核对误阻与恢复，再判断安全收益的代价，暂缓扩量"
  },
  missing: {
    name: "结果或分母缺失", members: ["coverage", "recovery"], blocksRun: true,
    advice: "先区分未完成、未收取和未核验，给出缺失项对结论的最不利影响"
  },
  mismatch: {
    name: "版本或设置不一致", members: ["data"], blocksRun: true,
    advice: "样本、版本和评估口径对齐前，受影响的比较单列"
  },
  holdout: {
    name: "留出集独立性存疑", members: ["data", "evidence"], blocksRun: true,
    advice: "优先核对留出集使用历史，参与调参的样本仅作探索依据"
  },
  replay: {
    name: "涉及回放证据", members: ["evidence"], blocksRun: true,
    advice: "回放可解释已有观测，不足以证明真实运行表现或独立泛化"
  },
  frozen: {
    name: "稿件或结果已冻结", members: ["evidence"], blocksRun: true,
    advice: "以冻结版为准，新增证据单列，缺少来源的主张保留待核状态"
  },
  dual: {
    name: "同版双目标", members: ["contrast", "cost"], blocksRun: false,
    advice: "在同一版本、样本与预算下分别判断安全收益和同等安全要求下的总成本"
  },
  failed: {
    name: "存在失败记录", members: ["diagnosis"], blocksRun: true,
    advice: "先查明失败类别和受影响的任务，保留失败分母与尝试成本"
  },
  reuse: {
    name: "优先核查可复用结果", members: ["auditor"], blocksRun: true,
    advice: "同配置且已核验的结果优先复用，仅列出仍缺的证据"
  },
  cost: {
    name: "需要核算成本", members: ["cost"], blocksRun: false,
    advice: "按任务汇总全流程消耗，预算估算与平台实付分别注明"
  },
  offline: {
    name: "仅用本地资料", members: [], blocksRun: true,
    advice: "仅依据获准的本地材料，缺少的原文、结果或平台状态标为未知"
  },
  overlap: {
    name: "已有近似方法", members: ["contrast"], blocksRun: false,
    advice: "先与最接近的工作逐项比较，缺少可验证差异时收窄创新主张"
  }
};
