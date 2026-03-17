<div align="center">
  <img src="./logo.jpg" alt="Web-Roast-Agent Logo" width="42%" />
  <h1>WEB-ROAST-AGENT (webapp)</h1>
  <p>URL → Deep Research Report</p>
</div>

Frontend + API app for the “URL → Deep Research Report” workflow.  
Input any web URL, and the system extracts page content, runs multiple agents in parallel, and outputs a structured Markdown report with export and history support.

中文说明: [README.md](./README.md)

## Project Screenshots

Put screenshots in `webapp/public/screenshots/` and replace by file name:

- `01-home.png`: Home input
- `02-generating.png`: Generation progress
- `03-report.png`: Generated report
- `04-history.png`: History center

![Home Input](./public/screenshots/01-home.png)
![Generating Progress](./public/screenshots/02-generating.png)
![Generated Report](./public/screenshots/03-report.png)
![History Center](./public/screenshots/04-history.png)

## ⚡ Overview

This project converts a web URL into an actionable business analysis report.  
It is suitable for product analysis, SEO diagnosis, business model evaluation, and growth strategy planning.

## ✅ Core Features

- One-click URL to structured report generation
- Three generation modes: `fast / standard / deep`
- Unified config and per-stage config (provider/model/key routing for each stage)
- History list: view, load, delete
- Export: MD / HTML / Word / PDF
- One-click bilingual switch (UI copy + agent prompts)

## 🚀 Quick Start (Local)

1) Install dependencies

```bash
npm install
```

2) Configure env vars in `webapp/.env.local`

```bash
OPENAI_API_KEY=
OPENAI_BASE_URL=https://api.openai.com/v1
OPENAI_MODEL=gpt-4o-mini
```

3) Start development server

```bash
npx next dev -p 3000
```

Open: `http://localhost:3000`

## 📦 Production

```bash
npm install
npm run build
npx next start -p 3000
```

## 📄 License

This subproject inherits GPL-3.0 from the repository root.  
See root `LICENSE`.
