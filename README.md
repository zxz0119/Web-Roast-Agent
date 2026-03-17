<div align="center">
  <img src="./logo.jpg" alt="Web-Roast-Agent Logo" width="42%" />
  <h1>WEB-ROAST-AGENT (webapp)</h1>
  <p>URL → 深度研报</p>
</div>

面向“URL → 深度研报”场景的前端与 API 应用。输入任意网页链接后，系统会抓取网页正文并调用多 Agent 并发分析，最终输出结构化 Markdown 报告，并支持导出、历史沉淀与复用。

English version: [README.en.md](./README.en.md)

## 项目截图

把你的截图放到 `webapp/public/screenshots/` 目录，然后按下面文件名替换即可：

- `01-home.png`：首页输入区
- `02-generating.png`：生成中进度
- `03-report.png`：生成结果
- `04-history.png`：历史中心

![首页输入区](./public/screenshots/01-home.png)
![生成中进度](./public/screenshots/02-generating.png)
![生成结果](./public/screenshots/03-report.png)
![历史中心](./public/screenshots/04-history.png)

## ⚡ 项目概述

这个项目把“网页链接”自动转换为“可执行的商业分析研报”。  
适用于产品分析、SEO 诊断、商业模式评估、增长策略梳理等场景，目标是让非技术同学也能在较短时间拿到结构化结论。

## ✅ 核心功能

- 输入 URL 一键生成结构化研报
- 支持三档生成：`fast / standard / deep`
- 支持统一配置与分阶段配置（可为每个 Agent 单独填写密钥并重选模型）
- 支持历史记录查看、加载、删除
- 支持导出：MD / HTML / Word / PDF
- 支持中英文一键切换（界面文案 + Agent Prompt）

## 🚀 快速开始（本地可用）

1) 安装依赖

```bash
npm install
```

2) 配置环境变量（`webapp/.env.local`）

```bash
OPENAI_API_KEY=
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4o-mini
```

3) 启动开发环境（已验证可用）

```bash
npx next dev -p 3000
```

访问地址：`http://localhost:3000`

## 📦 生产部署（已验证流程）

```bash
npm install
npm run build
npx next start -p 3000
```

## 🔭 未来展望

- 增加更多输入源（PDF、文档、社媒、数据库）
- 增加任务取消、优先级与队列持久化
- 增加团队协作（分享、批注、权限）
- 增加更多行业模板与双语输出

## 📄 开源协议

本子项目继承仓库根目录的 GPL-3.0 协议。  
请查看仓库根目录 `LICENSE`。
