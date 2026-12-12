import { afterEach, describe, expect, it } from 'vitest';
import { initDatabase, queryReadOnly } from '../src/db.js';
import { parseChineseIntentDeterministic, resolveLlmRequestConfig } from '../src/nl2sql.js';
import { validateExternalUrl } from '../src/ssrf.js';

describe('parseChineseIntentDeterministic', () => {
  it('routes regional revenue comparison prompt to fact_revenue_monthly grouped by region', () => {
    const plan = parseChineseIntentDeterministic('对比四大区域销售额占比');
    expect(plan.table).toBe('fact_revenue_monthly');
    expect(plan.engine).toBe('deterministic');
    expect(plan.sql.toUpperCase()).toContain('SELECT');
    expect(plan.sql).toContain('GROUP BY region');
  });

  it('routes supplier quality ranking prompt to dim_suppliers_quality', () => {
    const plan = parseChineseIntentDeterministic('查看供应商准时交付与缺陷率风险排行');
    expect(plan.table).toBe('dim_suppliers_quality');
    expect(plan.sql.toUpperCase()).toContain('SELECT');
    expect(plan.sql).toContain('dim_suppliers_quality');
  });

  it('routes inventory alert prompt to fact_inventory_alerts', () => {
    const plan = parseChineseIntentDeterministic('列出当前低库存预警 SKU');
    expect(plan.table).toBe('fact_inventory_alerts');
    expect(plan.sql).toContain('fact_inventory_alerts');
  });
});

describe('Security guards (SSRF, key isolation, queryReadOnly)', () => {
  const prevKey = process.env.OPENAI_API_KEY;

  afterEach(() => {
    if (prevKey === undefined) delete process.env.OPENAI_API_KEY;
    else process.env.OPENAI_API_KEY = prevKey;
  });

  it('never leaks server OPENAI_API_KEY to a caller-supplied baseUrl', () => {
    process.env.OPENAI_API_KEY = 'sk-server-secret';
    expect(resolveLlmRequestConfig({ baseUrl: 'https://attacker.example/v1' })).toBeNull();
    expect(resolveLlmRequestConfig({ baseUrl: 'https://custom.example/v1', apiKey: 'sk-user' })?.apiKey).toBe('sk-user');
    expect(resolveLlmRequestConfig({})?.apiKey).toBe('sk-server-secret');
  });

  it('blocks SSRF internal hosts, metadata IPs, and private DNS resolutions', async () => {
    const noopDns = async () => [{ address: '93.184.216.34' }];
    expect((await validateExternalUrl('http://127.0.0.1:8080', noopDns)).ok).toBe(false);
    expect((await validateExternalUrl('http://169.254.169.254/latest', noopDns)).ok).toBe(false);
    expect((await validateExternalUrl('http://[::ffff:127.0.0.1]', noopDns)).ok).toBe(false);
    expect(
      (await validateExternalUrl('https://evil.example', async () => [{ address: '10.0.0.5' }])).ok
    ).toBe(false);
    expect((await validateExternalUrl('https://api.openai.com/v1', noopDns)).ok).toBe(true);
  });

  it('enforces warehouse table allowlist in queryReadOnly', async () => {
    await initDatabase();
    const ok = queryReadOnly('SELECT region FROM fact_revenue_monthly LIMIT 2');
    expect(ok.rows.length).toBe(2);
    expect(() => queryReadOnly('SELECT * FROM chat_messages')).toThrow();
    expect(() => queryReadOnly('SELECT * FROM sqlite_master')).toThrow();
    expect(() => queryReadOnly('SELECT 1; DROP TABLE fact_revenue_monthly')).toThrow();
  });
});
