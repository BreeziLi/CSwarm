import { z } from "zod";
import { planResearch } from "../research/planner.js";
import type { StudioMember } from "./types.js";
import { memberChoice } from "./routing.js";

export const templates = [
  { id: "code", label: "软件开发", example: "开发一个本地记账网页，能按月查看开销、导入 CSV，并补充测试。" },
  { id: "video", label: "视频制作", example: "把校园里的雨夜拍成 45 秒短片，给出逐镜分镜、旁白、声音设计和剪辑时间线。" },
  { id: "study", label: "课程作业", example: "辅导我完成数据结构作业，讲清最短路径算法，提供边界样例并检查我的思路。" },
  { id: "research", label: "科学研究", example: "统计分析同版实验结果，核对安全性提高但正常任务完成率下降的原因，保留缺失分母。" },
  { id: "design", label: "视觉设计", example: "设计一张 A2 科技展海报，突出主视觉、活动日期和参观路线，给出印刷检查项。" },
  { id: "writing", label: "内容写作", example: "用项目资料写一篇面向普通读者的中文科普文章，附关键事实与出处。" },
  { id: "general", label: "通用项目", example: "策划一次 20 人的周末观星活动，比较两套路线，安排人员、预算和雨天备选。" }
];

// Keep the name checks browser-safe. Shared engine constants also load node:path and node:os.
const forbiddenName = /^(?:all|here|main|user|system|coordinator(?:-.*)?|constructor|prototype|con|prn|aux|nul|(?:com|lpt)[0-9])$/;
const validName = z.string().regex(/^[a-z][a-z0-9-]{0,23}$/).refine(name => !forbiddenName.test(name));
const content = (limit: number) => z.string().min(1).max(limit).refine(text => !!text.trim() && !text.includes("\0"));
const goalSchema = content(4000);
export const rawMemberSchema = z.object({
  name: validName, label: content(40), brief: content(2000),
  review: z.boolean(), dependsOn: z.array(validName).max(9)
}).strict();
export const memberSchema = rawMemberSchema.extend(memberChoice.shape);

function checkGoal(goal: string) {
  if (!goalSchema.safeParse(goal).success) throw new Error("请输入项目目标，最多 4000 字。");
}

export function validatePlan(goal: string, members: StudioMember[]): void {
  checkGoal(goal);
  if (!Array.isArray(members) || members.length < 1 || members.length > 10) {
    throw new Error("请安排 1 至 10 位成员。");
  }
  const assignments = new Map<string, StudioMember>();
  for (const [index, member] of members.entries()) {
    const parsed = memberSchema.safeParse(member);
    if (!parsed.success) {
      const field = parsed.error.issues[0]?.path[0];
      const reason = field === "name" ? "代号请用小写字母开头，仅限字母、数字和连字符，最多 24 位，不能用保留名。"
        : field === "label" ? "请填写角色名称，最多 40 字。"
        : field === "brief" ? "请填写任务说明，最多 2000 字。"
        : field === "dependsOn" ? "请检查依赖的成员代号。"
        : "成员字段无效。";
      throw new Error(`第 ${index + 1} 位成员的设置有误，${reason}`);
    }
    if (assignments.has(member.name)) throw new Error(`成员代号 ${member.name} 重复。`);
    assignments.set(member.name, member);
  }

  const visiting = new Set<string>();
  const done = new Set<string>();
  function visit(member: StudioMember) {
    if (done.has(member.name)) return;
    if (visiting.has(member.name)) throw new Error(`成员 ${member.name} 存在循环依赖。`);
    visiting.add(member.name);
    if (new Set(member.dependsOn).size !== member.dependsOn.length) {
      throw new Error(`成员 ${member.name} 的依赖重复。`);
    }
    for (const dependency of member.dependsOn) {
      const prior = assignments.get(dependency);
      if (!prior) throw new Error(`成员 ${member.name} 依赖的 ${dependency} 不存在。`);
      visit(prior);
    }
    visiting.delete(member.name);
    done.add(member.name);
  }
  for (const member of members) visit(member);
}

const software = /代码|开发|修复|修好|报错|重构|编程|软件|网页|网站|小程序|前端|后端|客户端|程序|应用|插件|游戏|接口|数据库|单元测试|\b(?:code|coding|develop|debug|fix|bug|refactor|python|typescript|javascript|react|java|app|website|web ?app|api|cli|frontend|backend|game|plugin|unit tests?)\b/u;
const video = /视频|动画|短片|宣传片|分镜|剪辑|后期调色|微电影|镜头脚本|口播|字幕|配音|纪录片|\b(?:video|short film|animation|storyboard|footage|subtitles?|film|trailer|reel)\b/u;
const study = /作业|习题|课程设计|错题|考试|期末|复习|备考|题解|解题|讲题|\b(?:homework|assignment|exam|quiz|coursework|tutor|problem set)\b/u;
const research = /科研|研究问题|研究假设|论文|选题|消融|文献|相关工作|新颖性|基线|实验|复现|组会|显著性|置信区间|统计分析|配对分析|投稿|审稿|返修|盲审|短测|留出集|同版双目标|完成率下降|\b(?:paper|research|literature|study design|experiment[s]?|hypothesis|reproduce|replication|baseline|pilot|ablation|statistical|manuscript|rebuttal|submission|anonymity|paired comparison)\b/u;
const design = /海报|视觉设计|界面设计|设计(?:一套|一个|一张)?(?:界面|网页|首页|图标|品牌|封面|标志)|标志设计|插画|配色|交互设计|原型|\b(?:logo|ui|ux|poster|figma|branding|illustration|mockup|prototype|web design)\b/u;
const writing = /翻译|译成|文章|写作|文案|推文|公众号|报告|小说|改写|演讲稿|发言稿|讲稿|润色|幻灯片|演示稿|\b(?:write|writing|draft|rewrite|translate|article|essay|story|speech|blog|presentation|slides?|pptx?|report)\b/u;

function identify(text: string) {
  // When the subject is itself a project, prefer the requested medium.
  if (study.test(text)) return "study";
  if (/(?:做|制作|剪|拍|生成).{0,12}(?:视频|短片|动画|宣传片)|\b(?:make|edit|produce|create) (?:a |an )?(?:short )?(?:video|film|animation)\b/u.test(text)) return "video";
  if (/(?:开发|修复|重构|实现|搭建).{0,24}(?:程序|游戏|网站|软件|网页|工具|插件|应用|app)|\b(?:build|develop|fix|debug).{0,28}\b(?:app|site|website|tool|plugin|code)\b/u.test(text)) return "code";
  if (/(?:海报|幻灯片封面|\bposter\b)/u.test(text)) return "design";
  if (video.test(text)) return "video";
  if (/(?:写|做|整理|改写|撰写|制作|译成).{0,24}(?:科普文章|科普文|公众号推文|新闻稿|演讲稿)/u.test(text)) return "writing";
  if (research.test(text)) return "research";
  if (design.test(text)) return "design";
  if (software.test(text)) return "code";
  if (writing.test(text)) return "writing";
  return "general";
}

function task(name: string, label: string, brief: string, ...dependsOn: string[]): StudioMember {
  return { name, label, brief, dependsOn, review: false };
}

function finish(work: StudioMember[], label: string, brief: string, name = "reviewer"): StudioMember[] {
  return [...work, { ...task(name, label, brief, ...work.map(member => member.name)), review: true }];
}

function codeTeam(text: string) {
  const tests = task("tests", "测试工程师", "独立设计回归测试，覆盖正常、异常与边界输入。提供可合并的测试代码、运行方式及预期行为。");
  let work: StudioMember[];
  if (/审查|审阅|只读|代码评审|\b(?:review|audit|read.only)\b/u.test(text)) {
    work = [
      task("logic", "逻辑审查员", "只读追踪关键路径，按文件和行号列出影响功能正确性的缺陷及依据。"),
      task("compat", "兼容性审查员", "只读对照调用端、文档和已有测试，列出兼容性变化与缺失的回归样例。")
    ].map(member => ({ ...member, review: true }));
  } else if (/修复|修好|报错|异常|排查|闪退|崩溃|\b(?:fix|bug|debug|crash|error)\b/u.test(text)) {
    work = [
      task("diagnosis", "故障定位员", "追踪错误路径，交付最小复现、预期行为、关键调用点和根因证据。只做诊断。"),
      tests,
      task("patch", "修复工程师", "对照复现和失败样例，整合回归测试和最小修复，交付改动及影响范围。保留已有断言。", "diagnosis", "tests")
    ];
  } else if (/网站|网页|前端|页面|全栈|\b(?:website|web ?app|frontend|react|full.stack)\b/u.test(text)) {
    work = [
      task("frontend", "前端工程师", "交付可合并的界面与交互代码。先与数据端约定输入输出，补齐空状态、错误提示和窄屏布局。"),
      task("data", "数据工程师", "交付数据模型、校验和持久化的代码片段。先共享字段与示例数据，沿用项目已有接口。"),
      tests
    ];
  } else {
    work = [
      task("core", "实现工程师", "检查已有模块与约束，交付可合并的核心实现代码与使用入口。先共享接口约定。"),
      tests
    ];
    if (/性能|优化|耗时|\b(?:benchmark|performance|optimi[zs]e)\b/u.test(text)) {
      work.push(task("benchmark", "性能分析员", "设计同输入的前后对照，交付独立基准脚本和耗时统计口径，缺实测时不要声称提速。"));
    }
  }
  if (work.some(m => !m.review) && !work.some(m => m.name === "patch")) {
    work.push(task("integrate", "集成工程师", "整合前序实现与测试，解决接口差异，交付完整改动及验证结果。只读时提供可应用的补丁。", ...work.map(m => m.name)));
  }
  return finish(work, "集成审查员", "逐项核对目标、接口和回归样例，引用具体文件与证据。区分已通过、未实测和阻塞项，给出整合顺序。");
}

function videoTeam(text: string) {
  const editing = /现有素材|已有素材|粗剪|精剪|剪辑素材|\b(?:footage|rough cut|re-edit)\b/u.test(text);
  const story = editing
    ? task("footage", "素材整理员", "按可用素材列出片段起止点、内容、画质问题及缺镜清单。无法查看的素材标为待核。")
    : task("script", "编剧", "按时长和受众交付逐段脚本、对白或旁白及节奏点。标明开场、转折和结尾的时间。");
  const visuals = /动画|\banimation\b/u.test(text)
    ? task("motion", "动画设计师", "定义造型、场景和运动规律，交付关键姿势、动作时值与镜头衔接说明。")
    : task("shots", "分镜师", "独立拟定视觉方案，交付镜号、时长、景别、机位运动、画面动作与待补素材。");
  const work = [story, visuals];
  if (/字幕|音效|声音|旁白|配音|音乐|\b(?:subtitles?|audio|voiceover|music)\b/u.test(text)) {
    work.push(task("audio", "声音与字幕编辑", "按脚本时间码交付指定的旁白、字幕或音轨提示。核算语速与停顿，标注缺少授权的素材。", story.name));
  }
  work.push(task("cut", "剪辑师", "对齐脚本、镜头和声音，交付可编辑的逐镜时间线，标明切点、过渡、轨道与总时长。未渲染时明确说明。", ...work.map(m => m.name)));
  return finish(work, "成片审查员", "复算总时长，检查画面连贯性、声画同步和素材缺口。只对实际可见的成片给出播放验收结果。");
}

function studyTeam(text: string) {
  const programming = software.test(text) || /算法|数据结构|\b(?:algorithm|programming)\b/u.test(text);
  const exam = /复习|考试|备考|\b(?:exam|quiz)\b/u.test(text);
  const work = [
    task("tutor", "知识讲解员", "拆解题意、先修知识和评分点，用一个小例子解释关键步骤，指出容易混淆的概念。"),
    programming
      ? task("cases", "样例设计员", "独立给出输入输出样例、边界条件和手算过程，说明如何用它们自测程序。")
      : task("practice", "练习设计员", "按目标难度编写同类练习或分步提示，给出自测标准，避免代替学生提交作业。")
  ];
  work.push(exam
    ? task("schedule", "复习规划员", "按时间和薄弱点编排练习与复习顺序，给出每轮结束时的自测题。", ...work.map(m => m.name))
    : task("guide", "辅导讲义作者", "结合讲解和样例，整理逐步提示、检查方法与易错点。保留需要学生自行完成的步骤。", ...work.map(m => m.name)));
  return finish(work, "答疑助教", "独立复算示例，核对知识点与题目要求。若给了学生答案，定位第一处偏差并提供下一步提示。");
}

function researchTeam(goal: string) {
  const detected = planResearch({ goal });
  const plan = detected.stage ? detected : planResearch({ goal, stage: "literature" });
  const authors = plan.members.filter(m => !m.reviewer).sort((a, b) => Number(b.pinned) - Number(a.pinned));
  const reviews = plan.members.filter(m => m.reviewer).sort((a, b) => Number(b.pinned) - Number(a.pinned));
  const work = authors.slice(0, 4).map(m => task(m.id, m.name, `${m.task}，交付${m.output}。${m.check}。仅依据授权材料，不启动新实验。`));
  if (!work.length) work.push(task("scope", "研究问题分析员", "整理研究目标、假设、已知限制和材料缺口，明确现有证据能支持哪些判断。"));
  if (work.length < 2) {
    work.push(task("sources", "资料整理员", "独立整理可用材料与版本索引，标出关键文件、缺件及授权范围，不下载资料或启动新实验。"));
  }
  const primary = reviews[0];
  if (reviews.length > 1 && work.length < 4) {
    const extra = reviews[1];
    work.push({ ...task(extra.id, extra.name, `${extra.task}。交付${extra.output}。${extra.check}。`, ...work.map(m => m.name)), review: true });
  }
  const findings = primary ? `${primary.task}，交付${primary.output}。${primary.check}。` : "核对研究材料及其可支持的结论。";
  return finish(work, primary?.name ?? "研究复核员", `${findings}保留分母、失败、局限和成本。未知项单列，不启动实验或投稿。`, primary?.id ?? "check");
}

function designTeam(text: string) {
  const ui = /界面|交互|网页|首页|原型|\b(?:ui|ux|prototype|web design|app|mockup)\b/u.test(text);
  const print = /印刷|打印|展板|海报|\b(?:poster|print)\b/u.test(text);
  const work = [
    task("visual", "视觉设计师", "围绕目标受众交付可编辑的主视觉方案，标注色值、字号、字体替代和图形构成，说明素材来源。"),
    ui
      ? task("ux", "交互设计师", "拆解核心路径，交付线框、导航关系、操作反馈和空状态，明确键盘与窄屏行为。")
      : task("layout", "版式设计师", "根据载体和观看距离组织信息层级，交付可编辑网格、文案位置及留白尺寸。")
  ];
  work.push(print
    ? task("prepress", "印前制作员", "根据主视觉和版式整合可编辑印刷稿，标清规格、出血和安全区域，列出分辨率、字体及色彩空间待核项。", "visual", work[1].name)
    : task("compose", "设计整合员", "把视觉方案与信息结构合成可编辑稿件，交付成稿、设计参数和素材说明。", "visual", work[1].name));
  return finish(work, "设计审查员", "核查视觉层级、对比度、文字可读性、尺寸与交付格式。指出具体问题位置和修订优先级。");
}

function writingTeam(text: string) {
  const translate = /翻译|译成|\btranslate\b/u.test(text);
  const slides = /演示稿|幻灯片|\b(?:slides?|pptx?|presentation)\b/u.test(text);
  const work = translate ? [
    task("translation", "译者", "按原文段落交付译文，保留专名、数字、脚注与格式，标注不确定语义。"),
    task("terms", "术语编辑", "独立整理术语、专名、缩写和语域对照表，列出歧义与建议译法。"),
    task("draft", "译稿统筹", "对照原文和术语表统一用词，交付译稿与剩余疑点。", "translation", "terms")
  ] : [
    task("outline", "策划编辑", "根据目标读者、篇幅和传播场景，交付标题备选、结构和各部分要回答的问题。"),
    task("source", "资料编辑", "整理可用事实、引用及出处，区分事实与观点。若为虚构作品，整理人物、场景和时间线约束。"),
    slides
      ? task("slides", "演示稿作者", "按讲述时长交付逐页标题、要点、图示与讲者备注，标明引文来源和待补图件。", "outline", "source")
      : task("draft", "撰稿人", "根据结构和素材交付连贯、可编辑的完整稿件，按要求控制篇幅。缺来源处保留待核标记。", "outline", "source")
  ];
  return finish(work, "终审编辑", "对照材料逐段检查事实、术语、数字和逻辑。给出具体修订位置和可直接替换的文字。");
}

function generalTeam(text: string) {
  const event = /活动|旅行|行程|聚会|展览|比赛|\b(?:event|trip|itinerary|workshop)\b/u.test(text);
  const work = [
    event
      ? task("agenda", "活动策划员", "按参与者和时间范围提出可比较的日程与路线方案，列出每段耗时、人员分工和备选安排。")
      : task("solution", "方案负责人", "围绕预期交付物给出一份可直接使用的初稿或实现方案，写清关键取舍和未决问题。"),
    task("constraints", "可行性分析员", "独立核对输入、时间和资源约束，列出关键依赖、风险、可替代路径与需确认的假设。")
  ];
  if (/预算|成本|费用|\b(?:cost|budget)\b/u.test(text)) {
    work.push(task("budget", "预算核算员", "分项估算资源用量、单价、费用区间与敏感因素，注明来源和未知项，不下单、不付款。"));
  }
  work.push(task("delivery", "交付负责人", "结合各项结果，解决相互矛盾的假设，交付用户要求的完整成果，并单列尚缺的输入。", ...work.map(m => m.name)));
  return finish(work, "独立验收员", "按原始目标逐项检查交付，标明通过依据、尚未验证的内容和返工对象。");
}

const builders = new Map<string, (goal: string) => StudioMember[]>([
  ["code", codeTeam], ["video", videoTeam], ["study", studyTeam], ["research", researchTeam],
  ["design", designTeam], ["writing", writingTeam], ["general", generalTeam]
]);

/** Local suggestions only. The user can edit or replace the entire dependency graph before launch. */
export function planGoal(goal: string, template?: string): { template: string; members: StudioMember[] } {
  checkGoal(goal);
  const text = goal.normalize("NFKC").toLowerCase().trim();
  const id = !template || template === "auto" ? identify(text) : template;
  const build = builders.get(id);
  if (!build) throw new Error("请选择有效的项目类型。");
  const members = build(text);
  validatePlan(goal, members);
  return { template: id, members };
}
