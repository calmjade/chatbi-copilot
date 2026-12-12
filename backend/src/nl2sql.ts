import type { SqlValue } from 'sql.js';
import { queryReadOnly, type QueryResult } from './db.js';
import { validateExternalUrl } from './ssrf.js';

export type ChartKind = 'bar' | 'line' | 'pie' | 'table';

export interface ChartPayload {
  chartType: ChartKind;
  title: string;
  option: Record<string, unknown>;
  columns: string[];
  rows: Record<string, SqlValue>[];
}

export interface Nl2SqlPlan {
  intent: string;
  table: string;
  sql: string;
  chartType: ChartKind;
  title: string;
  xField: string;
  seriesFields: Array<{ key: string; label: string; type?: 'bar' | 'line'; color?: string }>;
  unit: string;
  engine: 'deterministic' | 'llm';
  steps: string[];
  prefetchedResult?: QueryResult;
}

export interface LlmConfig {
  apiKey?: string;
  baseUrl?: string;
  model?: string;
}

const REGIONS = ['华东', '华北', '华南', '西南'];
const CATEGORIES = ['智能供应链', '企业BI', '云ERP', 'AI助手'];
const PALETTE = ['#38bdf8', '#34d399', '#a78bfa', '#fbbf24', '#f87171', '#fb7185'];

function extractDimensionFilters(prompt: string): {
  region?: string;
  category?: string;
  monthRange?: [string, string];
  timeLabel?: string;
} {
  const region = REGIONS.find((r) => prompt.includes(r));
  const category = CATEGORIES.find((c) => prompt.toLowerCase().includes(c.toLowerCase()));

  let monthRange: [string, string] | undefined;
  let timeLabel: string | undefined;

  if (/上半年|H1/i.test(prompt)) {
    monthRange = ['2026-01', '2026-06'];
    timeLabel = '2026 上半年';
  } else if (/下半年|H2/i.test(prompt)) {
    monthRange = ['2026-07', '2026-12'];
    timeLabel = '2026 下半年';
  } else if (/Q1|第一季度|一季度/i.test(prompt)) {
    monthRange = ['2026-01', '2026-03'];
    timeLabel = '2026 Q1';
  } else if (/Q2|第二季度|二季度/i.test(prompt)) {
    monthRange = ['2026-04', '2026-06'];
    timeLabel = '2026 Q2';
  } else if (/Q3|第三季度|三季度/i.test(prompt)) {
    monthRange = ['2026-07', '2026-09'];
    timeLabel = '2026 Q3';
  } else if (/Q4|第四季度|四季度/i.test(prompt)) {
    monthRange = ['2026-10', '2026-12'];
    timeLabel = '2026 Q4';
  }

  return { region, category, monthRange, timeLabel };
}

function buildWhereClause(filters: ReturnType<typeof extractDimensionFilters>): string {
  const clauses: string[] = [];
  if (filters.region) clauses.push(`region = '${filters.region}'`);
  if (filters.category) clauses.push(`category = '${filters.category}'`);
  if (filters.monthRange) {
    clauses.push(`month_str BETWEEN '${filters.monthRange[0]}' AND '${filters.monthRange[1]}'`);
  }
  return clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
}

/** Built-in Deterministic Chinese Semantic Intent & Time/Dimension Parser */
export function parseChineseIntentDeterministic(prompt: string): Nl2SqlPlan {
  const normalized = prompt.trim();
  const filters = extractDimensionFilters(normalized);
  const whereClause = buildWhereClause(filters);
  const scopePrefix = [filters.timeLabel, filters.region, filters.category].filter(Boolean).join(' · ');
  const prefixLabel = scopePrefix ? `${scopePrefix} ` : '';

  // 1. 供应商 / 交付 / 缺陷 / 风险
  if (/供应商|准时|交付|缺陷|退货|质量|采购|风险排行/.test(normalized)) {
    const highRiskOnly = /高风险|异常|问题/.test(normalized);
    const sql = highRiskOnly
      ? `SELECT supplier_name, category, delivery_rate, defect_rate, avg_lead_days, total_spend, risk_level
         FROM dim_suppliers_quality
         WHERE risk_level IN ('高风险', '中风险')
         ORDER BY defect_rate DESC, delivery_rate ASC`
      : `SELECT supplier_name, category, delivery_rate, defect_rate, avg_lead_days, total_spend, risk_level
         FROM dim_suppliers_quality
         ORDER BY defect_rate DESC, delivery_rate ASC
         LIMIT 12`;

    return {
      intent: 'supplier_quality_risk',
      table: 'dim_suppliers_quality',
      sql: sql.replace(/\s+/g, ' ').trim(),
      chartType: 'bar',
      title: highRiskOnly ? '中高风险供应商准时率与缺陷率排查' : '供应商准时交付率与缺陷率风险排行',
      xField: 'supplier_name',
      seriesFields: [
        { key: 'delivery_rate', label: '准时交付率(%)', type: 'bar', color: '#38bdf8' },
        { key: 'defect_rate', label: '缺陷率(%)', type: 'line', color: '#f87171' },
      ],
      unit: '%',
      engine: 'deterministic',
      steps: [
        '正在解析语义维度：识别主体 [供应商质量] 与指标 [准时交付率 / 缺陷率 / 风险等级]...',
        '映射数仓模型：锁定 dim_suppliers_quality 并生成风险排序 SQL...',
        '执行只读 SQL 查询并计算头部异常风险指标...',
      ],
    };
  }

  // 2. 库存 / 预警 / 周转 / SKU
  if (/库存|预警|缺货|安全库存|周转|积压|滞销|sku|仓库/i.test(normalized)) {
    const alertOnly = /低库存|缺货|预警|告警|风险/.test(normalized);
    const overstockOnly = /积压|滞销/.test(normalized);
    let where = '';
    let title = 'SKU 库存水位与周转天数全景分析';
    if (overstockOnly) {
      where = `WHERE status = '积压滞销'`;
      title = '积压滞销 SKU 库存与周转天数监控';
    } else if (alertOnly) {
      where = `WHERE status IN ('严重缺货', '低库存预警')`;
      title = '低库存与严重缺货预警 SKU 排查';
    }

    const sql = `SELECT sku_name, sku_code, warehouse, stock_qty, safety_stock, turnover_days, status
      FROM fact_inventory_alerts
      ${where}
      ORDER BY (stock_qty * 1.0 / safety_stock) ASC, turnover_days ASC
      LIMIT 12`;

    return {
      intent: 'inventory_alerts',
      table: 'fact_inventory_alerts',
      sql: sql.replace(/\s+/g, ' ').trim(),
      chartType: 'bar',
      title,
      xField: 'sku_name',
      seriesFields: [
        { key: 'stock_qty', label: '当前库存(件)', type: 'bar', color: '#fbbf24' },
        { key: 'safety_stock', label: '安全库存线(件)', type: 'line', color: '#38bdf8' },
      ],
      unit: '件',
      engine: 'deterministic',
      steps: [
        '正在解析语义维度：识别主体 [SKU 库存预警] 与 [安全库存水位 / 周转天数]...',
        '映射数仓模型：锁定 fact_inventory_alerts 并按缺口比例排序...',
        '执行只读 SQL 查询并识别紧急补货清单...',
      ],
    };
  }

  // 3. 区域 / 大区对比
  if (/区域|大区|地区|各区|华东.*对比|对比.*区|哪.*区/.test(normalized) && !/月度|趋势/.test(normalized)) {
    const sql = `SELECT region,
        ROUND(SUM(revenue), 2) AS total_revenue,
        ROUND(SUM(gross_margin), 2) AS total_margin,
        ROUND(SUM(gross_margin) * 100.0 / SUM(revenue), 2) AS margin_rate,
        SUM(orders) AS total_orders
      FROM fact_revenue_monthly
      ${whereClause}
      GROUP BY region
      ORDER BY total_revenue DESC`;

    return {
      intent: 'region_comparison',
      table: 'fact_revenue_monthly',
      sql: sql.replace(/\s+/g, ' ').trim(),
      chartType: /占比|份额|饼图/.test(normalized) ? 'pie' : 'bar',
      title: `${prefixLabel}四大区域营收与毛利对比分析`,
      xField: 'region',
      seriesFields: [
        { key: 'total_revenue', label: '营业收入(万元)', type: 'bar', color: '#38bdf8' },
        { key: 'total_margin', label: '毛利额(万元)', type: 'bar', color: '#34d399' },
      ],
      unit: '万元',
      engine: 'deterministic',
      steps: [
        '正在解析语义维度：识别聚合维度 [大区 region] 与度量 [营收 / 毛利 / 订单量]...',
        '映射数仓模型：锁定 fact_revenue_monthly 并构建大区聚合 SQL...',
        '执行只读 SQL 查询并计算区域贡献度与领先差距...',
      ],
    };
  }

  // 4. 品类 / 产品线 / 毛利结构
  if (/品类|产品线|产品结构|毛利结构|毛利率|产品.*占比|各产品/.test(normalized) && !/月度|趋势/.test(normalized)) {
    const sql = `SELECT category,
        ROUND(SUM(revenue), 2) AS total_revenue,
        ROUND(SUM(gross_margin), 2) AS total_margin,
        ROUND(SUM(gross_margin) * 100.0 / SUM(revenue), 2) AS margin_rate,
        SUM(orders) AS total_orders,
        SUM(customers) AS total_customers
      FROM fact_revenue_monthly
      ${whereClause}
      GROUP BY category
      ORDER BY total_revenue DESC`;

    return {
      intent: 'category_margin_structure',
      table: 'fact_revenue_monthly',
      sql: sql.replace(/\s+/g, ' ').trim(),
      chartType: /占比|结构|饼图/.test(normalized) ? 'pie' : 'bar',
      title: `${prefixLabel}各产品品类营收与毛利结构分析`,
      xField: 'category',
      seriesFields: [
        { key: 'total_revenue', label: '营业收入(万元)', type: 'bar', color: '#a78bfa' },
        { key: 'total_margin', label: '毛利额(万元)', type: 'bar', color: '#34d399' },
      ],
      unit: '万元',
      engine: 'deterministic',
      steps: [
        '正在解析语义维度：识别聚合维度 [产品品类 category] 与盈利指标 [毛利额 / 毛利率]...',
        '映射数仓模型：锁定 fact_revenue_monthly 并计算各品类利润率...',
        '执行只读 SQL 查询并输出品类结构诊断...',
      ],
    };
  }

  // 5. 月度趋势 / 营收 / 增长 / 环比
  if (/月|趋势|走势|增长|营收|收入|毛利|订单|客户|全年|上半年|下半年|Q[1-4]/i.test(normalized)) {
    const isOrderFocus = /订单|客户/.test(normalized) && !/营收|收入|毛利/.test(normalized);
    const sql = isOrderFocus
      ? `SELECT month_str, SUM(orders) AS total_orders, SUM(customers) AS total_customers, ROUND(SUM(revenue), 2) AS total_revenue
         FROM fact_revenue_monthly
         ${whereClause}
         GROUP BY month_str
         ORDER BY month_str ASC`
      : `SELECT month_str,
           ROUND(SUM(revenue), 2) AS total_revenue,
           ROUND(SUM(gross_margin), 2) AS total_margin,
           ROUND(SUM(gross_margin) * 100.0 / SUM(revenue), 2) AS margin_rate,
           SUM(orders) AS total_orders
         FROM fact_revenue_monthly
         ${whereClause}
         GROUP BY month_str
         ORDER BY month_str ASC`;

    return {
      intent: 'monthly_trend',
      table: 'fact_revenue_monthly',
      sql: sql.replace(/\s+/g, ' ').trim(),
      chartType: 'line',
      title: isOrderFocus
        ? `${prefixLabel}月度订单量与活跃客户增长趋势`
        : `${prefixLabel}月度营收与毛利增长趋势`,
      xField: 'month_str',
      seriesFields: isOrderFocus
        ? [
            { key: 'total_orders', label: '签约订单数', type: 'bar', color: '#38bdf8' },
            { key: 'total_customers', label: '活跃客户数', type: 'line', color: '#a78bfa' },
          ]
        : [
            { key: 'total_revenue', label: '营业收入(万元)', type: 'line', color: '#38bdf8' },
            { key: 'total_margin', label: '毛利额(万元)', type: 'line', color: '#34d399' },
          ],
      unit: isOrderFocus ? '单' : '万元',
      engine: 'deterministic',
      steps: [
        `正在解析语义维度：识别时间序列 [month_str]${scopePrefix ? ` 与筛选条件 [${scopePrefix}]` : ''}...`,
        '映射数仓模型：锁定 fact_revenue_monthly 按月聚合经营指标...',
        '执行只读 SQL 查询并计算峰值月份、均值与增长斜率...',
      ],
    };
  }

  // 6. Fallback smart executive summary
  const sql = `SELECT category,
      ROUND(SUM(revenue), 2) AS total_revenue,
      ROUND(SUM(gross_margin), 2) AS total_margin,
      ROUND(SUM(gross_margin) * 100.0 / SUM(revenue), 2) AS margin_rate,
      SUM(orders) AS total_orders
    FROM fact_revenue_monthly
    ${whereClause}
    GROUP BY category
    ORDER BY total_revenue DESC`;

  return {
    intent: 'executive_overview',
    table: 'fact_revenue_monthly',
    sql: sql.replace(/\s+/g, ' ').trim(),
    chartType: 'bar',
    title: `${prefixLabel}经营大盘核心品类概览`,
    xField: 'category',
    seriesFields: [
      { key: 'total_revenue', label: '营业收入(万元)', type: 'bar', color: '#38bdf8' },
      { key: 'total_margin', label: '毛利额(万元)', type: 'bar', color: '#34d399' },
    ],
    unit: '万元',
    engine: 'deterministic',
    steps: [
      '正在解析语义意图：匹配经营全景概览模式...',
      '映射数仓模型：聚合 fact_revenue_monthly 核心业务线表现并联动风险概况...',
      '执行只读 SQL 查询并提炼高管决策摘要...',
    ],
  };
}

const DEFAULT_LLM_BASE_URL = 'https://api.openai.com/v1';

export function resolveLlmRequestConfig(llm: LlmConfig): {
  apiKey: string;
  baseUrl: string;
  model: string;
} | null {
  const customBaseUrl = llm.baseUrl?.trim();
  const userApiKey = llm.apiKey?.trim();
  const envBaseUrl = process.env.OPENAI_BASE_URL?.trim();
  const envApiKey = process.env.OPENAI_API_KEY?.trim();

  // Never send server-side OPENAI_API_KEY to a caller-supplied baseUrl.
  const normalizedDefault = (envBaseUrl || DEFAULT_LLM_BASE_URL).replace(/\/+$/, '');
  const normalizedCustom = customBaseUrl ? customBaseUrl.replace(/\/+$/, '') : '';
  const isCustomEndpoint = Boolean(normalizedCustom && normalizedCustom !== normalizedDefault);

  const apiKey = isCustomEndpoint ? userApiKey : userApiKey || envApiKey;
  if (!apiKey) return null;

  const baseUrl = normalizedCustom || normalizedDefault;
  const model = llm.model?.trim() || process.env.OPENAI_MODEL?.trim() || 'gpt-4o-mini';
  return { apiKey, baseUrl, model };
}

/** Optional OpenAI-compatible NL2SQL enhancement when API key is provided */
async function tryLlmNl2Sql(prompt: string, llm: LlmConfig): Promise<Nl2SqlPlan | null> {
  const resolved = resolveLlmRequestConfig(llm);
  if (!resolved) return null;
  const { apiKey, baseUrl, model } = resolved;

  const urlCheck = await validateExternalUrl(baseUrl);
  if (!urlCheck.ok) return null;

  const systemPrompt = `你是 ChatBI 数仓 NL2SQL 专家。请将用户的中文业务问题转换为严格只读的 SQLite SELECT 语句，并返回纯 JSON（不要 markdown 代码块）。
可用表结构：
1. fact_revenue_monthly(month_str TEXT '2026-01'..'2026-12', region TEXT '华东'|'华北'|'华南'|'西南', category TEXT '智能供应链'|'企业BI'|'云ERP'|'AI助手', revenue REAL, cost REAL, gross_margin REAL, orders INTEGER, customers INTEGER)
2. dim_suppliers_quality(supplier_name TEXT, category TEXT, delivery_rate REAL, defect_rate REAL, avg_lead_days REAL, total_spend REAL, risk_level TEXT '低风险'|'中风险'|'高风险')
3. fact_inventory_alerts(sku_code TEXT, sku_name TEXT, warehouse TEXT, stock_qty INTEGER, safety_stock INTEGER, turnover_days REAL, status TEXT '严重缺货'|'低库存预警'|'正常'|'积压滞销')

返回 JSON 字段：
{
  "table": "主表名",
  "sql": "SELECT ... (仅只读查询, LIMIT <= 24)",
  "chartType": "bar" | "line" | "pie" | "table",
  "title": "中文图表标题",
  "xField": "作为 X 轴或分类名称的列名",
  "seriesFields": [{ "key": "数值列名", "label": "中文图例", "type": "bar" | "line" }],
  "unit": "单位如 万元/件/%"
}`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const res = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model,
        temperature: 0.1,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: prompt },
        ],
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;

    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const raw = json.choices?.[0]?.message?.content?.trim();
    if (!raw) return null;

    const cleaned = raw.replace(/^```json\s*/i, '').replace(/^```\s*/i, '').replace(/```$/i, '').trim();
    const parsed = JSON.parse(cleaned) as Partial<Nl2SqlPlan>;
    if (!parsed.sql || !parsed.xField || !Array.isArray(parsed.seriesFields) || parsed.seriesFields.length === 0) {
      return null;
    }
    // Dry-run validate query works cleanly and reuse result to avoid double execution
    const prefetchedResult = queryReadOnly(parsed.sql);

    return {
      intent: 'llm_custom',
      table: parsed.table || 'fact_revenue_monthly',
      sql: parsed.sql,
      chartType: parsed.chartType || 'bar',
      title: parsed.title || 'AI 自定义洞察分析',
      xField: parsed.xField,
      seriesFields: parsed.seriesFields.map((s, idx) => ({
        key: s.key,
        label: s.label || s.key,
        type: s.type || 'bar',
        color: PALETTE[idx % PALETTE.length],
      })),
      unit: parsed.unit || '',
      engine: 'llm',
      steps: [
        `正在调用大模型 (${model}) 解析自然语言意图与字段映射...`,
        `生成只读 SQL 并校验表 [${parsed.table || 'fact_revenue_monthly'}] 权限...`,
        '执行 SQLite 查询并构建可视化图表...',
      ],
      prefetchedResult,
    };
  } catch {
    return null;
  }
}

export async function generateNl2SqlPlan(prompt: string, llm: LlmConfig = {}): Promise<Nl2SqlPlan> {
  const llmPlan = await tryLlmNl2Sql(prompt, llm);
  if (llmPlan) return llmPlan;
  return parseChineseIntentDeterministic(prompt);
}

/** Build ready-to-render ECharts option & table payload from real query rows */
export function buildChartPayload(
  plan: Nl2SqlPlan,
  columns: string[],
  rows: Record<string, SqlValue>[]
): ChartPayload {
  const xData = rows.map((r) => String(r[plan.xField] ?? '-'));
  const primarySeries = plan.seriesFields[0];

  let option: Record<string, unknown>;
  if (plan.chartType === 'pie' && primarySeries) {
    option = {
      tooltip: { trigger: 'item', formatter: `{b}: {c} ${plan.unit} ({d}%)` },
      legend: { bottom: 0, textStyle: { color: '#94a3b8' } },
      series: [
        {
          name: primarySeries.label,
          type: 'pie',
          radius: ['42%', '70%'],
          center: ['50%', '45%'],
          itemStyle: { borderRadius: 6, borderColor: '#0f172a', borderWidth: 2 },
          label: { color: '#e2e8f0', formatter: '{b}\n{d}%' },
          data: rows.map((r, i) => ({
            name: String(r[plan.xField] ?? '-'),
            value: Number(r[primarySeries.key] ?? 0),
            itemStyle: { color: PALETTE[i % PALETTE.length] },
          })),
        },
      ],
    };
  } else {
    option = {
      tooltip: { trigger: 'axis' },
      legend: {
        data: plan.seriesFields.map((s) => s.label),
        bottom: 0,
        textStyle: { color: '#94a3b8' },
      },
      grid: { left: '3%', right: '4%', top: '12%', bottom: '16%', containLabel: true },
      xAxis: {
        type: 'category',
        data: xData,
        axisLabel: { color: '#94a3b8', rotate: xData.length > 7 ? 24 : 0 },
      },
      yAxis: {
        type: 'value',
        name: plan.unit,
        nameTextStyle: { color: '#94a3b8' },
        axisLabel: { color: '#94a3b8' },
        splitLine: { lineStyle: { color: 'rgba(148, 163, 184, 0.14)' } },
      },
      series: plan.seriesFields.map((s, idx) => {
        const seriesType = plan.chartType === 'line' ? 'line' : s.type || 'bar';
        return {
          name: s.label,
          type: seriesType,
          smooth: seriesType === 'line',
          data: rows.map((r) => Number(r[s.key] ?? 0)),
          itemStyle: {
            color: s.color || PALETTE[idx % PALETTE.length],
            ...(seriesType === 'bar' ? { borderRadius: [4, 4, 0, 0] } : {}),
          },
        };
      }),
    };
  }

  return {
    chartType: plan.chartType,
    title: plan.title,
    option,
    columns,
    rows,
  };
}

function fmtNum(val: number): string {
  return Number.isInteger(val) ? val.toLocaleString('zh-CN') : val.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
}

/** Generate grounded analyst narrative computed purely from actual SQLite query rows */
export function generateAnalystNarrative(
  plan: Nl2SqlPlan,
  rows: Record<string, SqlValue>[]
): string {
  if (rows.length === 0) {
    return `本次查询在目标表 \`${plan.table}\` 中未检索到符合条件的记录，建议放宽区域、品类或时间筛选条件后重试。`;
  }

  const primary = plan.seriesFields[0];
  const values = rows.map((r) => ({
    label: String(r[plan.xField] ?? '-'),
    val: Number(r[primary.key] ?? 0),
    row: r,
  }));

  const sortedDesc = [...values].sort((a, b) => b.val - a.val);
  const top1 = sortedDesc[0];
  const bottom1 = sortedDesc[sortedDesc.length - 1];
  const total = values.reduce((acc, cur) => acc + cur.val, 0);
  const avg = total / values.length;

  if (plan.intent === 'supplier_quality_risk') {
    const highRisks = rows.filter((r) => String(r.risk_level) === '高风险');
    const worstDefect = [...rows].sort((a, b) => Number(b.defect_rate) - Number(a.defect_rate))[0];
    const lowestDelivery = [...rows].sort((a, b) => Number(a.delivery_rate) - Number(b.delivery_rate))[0];
    const avgDelivery = rows.reduce((s, r) => s + Number(r.delivery_rate ?? 0), 0) / rows.length;

    return [
      `### 核心洞察摘要（共检索 ${rows.length} 家供应商）`,
      `- **整体交付水平**：样本供应商平均准时交付率为 **${fmtNum(avgDelivery)}%**，累计识别 **${highRisks.length} 家高风险供应商**。`,
      `- **最高缺陷预警**：**${worstDefect.supplier_name}**（${worstDefect.category}）缺陷率达到 **${worstDefect.defect_rate}%**，平均交期 **${worstDefect.avg_lead_days} 天**，风险等级为 **${worstDefect.risk_level}**。`,
      `- **交付短板提示**：**${lowestDelivery.supplier_name}** 准时交付率最低，仅为 **${lowestDelivery.delivery_rate}%**，建议采购团队启动备选供应商分流与驻场质检。`,
    ].join('\n\n');
  }

  if (plan.intent === 'inventory_alerts') {
    const critical = rows.filter((r) => String(r.status) === '严重缺货');
    const low = rows.filter((r) => String(r.status) === '低库存预警');
    const mostUrgent = rows[0];
    const ratio = Math.round((Number(mostUrgent.stock_qty) / Math.max(1, Number(mostUrgent.safety_stock))) * 100);

    return [
      `### 库存水位诊断（共监测 ${rows.length} 个重点 SKU）`,
      `- **预警分布**：当前结果中包含 **${critical.length} 个严重缺货** 与 **${low.length} 个低库存预警** SKU，需优先安排补货调度。`,
      `- **最紧迫缺口**：**${mostUrgent.sku_name}**（${mostUrgent.sku_code}，位于 ${mostUrgent.warehouse}）现存仅 **${mostUrgent.stock_qty} 件**，仅为安全库存（${mostUrgent.safety_stock} 件）的 **${ratio}%**，预计可周转 **${mostUrgent.turnover_days} 天**。`,
      `- **补货建议**：建议优先针对周转天数低于 7 天的「严重缺货」物料触发自动请购单，避免影响华东及华北交付履约。`,
    ].join('\n\n');
  }

  if (plan.intent === 'monthly_trend') {
    const first = values[0];
    const last = values[values.length - 1];
    const growthPct = first.val > 0 ? ((last.val - first.val) / first.val) * 100 : 0;
    const totalMargin = rows.reduce((s, r) => s + Number(r.total_margin ?? 0), 0);
    const totalRev = rows.reduce((s, r) => s + Number(r.total_revenue ?? 0), 0);
    const overallMarginRate = totalRev > 0 ? (totalMargin / totalRev) * 100 : 0;

    return [
      `### ${plan.title}（${rows.length} 个统计周期）`,
      `- **规模与均值**：周期内累计${primary.label}达 **${fmtNum(total)} ${plan.unit}**，月均 **${fmtNum(avg)} ${plan.unit}**${totalMargin > 0 ? `，综合毛利率稳定在 **${fmtNum(overallMarginRate)}%**` : ''}。`,
      `- **峰值与谷值**：最高点出现在 **${top1.label}**（**${fmtNum(top1.val)} ${plan.unit}**），低点为 **${bottom1.label}**（**${fmtNum(bottom1.val)} ${plan.unit}**）。`,
      `- **趋势斜率**：期末（${last.label}）相比期初（${first.label}）变动 **${growthPct >= 0 ? '+' : ''}${fmtNum(growthPct)}%**，整体呈现${growthPct >= 5 ? '稳健扩张态势' : growthPct >= 0 ? '温和上行态势' : '阶段性承压态势'}。`,
    ].join('\n\n');
  }

  // Region, category, executive overview, or LLM custom
  const topShare = total > 0 ? (top1.val / total) * 100 : 0;
  const extraInsights: string[] = [];

  if (plan.intent === 'executive_overview') {
    const alertRes = queryReadOnly(`SELECT COUNT(*) AS cnt FROM fact_inventory_alerts WHERE status IN ('严重缺货', '低库存预警')`);
    const riskSupRes = queryReadOnly(`SELECT COUNT(*) AS cnt FROM dim_suppliers_quality WHERE risk_level = '高风险'`);
    extraInsights.push(
      `- **风险雷达联动**：数仓同步监测到 **${Number(alertRes.rows[0]?.cnt ?? 0)} 个低库存/缺货 SKU** 与 **${Number(riskSupRes.rows[0]?.cnt ?? 0)} 家高风险供应商**，可在对话中继续追问明细。`
    );
  }

  const bestMarginRow = rows.some((r) => r.margin_rate !== undefined)
    ? [...rows].sort((a, b) => Number(b.margin_rate) - Number(a.margin_rate))[0]
    : null;

  return [
    `### ${plan.title}（共 ${rows.length} 项维度）`,
    `- **核心贡献 Top 1**：**${top1.label}** 以 **${fmtNum(top1.val)} ${plan.unit}** 位居第一，占总体的 **${fmtNum(topShare)}%**；整体合计 **${fmtNum(total)} ${plan.unit}**，均值 **${fmtNum(avg)} ${plan.unit}**。`,
    bestMarginRow
      ? `- **盈利质量亮点**：**${bestMarginRow[plan.xField]}** 毛利率最高，达到 **${bestMarginRow.margin_rate}%**（毛利额 **${fmtNum(Number(bestMarginRow.total_margin ?? 0))} 万元**），而 **${bottom1.label}** 规模相对偏小（**${fmtNum(bottom1.val)} ${plan.unit}**）。`
      : `- **首尾差异**：排名第一的 **${top1.label}** 与末位 **${bottom1.label}**（**${fmtNum(bottom1.val)} ${plan.unit}**）相差 **${fmtNum(top1.val - bottom1.val)} ${plan.unit}**。`,
    ...extraInsights,
  ].join('\n\n');
}
