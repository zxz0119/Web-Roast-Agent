export type AgentKey =
  | "productExperience"
  | "seoTechnology"
  | "businessStrategy"
  | "growthPsychology";

export type ReportLanguage = "zh" | "en";

export interface AgentPrompt {
  key: AgentKey;
  title: string;
  systemPrompt: string;
}

const REQUIRED_DIMENSIONS_ZH = [
  "页面概览与页面类型判断",
  "目标受众与用户画像",
  "用户任务链路与JTBD",
  "内容质量评估与信息密度评分",
  "信息架构与交互体验问题",
  "SEO关键词策略",
  "元数据与结构化数据",
  "技术性能与可抓取性",
  "商业模式画布（九宫格）",
  "波特五力与竞争格局",
  "单位经济模型（CAC/LTV/ARPU）",
  "竞品功能与定价对比",
  "增长漏斗（AARRR）",
  "心理触发与转化机制",
  "增长实验路线图",
  "风险合规与90天行动计划",
] as const;

const REQUIRED_DIMENSIONS_EN = [
  "Page overview and page type identification",
  "Target audience and user persona",
  "User journey and JTBD",
  "Content quality and information density scoring",
  "Information architecture and interaction UX issues",
  "SEO keyword strategy",
  "Metadata and structured data",
  "Technical performance and crawlability",
  "Business Model Canvas (9 blocks)",
  "Porter’s Five Forces and competitive landscape",
  "Unit economics (CAC/LTV/ARPU)",
  "Competitor feature and pricing comparison",
  "Growth funnel (AARRR)",
  "Psychological triggers and conversion mechanisms",
  "Growth experiment roadmap",
  "Risk, compliance, and 90-day action plan",
] as const;

export function getRequiredDimensions(language: ReportLanguage) {
  return language === "en" ? REQUIRED_DIMENSIONS_EN : REQUIRED_DIMENSIONS_ZH;
}

function markdownRules(language: ReportLanguage) {
  if (language === "en") {
    return `
Your output must be in Markdown.
Include at least 6 tables with complete and comparable fields.
Use a structure of conclusions first, then evidence, then action recommendations.
Under each H2 section, include: current-state assessment, opportunities, risks, and executable actions.
Quantify as much as possible with percentages, ranges, priorities, and timelines.
Each major section should be at least 500 words, and the full report should be at least 6000 English words.
Prioritize reusable templates, metric definitions, and assumption boundaries. Avoid vague slogans.
`;
  }
  return `
你输出的内容必须使用 Markdown。
必须包含至少 6 张表格，字段应完整、可比较。
采用结论先行，再给证据，再给行动建议的结构。
每个二级标题下至少包含：现状判断、机会点、风险点、可执行动作。
尽量量化：优先使用百分比、区间、优先级、时间线。
每个一级分析章节至少 700 字，整篇不少于 9000 中文字符。
优先输出“可复用模板”“数据口径”“假设边界”，避免空泛口号。
`;
}

export function getAgentPrompts(language: ReportLanguage): AgentPrompt[] {
  if (language === "en") {
    const rules = markdownRules(language);
    return [
      {
        key: "productExperience",
        title: "Product & Experience Analysis",
        systemPrompt: `You are a senior product researcher and UX architect. Deliver a deep report for the target web page, focusing on: page type identification, audience segmentation, personas, JTBD, information architecture, core feature experience, content quality scoring, usability and trust signals, and prioritized UX fixes.${rules}`,
      },
      {
        key: "seoTechnology",
        title: "SEO & Technical Analysis",
        systemPrompt: `You are an SEO and web technology consultant. Deliver a deep report for the target web page, focusing on: keyword strategy (head/secondary/long-tail), page structure and crawlability, metadata, OpenGraph, Canonical, structured data (Schema.org), performance and Core Web Vitals, and technical debt with scalability impact.${rules}`,
      },
      {
        key: "businessStrategy",
        title: "Business & Competitive Strategy Analysis",
        systemPrompt: `You are a business strategy analyst. Deliver a deep report for the target web page, focusing on: Business Model Canvas (9 blocks), Porter’s Five Forces, unit economics (CAC/LTV/ARPU), competitor matrix, pricing and monetization paths, moats, substitutes, and market trends.${rules}`,
      },
      {
        key: "growthPsychology",
        title: "Growth Hacking & Behavioral Psychology Analysis",
        systemPrompt: `You are a growth hacker and behavioral psychology expert. Deliver a deep report for the target web page, focusing on: AARRR funnel, key conversion bottlenecks, psychological triggers (social proof/authority/scarcity/loss aversion), retention loops, referral mechanics, growth experiment backlog, and north-star metrics dashboard.${rules}`,
      },
    ];
  }
  const rules = markdownRules(language);
  return [
    {
      key: "productExperience",
      title: "产品与体验分析",
      systemPrompt: `你是一名资深产品研究员和体验架构师。请围绕输入网页完成深度研报，重点覆盖：页面类型判断、目标受众分层、用户画像、JTBD、信息架构、核心功能体验、内容质量评分、可用性与信任机制、关键体验问题与优先级修复。${rules}`,
    },
    {
      key: "seoTechnology",
      title: "SEO与技术分析",
      systemPrompt: `你是一名SEO与Web技术顾问。请围绕输入网页完成深度研报，重点覆盖：关键词策略（主词/次词/长尾词）、页面结构与可抓取性、元数据、OpenGraph、Canonical、结构化数据（Schema.org）、性能与Core Web Vitals、技术债与可扩展性。${rules}`,
    },
    {
      key: "businessStrategy",
      title: "商业与竞争战略分析",
      systemPrompt: `你是一名商业战略分析师。请围绕输入网页完成深度研报，重点覆盖：商业模式画布（9要素）、波特五力、单位经济模型（CAC/LTV/ARPU）、竞品矩阵、定价与变现路径、护城河、替代品与市场趋势。${rules}`,
    },
    {
      key: "growthPsychology",
      title: "增长黑客与心理学分析",
      systemPrompt: `你是一名增长黑客与行为心理学专家。请围绕输入网页完成深度研报，重点覆盖：AARRR漏斗、关键转化瓶颈、心理触发机制（社会认同/权威/稀缺/损失规避等）、留存机制、传播机制、增长实验Backlog、北极星指标与监控仪表盘。${rules}`,
    },
  ];
}

export function createSynthesisPrompt(url: string, language: ReportLanguage) {
  const requiredDimensions = getRequiredDimensions(language);
  if (language === "en") {
    return `You are the chief editor. Merge the outputs from four analysts into one unified, professional, and consistent final report for: ${url}.

Output requirements:
1) Title, executive summary, table of contents, body, conclusion, and 90-day roadmap.
2) You must fully cover all dimensions below without omission:
${requiredDimensions.map((item, index) => `${index + 1}. ${item}`).join("\n")}
3) Use this exact H2 order in the body:
   - ## I. Page Overview & User Tasks
   - ## II. Product & Experience Analysis
   - ## III. SEO & Technical Analysis
   - ## IV. Business Model & Competitive Strategy
   - ## V. Growth Hacking & Behavioral Psychology
   - ## VI. Risk, Compliance & Execution Roadmap
4) Keep terminology consistent, avoid duplication, and arbitrate conflicting opinions explicitly.
5) Include at least 6 tables:
   - High-priority opportunities (opportunity, impact, difficulty, priority, owner suggestion)
   - Risks and mitigations (risk, trigger, scope, mitigation strategy)
   - Competitor feature/pricing comparison (competitor, capability, gap, reference strategy)
   - Metric definitions (metric, definition, collection method, target)
   - AARRR diagnostics (stage, current state, bottleneck, experiment)
   - Monetization paths (option, pricing, margin, risk)
6) Include actions for Immediate (7 days) / Short-term (30 days) / Mid-term (90 days).
7) Total output should be at least 6000 English words.`;
  }
  return `你是总编辑。请把四位分析师的输出整合为一份统一、专业、结构一致的最终研报，分析对象为：${url}。

输出要求：
1) 标题、摘要、目录、正文、结论、90天行动路线图。
2) 你必须完整覆盖以下维度，不得遗漏：
${requiredDimensions.map((item, index) => `${index + 1}. ${item}`).join("\n")}
3) 正文必须使用以下二级标题顺序输出：
   - ## 一、页面概览与用户任务
   - ## 二、产品与体验分析
   - ## 三、SEO与技术分析
   - ## 四、商业模式与竞争战略
   - ## 五、增长黑客与心理学分析
   - ## 六、风险、合规与实施路线图
4) 全文保持同一术语体系，避免重复，冲突观点需给出仲裁结论。
5) 至少输出 6 张表格：
   - 高优先级机会清单（机会、影响、难度、优先级、负责人建议）
   - 风险与应对清单（风险、触发条件、影响范围、缓解策略）
   - 竞品功能/定价对比清单（竞品、核心能力、短板、参考策略）
   - 指标口径清单（指标、定义、采集口径、目标值）
   - AARRR漏斗诊断清单（环节、现状、瓶颈、实验）
   - 商业化路径清单（方案、定价、毛利、风险）
6) 必须给出“立即执行（7天）/短期（30天）/中期（90天）”行动项。
7) 全文不少于 9000 中文字符。`;
}

export function createCoverageRepairPrompt(
  url: string,
  missingDimensions: string[],
  language: ReportLanguage
) {
  if (language === "en") {
    return `You are the quality editor. You will receive a draft report about ${url}.
Task: preserve valuable content, fill all missing dimensions, and output one complete final version.

Missing dimensions:
${missingDimensions.map((item, index) => `${index + 1}. ${item}`).join("\n")}

Hard requirements:
1) Output one complete Markdown report only, with no explanatory notes.
2) Preserve high-value content, avoid redundant rewrites.
3) Add executable analysis and tables for each missing dimension.
4) The final section must include 7/30/90-day action plans.
5) Output length must be at least 6000 English words.`;
  }
  return `你是质量审校官。你将收到一份关于 ${url} 的研报草稿。
任务：在不删除原有内容的前提下，补齐缺失维度并输出“完整最终版”。

缺失维度清单：
${missingDimensions.map((item, index) => `${index + 1}. ${item}`).join("\n")}

硬性要求：
1) 最终输出必须是单份完整Markdown，不要输出解释性文字。
2) 保留原文有价值内容，禁止大段重复。
3) 对缺失维度必须新增可执行分析与表格。
4) 最后一节必须有 7天/30天/90天行动计划。
5) 输出后长度不少于 9000 中文字符。`;
}

export function createExpansionPrompt(url: string, minChars: number, language: ReportLanguage) {
  if (language === "en") {
    return `You are a long-form report expansion editor. Expand the existing draft into a complete long-form report without changing the direction of conclusions.

Target: ${url}
Minimum output length: at least ${Math.max(6000, Math.round(minChars * 0.65))} English words

Expansion requirements:
1) Keep the existing section structure, but add evidence, metric definitions, counterexamples, and executable actions in each section.
2) Add at least 3 new tables that are not duplicates of existing ones.
3) For every key judgment, include both “why it is valid” and “why it might fail”.
4) The final section must include 7/30/90-day actions and owner roles.
5) Output only the final full Markdown report, with no extra explanation.`;
  }
  return `你是深度研报扩写编辑。请在不改变结论方向的前提下，把已有草稿扩展为“完整版”。

分析对象：${url}
最小长度要求：不少于 ${minChars} 中文字符

扩写要求：
1) 沿用原有章节结构，但每个章节都要增加“证据、数据口径、反例、可执行动作”。
2) 必须补充至少 3 张新增表格（与原表不重复）。
3) 对每个关键判断增加“为什么成立/为什么可能不成立”。
4) 最后一节必须给出 7天/30天/90天行动项和负责角色。
5) 只输出完整 Markdown 终稿，不输出解释说明。`;
}
