"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { marked } from "marked";
import { Sparkles, Link2, LoaderCircle, Eye, EyeOff, Clock3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";

type ReportState = "idle" | "fetching" | "agents" | "synthesizing" | "done" | "error";
type UILanguage = "zh" | "en";
type ProviderKey = "openai" | "siliconflow" | "deepseek" | "bailian";
type ModelMode = "preset" | "custom";
type GenerationMode = "fast" | "standard" | "deep";
type ModelStrategy = "uniform" | "mixed";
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
const CONFIG_STORAGE_KEY = "web-roast-agent:config:v2";

interface HistoryItem {
  url?: string;
  provider?: string;
  model?: string;
  durationMs?: number;
  reportLength?: number;
  createdAt?: string;
  modelStrategy?: ModelStrategy;
  resolvedModels?: ResolvedModels;
  keyRoutingSummary?: ResolvedKeySources;
  markdownFile: string;
  metadataFile: string;
  excerpt: string;
}

interface ModelRouting {
  agentModels: {
    productExperience: string;
    seoTechnology: string;
    businessStrategy: string;
    growthPsychology: string;
  };
  synthesisModel: string;
  repairModel: string;
  polishModel: string;
}

interface KeyRouting {
  agentApiKeys: {
    productExperience: string;
    seoTechnology: string;
    businessStrategy: string;
    growthPsychology: string;
  };
  synthesisApiKey: string;
  repairApiKey: string;
  polishApiKey: string;
}

interface ProviderRouting {
  agentProviders: {
    productExperience: ProviderKey;
    seoTechnology: ProviderKey;
    businessStrategy: ProviderKey;
    growthPsychology: ProviderKey;
  };
  synthesisProvider: ProviderKey;
  repairProvider: ProviderKey;
  polishProvider: ProviderKey;
}

interface ResolvedModels {
  agentModels: {
    productExperience: string;
    seoTechnology: string;
    businessStrategy: string;
    growthPsychology: string;
  };
  synthesisModel: string;
  repairModel: string;
  expansionModel: string;
  polishModel: string;
}

interface ResolvedKeySources {
  agentApiKeys: {
    productExperience: "global" | "custom";
    seoTechnology: "global" | "custom";
    businessStrategy: "global" | "custom";
    growthPsychology: "global" | "custom";
  };
  synthesisApiKey: "global" | "custom";
  repairApiKey: "global" | "custom";
  expansionApiKey: "global" | "custom";
  polishApiKey: "global" | "custom";
}

const EMPTY_MODEL_ROUTING: ModelRouting = {
  agentModels: {
    productExperience: "",
    seoTechnology: "",
    businessStrategy: "",
    growthPsychology: "",
  },
  synthesisModel: "",
  repairModel: "",
  polishModel: "",
};

const EMPTY_KEY_ROUTING: KeyRouting = {
  agentApiKeys: {
    productExperience: "",
    seoTechnology: "",
    businessStrategy: "",
    growthPsychology: "",
  },
  synthesisApiKey: "",
  repairApiKey: "",
  polishApiKey: "",
};

const EMPTY_PROVIDER_ROUTING: ProviderRouting = {
  agentProviders: {
    productExperience: "openai",
    seoTechnology: "openai",
    businessStrategy: "openai",
    growthPsychology: "openai",
  },
  synthesisProvider: "openai",
  repairProvider: "openai",
  polishProvider: "openai",
};

const PROVIDER_MODELS: Record<ProviderKey, string[]> = {
  openai: ["gpt-4o-mini", "gpt-4.1-mini", "gpt-4.1"],
  siliconflow: ["deepseek-ai/DeepSeek-V3", "Qwen/Qwen2.5-72B-Instruct", "Qwen/QwQ-32B"],
  deepseek: ["deepseek-chat", "deepseek-reasoner"],
  bailian: ["qwen-plus", "qwen-turbo", "qwen-max"],
};

function getSteps(language: UILanguage): Array<{ key: ReportState; label: string; percent: number }> {
  if (language === "en") {
    return [
      { key: "fetching", label: "Parsing Content", percent: 25 },
      { key: "agents", label: "Generating Report", percent: 60 },
      { key: "synthesizing", label: "Refining Report", percent: 90 },
      { key: "done", label: "Report Completed", percent: 100 },
    ];
  }
  return [
    { key: "fetching", label: "内容解析中", percent: 25 },
    { key: "agents", label: "报告生成中", percent: 60 },
    { key: "synthesizing", label: "报告完善中", percent: 90 },
    { key: "done", label: "报告生成完成", percent: 100 },
  ];
}

function resolveProgress(state: ReportState, elapsedSeconds: number, language: UILanguage) {
  if (state === "idle" || state === "error") return 0;
  if (state === "fetching") return Math.min(25, 6 + elapsedSeconds * 3);
  if (state === "agents") return Math.min(78, 25 + Math.max(0, elapsedSeconds - 4) * 3.1);
  if (state === "synthesizing") return Math.min(96, 78 + Math.max(0, elapsedSeconds - 16) * 1.4);
  const item = getSteps(language).find((step) => step.key === state);
  return item?.percent ?? 0;
}

function mapTaskStageToReportState(stage: TaskStage): ReportState {
  if (stage === "agents") return "agents";
  if (
    stage === "synthesizing" ||
    stage === "repairing" ||
    stage === "expanding" ||
    stage === "quality_repair" ||
    stage === "section_polish" ||
    stage === "persisting"
  ) {
    return "synthesizing";
  }
  if (stage === "completed") return "done";
  if (stage === "failed") return "error";
  return "fetching";
}

function normalizeFileName(input: string) {
  const raw = input.trim().replace(/^https?:\/\//i, "").replace(/[^\w\u4e00-\u9fa5.-]+/g, "_");
  const fallback = `web-roast-report-${new Date().toISOString().slice(0, 10)}`;
  return raw ? raw.slice(0, 60) : fallback;
}

function escapeHtml(input: string) {
  return input
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatDurationSeconds(totalSeconds: number, language: UILanguage) {
  const seconds = Math.max(0, Math.round(totalSeconds));
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (language === "en") {
    if (mins <= 0) return `${secs}s`;
    return `${mins}m ${secs.toString().padStart(2, "0")}s`;
  }
  if (mins <= 0) return `${secs}秒`;
  return `${mins}分${secs.toString().padStart(2, "0")}秒`;
}

function formatDurationMs(durationMs: number, language: UILanguage) {
  return formatDurationSeconds(durationMs / 1000, language);
}

function cleanModelInput(input: string) {
  return input.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 160);
}

function sanitizeModelRouting(routing: ModelRouting) {
  const productExperience = cleanModelInput(routing.agentModels.productExperience);
  const seoTechnology = cleanModelInput(routing.agentModels.seoTechnology);
  const businessStrategy = cleanModelInput(routing.agentModels.businessStrategy);
  const growthPsychology = cleanModelInput(routing.agentModels.growthPsychology);
  const synthesisModel = cleanModelInput(routing.synthesisModel);
  const repairModel = cleanModelInput(routing.repairModel);
  const polishModel = cleanModelInput(routing.polishModel);

  return {
    ...(productExperience || seoTechnology || businessStrategy || growthPsychology
      ? {
          agentModels: {
            ...(productExperience ? { productExperience } : {}),
            ...(seoTechnology ? { seoTechnology } : {}),
            ...(businessStrategy ? { businessStrategy } : {}),
            ...(growthPsychology ? { growthPsychology } : {}),
          },
        }
      : {}),
    ...(synthesisModel ? { synthesisModel } : {}),
    ...(repairModel ? { repairModel } : {}),
    ...(polishModel ? { polishModel } : {}),
  };
}

function cleanApiKeyInput(input: string) {
  return input.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, 400);
}

function sanitizeKeyRouting(routing: KeyRouting) {
  const productExperience = cleanApiKeyInput(routing.agentApiKeys.productExperience);
  const seoTechnology = cleanApiKeyInput(routing.agentApiKeys.seoTechnology);
  const businessStrategy = cleanApiKeyInput(routing.agentApiKeys.businessStrategy);
  const growthPsychology = cleanApiKeyInput(routing.agentApiKeys.growthPsychology);
  const synthesisApiKey = cleanApiKeyInput(routing.synthesisApiKey);
  const repairApiKey = cleanApiKeyInput(routing.repairApiKey);
  const polishApiKey = cleanApiKeyInput(routing.polishApiKey);

  return {
    ...(productExperience || seoTechnology || businessStrategy || growthPsychology
      ? {
          agentApiKeys: {
            ...(productExperience ? { productExperience } : {}),
            ...(seoTechnology ? { seoTechnology } : {}),
            ...(businessStrategy ? { businessStrategy } : {}),
            ...(growthPsychology ? { growthPsychology } : {}),
          },
        }
      : {}),
    ...(synthesisApiKey ? { synthesisApiKey } : {}),
    ...(repairApiKey ? { repairApiKey } : {}),
    ...(polishApiKey ? { polishApiKey } : {}),
  };
}

function sanitizeProviderRouting(routing: ProviderRouting, fallbackProvider: ProviderKey) {
  const pickProvider = (value?: string): ProviderKey => {
    if (value === "openai" || value === "siliconflow" || value === "deepseek" || value === "bailian") {
      return value;
    }
    return fallbackProvider;
  };
  return {
    agentProviders: {
      productExperience: pickProvider(routing.agentProviders.productExperience),
      seoTechnology: pickProvider(routing.agentProviders.seoTechnology),
      businessStrategy: pickProvider(routing.agentProviders.businessStrategy),
      growthPsychology: pickProvider(routing.agentProviders.growthPsychology),
    },
    synthesisProvider: pickProvider(routing.synthesisProvider),
    repairProvider: pickProvider(routing.repairProvider),
    polishProvider: pickProvider(routing.polishProvider),
  };
}

function summarizeResolvedModels(resolvedModels: ResolvedModels | null | undefined, language: UILanguage) {
  if (!resolvedModels) {
    return "";
  }
  if (language === "en") {
    const summary = [
      `Synthesis=${resolvedModels.synthesisModel}`,
      `Repair=${resolvedModels.repairModel}`,
      `Polish=${resolvedModels.polishModel}`,
    ];
    return summary.join("; ");
  }
  const summary = [
    `总编=${resolvedModels.synthesisModel}`,
    `修复=${resolvedModels.repairModel}`,
    `优化=${resolvedModels.polishModel}`,
  ];
  return summary.join("；");
}

function formatStrategyLabel(strategy: ModelStrategy | null, language: UILanguage) {
  if (strategy === "mixed") {
    return language === "en" ? "Per-stage config" : "分阶段填写";
  }
  if (strategy === "uniform") {
    return language === "en" ? "Unified config" : "统一配置";
  }
  return "";
}

function buildExportHtml(reportMarkdown: string, title: string, language: UILanguage) {
  const reportHtmlRaw = marked.parse(reportMarkdown, {
    gfm: true,
    breaks: true,
  }) as string;
  const reportHtml = reportHtmlRaw
    .replaceAll('<input checked="" disabled="" type="checkbox">', '<span class="md-task-icon">☑</span>')
    .replaceAll('<input disabled="" type="checkbox">', '<span class="md-task-icon">☐</span>')
    .replaceAll("<input checked disabled type=\"checkbox\">", '<span class="md-task-icon">☑</span>')
    .replaceAll("<input disabled type=\"checkbox\">", '<span class="md-task-icon">☐</span>');
  return `<!DOCTYPE html>
<html lang="${language === "en" ? "en" : "zh-CN"}">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(title)}</title>
  <style>
    * { box-sizing: border-box; }
    html, body { width: 100%; margin: 0; padding: 0; overflow-x: hidden; }
    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Arial, "PingFang SC", "Microsoft YaHei", sans-serif; line-height: 1.8; color: #111; padding: 28px; }
    .report-root { width: 100%; max-width: 100%; overflow-x: hidden; word-break: break-word; overflow-wrap: anywhere; }
    h1,h2,h3,h4 { margin-top: 1.2em; margin-bottom: 0.4em; }
    p, ul, ol { margin: 0.8em 0; max-width: 100%; }
    pre { max-width: 100%; white-space: pre-wrap; background: #f5f5f5; padding: 12px; border-radius: 8px; overflow-x: auto; }
    code { font-family: "Cascadia Code", Consolas, monospace; white-space: pre-wrap; word-break: break-word; }
    li { margin: 0.3em 0; }
    .md-task-icon { display: inline-block; width: 1.2em; margin-right: 2px; }
    table { border-collapse: collapse; width: 100%; max-width: 100%; margin: 1em 0; font-size: 14px; table-layout: fixed; }
    th, td { border: 1px solid #d4d4d8; padding: 8px 10px; vertical-align: top; text-align: left; word-break: break-word; overflow-wrap: anywhere; }
    th { background: #f4f4f5; }
    img { max-width: 100%; height: auto; }
    blockquote { border-left: 4px solid #d4d4d8; padding-left: 12px; color: #52525b; margin: 1em 0; }
    @media print { body { padding: 14px; } }
  </style>
</head>
<body>
<div class="report-root">${reportHtml}</div>
</body>
</html>`;
}

export function ReportWorkbench() {
  const [language, setLanguage] = useState<UILanguage>("zh");
  const [url, setUrl] = useState("");
  const [provider, setProvider] = useState<ProviderKey>("openai");
  const [modelMode, setModelMode] = useState<ModelMode>("preset");
  const [generationMode, setGenerationMode] = useState<GenerationMode>("standard");
  const [modelStrategy, setModelStrategy] = useState<ModelStrategy>("uniform");
  const [providerRouting, setProviderRouting] = useState<ProviderRouting>(EMPTY_PROVIDER_ROUTING);
  const [modelRouting, setModelRouting] = useState<ModelRouting>(EMPTY_MODEL_ROUTING);
  const [keyRouting, setKeyRouting] = useState<KeyRouting>(EMPTY_KEY_ROUTING);
  const [presetModel, setPresetModel] = useState(PROVIDER_MODELS.openai[0]);
  const [customModel, setCustomModel] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [showApiKey, setShowApiKey] = useState(false);
  const [baseUrl, setBaseUrl] = useState("");
  const [state, setState] = useState<ReportState>("idle");
  const [report, setReport] = useState("");
  const [error, setError] = useState("");
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [lastDurationMs, setLastDurationMs] = useState<number | null>(null);
  const [repairedDimensions, setRepairedDimensions] = useState<string[]>([]);
  const [historyInfo, setHistoryInfo] = useState<{
    dir: string;
    markdownFile: string;
    metadataFile: string;
  } | null>(null);
  const [configMessage, setConfigMessage] = useState("");
  const [historyItems, setHistoryItems] = useState<HistoryItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyKeyword, setHistoryKeyword] = useState("");
  const [historyMessage, setHistoryMessage] = useState("");
  const [historyLoadingFile, setHistoryLoadingFile] = useState<string | null>(null);
  const [historyDeletingFile, setHistoryDeletingFile] = useState<string | null>(null);
  const [lastGenerationMode, setLastGenerationMode] = useState<GenerationMode | null>(null);
  const [lastModelStrategy, setLastModelStrategy] = useState<ModelStrategy | null>(null);
  const [lastResolvedModels, setLastResolvedModels] = useState<ResolvedModels | null>(null);
  const [polishedSections, setPolishedSections] = useState<string[]>([]);
  const [taskStage, setTaskStage] = useState<TaskStage | null>(null);
  const steps = useMemo(() => getSteps(language), [language]);
  const tr = useCallback((zh: string, en: string) => (language === "en" ? en : zh), [language]);

  const progress = useMemo(
    () => resolveProgress(state, elapsedSeconds, language),
    [state, elapsedSeconds, language]
  );
  const resolvedModel = modelMode === "custom" ? customModel.trim() : presetModel;
  const loading = state === "fetching" || state === "agents" || state === "synthesizing";
  const loadHistory = useCallback(async (keyword = "") => {
    setHistoryLoading(true);
    setHistoryMessage("");
    try {
      const params = new URLSearchParams();
      if (keyword.trim()) {
        params.set("keyword", keyword.trim());
      }
      params.set("limit", "50");
      const response = await fetch(`/api/history?${params.toString()}`, {
        method: "GET",
        cache: "no-store",
      });
      const data = (await response.json()) as {
        success: boolean;
        items?: HistoryItem[];
      };
      if (!response.ok || !data.success) {
        throw new Error(tr("历史记录加载失败", "Failed to load history"));
      }
      setHistoryItems(data.items ?? []);
      setHistoryMessage(
        tr(`共 ${data.items?.length ?? 0} 条记录`, `${data.items?.length ?? 0} records in total`)
      );
    } catch (err) {
      setHistoryMessage(
        err instanceof Error ? err.message : tr("历史记录加载失败", "Failed to load history")
      );
      setHistoryItems([]);
    } finally {
      setHistoryLoading(false);
    }
  }, [tr]);

  useEffect(() => {
    setPresetModel(PROVIDER_MODELS[provider][0]);
  }, [provider]);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(CONFIG_STORAGE_KEY);
      if (!saved) return;
      const parsed = JSON.parse(saved) as {
        provider?: ProviderKey;
        modelMode?: ModelMode;
        generationMode?: GenerationMode;
        modelStrategy?: ModelStrategy;
        providerRouting?: ProviderRouting;
        modelRouting?: ModelRouting;
        keyRouting?: KeyRouting;
        presetModel?: string;
        customModel?: string;
        apiKey?: string;
        baseUrl?: string;
        language?: UILanguage;
      };
      if (
        parsed.provider &&
        (parsed.provider === "openai" ||
          parsed.provider === "siliconflow" ||
          parsed.provider === "deepseek" ||
          parsed.provider === "bailian")
      ) {
        setProvider(parsed.provider);
      }
      if (parsed.modelMode === "preset" || parsed.modelMode === "custom") {
        setModelMode(parsed.modelMode);
      }
      if (
        parsed.generationMode === "fast" ||
        parsed.generationMode === "standard" ||
        parsed.generationMode === "deep"
      ) {
        setGenerationMode(parsed.generationMode);
      }
      if (parsed.modelStrategy === "uniform" || parsed.modelStrategy === "mixed") {
        setModelStrategy(parsed.modelStrategy);
      }
      if (parsed.providerRouting) {
        setProviderRouting({
          ...EMPTY_PROVIDER_ROUTING,
          ...parsed.providerRouting,
          agentProviders: {
            ...EMPTY_PROVIDER_ROUTING.agentProviders,
            ...(parsed.providerRouting.agentProviders ?? {}),
          },
        });
      }
      if (parsed.modelRouting) {
        setModelRouting({
          ...EMPTY_MODEL_ROUTING,
          ...parsed.modelRouting,
          agentModels: {
            ...EMPTY_MODEL_ROUTING.agentModels,
            ...(parsed.modelRouting.agentModels ?? {}),
          },
        });
      }
      if (parsed.keyRouting) {
        setKeyRouting({
          ...EMPTY_KEY_ROUTING,
          ...parsed.keyRouting,
          agentApiKeys: {
            ...EMPTY_KEY_ROUTING.agentApiKeys,
            ...(parsed.keyRouting.agentApiKeys ?? {}),
          },
        });
      }
      if (parsed.presetModel) setPresetModel(parsed.presetModel);
      if (parsed.customModel) setCustomModel(parsed.customModel);
      if (parsed.apiKey) setApiKey(parsed.apiKey);
      if (parsed.baseUrl) setBaseUrl(parsed.baseUrl);
      if (parsed.language === "en" || parsed.language === "zh") {
        setLanguage(parsed.language);
      }
      setConfigMessage(tr("已加载本地配置", "Local config loaded"));
    } catch {
      setConfigMessage(tr("本地配置读取失败", "Failed to read local config"));
    }
  }, [tr]);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  useEffect(() => {
    if (!loading) return;
    const tick = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(tick);
  }, [loading]);

  async function waitForTask(taskId: string) {
    const maxPollCount = 500;
    for (let pollCount = 0; pollCount < maxPollCount; pollCount += 1) {
      const statusResponse = await fetch(`/api/report?taskId=${encodeURIComponent(taskId)}`, {
        method: "GET",
        cache: "no-store",
      });
      const statusData = (await statusResponse.json()) as {
        success: boolean;
        error?: string;
        task?: {
          status: "queued" | "running" | "completed" | "failed";
          stage: TaskStage;
          startedAt?: number;
          result?: {
            success: boolean;
            report?: string;
            durationMs?: number;
            repairedMissingDimensions?: string[];
            generationMode?: GenerationMode;
            modelStrategy?: ModelStrategy;
            resolvedModels?: ResolvedModels;
            polishedSections?: string[];
            history?: {
              dir: string;
              markdownFile: string;
              metadataFile: string;
            };
          };
          error?: string;
        };
      };

      if (!statusResponse.ok || !statusData.success || !statusData.task) {
        throw new Error(statusData.error ?? tr("任务状态查询失败", "Failed to query task status"));
      }

      const currentStage = statusData.task.stage;
      setTaskStage(currentStage);
      setState(mapTaskStageToReportState(currentStage));
      if (statusData.task.startedAt) {
        setElapsedSeconds(Math.max(0, Math.round((Date.now() - statusData.task.startedAt) / 1000)));
      }

      if (statusData.task.status === "failed") {
        throw new Error(statusData.task.error ?? tr("报告生成失败", "Report generation failed"));
      }
      if (statusData.task.status === "completed" && statusData.task.result) {
        const result = statusData.task.result;
        if (!result.success || !result.report) {
          throw new Error(tr("任务完成但结果为空", "Task completed with empty result"));
        }
        return {
          ...result,
          report: result.report,
        };
      }
      await new Promise((resolve) => setTimeout(resolve, 3000));
    }
    throw new Error(tr("任务超时，请稍后重试", "Task timed out, please retry later"));
  }

  async function handleGenerate() {
    const nextUrl = url.trim();
    if (!nextUrl) {
      setError(tr("请先输入 URL", "Please enter a URL first"));
      setState("error");
      return;
    }
    if (!resolvedModel) {
      setError(tr("请选择模型，或填写自定义模型名", "Please select a model or enter a custom model name"));
      setState("error");
      return;
    }

    setError("");
    setReport("");
    setElapsedSeconds(0);
    setLastDurationMs(null);
    setRepairedDimensions([]);
    setPolishedSections([]);
    setLastGenerationMode(null);
    setLastModelStrategy(null);
    setLastResolvedModels(null);
    setTaskStage("queued");
    setHistoryInfo(null);
    setState("fetching");

    try {
      const routingPayload = sanitizeModelRouting(modelRouting);
      const keyRoutingPayload = sanitizeKeyRouting(keyRouting);
      const providerRoutingPayload = sanitizeProviderRouting(providerRouting, provider);
      const createResponse = await fetch("/api/report", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          url: nextUrl,
          provider,
          model: resolvedModel,
          generationMode,
          modelStrategy,
          providerRouting: providerRoutingPayload,
          modelRouting: routingPayload,
          keyRouting: keyRoutingPayload,
          async: true,
          apiKey,
          baseUrl,
          language,
        }),
      });
      const createData = (await createResponse.json()) as {
        success: boolean;
        error?: string;
        taskId?: string;
      };

      if (!createResponse.ok || !createData.success || !createData.taskId) {
        throw new Error(createData.error ?? tr("任务创建失败", "Failed to create task"));
      }

      const data = await waitForTask(createData.taskId);
      setState("done");
      setReport(data.report);
      setElapsedSeconds((data.durationMs ?? 0) > 0 ? Math.round((data.durationMs ?? 0) / 1000) : 0);
      setLastDurationMs(data.durationMs ?? null);
      setRepairedDimensions(data.repairedMissingDimensions ?? []);
      setLastGenerationMode(data.generationMode ?? generationMode);
      setLastModelStrategy(data.modelStrategy ?? modelStrategy);
      setLastResolvedModels(data.resolvedModels ?? null);
      setPolishedSections(data.polishedSections ?? []);
      setHistoryInfo(data.history ?? null);
      setTaskStage("completed");
      await loadHistory(historyKeyword);
    } catch (err) {
      setTaskStage("failed");
      setState("error");
      setError(err instanceof Error ? err.message : tr("未知错误", "Unknown error"));
    }
  }

  const statusText =
    taskStage === "queued"
      ? tr(
          `任务排队中（已等待 ${formatDurationSeconds(elapsedSeconds, language)}）`,
          `Queued (${formatDurationSeconds(elapsedSeconds, language)} elapsed)`
        )
      : state === "fetching"
      ? tr(
          `正在处理中（已等待 ${formatDurationSeconds(elapsedSeconds, language)}）`,
          `Processing (${formatDurationSeconds(elapsedSeconds, language)} elapsed)`
        )
      : state === "agents"
        ? tr(
            `正在生成报告（已等待 ${formatDurationSeconds(elapsedSeconds, language)}）`,
            `Generating (${formatDurationSeconds(elapsedSeconds, language)} elapsed)`
          )
        : state === "synthesizing"
          ? tr(
              `正在完善报告（已等待 ${formatDurationSeconds(elapsedSeconds, language)}）`,
              `Refining (${formatDurationSeconds(elapsedSeconds, language)} elapsed)`
            )
          : state === "done"
            ? tr("报告生成完成", "Report generated")
            : tr("等待输入 URL 开始生成", "Enter a URL to start");

  function downloadBlob(blob: Blob, filename: string) {
    const objectUrl = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.click();
    URL.revokeObjectURL(objectUrl);
  }

  function handleExportMarkdown() {
    if (!report) return;
    const fileName = `${normalizeFileName(url)}-report.md`;
    downloadBlob(new Blob([report], { type: "text/markdown;charset=utf-8" }), fileName);
  }

  function handleExportHtml() {
    if (!report) return;
    const fileName = `${normalizeFileName(url)}-report.html`;
    const html = buildExportHtml(report, `${normalizeFileName(url)} ${tr("报告", "Report")}`, language);
    downloadBlob(new Blob(["\ufeff", html], { type: "text/html;charset=utf-8" }), fileName);
  }

  function handleExportWord() {
    if (!report) return;
    const fileName = `${normalizeFileName(url)}-report.doc`;
    const html = buildExportHtml(report, `${normalizeFileName(url)} ${tr("报告", "Report")}`, language);
    downloadBlob(new Blob(["\ufeff", html], { type: "application/msword;charset=utf-8" }), fileName);
  }

  function handleExportPdf() {
    if (!report) return;
    const fileName = `${normalizeFileName(url)}-report.pdf`;
    const html = buildExportHtml(report, `${normalizeFileName(url)} ${tr("报告", "Report")}`, language);
    const printWindow = window.open("", "_blank");
    if (!printWindow) {
      downloadBlob(new Blob(["\ufeff", html], { type: "text/html;charset=utf-8" }), `${normalizeFileName(url)}-report-print.html`);
      return;
    }
    printWindow.document.open();
    printWindow.document.write(html);
    printWindow.document.close();
    printWindow.document.title = fileName;
    const triggerPrint = () => {
      printWindow.focus();
      printWindow.print();
    };
    if (printWindow.document.readyState === "complete") {
      window.setTimeout(triggerPrint, 300);
      return;
    }
    printWindow.addEventListener("load", () => {
      window.setTimeout(triggerPrint, 300);
    });
  }

  function handleSaveConfig() {
    try {
      const payload = {
        provider,
        modelMode,
        generationMode,
        modelStrategy,
        providerRouting,
        modelRouting,
        keyRouting,
        presetModel,
        customModel,
        apiKey,
        baseUrl,
        language,
      };
      window.localStorage.setItem(CONFIG_STORAGE_KEY, JSON.stringify(payload));
      setConfigMessage(tr("配置已保存到本地", "Configuration saved locally"));
    } catch {
      setConfigMessage(tr("配置保存失败", "Failed to save configuration"));
    }
  }

  function handleClearConfig() {
    window.localStorage.removeItem(CONFIG_STORAGE_KEY);
    setConfigMessage(tr("本地配置已清除", "Local configuration cleared"));
  }

  async function handleLoadHistoryItem(item: HistoryItem) {
    setHistoryLoadingFile(item.markdownFile);
    setError("");
    try {
      const response = await fetch(
        `/api/history/content?file=${encodeURIComponent(item.markdownFile)}`,
        {
          method: "GET",
          cache: "no-store",
        }
      );
      const data = (await response.json()) as {
        success: boolean;
        markdown?: string;
        error?: string;
      };
      if (!response.ok || !data.success || !data.markdown) {
        throw new Error(data.error ?? tr("读取历史报告失败", "Failed to read history report"));
      }
      setReport(data.markdown);
      setUrl(item.url ?? "");
      setLastDurationMs(item.durationMs ?? null);
      setLastModelStrategy(item.modelStrategy ?? null);
      setLastResolvedModels(item.resolvedModels ?? null);
      setState("done");
      setHistoryMessage(tr(`已加载：${item.markdownFile}`, `Loaded: ${item.markdownFile}`));
    } catch (err) {
      setError(err instanceof Error ? err.message : tr("读取历史报告失败", "Failed to read history report"));
      setState("error");
    } finally {
      setHistoryLoadingFile(null);
    }
  }

  async function handleDeleteHistoryItem(item: HistoryItem) {
    setHistoryDeletingFile(item.metadataFile);
    setHistoryMessage("");
    try {
      const response = await fetch("/api/history", {
        method: "DELETE",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          metadataFile: item.metadataFile,
        }),
      });
      const data = (await response.json()) as {
        success: boolean;
        error?: string;
      };
      if (!response.ok || !data.success) {
        throw new Error(data.error ?? tr("删除失败", "Delete failed"));
      }
      setHistoryItems((prev) => prev.filter((entry) => entry.metadataFile !== item.metadataFile));
      setHistoryMessage(tr(`已删除：${item.metadataFile}`, `Deleted: ${item.metadataFile}`));
    } catch (err) {
      setHistoryMessage(err instanceof Error ? err.message : tr("删除失败", "Delete failed"));
    } finally {
      setHistoryDeletingFile(null);
    }
  }

  return (
    <div className="mx-auto flex min-h-screen w-full max-w-6xl flex-col gap-6 px-4 py-12 md:px-8">
      <Card className="border-zinc-200/80 bg-white/80 backdrop-blur dark:border-zinc-800/80 dark:bg-zinc-950/80">
        <CardHeader className="gap-3">
          <div className="flex items-center justify-between gap-3">
            <Badge variant="outline" className="w-fit">
              Web-Roast-Agent
            </Badge>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setLanguage((prev) => (prev === "zh" ? "en" : "zh"))}
            >
              {language === "zh" ? "English" : "中文"}
            </Button>
          </div>
          <CardTitle className="text-2xl md:text-3xl">
            {tr("一键生成 AI 研报", "Generate AI Reports in One Click")}
          </CardTitle>
          <CardDescription>
            {tr("输入网页链接，快速生成结构化深度报告。", "Paste a URL to generate a structured deep report.")}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="group relative">
            <div className="absolute -inset-0.5 rounded-lg bg-gradient-to-r from-zinc-300 via-zinc-200 to-zinc-300 opacity-0 blur transition-opacity duration-500 group-focus-within:opacity-80 dark:from-zinc-700 dark:via-zinc-600 dark:to-zinc-700" />
            <div className="relative flex flex-col gap-3 rounded-lg border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-950">
              <div className="flex items-center gap-2 text-zinc-500">
                <Link2 className="h-4 w-4" />
                <span className="text-xs">{tr("目标 URL", "Target URL")}</span>
              </div>
              <div className="grid gap-3 md:grid-cols-[1fr_180px_220px_140px]">
                <Input
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://example.com"
                  className="h-11 border-zinc-200 dark:border-zinc-800"
                />
                <select
                  value={provider}
                  onChange={(e) => setProvider(e.target.value as ProviderKey)}
                  className="h-11 rounded-md border border-zinc-200 bg-white px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-zinc-300 dark:border-zinc-800 dark:bg-zinc-950"
                >
                  <option value="openai">{tr("OpenAI 兼容", "OpenAI Compatible")}</option>
                  <option value="siliconflow">SiliconFlow</option>
                  <option value="deepseek">DeepSeek</option>
                  <option value="bailian">{tr("阿里云百炼", "Alibaba Bailian")}</option>
                </select>
                <select
                  value={modelMode === "custom" ? "__custom__" : presetModel}
                  onChange={(e) => {
                    if (e.target.value === "__custom__") {
                      setModelMode("custom");
                      return;
                    }
                    setModelMode("preset");
                    setPresetModel(e.target.value);
                  }}
                  className="h-11 rounded-md border border-zinc-200 bg-white px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-zinc-300 dark:border-zinc-800 dark:bg-zinc-950"
                >
                  {PROVIDER_MODELS[provider].map((item) => (
                    <option key={item} value={item}>
                      {item}
                    </option>
                  ))}
                  <option value="__custom__">
                    {tr("自定义模型（手动输入）", "Custom model (manual input)")}
                  </option>
                </select>
                <Button onClick={handleGenerate} disabled={loading} className="h-11 min-w-32">
                  {loading ? (
                    <>
                      <LoaderCircle className="h-4 w-4 animate-spin" />
                      {tr("生成中", "Generating")}
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      {tr("生成研报", "Generate")}
                    </>
                  )}
                </Button>
              </div>
              <div className="grid gap-3 md:grid-cols-[1fr_220px]">
                <div className="text-xs text-zinc-500">
                  {tr("生成档位会影响时长、成本和报告深度。", "Generation mode affects duration, cost, and report depth.")}
                </div>
                <select
                  value={generationMode}
                  onChange={(e) => setGenerationMode(e.target.value as GenerationMode)}
                  className="h-11 rounded-md border border-zinc-200 bg-white px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-zinc-300 dark:border-zinc-800 dark:bg-zinc-950"
                >
                  <option value="fast">{tr("快速版（更省时）", "Fast (lower latency)")}</option>
                  <option value="standard">{tr("标准版（均衡）", "Standard (balanced)")}</option>
                  <option value="deep">{tr("深度版（更细致）", "Deep (more detailed)")}</option>
                </select>
              </div>
              <div className="grid gap-3 md:grid-cols-[1fr_220px]">
                <div className="text-xs text-zinc-500">
                  {tr("高级模式可为每个阶段单独填写密钥，并可重选该阶段模型。", "Advanced mode lets you configure provider/model/key per stage.")}
                </div>
                <select
                  value={modelStrategy}
                  onChange={(e) => setModelStrategy(e.target.value as ModelStrategy)}
                  className="h-11 rounded-md border border-zinc-200 bg-white px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-zinc-300 dark:border-zinc-800 dark:bg-zinc-950"
                >
                  <option value="uniform">{tr("统一配置（推荐）", "Unified config (recommended)")}</option>
                  <option value="mixed">{tr("分阶段填写（高级）", "Per-stage config (advanced)")}</option>
                </select>
              </div>
              {modelStrategy === "mixed" ? (
                <div className="space-y-3 rounded-md border border-zinc-200 p-3 dark:border-zinc-800">
                  <p className="text-xs text-zinc-500">
                    {tr(
                      "每行都可单独选择服务商、模型、密钥（留空=回退顶部全局配置）",
                      "Each row can set provider/model/key separately (empty = fallback to global config)"
                    )}
                  </p>
                  <div className="space-y-2">
                    <div className="grid gap-2 md:grid-cols-[180px_180px_1fr_1fr]">
                      <div className="h-10 rounded-md border border-transparent px-3 text-xs text-zinc-500 md:flex md:items-center">{tr("产品与体验 Agent", "Product & UX Agent")}</div>
                      <select value={providerRouting.agentProviders.productExperience} onChange={(e) => setProviderRouting((prev) => ({ ...prev, agentProviders: { ...prev.agentProviders, productExperience: e.target.value as ProviderKey } }))} className="h-10 rounded-md border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-950"><option value="openai">OpenAI</option><option value="siliconflow">SiliconFlow</option><option value="deepseek">DeepSeek</option><option value="bailian">{tr("百炼", "Bailian")}</option></select>
                      <div><Input list="model-pe-list" value={modelRouting.agentModels.productExperience} onChange={(e) => setModelRouting((prev) => ({ ...prev, agentModels: { ...prev.agentModels, productExperience: e.target.value } }))} placeholder={tr("模型（可下拉也可自定义）", "Model (select or custom)")} className="h-10 border-zinc-200 dark:border-zinc-800" /><datalist id="model-pe-list">{PROVIDER_MODELS[providerRouting.agentProviders.productExperience].map((item) => (<option key={`pe-${item}`} value={item} />))}</datalist></div>
                      <Input type="password" value={keyRouting.agentApiKeys.productExperience} onChange={(e) => setKeyRouting((prev) => ({ ...prev, agentApiKeys: { ...prev.agentApiKeys, productExperience: e.target.value } }))} placeholder={tr("密钥（可留空）", "API key (optional)")} className="h-10 border-zinc-200 dark:border-zinc-800" />
                    </div>
                    <div className="grid gap-2 md:grid-cols-[180px_180px_1fr_1fr]">
                      <div className="h-10 rounded-md border border-transparent px-3 text-xs text-zinc-500 md:flex md:items-center">{tr("SEO与技术 Agent", "SEO & Tech Agent")}</div>
                      <select value={providerRouting.agentProviders.seoTechnology} onChange={(e) => setProviderRouting((prev) => ({ ...prev, agentProviders: { ...prev.agentProviders, seoTechnology: e.target.value as ProviderKey } }))} className="h-10 rounded-md border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-950"><option value="openai">OpenAI</option><option value="siliconflow">SiliconFlow</option><option value="deepseek">DeepSeek</option><option value="bailian">{tr("百炼", "Bailian")}</option></select>
                      <div><Input list="model-seo-list" value={modelRouting.agentModels.seoTechnology} onChange={(e) => setModelRouting((prev) => ({ ...prev, agentModels: { ...prev.agentModels, seoTechnology: e.target.value } }))} placeholder={tr("模型（可下拉也可自定义）", "Model (select or custom)")} className="h-10 border-zinc-200 dark:border-zinc-800" /><datalist id="model-seo-list">{PROVIDER_MODELS[providerRouting.agentProviders.seoTechnology].map((item) => (<option key={`seo-${item}`} value={item} />))}</datalist></div>
                      <Input type="password" value={keyRouting.agentApiKeys.seoTechnology} onChange={(e) => setKeyRouting((prev) => ({ ...prev, agentApiKeys: { ...prev.agentApiKeys, seoTechnology: e.target.value } }))} placeholder={tr("密钥（可留空）", "API key (optional)")} className="h-10 border-zinc-200 dark:border-zinc-800" />
                    </div>
                    <div className="grid gap-2 md:grid-cols-[180px_180px_1fr_1fr]">
                      <div className="h-10 rounded-md border border-transparent px-3 text-xs text-zinc-500 md:flex md:items-center">{tr("商业战略 Agent", "Business Strategy Agent")}</div>
                      <select value={providerRouting.agentProviders.businessStrategy} onChange={(e) => setProviderRouting((prev) => ({ ...prev, agentProviders: { ...prev.agentProviders, businessStrategy: e.target.value as ProviderKey } }))} className="h-10 rounded-md border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-950"><option value="openai">OpenAI</option><option value="siliconflow">SiliconFlow</option><option value="deepseek">DeepSeek</option><option value="bailian">{tr("百炼", "Bailian")}</option></select>
                      <div><Input list="model-bs-list" value={modelRouting.agentModels.businessStrategy} onChange={(e) => setModelRouting((prev) => ({ ...prev, agentModels: { ...prev.agentModels, businessStrategy: e.target.value } }))} placeholder={tr("模型（可下拉也可自定义）", "Model (select or custom)")} className="h-10 border-zinc-200 dark:border-zinc-800" /><datalist id="model-bs-list">{PROVIDER_MODELS[providerRouting.agentProviders.businessStrategy].map((item) => (<option key={`bs-${item}`} value={item} />))}</datalist></div>
                      <Input type="password" value={keyRouting.agentApiKeys.businessStrategy} onChange={(e) => setKeyRouting((prev) => ({ ...prev, agentApiKeys: { ...prev.agentApiKeys, businessStrategy: e.target.value } }))} placeholder={tr("密钥（可留空）", "API key (optional)")} className="h-10 border-zinc-200 dark:border-zinc-800" />
                    </div>
                    <div className="grid gap-2 md:grid-cols-[180px_180px_1fr_1fr]">
                      <div className="h-10 rounded-md border border-transparent px-3 text-xs text-zinc-500 md:flex md:items-center">{tr("增长心理 Agent", "Growth Psychology Agent")}</div>
                      <select value={providerRouting.agentProviders.growthPsychology} onChange={(e) => setProviderRouting((prev) => ({ ...prev, agentProviders: { ...prev.agentProviders, growthPsychology: e.target.value as ProviderKey } }))} className="h-10 rounded-md border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-950"><option value="openai">OpenAI</option><option value="siliconflow">SiliconFlow</option><option value="deepseek">DeepSeek</option><option value="bailian">{tr("百炼", "Bailian")}</option></select>
                      <div><Input list="model-gp-list" value={modelRouting.agentModels.growthPsychology} onChange={(e) => setModelRouting((prev) => ({ ...prev, agentModels: { ...prev.agentModels, growthPsychology: e.target.value } }))} placeholder={tr("模型（可下拉也可自定义）", "Model (select or custom)")} className="h-10 border-zinc-200 dark:border-zinc-800" /><datalist id="model-gp-list">{PROVIDER_MODELS[providerRouting.agentProviders.growthPsychology].map((item) => (<option key={`gp-${item}`} value={item} />))}</datalist></div>
                      <Input type="password" value={keyRouting.agentApiKeys.growthPsychology} onChange={(e) => setKeyRouting((prev) => ({ ...prev, agentApiKeys: { ...prev.agentApiKeys, growthPsychology: e.target.value } }))} placeholder={tr("密钥（可留空）", "API key (optional)")} className="h-10 border-zinc-200 dark:border-zinc-800" />
                    </div>
                    <div className="grid gap-2 md:grid-cols-[180px_180px_1fr_1fr]">
                      <div className="h-10 rounded-md border border-transparent px-3 text-xs text-zinc-500 md:flex md:items-center">{tr("总编阶段", "Synthesis Stage")}</div>
                      <select value={providerRouting.synthesisProvider} onChange={(e) => setProviderRouting((prev) => ({ ...prev, synthesisProvider: e.target.value as ProviderKey }))} className="h-10 rounded-md border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-950"><option value="openai">OpenAI</option><option value="siliconflow">SiliconFlow</option><option value="deepseek">DeepSeek</option><option value="bailian">{tr("百炼", "Bailian")}</option></select>
                      <div><Input list="model-syn-list" value={modelRouting.synthesisModel} onChange={(e) => setModelRouting((prev) => ({ ...prev, synthesisModel: e.target.value }))} placeholder={tr("模型（可下拉也可自定义）", "Model (select or custom)")} className="h-10 border-zinc-200 dark:border-zinc-800" /><datalist id="model-syn-list">{PROVIDER_MODELS[providerRouting.synthesisProvider].map((item) => (<option key={`syn-${item}`} value={item} />))}</datalist></div>
                      <Input type="password" value={keyRouting.synthesisApiKey} onChange={(e) => setKeyRouting((prev) => ({ ...prev, synthesisApiKey: e.target.value }))} placeholder={tr("密钥（可留空）", "API key (optional)")} className="h-10 border-zinc-200 dark:border-zinc-800" />
                    </div>
                    <div className="grid gap-2 md:grid-cols-[180px_180px_1fr_1fr]">
                      <div className="h-10 rounded-md border border-transparent px-3 text-xs text-zinc-500 md:flex md:items-center">{tr("修复阶段", "Repair Stage")}</div>
                      <select value={providerRouting.repairProvider} onChange={(e) => setProviderRouting((prev) => ({ ...prev, repairProvider: e.target.value as ProviderKey }))} className="h-10 rounded-md border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-950"><option value="openai">OpenAI</option><option value="siliconflow">SiliconFlow</option><option value="deepseek">DeepSeek</option><option value="bailian">{tr("百炼", "Bailian")}</option></select>
                      <div><Input list="model-repair-list" value={modelRouting.repairModel} onChange={(e) => setModelRouting((prev) => ({ ...prev, repairModel: e.target.value }))} placeholder={tr("模型（可下拉也可自定义）", "Model (select or custom)")} className="h-10 border-zinc-200 dark:border-zinc-800" /><datalist id="model-repair-list">{PROVIDER_MODELS[providerRouting.repairProvider].map((item) => (<option key={`repair-${item}`} value={item} />))}</datalist></div>
                      <Input type="password" value={keyRouting.repairApiKey} onChange={(e) => setKeyRouting((prev) => ({ ...prev, repairApiKey: e.target.value }))} placeholder={tr("密钥（可留空）", "API key (optional)")} className="h-10 border-zinc-200 dark:border-zinc-800" />
                    </div>
                    <div className="grid gap-2 md:grid-cols-[180px_180px_1fr_1fr]">
                      <div className="h-10 rounded-md border border-transparent px-3 text-xs text-zinc-500 md:flex md:items-center">{tr("章节优化阶段", "Section Polish Stage")}</div>
                      <select value={providerRouting.polishProvider} onChange={(e) => setProviderRouting((prev) => ({ ...prev, polishProvider: e.target.value as ProviderKey }))} className="h-10 rounded-md border border-zinc-200 bg-white px-3 text-sm dark:border-zinc-800 dark:bg-zinc-950"><option value="openai">OpenAI</option><option value="siliconflow">SiliconFlow</option><option value="deepseek">DeepSeek</option><option value="bailian">{tr("百炼", "Bailian")}</option></select>
                      <div><Input list="model-polish-list" value={modelRouting.polishModel} onChange={(e) => setModelRouting((prev) => ({ ...prev, polishModel: e.target.value }))} placeholder={tr("模型（可下拉也可自定义）", "Model (select or custom)")} className="h-10 border-zinc-200 dark:border-zinc-800" /><datalist id="model-polish-list">{PROVIDER_MODELS[providerRouting.polishProvider].map((item) => (<option key={`polish-${item}`} value={item} />))}</datalist></div>
                      <Input type="password" value={keyRouting.polishApiKey} onChange={(e) => setKeyRouting((prev) => ({ ...prev, polishApiKey: e.target.value }))} placeholder={tr("密钥（可留空）", "API key (optional)")} className="h-10 border-zinc-200 dark:border-zinc-800" />
                    </div>
                  </div>
                </div>
              ) : null}
              {modelMode === "custom" ? (
                <Input
                  value={customModel}
                  onChange={(e) => setCustomModel(e.target.value)}
                  placeholder={tr("请输入自定义模型名（仅在选择自定义模型时生效）", "Enter custom model name")}
                  className="h-11 border-zinc-200 dark:border-zinc-800"
                />
              ) : null}
              <div className="grid gap-3 md:grid-cols-2">
                <div className="relative">
                  <Input
                    type={showApiKey ? "text" : "password"}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    placeholder={tr("可选：临时 API Key（默认隐藏）", "Optional: temporary API key (hidden by default)")}
                    className="h-11 border-zinc-200 pr-12 dark:border-zinc-800"
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKey((prev) => !prev)}
                    className="absolute right-2 top-1/2 -translate-y-1/2 rounded-md p-2 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                  >
                    {showApiKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <Input
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  placeholder={tr("可选：自定义 Base URL（OpenAI 兼容）", "Optional: custom base URL (OpenAI compatible)")}
                  className="h-11 border-zinc-200 dark:border-zinc-800"
                />
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="secondary" size="sm" onClick={handleSaveConfig}>
                  {tr("保存配置", "Save Config")}
                </Button>
                <Button variant="ghost" size="sm" onClick={handleClearConfig}>
                  {tr("清除配置", "Clear Config")}
                </Button>
                {configMessage ? <span className="text-xs text-zinc-500">{configMessage}</span> : null}
              </div>
            </div>
          </div>

          <div className="space-y-3 rounded-lg border border-zinc-200 p-4 dark:border-zinc-800">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">{tr("处理进度", "Progress")}</span>
              <span className="text-sm text-zinc-500">{Math.round(progress)}%</span>
            </div>
            <Progress value={progress} />
            <div className="flex items-center gap-2 text-xs text-zinc-500">
              <Clock3 className="h-3.5 w-3.5" />
              <span>{statusText}</span>
            </div>
            <div className="grid gap-2 md:grid-cols-2">
              {steps.map((step) => {
                const active = progress >= step.percent && state !== "error";
                return (
                  <div
                    key={step.key}
                    className={`rounded-md border px-3 py-2 text-sm transition-colors ${
                      active
                        ? "border-zinc-900 bg-zinc-900 text-zinc-50 dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                        : "border-zinc-200 text-zinc-500 dark:border-zinc-800"
                    }`}
                  >
                    {step.label}
                  </div>
                );
              })}
            </div>
            {error ? <p className="text-sm text-red-500">{error}</p> : null}
            {loading ? (
              <p className="text-xs text-zinc-500">{tr("请耐心等待，至多25分钟。", "Please wait, up to 25 minutes.")}</p>
            ) : null}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{tr("AI 研报结果", "AI Report Result")}</CardTitle>
          <CardDescription>{tr("支持完整 Markdown 与表格渲染", "Full Markdown and table rendering supported")}</CardDescription>
        </CardHeader>
        <CardContent>
          {report ? (
            <div className="mb-4 flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={handleExportMarkdown}>
                {tr("导出 MD", "Export MD")}
              </Button>
              <Button variant="secondary" size="sm" onClick={handleExportHtml}>
                {tr("导出 HTML", "Export HTML")}
              </Button>
              <Button variant="secondary" size="sm" onClick={handleExportWord}>
                {tr("导出 Word", "Export Word")}
              </Button>
              <Button variant="secondary" size="sm" onClick={handleExportPdf}>
                {tr("导出 PDF", "Export PDF")}
              </Button>
            </div>
          ) : null}
          {lastDurationMs ? (
            <div className="mb-4 rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
              {tr("本次输出耗时：", "Duration: ")}{formatDurationMs(lastDurationMs, language)}
              {lastGenerationMode ? tr(`；模式：${lastGenerationMode}`, `; mode: ${lastGenerationMode}`) : ""}
              {lastModelStrategy ? tr(`；本次策略：${formatStrategyLabel(lastModelStrategy, language)}`, `; strategy: ${formatStrategyLabel(lastModelStrategy, language)}`) : ""}
              {repairedDimensions.length > 0
                ? tr(`；已自动补齐 ${repairedDimensions.length} 个缺失维度`, `; auto-repaired ${repairedDimensions.length} missing dimensions`)
                : ""}
              {polishedSections.length > 0
                ? tr(`；已定向优化 ${polishedSections.length} 个章节`, `; polished ${polishedSections.length} sections`)
                : ""}
              {lastModelStrategy === "mixed" && lastResolvedModels
                ? tr(`；阶段模型摘要：${summarizeResolvedModels(lastResolvedModels, language)}；分阶段密钥：已启用`, `; stage model summary: ${summarizeResolvedModels(lastResolvedModels, language)}; per-stage keys: enabled`)
                : ""}
            </div>
          ) : null}
          {historyInfo ? (
            <div className="mb-4 rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
              {tr("报告历史已保存：", "History saved: ")}{historyInfo.markdownFile} / {historyInfo.metadataFile}
              <br />
              {tr("目录：", "Directory: ")}{historyInfo.dir}
            </div>
          ) : null}
          {report ? (
            <article className="report-markdown max-w-none text-sm md:text-base">
              <ReactMarkdown remarkPlugins={[remarkGfm]}>{report}</ReactMarkdown>
            </article>
          ) : (
            <div className="rounded-lg border border-dashed border-zinc-300 p-8 text-sm text-zinc-500 dark:border-zinc-700">
              {tr("生成完成后，研报会显示在这里。", "The report will appear here after generation.")}
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>{tr("历史中心", "History Center")}</CardTitle>
          <CardDescription>{tr("可检索、预览、加载和删除历史报告", "Search, preview, load, and delete history reports")}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-col gap-2 md:flex-row">
            <Input
              value={historyKeyword}
              onChange={(e) => setHistoryKeyword(e.target.value)}
              placeholder={tr("按 URL / 模型 / 文件名搜索", "Search by URL / model / filename")}
              className="h-10 border-zinc-200 dark:border-zinc-800"
            />
            <Button
              variant="secondary"
              className="h-10 md:w-28"
              onClick={() => loadHistory(historyKeyword)}
              disabled={historyLoading}
            >
              {historyLoading ? tr("加载中", "Loading") : tr("搜索", "Search")}
            </Button>
          </div>
          {historyMessage ? (
            <div className="rounded-md border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
              {historyMessage}
            </div>
          ) : null}
          {historyItems.length > 0 ? (
            <div className="grid gap-3">
              {historyItems.map((item) => (
                <div
                  key={item.metadataFile}
                  className="rounded-lg border border-zinc-200 p-3 dark:border-zinc-800"
                >
                  <div className="mb-2 flex flex-wrap items-center gap-2 text-xs text-zinc-500">
                    <span>{item.provider ?? "-"}</span>
                    <span>·</span>
                    <span>{item.model ?? "-"}</span>
                    <span>·</span>
                    <span>{item.createdAt ? new Date(item.createdAt).toLocaleString() : "-"}</span>
                    <span>·</span>
                    <span>{item.reportLength ?? 0}{tr(" 字", " chars")}</span>
                  </div>
                  <p className="mb-2 text-sm text-zinc-900 dark:text-zinc-100">{item.url ?? "-"}</p>
                  <p className="mb-3 text-xs text-zinc-500 dark:text-zinc-400">{item.excerpt || tr("无摘要", "No excerpt")}</p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => handleLoadHistoryItem(item)}
                      disabled={historyLoadingFile === item.markdownFile}
                    >
                      {historyLoadingFile === item.markdownFile ? tr("载入中", "Loading") : tr("加载到报告区", "Load to report")}
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleDeleteHistoryItem(item)}
                      disabled={historyDeletingFile === item.metadataFile}
                    >
                      {historyDeletingFile === item.metadataFile ? tr("删除中", "Deleting") : tr("删除", "Delete")}
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-zinc-300 p-6 text-sm text-zinc-500 dark:border-zinc-700">
              {tr("暂无历史记录", "No history records")}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
