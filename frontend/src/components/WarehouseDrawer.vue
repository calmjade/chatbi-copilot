<script setup lang="ts">
import { ref } from 'vue';
import { Database, RefreshCw, Sparkles, Table, X } from 'lucide-vue-next';
import { useCopilotStore } from '../stores/copilot';

const store = useCopilotStore();
const activeTableIdx = ref(0);
const loading = ref(false);

const sampleQuestionsByTable: Record<string, string> = {
  fact_revenue_monthly: '对比华东、华北、华南、西南四大区营收表现',
  dim_suppliers_quality: '排查中高风险供应商的准时交付率与缺陷率',
  fact_inventory_alerts: '查看当前严重缺货与低库存预警 SKU 清单',
};

async function refreshPreview() {
  loading.value = true;
  try {
    await store.fetchWarehousePreview();
  } finally {
    loading.value = false;
  }
}

async function askWithTable(tableName: string) {
  const prompt = sampleQuestionsByTable[tableName] || '分析 2026 全年月度营收与毛利趋势';
  store.warehouseDrawerOpen = false;
  await store.sendPrompt(prompt);
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="store.warehouseDrawerOpen"
      class="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-sm"
      @click.self="store.warehouseDrawerOpen = false"
    >
      <div class="w-full max-w-2xl h-full bg-[#0d1424] border-l border-slate-800 flex flex-col shadow-2xl">
        <!-- Drawer Header -->
        <div class="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div class="flex items-center gap-2.5">
            <Database class="w-5 h-5 text-sky-400" />
            <div>
              <h3 class="text-sm font-semibold text-slate-100">SQLite 分析型数仓模型预览</h3>
              <p class="text-[11px] text-slate-400">纯 JS sql.js 引擎 · 持久化至 backend/data/chatbi.sqlite</p>
            </div>
          </div>

          <div class="flex items-center gap-2">
            <button
              type="button"
              class="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-pointer"
              title="刷新预览"
              @click="refreshPreview"
            >
              <RefreshCw class="w-4 h-4" :class="{ 'animate-spin': loading }" />
            </button>
            <button
              type="button"
              class="p-1.5 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-pointer"
              @click="store.warehouseDrawerOpen = false"
            >
              <X class="w-4 h-4" />
            </button>
          </div>
        </div>

        <!-- Table Selector Tabs -->
        <div class="px-5 py-3 border-b border-slate-800/80 flex gap-2 overflow-x-auto bg-[#0a101d]">
          <button
            v-for="(tbl, idx) in store.warehouseTables"
            :key="tbl.tableName"
            type="button"
            class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium whitespace-nowrap border transition-colors cursor-pointer"
            :class="
              activeTableIdx === idx
                ? 'bg-sky-500/15 text-sky-300 border-sky-500/40'
                : 'bg-slate-900/80 text-slate-400 hover:text-slate-200 border-slate-800'
            "
            @click="activeTableIdx = idx"
          >
            <Table class="w-3.5 h-3.5" />
            <span>{{ tbl.displayName }}</span>
            <span class="px-1.5 py-0.2 rounded bg-slate-800 text-[10px] text-slate-300">
              {{ tbl.rowCount }}
            </span>
          </button>
        </div>

        <!-- Active Table Details -->
        <div class="flex-1 overflow-y-auto p-5 space-y-5">
          <template v-if="store.warehouseTables[activeTableIdx]">
            <div class="rounded-xl border border-slate-800 bg-[#10192d] p-4 flex flex-wrap items-start justify-between gap-3">
              <div class="space-y-1 flex-1 min-w-[200px]">
                <div class="flex items-center gap-2">
                  <span class="font-mono text-xs px-2 py-0.5 rounded bg-sky-500/15 text-sky-300">
                    {{ store.warehouseTables[activeTableIdx].tableName }}
                  </span>
                  <span class="text-xs text-slate-400">
                    共 {{ store.warehouseTables[activeTableIdx].rowCount }} 条记录
                  </span>
                </div>
                <p class="text-xs text-slate-300 leading-relaxed pt-1">
                  {{ store.warehouseTables[activeTableIdx].description }}
                </p>
              </div>

              <button
                type="button"
                class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 transition-colors cursor-pointer shrink-0"
                @click="askWithTable(store.warehouseTables[activeTableIdx].tableName)"
              >
                <Sparkles class="w-3.5 h-3.5" />
                用此表提问
              </button>
            </div>

            <!-- Columns -->
            <div>
              <h4 class="text-xs font-semibold text-slate-300 mb-2.5">字段 Schema 说明</h4>
              <div class="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div
                  v-for="col in store.warehouseTables[activeTableIdx].columns"
                  :key="col.name"
                  class="px-3 py-2 rounded-lg border border-slate-800/80 bg-[#0b1220] flex items-center justify-between gap-2"
                >
                  <div class="min-w-0">
                    <div class="font-mono text-xs text-sky-300 truncate">{{ col.name }}</div>
                    <div class="text-[11px] text-slate-400 truncate">{{ col.label }}</div>
                  </div>
                  <span class="text-[10px] font-mono px-1.5 py-0.5 rounded bg-slate-800 text-slate-400 shrink-0">
                    {{ col.type }}
                  </span>
                </div>
              </div>
            </div>

            <!-- Sample Data -->
            <div>
              <h4 class="text-xs font-semibold text-slate-300 mb-2.5">样本数据预览（前 6 行）</h4>
              <div class="rounded-xl border border-slate-800 overflow-x-auto bg-[#0a101d]">
                <table class="w-full text-left border-collapse text-xs">
                  <thead class="bg-[#121c33] text-slate-300 border-b border-slate-800">
                    <tr>
                      <th
                        v-for="col in store.warehouseTables[activeTableIdx].columns"
                        :key="col.name"
                        class="px-3 py-2 font-mono font-medium whitespace-nowrap"
                      >
                        {{ col.name }}
                      </th>
                    </tr>
                  </thead>
                  <tbody class="divide-y divide-slate-800/60">
                    <tr
                      v-for="(row, rIdx) in store.warehouseTables[activeTableIdx].sampleRows"
                      :key="rIdx"
                      class="hover:bg-slate-800/40"
                    >
                      <td
                        v-for="col in store.warehouseTables[activeTableIdx].columns"
                        :key="col.name"
                        class="px-3 py-2 whitespace-nowrap text-slate-300"
                      >
                        {{ row[col.name] ?? '-' }}
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </div>
          </template>

          <div v-else class="py-12 text-center text-xs text-slate-500">
            正在加载数仓表结构...
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
