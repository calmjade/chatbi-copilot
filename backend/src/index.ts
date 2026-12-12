import crypto from 'node:crypto';
import { serve } from '@hono/node-server';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import {
  executeWrite,
  getWarehousePreview,
  initDatabase,
  queryReadOnly,
  runQuery,
} from './db.js';
import {
  buildChartPayload,
  generateAnalystNarrative,
  generateNl2SqlPlan,
  type LlmConfig,
} from './nl2sql.js';

const PORT = Number(process.env.PORT || 8093);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function nowIso(): string {
  return new Date().toISOString();
}

function formatSse(event: string, data: unknown): Uint8Array {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  return new TextEncoder().encode(payload);
}

function splitNarrativeChunks(text: string): string[] {
  // Split into natural readable chunks (~8-14 chars) for smooth SSE typing
  const chunks: string[] = [];
  let i = 0;
  while (i < text.length) {
    const step = text[i] === '\n' ? 1 : Math.min(10, text.length - i);
    chunks.push(text.slice(i, i + step));
    i += step;
  }
  return chunks;
}

function ensureSessionExists(sessionId: string, firstPrompt?: string): string {
  const existing = runQuery('SELECT id, title FROM chat_sessions WHERE id = ?', [sessionId]);
  const ts = nowIso();
  if (existing.length === 0) {
    const title = firstPrompt ? firstPrompt.trim().slice(0, 22) : '新问数对话';
    executeWrite(
      'INSERT INTO chat_sessions (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)',
      [sessionId, title, ts, ts]
    );
    return title;
  }
  const currentTitle = String(existing[0].title ?? '新问数对话');
  if (firstPrompt && currentTitle === '新问数对话') {
    const updatedTitle = firstPrompt.trim().slice(0, 22);
    executeWrite('UPDATE chat_sessions SET title = ?, updated_at = ? WHERE id = ?', [
      updatedTitle,
      ts,
      sessionId,
    ]);
    return updatedTitle;
  }
  executeWrite('UPDATE chat_sessions SET updated_at = ? WHERE id = ?', [ts, sessionId]);
  return currentTitle;
}

const ALLOWED_ORIGINS = (
  process.env.ALLOWED_ORIGINS || 'http://localhost:9023,http://127.0.0.1:9023,https://calmjade.cn'
)
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

function safeJsonParse<T>(raw: unknown, fallback: T): T {
  if (typeof raw !== 'string' || !raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

const app = new Hono();

app.use(
  '/api/*',
  cors({
    origin: (origin) => {
      if (!origin) return ALLOWED_ORIGINS[0] || '';
      return ALLOWED_ORIGINS.includes(origin) ? origin : '';
    },
  })
);

app.onError((err, c) => {
  console.error('[chatbi-copilot] Unhandled error:', err);
  return c.json({ error: '服务器内部错误，请稍后重试' }, 500);
});

app.get('/api/health', (c) => {
  const revCount = runQuery('SELECT COUNT(*) AS cnt FROM fact_revenue_monthly')[0]?.cnt ?? 0;
  const supCount = runQuery('SELECT COUNT(*) AS cnt FROM dim_suppliers_quality')[0]?.cnt ?? 0;
  const invCount = runQuery('SELECT COUNT(*) AS cnt FROM fact_inventory_alerts')[0]?.cnt ?? 0;
  return c.json({
    status: 'ok',
    service: 'chatbi-copilot-backend',
    port: PORT,
    warehouse: {
      fact_revenue_monthly: Number(revCount),
      dim_suppliers_quality: Number(supCount),
      fact_inventory_alerts: Number(invCount),
    },
    timestamp: nowIso(),
  });
});

app.get('/api/sessions', (c) => {
  const sessions = runQuery(
    `SELECT id, title, created_at, updated_at
     FROM chat_sessions
     ORDER BY updated_at DESC`
  );
  return c.json({ sessions });
});

app.post('/api/sessions', async (c) => {
  let body: { title?: string } = {};
  try {
    body = await c.req.json();
  } catch {
    body = {};
  }
  const id = `sess-${crypto.randomUUID().slice(0, 8)}`;
  const title = body.title?.trim() || '新问数对话';
  const ts = nowIso();
  executeWrite(
    'INSERT INTO chat_sessions (id, title, created_at, updated_at) VALUES (?, ?, ?, ?)',
    [id, title, ts, ts]
  );
  return c.json({ session: { id, title, created_at: ts, updated_at: ts } }, 201);
});

app.delete('/api/sessions/:id', (c) => {
  const id = c.req.param('id');
  executeWrite('DELETE FROM chat_messages WHERE session_id = ?', [id]);
  executeWrite('DELETE FROM chat_sessions WHERE id = ?', [id]);
  return c.json({ ok: true, id });
});

app.get('/api/sessions/:id/messages', (c) => {
  const sessionId = c.req.param('id');
  const rows = runQuery(
    `SELECT id, session_id, role, content, sql_text, target_table, chart_json, created_at
     FROM chat_messages
     WHERE session_id = ?
     ORDER BY created_at ASC`,
    [sessionId]
  );
  const messages = rows.map((r) => ({
    id: String(r.id),
    sessionId: String(r.session_id),
    role: String(r.role),
    content: String(r.content),
    sql: r.sql_text ? String(r.sql_text) : undefined,
    table: r.target_table ? String(r.target_table) : undefined,
    chart: r.chart_json ? safeJsonParse(String(r.chart_json), undefined) : undefined,
    createdAt: String(r.created_at),
  }));
  return c.json({ messages });
});

app.post('/api/chat/stream', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    sessionId?: string;
    prompt?: string;
    apiKey?: string;
    baseUrl?: string;
    model?: string;
  };

  const prompt = (body.prompt || '').trim();
  if (!prompt) {
    return c.json({ error: '请输入问数问题 (prompt)' }, 400);
  }

  const sessionId = (body.sessionId || '').trim() || `sess-${crypto.randomUUID().slice(0, 8)}`;
  ensureSessionExists(sessionId, prompt);

  const userMsgId = `msg-${crypto.randomUUID().slice(0, 10)}`;
  executeWrite(
    `INSERT INTO chat_messages (id, session_id, role, content, created_at)
     VALUES (?, ?, 'user', ?, ?)`,
    [userMsgId, sessionId, prompt, nowIso()]
  );

  const llmConfig: LlmConfig = {
    apiKey: body.apiKey,
    baseUrl: body.baseUrl,
    model: body.model,
  };

  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    cancel() {
      cancelled = true;
    },
    async start(controller) {
      const safeEnqueue = (bytes: Uint8Array): boolean => {
        if (cancelled) return false;
        try {
          controller.enqueue(bytes);
          return true;
        } catch {
          cancelled = true;
          return false;
        }
      };

      try {
        if (!safeEnqueue(formatSse('step', { step: '正在解析语义维度与时间范围...' }))) return;
        await sleep(120);

        const plan = await generateNl2SqlPlan(prompt, llmConfig);
        for (const stepText of plan.steps) {
          if (!safeEnqueue(formatSse('step', { step: stepText }))) return;
          await sleep(90);
        }

        if (
          !safeEnqueue(
            formatSse('sql', {
              sql: plan.sql,
              table: plan.table,
              engine: plan.engine,
            })
          )
        ) {
          return;
        }
        await sleep(90);

        const queryRes = plan.prefetchedResult ?? queryReadOnly(plan.sql);
        const chartPayload = buildChartPayload(plan, queryRes.columns, queryRes.rows);
        const narrative = generateAnalystNarrative(plan, queryRes.rows);

        const chunks = splitNarrativeChunks(narrative);
        for (const chunk of chunks) {
          if (!safeEnqueue(formatSse('delta', { text: chunk }))) return;
          await sleep(18);
        }

        if (!safeEnqueue(formatSse('chart', chartPayload))) return;
        await sleep(60);

        const assistantMsgId = `msg-${crypto.randomUUID().slice(0, 10)}`;
        executeWrite(
          `INSERT INTO chat_messages (id, session_id, role, content, sql_text, target_table, chart_json, created_at)
           VALUES (?, ?, 'assistant', ?, ?, ?, ?, ?)`,
          [
            assistantMsgId,
            sessionId,
            narrative,
            plan.sql,
            plan.table,
            JSON.stringify(chartPayload),
            nowIso(),
          ]
        );

        safeEnqueue(
          formatSse('done', {
            messageId: assistantMsgId,
            sessionId,
          })
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : '流式问数处理失败';
        safeEnqueue(formatSse('error', { error: message }));
      } finally {
        if (!cancelled) {
          try {
            controller.close();
          } catch {
            // ignore already-closed stream
          }
        }
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
});

app.get('/api/pins', (c) => {
  const rows = runQuery(
    `SELECT id, title, question, sql_text, chart_type, option_json, table_json, summary_text, created_at
     FROM pinned_insights
     ORDER BY created_at DESC`
  );
  const pins = rows.map((r) => ({
    id: String(r.id),
    title: String(r.title),
    question: String(r.question),
    sql: String(r.sql_text),
    chartType: String(r.chart_type),
    option: safeJsonParse(String(r.option_json), {}),
    table: safeJsonParse(String(r.table_json), { columns: [], rows: [] }),
    summary: String(r.summary_text),
    createdAt: String(r.created_at),
  }));
  return c.json({ pins });
});

app.post('/api/pins', async (c) => {
  const body = (await c.req.json().catch(() => ({}))) as {
    title?: string;
    question?: string;
    sql?: string;
    chartType?: string;
    option?: Record<string, unknown>;
    table?: { columns: string[]; rows: unknown[] };
    summary?: string;
  };

  const title = typeof body.title === 'string' ? body.title.trim() : '';
  if (!title || title.length > 160 || !body.option || typeof body.option !== 'object' || Array.isArray(body.option)) {
    return c.json({ error: '参数无效：title (<=160字) 与 option 对象为必填项' }, 400);
  }
  const question = typeof body.question === 'string' ? body.question.slice(0, 500) : title;
  const sql = typeof body.sql === 'string' ? body.sql.slice(0, 4000) : '';
  const chartType = typeof body.chartType === 'string' ? body.chartType.slice(0, 24) : 'bar';
  const summary = typeof body.summary === 'string' ? body.summary.slice(0, 2000) : '';
  const tableData =
    body.table && typeof body.table === 'object' && Array.isArray(body.table.columns) && Array.isArray(body.table.rows)
      ? { columns: body.table.columns.slice(0, 50), rows: body.table.rows.slice(0, 500) }
      : { columns: [], rows: [] };
  const serializedOption = JSON.stringify(body.option);
  const serializedTable = JSON.stringify(tableData);
  if (serializedOption.length > 64_000 || serializedTable.length > 256_000) {
    return c.json({ error: '图表或表格数据体积超出限制' }, 400);
  }

  const id = `pin-${crypto.randomUUID().slice(0, 8)}`;
  const createdAt = nowIso();

  executeWrite(
    `INSERT INTO pinned_insights (id, title, question, sql_text, chart_type, option_json, table_json, summary_text, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [id, title, question, sql, chartType, serializedOption, serializedTable, summary, createdAt]
  );

  return c.json(
    {
      pin: {
        id,
        title,
        question,
        sql,
        chartType,
        option: body.option,
        table: tableData,
        summary,
        createdAt,
      },
    },
    201
  );
});

app.delete('/api/pins/:id', (c) => {
  const id = c.req.param('id');
  executeWrite('DELETE FROM pinned_insights WHERE id = ?', [id]);
  return c.json({ ok: true, id });
});

app.get('/api/warehouse/preview', (c) => {
  const tables = getWarehousePreview();
  return c.json({ tables });
});

async function bootstrap() {
  await initDatabase();
  const hostname = process.env.HOST || '0.0.0.0';
  serve(
    {
      fetch: app.fetch,
      port: PORT,
      hostname,
    },
    (info) => {
      console.log(`ChatBI Copilot backend listening on http://${hostname}:${info.port}`);
    }
  );
}

bootstrap().catch((err) => {
  console.error('Failed to start ChatBI Copilot backend:', err);
  process.exit(1);
});
