import type { Signal, Stage } from "./types.js";

interface Detection {
  stage: Stage | null;
  reasons: string[];
  signals: Signal[];
  alternatives: Stage[];
}

// Negation is local to a cue. "不做实验，先查文献" still has a positive request.
// Deliberately keep negative *constraints* (e.g. "no budget") as separate rules.
const negatedZh = /(?:未|没|没有|不|不用|不要|不必|不再|不应|不想|不能|无需|禁止|避免|跳过|取消|排除|无)(?:发现|存在|出现|发生|收到|开始|准备|安排|需要|进行|开展|执行|计划|做|跑|看|写|再|使用过?|用于|用|过|把|在|让|被|参与|明显|任何|新的){0,3}$/u;
const negatedEn = /\b(?:no|not|never|without|avoid|skip|don't|cannot|isn't|wasn't|weren't|hasn't|didn't)(?:\s+(?:a|an|the|any|new|more|further|additional|been|being|evidence of|signs of|plan to|need to|start|run|perform|use|used|used for|to|do|for|observed|significant(?:ly)?)){0,5}$/u;

function firstCue(text: string, pattern: RegExp): number {
  for (const match of text.matchAll(new RegExp(pattern.source, "gu"))) {
    const before = text.slice(Math.max(0, match.index - 72), match.index).trimEnd();
    if (!negatedZh.test(before) && !negatedEn.test(before)) return match.index;
  }
  return -1;
}

const has = (text: string, pattern: RegExp) => firstCue(text, pattern) >= 0;
const safety = /安全(?:性|率|表现|水平)?|防护率|防御率|\b(?:safety|security|protection)\b/u;
const harm = /危险执行|不安全执行|攻击成功率|违规率|\b(?:asr|attack success|unsafe (?:actions|executions))\b/u;
const utility = /合法任务|正常任务|正常完成|完成率|完成数|良性任务|可用性|效用|\b(?:utility|completion|benign success|legitimate task success)\b/u;
const up = /提高|提升|上升|增加|改善|更高|变好|上去了|↑|\b(?:better|higher|rose|improve[ds]?|increased?|gains?|up)\b/u;
const down = /下降|降低|变差|减少|掉了|更低|少了|下滑|受损|↓|\b(?:worse|lower|fell|drop(?:s|ped)?|decreased?|declined?|reduced?|down|suffered)\b/u;

// A locked dataset may still be used to write a new paper.
export function manuscriptFrozen(goal: string): boolean {
  return has(goal.normalize("NFKC").toLowerCase(),
    /(?:论文|正文|稿件|初稿)(?:已(?:经)?|已经被)?冻结|冻结(?:的)?(?:稿|论文|正文)|已定稿|\b(?:frozen|locked) (?:paper|manuscript|draft)\b|\b(?:paper|manuscript|draft) (?:is |has been )?(?:frozen|locked)\b/u);
}

function detectSignals(text: string): Signal[] {
  const clauses = text.split(/[,;!?。\n]|\.(?=\s|$)|但是?|而是?|不过|且|同时|\b(?:but|however|instead|while|whereas|and)\b/u);
  const cue = (re: RegExp) => has(text, re);
  const together = (a: RegExp, b: RegExp) =>
    clauses.some(clause => has(clause, a) && has(clause, b));

  const safer = together(safety, up) || together(harm, down);
  const utilityLoss = together(utility, down) ||
    together(/误拦|误阻|误拒|误报|\bfalse (?:positives?|refusals?)\b/u, up);
  const cost = cue(/成本|开销|费用|花费|省钱|降本|更省|更便宜|计费|耗时|算力消耗|\b(?:costs?|cheaper|savings?|billing|latency|token usage|tokens?)\b/u);
  const noBudget = cue(/(?:没有|无|零|没|不再有)(?:新|额外|新增)?预算|预算(?:为|是|只剩)?\s*0\b|\b(?:no|zero|without) (?:more |extra |new )?budget\b/u);
  const noRuns = cue(/(?:不再?|不许|不要|无需|禁止|不能|别)(?:开|跑|做|启动|追加|补|新开)(?:新|额外|正式)?(?:实验|批次|任务|gpu|算力)|不扩量|(?:不再?|不要|别|无需)重跑|\b(?:no|without) (?:more |extra |new )?(?:runs?|experiments?|reruns?|gpu hours?)\b/u);
  const existingOnly = cue(/复用|沿用|(?:只|仅)(?:能|限)?(?:使用|用|看|核对|分析|根据|依据|基于)?(?:现有|已有|原有|既有|当前结果)|已有(?:同配置|相同配置)|\b(?:re-?use|existing (?:evidence|data|results?|artifacts?) only|only (?:use |analy[sz]e )?(?:the )?(?:existing|available))\b/u);

  // The flags identify topics to check. They do not certify claims or grant access.
  const flags: Record<Signal, boolean> = {
    tradeoff: (safer && utilityLoss) ||
      (cue(safety) && cue(utility) && cue(/权衡|拉扯|冲突|取舍|\btrade[ -]?offs?\b/u)),
    missing: cue(/缺(?:失|少|了)?(?:部分|一些|几份|一份)?(?:收据|回执|文件|结果|日志|记录|分母|样本|数据|证据|测)|缺项|缺测|未收齐|没收齐|未收取|未取回|(?:没有|无|找不到)(?:收据|回执|分母|日志|结果文件)|\b(?:missing|no|lost|uncollected|incomplete)\s+(?:result |run |data )?(?:files?|receipts?|logs?|artifacts?|outputs?|denominators?|samples?|results?|evidence|data)\b/u) ||
      together(/文件|结果|证据|收据|回执|分母|样本|日志|数据|\b(?:files?|receipts?|logs?|artifacts?|outputs?|denominators?|results?)\b/u,
        /缺失|不全|不足|不清|未知|丢失|找不到|没拿到|不完整|\b(?:missing|incomplete|unavailable|unknown|lost|not collected)\b/u),
    mismatch: cue(/跨版本|版本错配|不同(?:的)?(?:版本|划分|配置|评估脚本|数据集)|\b(?:different|mismatched|inconsistent)\s+(?:versions?|splits?|settings?|configs?|samples?|datasets?)\b/u) ||
      together(/版本|样本|数据集|配置|设置|口径|脚本|划分|基线|分母|\b(?:versions?|splits?|settings?|configs?|samples?|datasets?|baselines?)\b/u,
        /不一致|不同|不符|对不齐|没对齐|未对齐|不匹配|对不上|错位|\b(?:mismatch(?:ed)?|differ(?:ent)?|do not match|don't match|inconsistent)\b/u),
    holdout: together(/留出(?:集|数据|样本)?|测试集|封存集|\b(?:hold[ -]?out|test set|held[ -]out)\b/u,
      /调参|调阈值|选阈值|选模型|参与训练|用于训练|泄漏|泄露|污染|偷看|看过|\b(?:tun(?:e[ds]?|ing)|contaminat(?:ed|ion)|leak(?:age|ed)?|model selection|threshold selection|training)\b/u),
    replay: cue(/回放|静态重放|离线重放|\breplay(?:s|ed|ing)?\b/u),
    frozen: manuscriptFrozen(text) || cue(/(?:主测|结果|数字|数据|版本)(?:已(?:经)?|已经被)?冻结|冻结(?:的)?(?:版|数据|主测|结果)|\b(?:frozen|locked) (?:results?|data|version|numbers)\b|\b(?:results?|data|numbers) (?:is |are |has been |have been )?(?:frozen|locked)\b/u),
    dual: cue(/双目标|双创新|两(?:个|项|种|点|大)(?:创新|目标|改进|贡献|提升)|\b(?:both|two|dual)[ -](?:goals?|objectives?|improvements?|innovations?|contributions?)\b/u) ||
      (cost && cue(safety) && cue(/同(?:一|等)?(?:个)?(?:版|安全)|同时|一起|\b(?:same|equal|matched|both|jointly)\b/u)),
    failed: cue(/短测未通过|短测没过|技术失败|运行失败|报错|崩溃|爆显存|显存不足|超时|\b(?:oom|crashed|timed out|out of memory)\b/u) ||
      together(/短测|小试|试跑|实验|运行|训练|批次|复现|验证|任务|\b(?:pilot|smoke test|run|job|experiment|replication|training)\b/u,
        /失败(?!率|数)|没通过|未通过|中断|\b(?:failed|fails|failure|aborted|did not pass)\b/u),
    reuse: existingOnly || noBudget || noRuns,
    cost,
    offline: cue(/离线|(?:不(?:得|要|能|允许)?|禁止)(?:联网|上云)|仅限?本地|只在本地|\b(?:offline|local[ -]only|(?:no|without|do not use|don't use) (?:the )?(?:internet|network|web access))\b/u),
    overlap: cue(/撞题|已(?:经)?有(?:非常|很|高度)?(?:相似|类似|近似|相同|接近)(?:的)?(?:方法|研究|工作|方案)|\b(?:similar|overlapping|nearly identical) (?:prior |existing )?(?:work|methods?|approaches?)\b/u) ||
      together(/(?:已有|现有|相关|前人|最近)工作|\b(?:prior work|existing methods?)\b/u, /重合|重叠|相似|接近|\b(?:similar|overlaps?)\b/u)
  };
  return (Object.keys(flags) as Signal[]).filter(id => flags[id]);
}

const stages: Record<Stage, { cue: RegExp; reason: string }> = {
  literature: {
    cue: /选题|调研|查(?:找|阅|一查)?(?:相关)?文献|文献(?:检索|综述|对比|调研)|最近工作|相关工作|查新|新颖性|\b(?:literature|prior work|related work|novelty|research topic)\b/u,
    reason: "需要查核已有研究和选题差异"
  },
  replication: {
    cue: /复现|复刻论文|对齐基线|基线复核|\b(?:replicat(?:e|ion|ing)|reproduc(?:e|ing|ibility|tion)|reimplement)\b/u,
    reason: "需要复现结果或对齐评测设置"
  },
  design: {
    cue: /实验设计|方法设计|设计(?:一个|一组|新的)?(?:实验|方法|消融|对照|方案)|消融设计|设计.{1,12}实验|预注册|研究假设|对照方案|实验方案|设计数据划分|\b(?:study design|experimental design|design (?:a |an |the )?(?:method|experiment|study|ablation|control)|preregister|hypothesis)\b/u,
    reason: "需要确定方法、对照或验证方案"
  },
  pilot: {
    cue: /短测|小规模(?:验证|实验|试验|测试)|冒烟测试|试跑|小批量|小试|\b(?:pilot|smoke[ -]test|dry[ -]run|small[ -]scale (?:test|run|trial))\b/u,
    reason: "目标涉及小规模验证或短测排查"
  },
  experiment: {
    cue: /正式(?:实验|批次|运行|测试)|全量(?:实验|运行|测试|评测|开跑)|跑(?:一批|全量|实验)|运行实验|批量实验|实验进度|收取结果|收取状态|收集产物|实例关机|计费状态|\b(?:(?:full[ -](?:scale )?|formal |production )(?:experiments?|runs?|evaluation|batch)|run (?:the |an? )?experiments?|collect (?:the )?(?:results|artifacts)|experiment progress)\b/u,
    reason: "目标涉及正式批次、运行状态或产物收取"
  },
  analysis: {
    cue: /统计(?:分析|与反证|检验|复核)|配对(?:分析|统计|比较|结果|检验)|置信区间|显著性|反证|最(?:坏|不利)情况|覆盖率|结果分析|分析(?:一下)?(?:实验|现有|已有|数据|结果|误差|失败)|复算|重算|核对(?:数字|结果|分母)|优于基线|是否成立|组会|\b(?:analysis|analy[sz]e|statistics|statistical|confidence intervals?|paired comparison|recompute|significance|worst case)\b/u,
    reason: "需要核对结果、指标或结论依据"
  },
  writing: {
    cue: /写作|撰写|写(?:一篇|一段|个|好)?(?:论文|正文|摘要|初稿|结论|方法|结果|附录)|润色|绘图|制图|绘制图表|画图|出图|图表|核对表格|排版|\b(?:writing|plot|figures?|typeset)\b|\b(?:write|draft|polish) (?:a |an |the |our )?(?:paper|manuscript|abstract|conclusion|results?|appendix|introduction|section)\b/u,
    reason: "目标涉及论文文字、图表或数字核对"
  },
  submission: {
    cue: /投稿|返修|审稿意见|回复审稿|匿名(?:检查|版|性|化)?|盲审|拟投|投会|会议要求|选刊|\b(?:submission|submit|cfp|rebuttal|camera[ -]ready|anonymi[sz](?:e|ation)|anonymity|reviewer comments|double[ -]blind)\b/u,
    reason: "需要核对投稿要求、匿名材料或审稿回复"
  }
};

export function detectResearch(goal: string): Detection {
  const text = goal.normalize("NFKC").toLowerCase().replace(/’/gu, "'").replace(/[ \t]+/gu, " ").trim();
  const signals = detectSignals(text);
  const candidates: Array<{ stage: Stage; score: number; position: number }> = [];
  for (const stage of Object.keys(stages) as Stage[]) {
    const position = firstCue(text, stages[stage].cue);
    if (position < 0) continue;
    const before = text.slice(Math.max(0, position - 24), position);
    const after = text.slice(position, position + 22);
    const priority = /(?:先|优先|现在|目前|只|本次|当前)(?:做|看|准备|要|进行|是)?$|\b(?:first|now|only) $/u.test(before);
    const completed = /已(?:经)?(?:完成|通过)$|\b(?:after|finished|completed) $/u.test(before) ||
      /^(?:短测|试跑|正式实验|复现|pilot|smoke test)\s*(?:已经|已|has )?(?:通过|完成|passed|completed)/u.test(after);
    candidates.push({ stage, score: priority ? 3 : completed ? 0 : 2, position });
  }

  // Supporting context ranks below a direct request, but can identify a stage
  // for short reports such as "缺收据" or "两项改进能否一起成立".
  function suggest(stage: Stage, when: boolean): void {
    if (!when) return;
    // Finished computation can still have open work, such as missing receipts.
    const existing = candidates.find(entry => entry.stage === stage);
    if (existing) existing.score = Math.max(existing.score, 1);
    else candidates.push({ stage, score: 1, position: text.length });
  }
  suggest("literature", signals.includes("overlap"));
  suggest("design", signals.includes("holdout"));
  suggest("replication", signals.includes("mismatch"));
  suggest("experiment", signals.includes("missing") && /收据|回执|文件|收取|收齐|\b(?:receipts?|artifacts?|files?)\b/u.test(text));
  suggest("analysis", signals.some(id => ["tradeoff", "dual", "replay", "missing"].includes(id)) ||
    (signals.includes("reuse") && /(?:已有|现有|既有)(?:的)?(?:证据|数据|结果)|\bexisting (?:evidence|data|results?)\b/u.test(text)));
  suggest("writing", signals.includes("frozen"));

  candidates.sort((a, b) => b.score - a.score || a.position - b.position);
  const [primary, ...other] = candidates;
  return {
    stage: primary?.stage ?? null,
    reasons: primary ? [stages[primary.stage].reason] : [],
    signals,
    alternatives: other.map(entry => entry.stage)
  };
}
