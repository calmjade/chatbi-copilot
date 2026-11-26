import { describe, expect, it } from 'vitest';
import { parseChineseIntentDeterministic } from '../src/nl2sql.js';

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
