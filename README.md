# 智问数舱 · ChatBI Copilot

> AI 自然语言流式问数与洞察工作台 — 基于 NL2SQL 双引擎、SSE 流式推理、SQLite 分析型数仓与 ECharts 交互式看板的现代 BI Copilot。

## 核心特性

- **双引擎 NL2SQL（零外部 Key 开箱可用）**：
  - 默认内置**确定性中文语义意图与时间/维度解析器**，精准识别月度趋势、大区对比、品类毛利结构、供应商交付与缺陷风险、库存预警周转及全局经营概览，直接生成只读 SQL 并基于真实查库结果计算统计洞察。
  - 支持在界面配置可选 OpenAI 兼容接口（`apiKey` / `baseUrl` / `model`），自动切换大模型增强 NL2SQL，失败时优雅降级至确定性引擎。
- **SSE (`text/event-stream`) 全链路流式响应**：
  - 实时推送 `step`（推理步骤）→ `sql`（生成 SQL 与目标表）→ `delta`（分析师洞察流式文本）→ `chart`（ECharts 配置与明细表数据）→ `done`（落库完成）。
- **轻量纯 JS 分析型 SQLite 数仓 (`sql.js`)**：
  - 零原生 C++ 编译依赖，启动即幂等初始化并持久化至 `backend/data/chatbi.sqlite`。
  - 内置 `fact_revenue_monthly`（12 月 × 4 大区 × 4 产品线，192 条经营明细）、`dim_suppliers_quality`（15 家供应商质量与风险指标）、`fact_inventory_alerts`（20 个 SKU 库存与周转预警）及对话与看板持久化表。
- **交互式 Copilot 工作台与高管洞察钉板**：
  - 左侧对话历史管理、数仓 Schema 抽屉预览、可选大模型设置。
  - 问答流内支持折叠 SQL、流式分析结论、ECharts 图表即时切换（**柱状图 / 折线图 / 饼图 / 数据明细表**）及一键 **钉到看板 (Pin)**。
  - 独立 **洞察钉板 (Executive Pinboard)** 视图，持久保存重点监测图表并支持刷新与移除。

## 技术栈与端口约定

| 模块 | 技术栈 | 端口 |
| --- | --- | --- |
| Backend | Node.js + TypeScript (`tsx`) + Hono + `sql.js` | `8093` (`/api/...`) |
| Frontend | Vue 3.5 + TypeScript + Vite 6 + UnoCSS + Pinia + ECharts + Lucide | `9023` (代理 `/api` → `8093`) |

## 快速开始

### 1. 安装依赖

```bash
cd backend && pnpm install
cd ../frontend && pnpm install
```

### 2. 启动后端（端口 8093）

```bash
cd backend
pnpm dev
```

### 3. 启动前端（端口 9023）

```bash
cd frontend
pnpm dev
```

浏览器访问 `http://localhost:9023` 即可使用。

## 后端 API 概览

- `GET /api/health` — 健康检查与数仓状态
- `GET /api/sessions` / `POST /api/sessions` / `DELETE /api/sessions/:id` — 会话管理
- `GET /api/sessions/:id/messages` — 获取会话历史消息（含 SQL 与图表载荷）
- `POST /api/chat/stream` — SSE 流式问数接口
- `GET /api/pins` / `POST /api/pins` / `DELETE /api/pins/:id` — 洞察钉板管理
- `GET /api/warehouse/preview` — 数仓表结构与样本数据预览

## 作者与许可

- **作者**：曹杰 / caojie (`calmjade`)
- **邮箱**：calmjade@foxmail.com
- **GitHub**：https://github.com/calmjade
- **Gitee**：https://gitee.com/jiejie12315
- **开源协议**：[MIT License](./LICENSE)
