# 智问数舱 · ChatBI Copilot

[![CI](https://github.com/calmjade/chatbi-copilot/actions/workflows/ci.yml/badge.svg)](https://github.com/calmjade/chatbi-copilot/actions/workflows/ci.yml)
![License](https://img.shields.io/badge/license-MIT-blue.svg)

AI 自然语言流式问数与洞察工作台 — 基于 NL2SQL 双引擎、SSE 流式推理、SQLite 分析型数仓与 ECharts 交互式看板的现代 BI Copilot。

- 🌐 **在线体验**：[https://calmjade.cn/chatbi/](https://calmjade.cn/chatbi/)
- 🏠 **作者作品集**：[https://calmjade.cn](https://calmjade.cn)

---

## 系统架构

```mermaid
flowchart LR
  UI[Vue 3 + UnoCSS + Pinia + ECharts] -->|POST /api/chat/stream| API[Hono SSE 流式引擎]
  API --> NL[双引擎 NL2SQL<br/>确定性中文语义解析 / 可选 LLM]
  NL --> DB[(SQLite 数仓 · sql.js<br/>营收 / 供应商质量 / 库存预警)]
  DB -->|SSE: step → sql → delta → chart → done| UI
```

---

## 核心特性

- **双引擎 NL2SQL（零外部 Key 开箱可用）**：默认内置确定性中文语义意图与时间/维度解析器，支持月度趋势、大区对比、品类毛利、供应商质量与库存预警查询；同时支持配置 OpenAI 兼容大模型接口。
- **SSE (`text/event-stream`) 全链路流式响应**：实时推送 `step` → `sql` → `delta` → `chart` → `done` 事件（生产 Nginx 已配置 `proxy_buffering off`）。
- **交互式 Copilot 工作台与高管洞察钉板**：支持柱状图 / 折线图 / 饼图 / 数据明细表即时切换与一键钉板持久化。

---

## 快速开始与测试

```bash
# 后端（端口 8093）与 Vitest 单测
cd backend && pnpm install && pnpm test && pnpm dev

# 前端（端口 9023）
cd frontend && pnpm install && pnpm dev
```

---

## 作者与许可

- **作者**：曹杰 / caojie (`calmjade`) · calmjade@foxmail.com
- **GitHub**：https://github.com/calmjade ｜ **Gitee**：https://gitee.com/jiejie12315
- **开源协议**：[MIT License](./LICENSE)
