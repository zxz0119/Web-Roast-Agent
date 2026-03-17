import { NextResponse } from "next/server";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  createCoverageRepairPrompt,
  createExpansionPrompt,
  getAgentPrompts,
  getRequiredDimensions,
} from "@/lib/report-prompts";
import type { AgentKey, ReportLanguage } from "@/lib/report-prompts";

interface ReportRequest {
  url?: string;
  provider?: ModelProvider;
  model?: string;
  apiKey?: string;
  baseUrl?: string;
  generationMode?: GenerationMode;
  modelStrategy?: ModelStrategy;
  modelRouting?: ModelRoutingInput;
  providerRouting?: ProviderRoutingInput;
  keyRouting?: KeyRoutingInput;
  language?: ReportLanguage;
  async?: boolean;
}

interface ModelMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

type ModelProvider = "openai" | "siliconflow" | "deepseek" | "bailian";
type GenerationMode = "fast" | "standard" | "deep";
type ModelStrategy = "uniform" | "mixed";
type AgentModelRouting = Partial<Record<AgentKey, string>>;

interface ModelRoutingInput {
  agentModels?: AgentModelRouting;
  synthesisModel?: string;
  repairModel?: string;
  polishModel?: string;
}

type AgentKeyRouting = Partial<Record<AgentKey, string>>;
type AgentProviderRouting = Partial<Record<AgentKey, ModelProvider>>;

interface ProviderRoutingInput {
  agentProviders?: AgentProviderRouting;
  synthesisProvider?: ModelProvider;
  repairProvider?: ModelProvider;
  polishProvider?: ModelProvider;
}

interface KeyRoutingInput {
  agentApiKeys?: AgentKeyRouting;
  synthesisApiKey?: string;
  repairApiKey?: string;
  polishApiKey?: string;
}

interface ResolvedModels {
  agentModels: Record<AgentKey, string>;
  synthesisModel: string;
  repairModel: string;
  expansionModel: string;
  polishModel: string;
}

interface ResolvedApiKeys {
  agentApiKeys: Record<AgentKey, string>;
  synthesisApiKey: string;
  repairApiKey: string;
  expansionApiKey: string;
  polishApiKey: string;
}

interface ResolvedProviders {
  agentProviders: Record<AgentKey, ModelProvider>;
  synthesisProvider: ModelProvider;
  repairProvider: ModelProvider;
  expansionProvider: ModelProvider;
  polishProvider: ModelProvider;
}

type KeySource = "global" | "custom";

interface ResolvedKeySources {
  agentApiKeys: Record<AgentKey, KeySource>;
  synthesisApiKey: KeySource;
  repairApiKey: KeySource;
  expansionApiKey: KeySource;
  polishApiKey: KeySource;
}

const DEFAULT_REPORT_MIN_CHARS = Number(process.env.REPORT_MIN_CHARS ?? "9000");
const DEFAULT_MAX_OUTPUT_TOKENS = Number(process.env.REPORT_MAX_TOKENS ?? "8192");

interface GenerationLimits {
  maxTokens: number;
  minChars: number;
}

interface QualityMetrics {
  missingDimensions: string[];
  coverageRate: number;
  tableCount: number;
  evidenceSignals: number;
  actionSignals: number;
  lengthRate: number;
  overallScore: number;
}

interface GenerationModePlan {
  mode: GenerationMode;
  maxTokensScale: number;
  minCharsScale: number;
  sectionCount: number;
  qualityThreshold: number;
  enableCoverageRepair: boolean;
  enableExpansion: boolean;
  enableQualityRepair: boolean;
  enableSectionPolish: boolean;
  maxPolishSections: number;
  sectionPolishScoreThreshold: number;
}

interface SectionChunk {
  title: string;
  heading: string;
  start: number;
  end: number;
  content: string;
}

interface SectionQuality {
  title: string;
  score: number;
  evidenceSignals: number;
  actionSignals: number;
  tableSignals: number;
  lengthSignals: number;
}

interface ReportTaskResult {
  success: boolean;
  url: string;
  provider: ModelProvider;
  model: string;
  fetchedChars: number;
  durationMs: number;
  startedAt: number;
  finishedAt: number;
  repairedMissingDimensions: string[];
  reportLength: number;
  limits: GenerationLimits;
  quality: QualityMetrics;
  generationMode: GenerationMode;
  modelStrategy: ModelStrategy;
  providerRouting: ProviderRoutingInput;
  modelRouting: ModelRoutingInput;
  resolvedProviders: ResolvedProviders;
  resolvedModels: ResolvedModels;
  keyRoutingSummary: ResolvedKeySources;
  polishedSections: string[];
  history: {
    dir: string;
    markdownFile: string;
    metadataFile: string;
  };
  sections: Array<{ key: string; title: string }>;
  report: string;
}

type TaskStage =
  | "queued"
  | "fetching"
  | "agents"
  | "synthesizing"
  | "repairing"
  | "expanding"
  | "quality_repair"
  | "section_polish"
  | "persisting"
  | "completed"
  | "failed";

interface ReportTask {
  taskId: string;
  status: "queued" | "running" | "completed" | "failed";
  stage: TaskStage;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  request: ReportRequest;
  result?: ReportTaskResult;
  error?: string;
}

const COVERAGE_KEYWORDS: Record<ReportLanguage, Array<{ dimension: string; keywords: string[] }>> = {
  zh: [
    { dimension: getRequiredDimensions("zh")[0], keywords: ["页面概览", "页面类型"] },
    { dimension: getRequiredDimensions("zh")[1], keywords: ["目标受众", "用户画像"] },
    { dimension: getRequiredDimensions("zh")[2], keywords: ["JTBD", "任务链路"] },
    { dimension: getRequiredDimensions("zh")[3], keywords: ["内容质量", "信息密度"] },
    { dimension: getRequiredDimensions("zh")[4], keywords: ["信息架构", "交互体验"] },
    { dimension: getRequiredDimensions("zh")[5], keywords: ["关键词", "SEO"] },
    { dimension: getRequiredDimensions("zh")[6], keywords: ["元数据", "结构化数据"] },
    { dimension: getRequiredDimensions("zh")[7], keywords: ["Core Web Vitals", "可抓取"] },
    { dimension: getRequiredDimensions("zh")[8], keywords: ["商业模式画布", "价值主张"] },
    { dimension: getRequiredDimensions("zh")[9], keywords: ["波特五力", "竞争"] },
    { dimension: getRequiredDimensions("zh")[10], keywords: ["CAC", "LTV"] },
    { dimension: getRequiredDimensions("zh")[11], keywords: ["竞品", "定价"] },
    { dimension: getRequiredDimensions("zh")[12], keywords: ["AARRR", "漏斗"] },
    { dimension: getRequiredDimensions("zh")[13], keywords: ["心理", "转化"] },
    { dimension: getRequiredDimensions("zh")[14], keywords: ["增长实验", "路线图"] },
    { dimension: getRequiredDimensions("zh")[15], keywords: ["风险", "90天"] },
  ],
  en: [
    { dimension: getRequiredDimensions("en")[0], keywords: ["Page Overview", "page type"] },
    { dimension: getRequiredDimensions("en")[1], keywords: ["target audience", "persona"] },
    { dimension: getRequiredDimensions("en")[2], keywords: ["JTBD", "user journey"] },
    { dimension: getRequiredDimensions("en")[3], keywords: ["content quality", "information density"] },
    { dimension: getRequiredDimensions("en")[4], keywords: ["information architecture", "interaction"] },
    { dimension: getRequiredDimensions("en")[5], keywords: ["keyword", "SEO"] },
    { dimension: getRequiredDimensions("en")[6], keywords: ["metadata", "structured data"] },
    { dimension: getRequiredDimensions("en")[7], keywords: ["Core Web Vitals", "crawlability"] },
    { dimension: getRequiredDimensions("en")[8], keywords: ["Business Model Canvas", "value proposition"] },
    { dimension: getRequiredDimensions("en")[9], keywords: ["Porter", "competition"] },
    { dimension: getRequiredDimensions("en")[10], keywords: ["CAC", "LTV"] },
    { dimension: getRequiredDimensions("en")[11], keywords: ["competitor", "pricing"] },
    { dimension: getRequiredDimensions("en")[12], keywords: ["AARRR", "funnel"] },
    { dimension: getRequiredDimensions("en")[13], keywords: ["psychology", "conversion"] },
    { dimension: getRequiredDimensions("en")[14], keywords: ["growth experiment", "roadmap"] },
    { dimension: getRequiredDimensions("en")[15], keywords: ["risk", "90-day"] },
  ],
};

const PROVIDER_CONFIG = {
  openai: {
    baseUrl: process.env.OPENAI_BASE_URL?.replace(/\/$/, "") ?? "https://api.openai.com/v1",
    apiKey: process.env.OPENAI_API_KEY,
    model: process.env.OPENAI_MODEL ?? "gpt-4o-mini",
  },
  siliconflow: {
    baseUrl:
      process.env.SILICONFLOW_BASE_URL?.replace(/\/$/, "") ??
      "https://api.siliconflow.cn/v1",
    apiKey: process.env.SILICONFLOW_API_KEY,
    model: process.env.SILICONFLOW_MODEL ?? "deepseek-ai/DeepSeek-V3",
  },
  deepseek: {
    baseUrl:
      process.env.DEEPSEEK_BASE_URL?.replace(/\/$/, "") ?? "https://api.deepseek.com/v1",
    apiKey: process.env.DEEPSEEK_API_KEY,
    model: process.env.DEEPSEEK_MODEL ?? "deepseek-chat",
  },
  bailian: {
    baseUrl:
      process.env.BAILIAN_BASE_URL?.replace(/\/$/, "") ??
      "https://dashscope.aliyuncs.com/compatible-mode/v1",
    apiKey: process.env.BAILIAN_API_KEY ?? process.env.DASHSCOPE_API_KEY,
    model: process.env.BAILIAN_MODEL ?? "qwen-plus",
  },
} as const;

const FETCH_TIMEOUT_MS = 30_000;
const MODEL_TIMEOUT_MS = 480_000;
const RETRY_BASE_DELAY_MS = 1_000;
const MAX_RETRIES = 2;
const MAIN_SECTION_TITLES: Record<ReportLanguage, string[]> = {
  zh: [
    "一、页面概览与用户任务",
    "二、产品与体验分析",
    "三、SEO与技术分析",
    "四、商业模式与竞争战略",
    "五、增长黑客与心理学分析",
    "六、风险、合规与实施路线图",
  ],
  en: [
    "I. Page Overview & User Tasks",
    "II. Product & Experience Analysis",
    "III. SEO & Technical Analysis",
    "IV. Business Model & Competitive Strategy",
    "V. Growth Hacking & Behavioral Psychology",
    "VI. Risk, Compliance & Execution Roadmap",
  ],
};
const SECTION_REQUIREMENTS: Record<ReportLanguage, Record<string, string[]>> = {
  zh: {
    "一、页面概览与用户任务": [
      "页面类型判断与证据",
      "目标受众分层与画像",
      "JTBD 与关键任务链路",
      "至少 1 张关键漏斗或分层表格",
    ],
    "二、产品与体验分析": [
      "信息架构与导航问题",
      "信任机制与可用性缺陷",
      "内容质量与信息密度评估",
      "至少 1 张优先级改造清单表",
    ],
    "三、SEO与技术分析": [
      "关键词策略与机会矩阵",
      "元数据与结构化数据评估",
      "性能与可抓取性问题",
      "至少 1 张技术债与修复ROI表",
    ],
    "四、商业模式与竞争战略": [
      "商业模式画布核心项",
      "竞品/替代品与波特五力",
      "单位经济模型（CAC/LTV/ARPU）",
      "至少 1 张竞品与定价对比表",
    ],
    "五、增长黑客与心理学分析": [
      "AARRR 漏斗诊断",
      "心理触发机制与转化策略",
      "增长实验 Backlog 与指标",
      "至少 1 张实验优先级表",
    ],
    "六、风险、合规与实施路线图": [
      "主要风险识别与分级",
      "合规与治理建议",
      "7天/30天/90天路线图",
      "至少 1 张行动计划表（含负责人与指标）",
    ],
  },
  en: {
    "I. Page Overview & User Tasks": [
      "Page type identification with supporting evidence",
      "Audience segmentation and personas",
      "JTBD and critical task flow",
      "At least one key funnel or segmentation table",
    ],
    "II. Product & Experience Analysis": [
      "Information architecture and navigation issues",
      "Trust mechanisms and usability defects",
      "Content quality and information density evaluation",
      "At least one prioritized improvement backlog table",
    ],
    "III. SEO & Technical Analysis": [
      "Keyword strategy and opportunity matrix",
      "Metadata and structured data evaluation",
      "Performance and crawlability issues",
      "At least one technical debt and ROI repair table",
    ],
    "IV. Business Model & Competitive Strategy": [
      "Core blocks of the business model canvas",
      "Competitors/substitutes and Five Forces",
      "Unit economics (CAC/LTV/ARPU)",
      "At least one competitor and pricing comparison table",
    ],
    "V. Growth Hacking & Behavioral Psychology": [
      "AARRR funnel diagnostics",
      "Psychological triggers and conversion tactics",
      "Growth experiment backlog and metrics",
      "At least one experiment prioritization table",
    ],
    "VI. Risk, Compliance & Execution Roadmap": [
      "Major risk identification and grading",
      "Compliance and governance recommendations",
      "7-day / 30-day / 90-day roadmap",
      "At least one action plan table with owners and KPIs",
    ],
  },
};
const TASK_QUEUE_CONCURRENCY = 1;
const TASK_STORE_LIMIT = 200;
const reportTasks = new Map<string, ReportTask>();
const taskQueue: string[] = [];
let runningTaskCount = 0;

function resolveProviderConfig(
  provider: ModelProvider,
  options?: { model?: string; apiKey?: string; baseUrl?: string }
) {
  const config = PROVIDER_CONFIG[provider];
  const resolvedApiKey = options?.apiKey?.trim() || config.apiKey;
  const resolvedBaseUrl = options?.baseUrl?.trim()
    ? options.baseUrl.trim().replace(/\/$/, "")
    : config.baseUrl;
  if (!resolvedApiKey) {
    throw new Error(`缺少 ${provider} 对应的 API Key 环境变量`);
  }
  return {
    baseUrl: resolvedBaseUrl,
    apiKey: resolvedApiKey,
    model: options?.model?.trim() ? options.model.trim() : config.model,
  };
}

function parseProvider(input?: string): ModelProvider {
  if (input === "openai" || input === "siliconflow" || input === "deepseek" || input === "bailian") {
    return input;
  }
  return "openai";
}

function parseGenerationMode(input?: string): GenerationMode {
  if (input === "fast" || input === "standard" || input === "deep") {
    return input;
  }
  return "standard";
}

function parseModelStrategy(input?: string): ModelStrategy {
  if (input === "mixed") {
    return "mixed";
  }
  return "uniform";
}

function parseLanguage(input?: string): ReportLanguage {
  if (input === "en") {
    return "en";
  }
  return "zh";
}

function sanitizeModelName(input?: string | null) {
  const normalized = (input ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, 160);
  return normalized || undefined;
}

function sanitizeApiKey(input?: string | null) {
  const normalized = (input ?? "")
    .replace(/[\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, 400);
  return normalized || undefined;
}

function sanitizeModelRouting(input?: ModelRoutingInput): ModelRoutingInput {
  const agentModels: AgentModelRouting = {};
  if (input?.agentModels) {
    if (input.agentModels.productExperience) {
      const value = sanitizeModelName(input.agentModels.productExperience);
      if (value) agentModels.productExperience = value;
    }
    if (input.agentModels.seoTechnology) {
      const value = sanitizeModelName(input.agentModels.seoTechnology);
      if (value) agentModels.seoTechnology = value;
    }
    if (input.agentModels.businessStrategy) {
      const value = sanitizeModelName(input.agentModels.businessStrategy);
      if (value) agentModels.businessStrategy = value;
    }
    if (input.agentModels.growthPsychology) {
      const value = sanitizeModelName(input.agentModels.growthPsychology);
      if (value) agentModels.growthPsychology = value;
    }
  }
  const synthesisModel = sanitizeModelName(input?.synthesisModel);
  const repairModel = sanitizeModelName(input?.repairModel);
  const polishModel = sanitizeModelName(input?.polishModel);
  return {
    ...(Object.keys(agentModels).length > 0 ? { agentModels } : {}),
    ...(synthesisModel ? { synthesisModel } : {}),
    ...(repairModel ? { repairModel } : {}),
    ...(polishModel ? { polishModel } : {}),
  };
}

function sanitizeKeyRouting(input?: KeyRoutingInput): KeyRoutingInput {
  const agentApiKeys: AgentKeyRouting = {};
  if (input?.agentApiKeys) {
    if (input.agentApiKeys.productExperience) {
      const value = sanitizeApiKey(input.agentApiKeys.productExperience);
      if (value) agentApiKeys.productExperience = value;
    }
    if (input.agentApiKeys.seoTechnology) {
      const value = sanitizeApiKey(input.agentApiKeys.seoTechnology);
      if (value) agentApiKeys.seoTechnology = value;
    }
    if (input.agentApiKeys.businessStrategy) {
      const value = sanitizeApiKey(input.agentApiKeys.businessStrategy);
      if (value) agentApiKeys.businessStrategy = value;
    }
    if (input.agentApiKeys.growthPsychology) {
      const value = sanitizeApiKey(input.agentApiKeys.growthPsychology);
      if (value) agentApiKeys.growthPsychology = value;
    }
  }
  const synthesisApiKey = sanitizeApiKey(input?.synthesisApiKey);
  const repairApiKey = sanitizeApiKey(input?.repairApiKey);
  const polishApiKey = sanitizeApiKey(input?.polishApiKey);
  return {
    ...(Object.keys(agentApiKeys).length > 0 ? { agentApiKeys } : {}),
    ...(synthesisApiKey ? { synthesisApiKey } : {}),
    ...(repairApiKey ? { repairApiKey } : {}),
    ...(polishApiKey ? { polishApiKey } : {}),
  };
}

function sanitizeProviderRouting(input?: ProviderRoutingInput): ProviderRoutingInput {
  const agentProviders: AgentProviderRouting = {};
  if (input?.agentProviders) {
    if (input.agentProviders.productExperience) {
      agentProviders.productExperience = parseProvider(input.agentProviders.productExperience);
    }
    if (input.agentProviders.seoTechnology) {
      agentProviders.seoTechnology = parseProvider(input.agentProviders.seoTechnology);
    }
    if (input.agentProviders.businessStrategy) {
      agentProviders.businessStrategy = parseProvider(input.agentProviders.businessStrategy);
    }
    if (input.agentProviders.growthPsychology) {
      agentProviders.growthPsychology = parseProvider(input.agentProviders.growthPsychology);
    }
  }
  return {
    ...(Object.keys(agentProviders).length > 0 ? { agentProviders } : {}),
    ...(input?.synthesisProvider ? { synthesisProvider: parseProvider(input.synthesisProvider) } : {}),
    ...(input?.repairProvider ? { repairProvider: parseProvider(input.repairProvider) } : {}),
    ...(input?.polishProvider ? { polishProvider: parseProvider(input.polishProvider) } : {}),
  };
}

function resolveStageModels(
  strategy: ModelStrategy,
  globalModel: string,
  routing: ModelRoutingInput
): ResolvedModels {
  const fallback = sanitizeModelName(globalModel) ?? globalModel;
  if (strategy === "uniform") {
    return {
      agentModels: {
        productExperience: fallback,
        seoTechnology: fallback,
        businessStrategy: fallback,
        growthPsychology: fallback,
      },
      synthesisModel: fallback,
      repairModel: fallback,
      expansionModel: fallback,
      polishModel: fallback,
    };
  }
  return {
    agentModels: {
      productExperience: routing.agentModels?.productExperience ?? fallback,
      seoTechnology: routing.agentModels?.seoTechnology ?? fallback,
      businessStrategy: routing.agentModels?.businessStrategy ?? fallback,
      growthPsychology: routing.agentModels?.growthPsychology ?? fallback,
    },
    synthesisModel: routing.synthesisModel ?? fallback,
    repairModel: routing.repairModel ?? fallback,
    expansionModel: routing.repairModel ?? fallback,
    polishModel: routing.polishModel ?? fallback,
  };
}

function resolveStageApiKeys(
  strategy: ModelStrategy,
  globalApiKey: string,
  routing: KeyRoutingInput
): ResolvedApiKeys {
  if (strategy === "uniform") {
    return {
      agentApiKeys: {
        productExperience: globalApiKey,
        seoTechnology: globalApiKey,
        businessStrategy: globalApiKey,
        growthPsychology: globalApiKey,
      },
      synthesisApiKey: globalApiKey,
      repairApiKey: globalApiKey,
      expansionApiKey: globalApiKey,
      polishApiKey: globalApiKey,
    };
  }
  return {
    agentApiKeys: {
      productExperience: routing.agentApiKeys?.productExperience ?? globalApiKey,
      seoTechnology: routing.agentApiKeys?.seoTechnology ?? globalApiKey,
      businessStrategy: routing.agentApiKeys?.businessStrategy ?? globalApiKey,
      growthPsychology: routing.agentApiKeys?.growthPsychology ?? globalApiKey,
    },
    synthesisApiKey: routing.synthesisApiKey ?? globalApiKey,
    repairApiKey: routing.repairApiKey ?? globalApiKey,
    expansionApiKey: routing.repairApiKey ?? globalApiKey,
    polishApiKey: routing.polishApiKey ?? globalApiKey,
  };
}

function resolveStageProviders(
  strategy: ModelStrategy,
  globalProvider: ModelProvider,
  routing: ProviderRoutingInput
): ResolvedProviders {
  if (strategy === "uniform") {
    return {
      agentProviders: {
        productExperience: globalProvider,
        seoTechnology: globalProvider,
        businessStrategy: globalProvider,
        growthPsychology: globalProvider,
      },
      synthesisProvider: globalProvider,
      repairProvider: globalProvider,
      expansionProvider: globalProvider,
      polishProvider: globalProvider,
    };
  }
  return {
    agentProviders: {
      productExperience: routing.agentProviders?.productExperience ?? globalProvider,
      seoTechnology: routing.agentProviders?.seoTechnology ?? globalProvider,
      businessStrategy: routing.agentProviders?.businessStrategy ?? globalProvider,
      growthPsychology: routing.agentProviders?.growthPsychology ?? globalProvider,
    },
    synthesisProvider: routing.synthesisProvider ?? globalProvider,
    repairProvider: routing.repairProvider ?? globalProvider,
    expansionProvider: routing.repairProvider ?? globalProvider,
    polishProvider: routing.polishProvider ?? globalProvider,
  };
}

function resolveKeySources(resolvedApiKeys: ResolvedApiKeys, globalApiKey: string): ResolvedKeySources {
  const resolveSource = (value: string): KeySource => (value === globalApiKey ? "global" : "custom");
  return {
    agentApiKeys: {
      productExperience: resolveSource(resolvedApiKeys.agentApiKeys.productExperience),
      seoTechnology: resolveSource(resolvedApiKeys.agentApiKeys.seoTechnology),
      businessStrategy: resolveSource(resolvedApiKeys.agentApiKeys.businessStrategy),
      growthPsychology: resolveSource(resolvedApiKeys.agentApiKeys.growthPsychology),
    },
    synthesisApiKey: resolveSource(resolvedApiKeys.synthesisApiKey),
    repairApiKey: resolveSource(resolvedApiKeys.repairApiKey),
    expansionApiKey: resolveSource(resolvedApiKeys.expansionApiKey),
    polishApiKey: resolveSource(resolvedApiKeys.polishApiKey),
  };
}

function resolveGenerationModePlan(mode: GenerationMode): GenerationModePlan {
  if (mode === "fast") {
    return {
      mode,
      maxTokensScale: 0.72,
      minCharsScale: 0.68,
      sectionCount: 3,
      qualityThreshold: 70,
      enableCoverageRepair: false,
      enableExpansion: false,
      enableQualityRepair: false,
      enableSectionPolish: false,
      maxPolishSections: 0,
      sectionPolishScoreThreshold: 0,
    };
  }
  if (mode === "deep") {
    return {
      mode,
      maxTokensScale: 1.25,
      minCharsScale: 1.25,
      sectionCount: 6,
      qualityThreshold: 84,
      enableCoverageRepair: true,
      enableExpansion: true,
      enableQualityRepair: true,
      enableSectionPolish: true,
      maxPolishSections: 3,
      sectionPolishScoreThreshold: 80,
    };
  }
  return {
    mode,
    maxTokensScale: 1,
    minCharsScale: 1,
    sectionCount: 5,
    qualityThreshold: 78,
    enableCoverageRepair: true,
    enableExpansion: true,
    enableQualityRepair: true,
    enableSectionPolish: false,
    maxPolishSections: 0,
    sectionPolishScoreThreshold: 72,
  };
}

function normalizeUrl(input: string) {
  const trimmed = input.trim();
  if (!trimmed) {
    throw new Error("URL 不能为空");
  }
  if (/^https?:\/\//i.test(trimmed)) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function shouldRetryByStatus(status: number) {
  return status === 408 || status === 429 || status >= 500;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs: number) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, {
      ...init,
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  timeoutMs: number,
  requestLabel: string
) {
  let lastError: Error | null = null;
  for (let attempt = 0; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      const response = await fetchWithTimeout(url, init, timeoutMs);
      if (!response.ok && shouldRetryByStatus(response.status)) {
        const errorText = await response.text();
        throw new Error(`HTTP ${response.status} ${errorText}`);
      }
      return response;
    } catch (error) {
      const currentError = error instanceof Error ? error : new Error("请求失败");
      if (
        currentError.name === "AbortError" ||
        currentError.message.includes("aborted") ||
        currentError.message.includes("AbortError")
      ) {
        lastError = new Error(
          `${requestLabel}超时（单次 ${Math.floor(timeoutMs / 1000)} 秒），请重试或切换更快模型/快速版`
        );
      } else {
        lastError = currentError;
      }
      if (attempt === MAX_RETRIES) {
        throw lastError;
      }
      const jitter = Math.floor(Math.random() * 300);
      const delayMs = RETRY_BASE_DELAY_MS * 2 ** attempt + jitter;
      await sleep(delayMs);
    }
  }
  throw lastError ?? new Error("请求失败");
}

async function fetchCleanMarkdown(targetUrl: string) {
  const sourceUrl = `https://r.jina.ai/${targetUrl}`;
  const response = await fetchWithRetry(sourceUrl, {
    method: "GET",
    headers: {
      Accept: "text/plain",
    },
    cache: "no-store",
  }, FETCH_TIMEOUT_MS, "网页抓取");

  if (!response.ok) {
    throw new Error(`网页抓取失败: HTTP ${response.status}`);
  }

  const markdown = await response.text();
  if (!markdown || markdown.trim().length < 50) {
    throw new Error("网页内容过短，无法生成高质量研报");
  }
  return markdown;
}

async function callModel(
  messages: ModelMessage[],
  providerConfig: { baseUrl: string; apiKey: string; model: string },
  limits: GenerationLimits,
  currentModel = providerConfig.model,
  currentApiKey = providerConfig.apiKey
) {
  const payload: {
    model: string;
    temperature: number;
    messages: ModelMessage[];
    max_tokens?: number;
  } = {
    model: currentModel,
    temperature: 0.4,
    messages,
  };
  if (Number.isFinite(limits.maxTokens) && limits.maxTokens > 0) {
    payload.max_tokens = limits.maxTokens;
  }

  const response = await fetchWithRetry(`${providerConfig.baseUrl}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${currentApiKey}`,
    },
    body: JSON.stringify(payload),
    cache: "no-store",
  }, MODEL_TIMEOUT_MS, "模型调用");

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`模型调用失败: HTTP ${response.status} ${errorText}`);
  }

  const data = (await response.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const content = data.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new Error("模型返回空内容");
  }
  return content;
}

function isModelUnavailableError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (!message) {
    return false;
  }
  if (/HTTP 404/.test(message)) {
    return true;
  }
  if (!/HTTP 400/.test(message) && !/model|模型/i.test(message)) {
    return false;
  }
  return /(model|模型).*(not found|does not exist|invalid|unsupported|不存在|不可用|无效)/i.test(message);
}

function isApiKeyUnavailableError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error ?? "");
  if (!message) {
    return false;
  }
  if (/HTTP 401|HTTP 403/.test(message)) {
    return true;
  }
  return /(api key|apikey|token|鉴权|认证|权限|unauthorized|forbidden|invalid key|incorrect api key)/i.test(
    message
  );
}

async function callModelWithFallback(
  messages: ModelMessage[],
  providerConfig: { baseUrl: string; apiKey: string; model: string },
  limits: GenerationLimits,
  preferredModel: string,
  fallbackModel: string,
  preferredApiKey: string,
  fallbackApiKey: string
) {
  try {
    const content = await callModel(messages, providerConfig, limits, preferredModel, preferredApiKey);
    return {
      content,
      usedModel: preferredModel,
      usedApiKey: preferredApiKey,
    };
  } catch (error) {
    const fallbackNextModel =
      preferredModel !== fallbackModel && isModelUnavailableError(error) ? fallbackModel : preferredModel;
    const fallbackNextApiKey =
      preferredApiKey !== fallbackApiKey && isApiKeyUnavailableError(error) ? fallbackApiKey : preferredApiKey;
    if (fallbackNextModel === preferredModel && fallbackNextApiKey === preferredApiKey) {
      throw error;
    }
    const fallbackContent = await callModel(
      messages,
      providerConfig,
      limits,
      fallbackNextModel,
      fallbackNextApiKey
    );
    return {
      content: fallbackContent,
      usedModel: fallbackNextModel,
      usedApiKey: fallbackNextApiKey,
    };
  }
}

function sanitizeReportMarkdown(report: string) {
  const trimmed = report.trim();
  const startFence = /^```markdown\s*/i;
  const endFence = /\s*```$/;
  if (startFence.test(trimmed) && endFence.test(trimmed)) {
    return trimmed.replace(startFence, "").replace(endFence, "").trim();
  }
  return trimmed;
}

function normalizeModelMarkdown(content: string) {
  const normalized = sanitizeReportMarkdown(content)
    .split("\n")
    .map((line) => line.replace(/^>\s?/, ""))
    .join("\n")
    .trim();
  return normalized;
}

function resolveGenerationLimits(provider: ModelProvider, model: string): GenerationLimits {
  const providerUpper = provider.toUpperCase();
  const providerMaxTokens = Number(process.env[`REPORT_MAX_TOKENS_${providerUpper}`]);
  const providerMinChars = Number(process.env[`REPORT_MIN_CHARS_${providerUpper}`]);

  let maxTokens = Number.isFinite(providerMaxTokens) && providerMaxTokens > 0
    ? providerMaxTokens
    : DEFAULT_MAX_OUTPUT_TOKENS;
  let minChars = Number.isFinite(providerMinChars) && providerMinChars > 0
    ? providerMinChars
    : DEFAULT_REPORT_MIN_CHARS;

  const modelLower = model.toLowerCase();
  if (modelLower.includes("reasoner") || modelLower.includes("r1")) {
    maxTokens = Math.max(maxTokens, 12000);
    minChars = Math.max(minChars, 12000);
  } else if (
    modelLower.includes("gpt-4.1") ||
    modelLower.includes("qwen-max") ||
    modelLower.includes("deepseek-v3")
  ) {
    maxTokens = Math.max(maxTokens, 10000);
    minChars = Math.max(minChars, 10000);
  } else if (modelLower.includes("gpt-4o-mini") || modelLower.includes("qwen-plus")) {
    maxTokens = Math.max(maxTokens, 8192);
    minChars = Math.max(minChars, 9000);
  }

  return { maxTokens, minChars };
}

function applyGenerationModeToLimits(limits: GenerationLimits, modePlan: GenerationModePlan): GenerationLimits {
  const maxTokens = Math.max(2500, Math.round(limits.maxTokens * modePlan.maxTokensScale));
  const minChars = Math.max(4000, Math.round(limits.minChars * modePlan.minCharsScale));
  return {
    maxTokens,
    minChars,
  };
}

function getMissingDimensions(report: string, language: ReportLanguage) {
  return COVERAGE_KEYWORDS[language].filter((item) => {
    const matchedCount = item.keywords.filter((keyword) => report.includes(keyword)).length;
    return matchedCount === 0;
  }).map((item) => item.dimension);
}

function countRegexMatches(input: string, regex: RegExp) {
  const matches = input.match(regex);
  return matches ? matches.length : 0;
}

function evaluateReportQuality(report: string, minChars: number, language: ReportLanguage): QualityMetrics {
  const requiredDimensions = getRequiredDimensions(language);
  const missingDimensions = getMissingDimensions(report, language);
  const coverageRate = (requiredDimensions.length - missingDimensions.length) / requiredDimensions.length;
  const tableCount = countRegexMatches(report, /^\|(?:\s*:?-{3,}:?\s*\|)+\s*$/gm);
  const evidenceSignals = countRegexMatches(
    report,
    language === "en"
      ? /(evidence|data source|metric definition|validation method|benchmark|sample|Search Console|Lighthouse|Ahrefs|SimilarWeb|GA|Google Analytics)/gi
      : /(证据|数据来源|数据口径|验证方法|基准|样本|Search Console|Lighthouse|Ahrefs|SimilarWeb|GA|Google Analytics)/g
  );
  const actionSignals = countRegexMatches(
    report,
    language === "en"
      ? /(executable action|action plan|priority|owner|milestone|7-day|30-day|90-day|execution roadmap)/gi
      : /(可执行动作|行动计划|优先级|负责人|里程碑|7天|30天|90天|实施路线)/g
  );
  const lengthRate = Math.min(1, report.length / Math.max(minChars, 1));

  const coverageScore = coverageRate * 100;
  const tableScore = Math.min(100, tableCount * 14);
  const evidenceScore = Math.min(100, evidenceSignals * 6);
  const actionScore = Math.min(100, actionSignals * 8);
  const lengthScore = lengthRate * 100;
  const overallScore = Math.round(
    coverageScore * 0.35 +
      tableScore * 0.2 +
      evidenceScore * 0.2 +
      actionScore * 0.15 +
      lengthScore * 0.1
  );

  return {
    missingDimensions,
    coverageRate,
    tableCount,
    evidenceSignals,
    actionSignals,
    lengthRate,
    overallScore,
  };
}

function createQualityRepairPrompt(
  url: string,
  quality: QualityMetrics,
  minChars: number,
  language: ReportLanguage
) {
  if (language === "en") {
    return `You are the report quality controller. Perform a targeted revision on the draft for: ${url}.

Quality diagnosis:
- Overall score: ${quality.overallScore}/100
- Dimension coverage: ${Math.round(quality.coverageRate * 100)}%
- Missing dimensions: ${quality.missingDimensions.length}
- Table count: ${quality.tableCount}
- Evidence signals: ${quality.evidenceSignals}
- Action signals: ${quality.actionSignals}
- Length ratio: ${Math.round(quality.lengthRate * 100)}%

You must revise:
1) Fill all missing dimensions: ${quality.missingDimensions.length > 0 ? quality.missingDimensions.join("; ") : "None"}
2) Keep at least 6 structured tables with clear columns and consistent metric definitions.
3) Add these four elements to each main section: evidence/data source/assumption boundary/executable actions.
4) Keep high-value conclusions, avoid full rewrites and repetitive fluff.
5) End with 7-day / 30-day / 90-day actions including owner roles and measurable KPIs.
6) Output one complete Markdown report, at least ${Math.max(6000, Math.round(minChars * 0.65))} English words.`;
  }
  return `你是研报质量控制官。请基于草稿完成一次“定向修订”，对象：${url}。

质量诊断：
- 综合评分：${quality.overallScore}/100
- 维度覆盖率：${Math.round(quality.coverageRate * 100)}%
- 缺失维度数量：${quality.missingDimensions.length}
- 表格数量：${quality.tableCount}
- 证据信号数量：${quality.evidenceSignals}
- 可执行动作信号数量：${quality.actionSignals}
- 当前长度比例：${Math.round(quality.lengthRate * 100)}%

必须修订：
1) 补齐缺失维度：${quality.missingDimensions.length > 0 ? quality.missingDimensions.join("；") : "无"}
2) 全文至少保留 6 张结构化表格，列名清晰、口径一致。
3) 每个一级章节都增加“证据/数据来源/假设边界/可执行动作”四要素。
4) 保留原有高价值结论，禁止整篇重写，避免重复废话。
5) 结尾必须给出 7天/30天/90天行动项（含负责人角色与衡量指标）。
6) 输出单份完整 Markdown，长度不少于 ${minChars} 中文字符。`;
}

function parseMainSections(report: string, language: ReportLanguage) {
  const patterns =
    language === "en"
      ? [/^##\s+([IVX]+\..+)$/gm, /^##\s+([1-6]\..+)$/gm]
      : [/^##\s+([一二三四五六]、.+)$/gm];
  const matches = patterns.flatMap((pattern) => Array.from(report.matchAll(pattern)));
  if (matches.length === 0) {
    return [] as SectionChunk[];
  }
  const sectionTitles = MAIN_SECTION_TITLES[language];
  const sections: SectionChunk[] = [];
  for (let index = 0; index < matches.length; index += 1) {
    const match = matches[index];
    const title = match[1]?.trim() ?? "";
    if (!sectionTitles.includes(title)) {
      continue;
    }
    const heading = match[0];
    const start = match.index ?? 0;
    const end = index < matches.length - 1 ? (matches[index + 1].index ?? report.length) : report.length;
    const contentStart = start + heading.length;
    const content = report.slice(contentStart, end).trim();
    sections.push({ title, heading, start, end, content });
  }
  return sections;
}

function evaluateSectionQuality(section: SectionChunk, language: ReportLanguage): SectionQuality {
  const evidenceSignals = countRegexMatches(
    section.content,
    language === "en"
      ? /(evidence|data source|metric definition|validation method|sample|benchmark|Search Console|Lighthouse|Ahrefs|SimilarWeb)/gi
      : /(证据|数据来源|数据口径|验证方法|样本|基准|Search Console|Lighthouse|Ahrefs|SimilarWeb)/g
  );
  const actionSignals = countRegexMatches(
    section.content,
    language === "en"
      ? /(executable action|action plan|priority|owner|milestone|implementation)/gi
      : /(可执行动作|行动计划|优先级|负责人|里程碑|实施)/g
  );
  const tableSignals = countRegexMatches(section.content, /^\|(?:\s*:?-{3,}:?\s*\|)+\s*$/gm);
  const lengthSignals = Math.min(2, Math.floor(section.content.length / 600));
  const score = Math.round(
    Math.min(100, evidenceSignals * 16) * 0.35 +
      Math.min(100, actionSignals * 18) * 0.3 +
      Math.min(100, tableSignals * 40) * 0.2 +
      Math.min(100, lengthSignals * 50) * 0.15
  );
  return {
    title: section.title,
    score,
    evidenceSignals,
    actionSignals,
    tableSignals,
    lengthSignals,
  };
}

function createSectionPolishPrompt(
  url: string,
  section: SectionChunk,
  quality: SectionQuality,
  language: ReportLanguage
) {
  if (language === "en") {
    return `You are a senior report editor. Rewrite only the target section and do not output other sections. Target URL: ${url}.

Target section: ${section.title}
Current diagnosis: score ${quality.score}/100; evidence signals ${quality.evidenceSignals}; action signals ${quality.actionSignals}; table signals ${quality.tableSignals}.

Rewrite requirements:
1) Output only the section body. Do not output section title or any explanation.
2) Include at least 1 structured table in this section.
3) Include evidence/data source/assumption boundary/executable actions.
4) Keep high-value conclusions and avoid repetitive filler.`;
  }
  return `你是资深研报编辑。请只重写目标章节，不要输出其他章节，分析对象：${url}。

目标章节：${section.title}
当前诊断：评分 ${quality.score}/100；证据信号 ${quality.evidenceSignals}；动作信号 ${quality.actionSignals}；表格信号 ${quality.tableSignals}。

重写要求：
1) 只输出该章节正文内容，不要输出章节标题，不要输出解释。
2) 本章节至少 1 张结构化表格。
3) 必须补足“证据/数据来源/假设边界/可执行动作”。
4) 保留原章节高价值结论，避免重复空话。`;
}

function normalizePolishedSectionContent(content: string, language: ReportLanguage) {
  return content
    .replace(/^```markdown\s*/i, "")
    .replace(/\s*```$/i, "")
    .replace(language === "en" ? /^##\s+([IVX]+\..+|[1-6]\..+)$/gm : /^##\s+[一二三四五六]、.+$/gm, "")
    .trim();
}

function replaceSectionContent(
  report: string,
  section: SectionChunk,
  nextContent: string,
  language: ReportLanguage
) {
  const normalizedContent = normalizePolishedSectionContent(nextContent, language);
  const prefix = report.slice(0, section.start);
  const suffix = report.slice(section.end);
  return `${prefix}${section.heading}\n\n${normalizedContent}\n\n${suffix}`.trim();
}

function createStructuredIntroPrompt(url: string, language: ReportLanguage) {
  if (language === "en") {
    return `You are the chief report editor. Output only the following parts, and do not output body sections:
1) H1 title
2) Executive summary (120-220 words)
3) Table of contents (6 fixed sections)

Target: ${url}
The TOC must exactly use:
${MAIN_SECTION_TITLES.en.map((title) => `- ${title}`).join("\n")}

Output rules:
- Output Markdown only
- Do not output explanatory text`;
  }
  return `你是研报总编辑。请只输出以下部分，不要输出正文章节：
1) 一级标题（H1）
2) 摘要（150~300字）
3) 目录（6个固定章节）

分析对象：${url}
目录必须严格使用：
${MAIN_SECTION_TITLES.zh.map((title) => `- ${title}`).join("\n")}

输出要求：
- 仅输出 Markdown
- 不要输出任何解释性文字`;
}

function createSectionDraftPrompt(
  url: string,
  sectionTitle: string,
  requirements: string[],
  minChars: number,
  language: ReportLanguage
) {
  if (language === "en") {
    return `You are a senior business analyst. Output only the body content of section "${sectionTitle}". Do not output section title, TOC, or explanations.

Target: ${url}
Minimum section length: at least ${Math.max(900, Math.round(minChars * 0.65))} English words
This section must cover:
${requirements.map((item, index) => `${index + 1}. ${item}`).join("\n")}

Hard constraints:
1) Include current-state assessment, evidence & metric definitions, opportunities, risks, and executable actions.
2) Include at least one Markdown table in this section.
3) Include actionable recommendations with priorities or timelines.
4) Avoid vague slogans.`;
  }
  return `你是资深商业分析师。请只输出章节“${sectionTitle}”的正文内容，不要输出章节标题，不要输出目录，不要输出解释。

分析对象：${url}
本章节最低字数：${minChars} 中文字符
本章节必须覆盖：
${requirements.map((item, index) => `${index + 1}. ${item}`).join("\n")}

强约束：
1) 必须包含“现状判断、证据与数据口径、机会点、风险点、可执行动作”。
2) 本章节至少包含 1 张 Markdown 表格。
3) 要给出可落地动作，包含优先级或时间线。
4) 禁止输出空泛口号。`;
}

function createTaskId() {
  return `task_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function pruneOldTasks() {
  if (reportTasks.size <= TASK_STORE_LIMIT) {
    return;
  }
  const sortedTasks = Array.from(reportTasks.values()).sort((a, b) => a.createdAt - b.createdAt);
  const removableCount = reportTasks.size - TASK_STORE_LIMIT;
  for (let index = 0; index < removableCount; index += 1) {
    const task = sortedTasks[index];
    if (task.status === "queued" || task.status === "running") {
      continue;
    }
    reportTasks.delete(task.taskId);
  }
}

function updateTaskStage(taskId: string, stage: TaskStage) {
  const task = reportTasks.get(taskId);
  if (!task) {
    return;
  }
  task.stage = stage;
  task.status = stage === "queued" ? "queued" : "running";
}

function getTaskById(taskId: string) {
  return reportTasks.get(taskId);
}

function slugifyUrlForFile(url: string) {
  return url
    .replace(/^https?:\/\//i, "")
    .replace(/[^\w.-]+/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 80);
}

async function persistReportHistory(params: {
  url: string;
  report: string;
  provider: ModelProvider;
  model: string;
  durationMs: number;
  reportLength: number;
  fetchedChars: number;
  repairedMissingDimensions: string[];
  limits: GenerationLimits;
  quality: QualityMetrics;
  generationMode: GenerationMode;
  modelStrategy: ModelStrategy;
  providerRouting: ProviderRoutingInput;
  modelRouting: ModelRoutingInput;
  resolvedProviders: ResolvedProviders;
  resolvedModels: ResolvedModels;
  keyRoutingSummary: ResolvedKeySources;
  polishedSections: string[];
}) {
  const historyDir = path.join(process.cwd(), "report-history");
  await mkdir(historyDir, { recursive: true });

  const timestamp = new Date().toISOString().replace(/[:.]/g, "-");
  const safeUrlName = slugifyUrlForFile(params.url) || "report";
  const baseName = `${timestamp}__${safeUrlName}`;
  const mdPath = path.join(historyDir, `${baseName}.md`);
  const metaPath = path.join(historyDir, `${baseName}.json`);

  await writeFile(mdPath, params.report, "utf-8");
  await writeFile(
    metaPath,
    JSON.stringify(
      {
        url: params.url,
        provider: params.provider,
        model: params.model,
        durationMs: params.durationMs,
        reportLength: params.reportLength,
        fetchedChars: params.fetchedChars,
        repairedMissingDimensions: params.repairedMissingDimensions,
        limits: params.limits,
        quality: params.quality,
        generationMode: params.generationMode,
        modelStrategy: params.modelStrategy,
        providerRouting: params.providerRouting,
        modelRouting: params.modelRouting,
        resolvedProviders: params.resolvedProviders,
        resolvedModels: params.resolvedModels,
        keyRoutingSummary: params.keyRoutingSummary,
        polishedSections: params.polishedSections,
        createdAt: new Date().toISOString(),
        markdownFile: path.basename(mdPath),
      },
      null,
      2
    ),
    "utf-8"
  );

  return {
    dir: historyDir,
    markdownFile: path.basename(mdPath),
    metadataFile: path.basename(metaPath),
  };
}

async function runReportPipeline(
  body: ReportRequest,
  hooks?: {
    onStage?: (stage: TaskStage) => void;
  }
) {
  const startedAt = Date.now();
  const url = normalizeUrl(body.url ?? "");
  const provider = parseProvider(body.provider);
  const providerConfig = resolveProviderConfig(provider, {
    model: body.model,
    apiKey: body.apiKey,
    baseUrl: body.baseUrl,
  });
  const generationMode = parseGenerationMode(body.generationMode);
  const modelStrategy = parseModelStrategy(body.modelStrategy);
  const language = parseLanguage(body.language);
  const agentPrompts = getAgentPrompts(language);
  const providerRouting = sanitizeProviderRouting(body.providerRouting);
  const modelRouting = sanitizeModelRouting(body.modelRouting);
  const keyRouting = sanitizeKeyRouting(body.keyRouting);
  const generationModePlan = resolveGenerationModePlan(generationMode);
  let generationLimits = resolveGenerationLimits(provider, providerConfig.model);
  generationLimits = applyGenerationModeToLimits(generationLimits, generationModePlan);
  const resolvedProviders = resolveStageProviders(modelStrategy, provider, providerRouting);
  const resolvedModels = resolveStageModels(modelStrategy, providerConfig.model, modelRouting);
  const resolvedApiKeys = resolveStageApiKeys(modelStrategy, providerConfig.apiKey, keyRouting);
  const resolveStageProviderConfig = (
    stageProvider: ModelProvider,
    stageModel: string,
    stageApiKey: string
  ) => {
    return resolveProviderConfig(stageProvider, {
      model: stageModel,
      apiKey: stageApiKey,
      baseUrl: stageProvider === provider ? body.baseUrl : undefined,
    });
  };
  hooks?.onStage?.("fetching");
  const sourceMarkdown = await fetchCleanMarkdown(url);

  const userPayload =
    language === "en"
      ? `
Analysis target URL: ${url}

Below is the extracted Markdown content from the target page. Produce a deep analysis based on this information:

${sourceMarkdown}
`
      : `
分析目标 URL: ${url}

以下是目标网页提取后的 Markdown 内容，请基于此信息输出深度分析：

${sourceMarkdown}
`;

  hooks?.onStage?.("agents");
  const agentResults = await Promise.all(
    agentPrompts.map(async (agent) => {
      const modelResult = await callModelWithFallback(
        [
          { role: "system", content: agent.systemPrompt },
          { role: "user", content: userPayload },
        ],
        resolveStageProviderConfig(
          resolvedProviders.agentProviders[agent.key],
          resolvedModels.agentModels[agent.key],
          resolvedApiKeys.agentApiKeys[agent.key]
        ),
        generationLimits,
        resolvedModels.agentModels[agent.key],
        resolvedProviders.agentProviders[agent.key] === provider
          ? providerConfig.model
          : resolvedModels.agentModels[agent.key],
        resolvedApiKeys.agentApiKeys[agent.key],
        resolvedProviders.agentProviders[agent.key] === provider
          ? providerConfig.apiKey
          : resolvedApiKeys.agentApiKeys[agent.key]
      );
      resolvedModels.agentModels[agent.key] = modelResult.usedModel;
      resolvedApiKeys.agentApiKeys[agent.key] = modelResult.usedApiKey;
      if (resolvedProviders.agentProviders[agent.key] !== provider && modelResult.usedApiKey === providerConfig.apiKey) {
        resolvedProviders.agentProviders[agent.key] = provider;
      }
      return {
        key: agent.key,
        title: agent.title,
        content: modelResult.content,
      };
    })
  );

  const combinedDraft = agentResults
    .map((item) => `## ${item.title}\n\n${item.content}`)
    .join("\n\n---\n\n");

  hooks?.onStage?.("synthesizing");
  const introResult = await callModelWithFallback(
    [
      { role: "system", content: createStructuredIntroPrompt(url, language) },
      { role: "user", content: combinedDraft },
    ],
    resolveStageProviderConfig(
      resolvedProviders.synthesisProvider,
      resolvedModels.synthesisModel,
      resolvedApiKeys.synthesisApiKey
    ),
    generationLimits,
    resolvedModels.synthesisModel,
    resolvedProviders.synthesisProvider === provider ? providerConfig.model : resolvedModels.synthesisModel,
    resolvedApiKeys.synthesisApiKey,
    resolvedProviders.synthesisProvider === provider ? providerConfig.apiKey : resolvedApiKeys.synthesisApiKey
  );
  resolvedModels.synthesisModel = introResult.usedModel;
  resolvedApiKeys.synthesisApiKey = introResult.usedApiKey;
  if (resolvedProviders.synthesisProvider !== provider && introResult.usedApiKey === providerConfig.apiKey) {
    resolvedProviders.synthesisProvider = provider;
  }
  const sourceEvidence = sourceMarkdown.slice(0, 14000);
  const activeSectionTitles = MAIN_SECTION_TITLES[language].slice(0, generationModePlan.sectionCount);
  const sectionBlocks: string[] = [];
  const minSectionChars = Math.max(
    generationModePlan.mode === "fast" ? 550 : 900,
    Math.floor(generationLimits.minChars / Math.max(activeSectionTitles.length + 1, 4))
  );
  for (const sectionTitle of activeSectionTitles) {
    const requirements = SECTION_REQUIREMENTS[language][sectionTitle] ?? [];
    const sectionResult = await callModelWithFallback(
      [
        {
          role: "system",
          content: createSectionDraftPrompt(url, sectionTitle, requirements, minSectionChars, language),
        },
        {
          role: "user",
          content:
            language === "en"
              ? `Four analyst drafts are as follows:\n\n${combinedDraft}\n\nExtracted web evidence is as follows:\n\n${sourceEvidence}`
              : `四个分报告草稿如下：\n\n${combinedDraft}\n\n网页证据摘录如下：\n\n${sourceEvidence}`,
        },
      ],
      resolveStageProviderConfig(
        resolvedProviders.synthesisProvider,
        resolvedModels.synthesisModel,
        resolvedApiKeys.synthesisApiKey
      ),
      generationLimits,
      resolvedModels.synthesisModel,
      resolvedProviders.synthesisProvider === provider ? providerConfig.model : resolvedModels.synthesisModel,
      resolvedApiKeys.synthesisApiKey,
      resolvedProviders.synthesisProvider === provider ? providerConfig.apiKey : resolvedApiKeys.synthesisApiKey
    );
    resolvedModels.synthesisModel = sectionResult.usedModel;
    resolvedApiKeys.synthesisApiKey = sectionResult.usedApiKey;
    sectionBlocks.push(`## ${sectionTitle}\n\n${normalizeModelMarkdown(sectionResult.content)}`);
  }
  let completedReport = `${normalizeModelMarkdown(introResult.content)}\n\n${sectionBlocks.join("\n\n")}`.trim();
  const repairedMissingDimensions = getMissingDimensions(completedReport, language);
  if (generationModePlan.enableCoverageRepair && repairedMissingDimensions.length > 0) {
    hooks?.onStage?.("repairing");
    const repairResult = await callModelWithFallback(
      [
        {
          role: "system",
          content: createCoverageRepairPrompt(url, repairedMissingDimensions, language),
        },
        {
          role: "user",
          content:
            language === "en"
              ? `Please fill missing dimensions based on the following draft and output one complete final report:\n\n${completedReport}`
              : `请基于以下草稿补齐缺失维度并输出完整终稿：\n\n${completedReport}`,
        },
      ],
      resolveStageProviderConfig(
        resolvedProviders.repairProvider,
        resolvedModels.repairModel,
        resolvedApiKeys.repairApiKey
      ),
      generationLimits,
      resolvedModels.repairModel,
      resolvedProviders.repairProvider === provider ? providerConfig.model : resolvedModels.repairModel,
      resolvedApiKeys.repairApiKey,
      resolvedProviders.repairProvider === provider ? providerConfig.apiKey : resolvedApiKeys.repairApiKey
    );
    resolvedModels.repairModel = repairResult.usedModel;
    resolvedApiKeys.repairApiKey = repairResult.usedApiKey;
    completedReport = normalizeModelMarkdown(repairResult.content);
  }

  if (generationModePlan.enableExpansion && completedReport.length < generationLimits.minChars) {
    hooks?.onStage?.("expanding");
    const expansionResult = await callModelWithFallback(
      [
        {
          role: "system",
          content: createExpansionPrompt(url, generationLimits.minChars, language),
        },
        {
          role: "user",
          content:
            language === "en"
              ? `Please expand the following draft into a long-form complete version:\n\n${completedReport}`
              : `请基于以下草稿扩写为长篇完整版：\n\n${completedReport}`,
        },
      ],
      resolveStageProviderConfig(
        resolvedProviders.expansionProvider,
        resolvedModels.expansionModel,
        resolvedApiKeys.expansionApiKey
      ),
      generationLimits,
      resolvedModels.expansionModel,
      resolvedProviders.expansionProvider === provider ? providerConfig.model : resolvedModels.expansionModel,
      resolvedApiKeys.expansionApiKey,
      resolvedProviders.expansionProvider === provider ? providerConfig.apiKey : resolvedApiKeys.expansionApiKey
    );
    resolvedModels.expansionModel = expansionResult.usedModel;
    resolvedApiKeys.expansionApiKey = expansionResult.usedApiKey;
    completedReport = normalizeModelMarkdown(expansionResult.content);
  }

  let quality = evaluateReportQuality(completedReport, generationLimits.minChars, language);
  if (
    generationModePlan.enableQualityRepair &&
    (
      quality.overallScore < generationModePlan.qualityThreshold ||
      quality.tableCount < 6 ||
      quality.evidenceSignals < 10 ||
      quality.actionSignals < 8 ||
      quality.missingDimensions.length > 0
    )
  ) {
    hooks?.onStage?.("quality_repair");
    const qualityRepairResult = await callModelWithFallback(
      [
        {
          role: "system",
          content: createQualityRepairPrompt(url, quality, generationLimits.minChars, language),
        },
        {
          role: "user",
          content:
            language === "en"
              ? `Please perform a targeted revision on the draft below and output a complete final report:\n\n${completedReport}`
              : `请基于以下草稿做定向修订并输出完整终稿：\n\n${completedReport}`,
        },
      ],
      resolveStageProviderConfig(
        resolvedProviders.repairProvider,
        resolvedModels.repairModel,
        resolvedApiKeys.repairApiKey
      ),
      generationLimits,
      resolvedModels.repairModel,
      resolvedProviders.repairProvider === provider ? providerConfig.model : resolvedModels.repairModel,
      resolvedApiKeys.repairApiKey,
      resolvedProviders.repairProvider === provider ? providerConfig.apiKey : resolvedApiKeys.repairApiKey
    );
    resolvedModels.repairModel = qualityRepairResult.usedModel;
    resolvedApiKeys.repairApiKey = qualityRepairResult.usedApiKey;
    completedReport = normalizeModelMarkdown(qualityRepairResult.content);
    quality = evaluateReportQuality(completedReport, generationLimits.minChars, language);
  }

  const polishedSections: string[] = [];
  if (generationModePlan.enableSectionPolish) {
    const sectionCandidates = parseMainSections(completedReport, language)
      .map((section) => ({
        section,
        quality: evaluateSectionQuality(section, language),
      }))
      .sort((a, b) => a.quality.score - b.quality.score)
      .slice(0, generationModePlan.maxPolishSections)
      .filter((item) => item.quality.score < generationModePlan.sectionPolishScoreThreshold);

    if (sectionCandidates.length > 0) {
      hooks?.onStage?.("section_polish");
    }
    for (const candidate of sectionCandidates) {
      const latestSections = parseMainSections(completedReport, language);
      const latestSection = latestSections.find((item) => item.title === candidate.section.title);
      if (!latestSection) {
        continue;
      }
      const polishedResult = await callModelWithFallback(
        [
          {
            role: "system",
            content: createSectionPolishPrompt(
              url,
              latestSection,
              evaluateSectionQuality(latestSection, language),
              language
            ),
          },
          {
            role: "user",
            content:
              language === "en"
                ? `Please rewrite the body content of the following section:\n\n${latestSection.content}`
                : `请重写以下章节正文：\n\n${latestSection.content}`,
          },
        ],
        resolveStageProviderConfig(
          resolvedProviders.polishProvider,
          resolvedModels.polishModel,
          resolvedApiKeys.polishApiKey
        ),
        generationLimits,
        resolvedModels.polishModel,
        resolvedProviders.polishProvider === provider ? providerConfig.model : resolvedModels.polishModel,
        resolvedApiKeys.polishApiKey,
        resolvedProviders.polishProvider === provider ? providerConfig.apiKey : resolvedApiKeys.polishApiKey
      );
      resolvedModels.polishModel = polishedResult.usedModel;
      resolvedApiKeys.polishApiKey = polishedResult.usedApiKey;
      completedReport = replaceSectionContent(
        completedReport,
        latestSection,
        polishedResult.content,
        language
      );
      polishedSections.push(latestSection.title);
    }

    completedReport = normalizeModelMarkdown(completedReport);
    quality = evaluateReportQuality(completedReport, generationLimits.minChars, language);
  }

  hooks?.onStage?.("persisting");
  const finishedAt = Date.now();
  const reportLength = completedReport.length;
  const durationMs = finishedAt - startedAt;
  const history = await persistReportHistory({
    url,
    report: completedReport,
    provider,
    model: providerConfig.model,
    durationMs,
    reportLength,
    fetchedChars: sourceMarkdown.length,
    repairedMissingDimensions,
    limits: generationLimits,
    quality,
    generationMode,
    modelStrategy,
    providerRouting,
    modelRouting,
    resolvedProviders,
    resolvedModels,
    keyRoutingSummary: resolveKeySources(resolvedApiKeys, providerConfig.apiKey),
    polishedSections,
  });

  return {
    success: true,
    url,
    provider,
    model: providerConfig.model,
    fetchedChars: sourceMarkdown.length,
    durationMs,
    startedAt,
    finishedAt,
    repairedMissingDimensions,
    reportLength,
    limits: generationLimits,
    quality,
    generationMode,
    modelStrategy,
    providerRouting,
    modelRouting,
    resolvedProviders,
    resolvedModels,
    keyRoutingSummary: resolveKeySources(resolvedApiKeys, providerConfig.apiKey),
    polishedSections,
    history,
    sections: agentResults.map((item) => ({
      key: item.key,
      title: item.title,
    })),
    report: completedReport,
  } satisfies ReportTaskResult;
}

async function processTaskQueue() {
  while (runningTaskCount < TASK_QUEUE_CONCURRENCY && taskQueue.length > 0) {
    const taskId = taskQueue.shift();
    if (!taskId) {
      return;
    }
    const task = reportTasks.get(taskId);
    if (!task || task.status !== "queued") {
      continue;
    }
    runningTaskCount += 1;
    task.status = "running";
    task.stage = "fetching";
    task.startedAt = Date.now();
    void runReportPipeline(task.request, {
      onStage: (stage) => updateTaskStage(taskId, stage),
    })
      .then((result) => {
        const latestTask = reportTasks.get(taskId);
        if (!latestTask) {
          return;
        }
        latestTask.status = "completed";
        latestTask.stage = "completed";
        latestTask.result = result;
        latestTask.finishedAt = Date.now();
      })
      .catch((error) => {
        const latestTask = reportTasks.get(taskId);
        if (!latestTask) {
          return;
        }
        latestTask.status = "failed";
        latestTask.stage = "failed";
        latestTask.error = error instanceof Error ? error.message : "未知错误";
        latestTask.finishedAt = Date.now();
      })
      .finally(() => {
        runningTaskCount = Math.max(0, runningTaskCount - 1);
        void processTaskQueue();
      });
  }
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const taskId = (searchParams.get("taskId") ?? "").trim();
  if (!taskId) {
    return NextResponse.json(
      {
        success: false,
        error: "缺少 taskId",
      },
      { status: 400 }
    );
  }
  const task = getTaskById(taskId);
  if (!task) {
    return NextResponse.json(
      {
        success: false,
        error: "任务不存在或已过期",
      },
      { status: 404 }
    );
  }
  return NextResponse.json({
    success: true,
    task,
  });
}

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as ReportRequest;
    if (body.async) {
      const taskId = createTaskId();
      const task: ReportTask = {
        taskId,
        status: "queued",
        stage: "queued",
        createdAt: Date.now(),
        request: {
          ...body,
          async: undefined,
        },
      };
      reportTasks.set(taskId, task);
      taskQueue.push(taskId);
      pruneOldTasks();
      void processTaskQueue();
      return NextResponse.json({
        success: true,
        async: true,
        taskId,
        status: task.status,
        stage: task.stage,
      });
    }
    const result = await runReportPipeline(body);
    return NextResponse.json(result);
  } catch (error) {
    const message = error instanceof Error ? error.message : "未知错误";
    return NextResponse.json(
      {
        success: false,
        error: message,
      },
      { status: 500 }
    );
  }
}
