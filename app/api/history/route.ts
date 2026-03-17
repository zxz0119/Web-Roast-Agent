import { NextResponse } from "next/server";
import { readdir, readFile, rm } from "node:fs/promises";
import path from "node:path";

interface HistoryItem {
  url?: string;
  provider?: string;
  model?: string;
  durationMs?: number;
  reportLength?: number;
  createdAt?: string;
  modelStrategy?: "uniform" | "mixed";
  modelRouting?: unknown;
  resolvedModels?: unknown;
  markdownFile?: string;
  metadataFile: string;
  excerpt: string;
}

function getHistoryDir() {
  return path.join(process.cwd(), "report-history");
}

function normalizeKeyword(input: string | null) {
  return (input ?? "").trim().toLowerCase();
}

function buildExcerpt(markdown: string, maxLength = 240) {
  const plain = markdown.replace(/\s+/g, " ").trim();
  return plain.length <= maxLength ? plain : `${plain.slice(0, maxLength)}...`;
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const keyword = normalizeKeyword(searchParams.get("keyword"));
    const limit = Number(searchParams.get("limit") ?? "30");
    const safeLimit = Number.isFinite(limit) && limit > 0 ? Math.min(limit, 100) : 30;
    const historyDir = getHistoryDir();
    const files = await readdir(historyDir);
    const metadataFiles = files.filter((file) => file.endsWith(".json")).sort().reverse();

    const items: HistoryItem[] = [];
    for (const metadataFile of metadataFiles) {
      if (items.length >= safeLimit) {
        break;
      }
      const metaPath = path.join(historyDir, metadataFile);
      const metaRaw = await readFile(metaPath, "utf-8");
      const parsed = JSON.parse(metaRaw) as Omit<HistoryItem, "metadataFile" | "excerpt">;
      const markdownFile = parsed.markdownFile ?? metadataFile.replace(/\.json$/i, ".md");
      const markdownPath = path.join(historyDir, markdownFile);
      let markdownText = "";
      try {
        markdownText = await readFile(markdownPath, "utf-8");
      } catch {
        markdownText = "";
      }
      const excerpt = buildExcerpt(markdownText);
      const searchable = [
        parsed.url ?? "",
        parsed.provider ?? "",
        parsed.model ?? "",
        markdownFile,
        metadataFile,
      ]
        .join(" ")
        .toLowerCase();
      if (keyword && !searchable.includes(keyword)) {
        continue;
      }
      items.push({
        ...parsed,
        markdownFile,
        metadataFile,
        excerpt,
      });
    }

    return NextResponse.json({
      success: true,
      items,
    });
  } catch {
    return NextResponse.json({
      success: true,
      items: [],
    });
  }
}

export async function DELETE(request: Request) {
  try {
    const body = (await request.json()) as {
      metadataFile?: string;
    };
    const metadataFile = (body.metadataFile ?? "").trim();
    if (!metadataFile.endsWith(".json")) {
      return NextResponse.json(
        {
          success: false,
          error: "metadataFile 不合法",
        },
        { status: 400 }
      );
    }
    const historyDir = getHistoryDir();
    const metaPath = path.join(historyDir, metadataFile);
    const metaRaw = await readFile(metaPath, "utf-8");
    const parsed = JSON.parse(metaRaw) as { markdownFile?: string };
    const markdownFile = (parsed.markdownFile ?? metadataFile.replace(/\.json$/i, ".md")).trim();
    const markdownPath = path.join(historyDir, markdownFile);

    await rm(metaPath, { force: true });
    await rm(markdownPath, { force: true });

    return NextResponse.json({
      success: true,
      metadataFile,
      markdownFile,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "删除失败";
    return NextResponse.json(
      {
        success: false,
        error: message,
      },
      { status: 500 }
    );
  }
}
