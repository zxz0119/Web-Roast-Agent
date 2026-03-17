import { NextResponse } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";

function getHistoryDir() {
  return path.join(process.cwd(), "report-history");
}

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const file = (searchParams.get("file") ?? "").trim();
    if (!file.endsWith(".md")) {
      return NextResponse.json(
        {
          success: false,
          error: "file 参数不合法",
        },
        { status: 400 }
      );
    }
    const filePath = path.join(getHistoryDir(), file);
    const markdown = await readFile(filePath, "utf-8");
    return NextResponse.json({
      success: true,
      file,
      markdown,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "读取失败";
    return NextResponse.json(
      {
        success: false,
        error: message,
      },
      { status: 500 }
    );
  }
}
