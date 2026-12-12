import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import initSqlJs, { type Database, type SqlValue } from 'sql.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_DIR = path.resolve(__dirname, '../data');
const DB_PATH = path.join(DATA_DIR, 'chatbi.sqlite');
const MAX_READ_ONLY_ROWS = 500;
const ALLOWED_WAREHOUSE_TABLES = new Set([
  'fact_revenue_monthly',
  'dim_suppliers_quality',
  'fact_inventory_alerts',
]);

export interface QueryResult {
  columns: string[];
  rows: Record<string, SqlValue>[];
}

export interface TableSchemaInfo {
  tableName: string;
  displayName: string;
  description: string;
  rowCount: number;
  columns: Array<{ name: string; type: string; label: string }>;
  sampleRows: Record<string, SqlValue>[];
}

let dbInstance: Database | null = null;

/** Persist the in-memory sql.js database atomically to ./data/chatbi.sqlite */
export function persistDb(): void {
  if (!dbInstance) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const data = dbInstance.export();
  const tmpPath = `${DB_PATH}.tmp.${process.pid}`;
  fs.writeFileSync(tmpPath, Buffer.from(data));
  fs.renameSync(tmpPath, DB_PATH);
}

/** Deterministic PRNG for reproducible analytical seed data */
function createRng(seed = 20260418): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 0xffffffff;
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/** Seed analytical warehouse tables idempotently */
function seedWarehouseIfEmpty(db: Database): void {
  const rand = createRng(20261125);

  const revCountRes = db.exec('SELECT COUNT(*) AS cnt FROM fact_revenue_monthly');
  const revCount = Number(revCountRes[0]?.values[0]?.[0] ?? 0);
  if (revCount === 0) {
    const regions = [
      { name: '华东', factor: 1.38 },
      { name: '华北', factor: 1.08 },
      { name: '华南', factor: 1.22 },
      { name: '西南', factor: 0.78 },
    ];
    const categories = [
      { name: '智能供应链', baseRev: 340, marginTarget: 0.36, ordersBase: 145 },
      { name: '企业BI', baseRev: 295, marginTarget: 0.58, ordersBase: 210 },
      { name: '云ERP', baseRev: 410, marginTarget: 0.44, ordersBase: 120 },
      { name: 'AI助手', baseRev: 260, marginTarget: 0.67, ordersBase: 290 },
    ];
    const monthSeasonal = [
      0.86, 0.79, 0.96, 1.02, 1.05, 1.15,
      1.04, 1.08, 1.16, 1.12, 1.28, 1.35,
    ];

    db.run('BEGIN TRANSACTION');
    try {
      const stmt = db.prepare(
        `INSERT INTO fact_revenue_monthly
         (month_str, region, category, revenue, cost, gross_margin, orders, customers)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (let m = 0; m < 12; m++) {
        const monthStr = `2026-${String(m + 1).padStart(2, '0')}`;
        const season = monthSeasonal[m];
        // AI助手 grows noticeably faster over the year
        for (const reg of regions) {
          for (const cat of categories) {
            const aiBoost = cat.name === 'AI助手' ? 1 + m * 0.045 : 1 + m * 0.012;
            const noise = 0.92 + rand() * 0.16;
            const revenue = round2(cat.baseRev * reg.factor * season * aiBoost * noise);
            const marginRatio = Math.min(
              0.82,
              Math.max(0.22, cat.marginTarget + (rand() - 0.5) * 0.06)
            );
            const cost = round2(revenue * (1 - marginRatio));
            const grossMargin = round2(revenue - cost);
            const orders = Math.max(
              24,
              Math.round(cat.ordersBase * reg.factor * season * aiBoost * (0.9 + rand() * 0.2))
            );
            const customers = Math.max(12, Math.round(orders * (0.58 + rand() * 0.18)));
            stmt.run([monthStr, reg.name, cat.name, revenue, cost, grossMargin, orders, customers]);
          }
        }
      }
      stmt.free();
      db.run('COMMIT');
    } catch (err) {
      db.run('ROLLBACK');
      throw err;
    }
  }

  const supCountRes = db.exec('SELECT COUNT(*) AS cnt FROM dim_suppliers_quality');
  const supCount = Number(supCountRes[0]?.values[0]?.[0] ?? 0);
  if (supCount === 0) {
    const suppliers: Array<[string, string, number, number, number, number, string]> = [
      ['华芯智造科技', '智能供应链', 98.4, 0.32, 3.8, 1280.5, '低风险'],
      ['云枢数据服务', '企业BI', 99.1, 0.18, 2.4, 940.2, '低风险'],
      ['鼎新传感设备', '智能供应链', 84.6, 2.85, 11.4, 765.0, '高风险'],
      ['北极星算力中心', 'AI助手', 97.2, 0.45, 3.1, 1640.8, '低风险'],
      ['迅捷冷链物流', '智能供应链', 88.9, 1.92, 8.6, 890.4, '中风险'],
      ['智联云网节点', '云ERP', 96.5, 0.54, 4.2, 1120.0, '低风险'],
      ['锐捷边缘硬件', '智能供应链', 81.2, 3.45, 13.8, 620.6, '高风险'],
      ['星河算法工场', 'AI助手', 95.8, 0.68, 4.9, 1385.3, '低风险'],
      ['宏图仓储装备', '智能供应链', 90.4, 1.65, 7.9, 710.2, '中风险'],
      ['天枢运维外包', '云ERP', 86.7, 2.38, 10.2, 540.9, '高风险'],
      ['领航安全审计', '企业BI', 98.9, 0.21, 2.8, 485.0, '低风险'],
      ['创世物联网模块', '智能供应链', 91.5, 1.48, 6.7, 830.5, '中风险'],
      ['海川工业网关', '智能供应链', 83.4, 3.12, 12.1, 695.4, '高风险'],
      ['深蓝大模型算网', 'AI助手', 94.6, 0.89, 5.4, 1510.0, '中风险'],
      ['聚能云存储基地', '云ERP', 97.8, 0.39, 3.5, 1030.7, '低风险'],
    ];
    const stmt = db.prepare(
      `INSERT INTO dim_suppliers_quality
       (supplier_name, category, delivery_rate, defect_rate, avg_lead_days, total_spend, risk_level)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const s of suppliers) {
      stmt.run(s);
    }
    stmt.free();
  }

  const invCountRes = db.exec('SELECT COUNT(*) AS cnt FROM fact_inventory_alerts');
  const invCount = Number(invCountRes[0]?.values[0]?.[0] ?? 0);
  if (invCount === 0) {
    const skus: Array<[string, string, string, number, number, number, string]> = [
      ['SKU-1001', '智能AGV主控模组', '上海浦东一号仓', 38, 120, 6.2, '严重缺货'],
      ['SKU-1002', '工业RFID高速读写器', '苏州工业园仓', 74, 150, 9.8, '低库存预警'],
      ['SKU-1003', '边缘AI推理盒 Pro', '北京亦庄中心仓', 22, 90, 4.5, '严重缺货'],
      ['SKU-1004', '温湿度IoT传感节点', '广州南沙保税仓', 410, 200, 28.4, '正常'],
      ['SKU-1005', '企业BI加密狗V4', '上海浦东一号仓', 95, 140, 12.1, '低库存预警'],
      ['SKU-1006', '智能分拣光栅阵列', '成都天府枢纽仓', 16, 80, 3.9, '严重缺货'],
      ['SKU-1007', '云ERP一体机机柜', '北京亦庄中心仓', 52, 60, 18.6, '低库存预警'],
      ['SKU-1008', '工业5G CPE网关', '深圳前海智慧仓', 265, 120, 31.2, '正常'],
      ['SKU-1009', 'AGV高倍率锂电池包', '苏州工业园仓', 29, 100, 5.1, '严重缺货'],
      ['SKU-1010', '仓储PDA扫码终端', '广州南沙保税仓', 184, 160, 22.0, '正常'],
      ['SKU-1011', '高精度电子秤传感器', '成都天府枢纽仓', 63, 110, 10.4, '低库存预警'],
      ['SKU-1012', '算力加速卡散热模块', '北京亦庄中心仓', 14, 75, 3.2, '严重缺货'],
      ['SKU-1013', '智能电子面单打印机', '上海浦东一号仓', 318, 150, 34.5, '正常'],
      ['SKU-1014', '多模态语音采集阵列', '深圳前海智慧仓', 47, 95, 8.7, '低库存预警'],
      ['SKU-1015', '冷链GPS定位追踪器', '广州南沙保税仓', 520, 180, 68.4, '积压滞销'],
      ['SKU-1016', 'ERP私有化授权Key', '北京亦庄中心仓', 210, 100, 26.8, '正常'],
      ['SKU-1017', '工业视觉质检相机', '苏州工业园仓', 19, 65, 4.8, '严重缺货'],
      ['SKU-1018', '智能货架重力感应垫', '成都天府枢纽仓', 480, 140, 74.2, '积压滞销'],
      ['SKU-1019', '双冗余电源分配单元', '上海浦东一号仓', 82, 120, 13.5, '低库存预警'],
      ['SKU-1020', '边缘网关防水外壳', '深圳前海智慧仓', 610, 220, 79.6, '积压滞销'],
    ];
    const stmt = db.prepare(
      `INSERT INTO fact_inventory_alerts
       (sku_code, sku_name, warehouse, stock_qty, safety_stock, turnover_days, status)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    );
    for (const sku of skus) {
      stmt.run(sku);
    }
    stmt.free();
  }

  // Seed default executive pinned insight if pinboard is empty on first boot
  const pinCountRes = db.exec('SELECT COUNT(*) AS cnt FROM pinned_insights');
  const pinCount = Number(pinCountRes[0]?.values[0]?.[0] ?? 0);
  if (pinCount === 0) {
    const monthly = queryReadOnly(
      `SELECT month_str, ROUND(SUM(revenue), 2) AS total_revenue, ROUND(SUM(gross_margin), 2) AS total_margin
       FROM fact_revenue_monthly
       GROUP BY month_str
       ORDER BY month_str ASC`
    );
    const defaultOption = {
      tooltip: { trigger: 'axis' },
      legend: { data: ['总营收(万元)', '总毛利(万元)'], bottom: 0, textStyle: { color: '#94a3b8' } },
      grid: { left: '3%', right: '4%', top: '12%', bottom: '15%', containLabel: true },
      xAxis: { type: 'category', data: monthly.rows.map((r) => String(r.month_str)) },
      yAxis: { type: 'value', name: '万元' },
      series: [
        {
          name: '总营收(万元)',
          type: 'bar',
          data: monthly.rows.map((r) => Number(r.total_revenue)),
          itemStyle: { borderRadius: [4, 4, 0, 0], color: '#38bdf8' },
        },
        {
          name: '总毛利(万元)',
          type: 'line',
          smooth: true,
          data: monthly.rows.map((r) => Number(r.total_margin)),
          itemStyle: { color: '#34d399' },
        },
      ],
    };
    db.run(
      `INSERT INTO pinned_insights (id, title, question, sql_text, chart_type, option_json, table_json, summary_text)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        'pin-default-monthly-overview',
        '2026 年度月度营收与毛利全景趋势',
        '分析各月度营收与毛利趋势',
        `SELECT month_str, ROUND(SUM(revenue), 2) AS total_revenue, ROUND(SUM(gross_margin), 2) AS total_margin FROM fact_revenue_monthly GROUP BY month_str ORDER BY month_str ASC`,
        'bar',
        JSON.stringify(defaultOption),
        JSON.stringify({ columns: monthly.columns, rows: monthly.rows }),
        '预置高管看板：展示 2026 年 1-12 月全公司营收与毛利走势，用于持续跟踪增长斜率与盈利质量。',
      ]
    );
  }
}

/** Initialize SQLite database (idempotent) */
export async function initDatabase(): Promise<Database> {
  if (dbInstance) return dbInstance;

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const SQL = await initSqlJs();

  if (fs.existsSync(DB_PATH)) {
    const fileBuffer = fs.readFileSync(DB_PATH);
    dbInstance = new SQL.Database(fileBuffer);
  } else {
    dbInstance = new SQL.Database();
  }

  dbInstance.run(`
    CREATE TABLE IF NOT EXISTS fact_revenue_monthly (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      month_str TEXT NOT NULL,
      region TEXT NOT NULL,
      category TEXT NOT NULL,
      revenue REAL NOT NULL,
      cost REAL NOT NULL,
      gross_margin REAL NOT NULL,
      orders INTEGER NOT NULL,
      customers INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS dim_suppliers_quality (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      supplier_name TEXT NOT NULL,
      category TEXT NOT NULL,
      delivery_rate REAL NOT NULL,
      defect_rate REAL NOT NULL,
      avg_lead_days REAL NOT NULL,
      total_spend REAL NOT NULL,
      risk_level TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS fact_inventory_alerts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sku_code TEXT NOT NULL,
      sku_name TEXT NOT NULL,
      warehouse TEXT NOT NULL,
      stock_qty INTEGER NOT NULL,
      safety_stock INTEGER NOT NULL,
      turnover_days REAL NOT NULL,
      status TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chat_sessions (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS chat_messages (
      id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL,
      role TEXT NOT NULL,
      content TEXT NOT NULL,
      sql_text TEXT,
      target_table TEXT,
      chart_json TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS pinned_insights (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      question TEXT NOT NULL,
      sql_text TEXT NOT NULL,
      chart_type TEXT NOT NULL,
      option_json TEXT NOT NULL,
      table_json TEXT NOT NULL,
      summary_text TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  seedWarehouseIfEmpty(dbInstance);
  persistDb();
  return dbInstance;
}

export function getDb(): Database {
  if (!dbInstance) {
    throw new Error('Database not initialized. Call initDatabase() first.');
  }
  return dbInstance;
}

function stripCommentsAndStrings(sql: string): string {
  let out = '';
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1] ?? '';
    if (ch === '-' && next === '-') {
      out += ' ';
      i += 2;
      while (i < sql.length && sql[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      out += ' ';
      i += 2;
      let closed = false;
      while (i + 1 < sql.length) {
        if (sql[i] === '*' && sql[i + 1] === '/') {
          closed = true;
          break;
        }
        i += 1;
      }
      if (!closed) {
        throw new Error('安全策略拒绝：检测到未闭合块注释');
      }
      i += 2;
      continue;
    }
    if (ch === "'") {
      out += ' ';
      i += 1;
      let closed = false;
      while (i < sql.length) {
        if (sql[i] === "'") {
          if (sql[i + 1] === "'") {
            i += 2;
            continue;
          }
          closed = true;
          i += 1;
          break;
        }
        i += 1;
      }
      if (!closed) {
        throw new Error('安全策略拒绝：检测到未闭合字符串字面量');
      }
      out += ' ';
      continue;
    }
    if (ch === '"' || ch === '`' || ch === '[' || ch === ']') {
      out += ' ';
      i += 1;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

function extractCteNames(strippedSql: string): Set<string> {
  const names = new Set<string>();
  const cteRegex = /\b(?:WITH|,)\s+([a-zA-Z_][a-zA-Z0-9_]*)\s+AS\s*\(/gi;
  let m: RegExpExecArray | null;
  while ((m = cteRegex.exec(strippedSql)) !== null) {
    names.add(m[1].toLowerCase());
  }
  return names;
}

/** Validate and execute a strictly read-only SELECT/WITH SQL statement on warehouse tables */
export function queryReadOnly(sql: string): QueryResult {
  const db = getDb();
  const trimmed = sql.trim().replace(/;+\s*$/, '');
  const stripped = stripCommentsAndStrings(trimmed);
  if (stripped.includes(';')) {
    throw new Error('安全策略拒绝：禁止执行多条 SQL 语句');
  }
  if (!/^(SELECT|WITH)\b/i.test(stripped.trimStart())) {
    throw new Error('安全策略拒绝：仅允许执行只读 SELECT / WITH 查询语句');
  }
  const forbidden = /\b(INSERT|UPDATE|DELETE|DROP|ALTER|CREATE|REPLACE|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX|SQLITE_MASTER|SQLITE_SCHEMA|SQLITE_TEMP_MASTER|LOAD_EXTENSION|CHAT_SESSIONS|CHAT_MESSAGES|PINNED_INSIGHTS)\b/i;
  if (forbidden.test(stripped)) {
    throw new Error('安全策略拒绝：检测到受限关键字或非数仓表');
  }

  const cteNames = extractCteNames(stripped);
  const tableRefRegex = /\b(?:FROM|JOIN)\s+([a-zA-Z_][a-zA-Z0-9_.]*)/gi;
  let tableMatch: RegExpExecArray | null;
  while ((tableMatch = tableRefRegex.exec(stripped)) !== null) {
    const tableName = tableMatch[1].toLowerCase();
    if (tableName === '(' || cteNames.has(tableName)) continue;
    if (!ALLOWED_WAREHOUSE_TABLES.has(tableName)) {
      throw new Error(`安全策略拒绝：禁止查询非数仓白名单表 (${tableMatch[1]})`);
    }
  }

  const stmt = db.prepare(trimmed);
  try {
    const columns = stmt.getColumnNames();
    const rows: Record<string, SqlValue>[] = [];
    while (stmt.step() && rows.length < MAX_READ_ONLY_ROWS) {
      rows.push(stmt.getAsObject());
    }
    return { columns, rows };
  } finally {
    stmt.free();
  }
}

/** Execute a parameterized query or statement and optionally persist */
export function runQuery(sql: string, params: SqlValue[] = []): Record<string, SqlValue>[] {
  const db = getDb();
  const stmt = db.prepare(sql);
  try {
    stmt.bind(params);
    const rows: Record<string, SqlValue>[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    return rows;
  } finally {
    stmt.free();
  }
}

export function executeWrite(sql: string, params: SqlValue[] = []): void {
  const db = getDb();
  db.run(sql, params);
  persistDb();
}

export function getWarehousePreview(): TableSchemaInfo[] {
  const specs: Array<{
    tableName: string;
    displayName: string;
    description: string;
    columns: Array<{ name: string; type: string; label: string }>;
  }> = [
    {
      tableName: 'fact_revenue_monthly',
      displayName: '月度经营营收事实表',
      description: '涵盖 2026 年 12 个月 × 4 大区 × 4 核心产品线的营收、成本、毛利、订单与客户数（共 192 行）。',
      columns: [
        { name: 'month_str', type: 'TEXT', label: '月份 (YYYY-MM)' },
        { name: 'region', type: 'TEXT', label: '大区 (华东/华北/华南/西南)' },
        { name: 'category', type: 'TEXT', label: '产品线 (智能供应链/企业BI/云ERP/AI助手)' },
        { name: 'revenue', type: 'REAL', label: '营业收入 (万元)' },
        { name: 'cost', type: 'REAL', label: '交付成本 (万元)' },
        { name: 'gross_margin', type: 'REAL', label: '毛利额 (万元)' },
        { name: 'orders', type: 'INTEGER', label: '签约订单数' },
        { name: 'customers', type: 'INTEGER', label: '活跃客户数' },
      ],
    },
    {
      tableName: 'dim_suppliers_quality',
      displayName: '供应商交付与质量维度表',
      description: '15 家核心生态与硬件/算力供应商的准时交付率、缺陷率、平均交期、采购额及风险评级。',
      columns: [
        { name: 'supplier_name', type: 'TEXT', label: '供应商名称' },
        { name: 'category', type: 'TEXT', label: '所属品类' },
        { name: 'delivery_rate', type: 'REAL', label: '准时交付率 (%)' },
        { name: 'defect_rate', type: 'REAL', label: '不良/缺陷率 (%)' },
        { name: 'avg_lead_days', type: 'REAL', label: '平均交期 (天)' },
        { name: 'total_spend', type: 'REAL', label: '年度采购金额 (万元)' },
        { name: 'risk_level', type: 'TEXT', label: '风险等级 (低/中/高风险)' },
      ],
    },
    {
      tableName: 'fact_inventory_alerts',
      displayName: 'SKU 库存预警与周转事实表',
      description: '20 个重点 SKU 在各区域枢纽仓的当前库存、安全库存水位、周转天数及预警状态。',
      columns: [
        { name: 'sku_code', type: 'TEXT', label: 'SKU 编码' },
        { name: 'sku_name', type: 'TEXT', label: '物料名称' },
        { name: 'warehouse', type: 'TEXT', label: '所属仓库' },
        { name: 'stock_qty', type: 'INTEGER', label: '现存量' },
        { name: 'safety_stock', type: 'INTEGER', label: '安全库存' },
        { name: 'turnover_days', type: 'REAL', label: '周转天数' },
        { name: 'status', type: 'TEXT', label: '预警状态 (严重缺货/低库存预警/正常/积压滞销)' },
      ],
    },
  ];

  return specs.map((spec) => {
    const countRows = runQuery(`SELECT COUNT(*) AS cnt FROM ${spec.tableName}`);
    const rowCount = Number(countRows[0]?.cnt ?? 0);
    const sample = queryReadOnly(`SELECT * FROM ${spec.tableName} LIMIT 6`);
    return {
      ...spec,
      rowCount,
      sampleRows: sample.rows,
    };
  });
}
