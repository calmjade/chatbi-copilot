<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as echarts from 'echarts';
import {
  BarChart2,
  Check,
  LineChart,
  PieChart,
  Pin,
  Table2,
  Trash2,
} from 'lucide-vue-next';
import type { ChartKind, ChartPayload } from '../types/chatbi';

const props = withDefaults(
  defineProps<{
    chart: ChartPayload;
    question?: string;
    sql?: string;
    summary?: string;
    pinnable?: boolean;
    removable?: boolean;
    heightClass?: string;
  }>(),
  {
    question: '',
    sql: '',
    summary: '',
    pinnable: true,
    removable: false,
    heightClass: 'h-72',
  }
);

const emit = defineEmits<{
  pin: [payload: { chartType: ChartKind; option: Record<string, unknown> }];
  remove: [];
}>();

const PALETTE = ['#38bdf8', '#34d399', '#a78bfa', '#fbbf24', '#f87171', '#fb7185'];

const activeType = ref<ChartKind>(props.chart.chartType || 'bar');
const justPinned = ref(false);
const chartContainer = ref<HTMLDivElement | null>(null);

let chartInstance: echarts.ECharts | null = null;
let resizeObserver: ResizeObserver | null = null;

watch(
  () => props.chart.chartType,
  (nextType) => {
    if (nextType) activeType.value = nextType;
  }
);

const chartTabs: Array<{ key: ChartKind; label: string; icon: typeof BarChart2 }> = [
  { key: 'bar', label: '柱状图', icon: BarChart2 },
  { key: 'line', label: '折线图', icon: LineChart },
  { key: 'pie', label: '饼图', icon: PieChart },
  { key: 'table', label: '明细表', icon: Table2 },
];

/** Detect numeric columns in query rows for dynamic chart-type switching */
const numericColumns = computed(() => {
  const cols = props.chart.columns || [];
  const rows = props.chart.rows || [];
  if (cols.length <= 1 || rows.length === 0) return [];
  const labelCol = cols[0];
  return cols.slice(1).filter((col) => {
    if (col === labelCol) return false;
    return rows.some((r) => typeof r[col] === 'number' || (typeof r[col] === 'string' && r[col] !== '' && !Number.isNaN(Number(r[col]))));
  });
});

/** Build ECharts option for the currently selected chart type */
const resolvedOption = computed<Record<string, unknown>>(() => {
  const rawOption = props.chart.option || {};
  const rows = props.chart.rows || [];
  const cols = props.chart.columns || [];

  // If user keeps the server-generated chartType and option is present, reuse it directly
  if (activeType.value === props.chart.chartType && Object.keys(rawOption).length > 0 && activeType.value !== 'table') {
    return rawOption;
  }

  if (rows.length === 0 || cols.length === 0) {
    return rawOption;
  }

  const xCol = cols[0];
  const xData = rows.map((r) => String(r[xCol] ?? '-'));
  const metricCols = numericColumns.value.slice(0, 3);

  // Recover friendly series names if server option already defined them
  const origSeries = Array.isArray((rawOption as { series?: unknown[] }).series)
    ? ((rawOption as { series: Array<{ name?: string }> }).series)
    : [];

  if (activeType.value === 'pie') {
    const primaryKey = metricCols[0] || cols[1] || xCol;
    const primaryName = origSeries[0]?.name || primaryKey;
    return {
      tooltip: { trigger: 'item', formatter: '{b}: {c} ({d}%)' },
      legend: { bottom: 0, textStyle: { color: '#94a3b8' } },
      series: [
        {
          name: primaryName,
          type: 'pie',
          radius: ['42%', '70%'],
          center: ['50%', '45%'],
          itemStyle: { borderRadius: 6, borderColor: '#0f172a', borderWidth: 2 },
          label: { color: '#e2e8f0', formatter: '{b}\n{d}%' },
          data: rows.map((r, idx) => ({
            name: String(r[xCol] ?? '-'),
            value: Number(r[primaryKey] ?? 0),
            itemStyle: { color: PALETTE[idx % PALETTE.length] },
          })),
        },
      ],
    };
  }

  const targetSeriesType = activeType.value === 'line' ? 'line' : 'bar';
  const activeMetrics = metricCols.length > 0 ? metricCols : [cols[1] || xCol];

  return {
    tooltip: { trigger: 'axis' },
    legend: {
      data: activeMetrics.map((k, idx) => origSeries[idx]?.name || k),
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
      axisLabel: { color: '#94a3b8' },
      splitLine: { lineStyle: { color: 'rgba(148, 163, 184, 0.14)' } },
    },
    series: activeMetrics.map((key, idx) => ({
      name: origSeries[idx]?.name || key,
      type: targetSeriesType,
      smooth: targetSeriesType === 'line',
      data: rows.map((r) => Number(r[key] ?? 0)),
      itemStyle: {
        color: PALETTE[idx % PALETTE.length],
        ...(targetSeriesType === 'bar' ? { borderRadius: [4, 4, 0, 0] } : {}),
      },
    })),
  };
});

async function renderChart() {
  if (activeType.value === 'table') {
    if (chartInstance) {
      chartInstance.dispose();
      chartInstance = null;
    }
    return;
  }

  await nextTick();
  if (!chartContainer.value) return;

  if (!chartInstance) {
    chartInstance = echarts.init(chartContainer.value);
    resizeObserver = new ResizeObserver(() => {
      chartInstance?.resize();
    });
    resizeObserver.observe(chartContainer.value);
  }

  chartInstance.setOption(resolvedOption.value, true);
}

onMounted(() => {
  void renderChart();
});

watch(
  [activeType, resolvedOption],
  () => {
    void renderChart();
  },
  { deep: true }
);

onBeforeUnmount(() => {
  resizeObserver?.disconnect();
  resizeObserver = null;
  if (chartInstance) {
    chartInstance.dispose();
    chartInstance = null;
  }
});

function handlePin() {
  if (justPinned.value) return;
  const exportType: ChartKind = activeType.value === 'table' ? (props.chart.chartType || 'bar') : activeType.value;
  emit('pin', {
    chartType: exportType,
    option: resolvedOption.value,
  });
  justPinned.value = true;
  setTimeout(() => {
    justPinned.value = false;
  }, 2200);
}

function formatCell(val: unknown): string {
  if (val === null || val === undefined) return '-';
  if (typeof val === 'number') {
    return Number.isInteger(val) ? val.toLocaleString('zh-CN') : val.toLocaleString('zh-CN', { maximumFractionDigits: 2 });
  }
  return String(val);
}
</script>

<template>
  <div class="rounded-xl border border-slate-800/90 bg-[#0d1526] overflow-hidden shadow-lg shadow-black/20">
    <!-- Toolbar -->
    <div class="px-4 py-2.5 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-2 bg-[#111b30]/80">
      <div class="min-w-0 flex items-center gap-2">
        <span class="w-2 h-2 rounded-full bg-sky-400 shrink-0" />
        <h4 class="text-xs sm:text-sm font-semibold text-slate-100 truncate">
          {{ chart.title || '数据可视化洞察' }}
        </h4>
        <span class="text-[11px] text-slate-400 shrink-0">({{ chart.rows?.length || 0 }} 行)</span>
      </div>

      <div class="flex items-center gap-1.5">
        <!-- Chart Type Switcher -->
        <div class="inline-flex items-center p-0.5 rounded-lg bg-slate-900/90 border border-slate-800">
          <button
            v-for="tab in chartTabs"
            :key="tab.key"
            type="button"
            class="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-medium transition-colors cursor-pointer"
            :class="
              activeType === tab.key
                ? 'bg-sky-500/20 text-sky-300 border border-sky-500/30'
                : 'text-slate-400 hover:text-slate-200 border border-transparent'
            "
            @click="activeType = tab.key"
          >
            <component :is="tab.icon" class="w-3.5 h-3.5" />
            <span class="hidden sm:inline">{{ tab.label }}</span>
          </button>
        </div>

        <!-- Pin Button -->
        <button
          v-if="pinnable"
          type="button"
          class="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors cursor-pointer"
          :class="
            justPinned
              ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/40'
              : 'bg-slate-800/80 hover:bg-emerald-500/15 text-slate-200 hover:text-emerald-300 border-slate-700 hover:border-emerald-500/35'
          "
          @click="handlePin"
        >
          <Check v-if="justPinned" class="w-3.5 h-3.5" />
          <Pin v-else class="w-3.5 h-3.5" />
          <span>{{ justPinned ? '已钉选' : '钉到看板' }}</span>
        </button>

        <!-- Remove Button (Pinboard mode) -->
        <button
          v-if="removable"
          type="button"
          title="移出看板"
          class="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-medium bg-slate-800/80 hover:bg-rose-500/15 text-slate-400 hover:text-rose-300 border border-slate-700 hover:border-rose-500/35 transition-colors cursor-pointer"
          @click="emit('remove')"
        >
          <Trash2 class="w-3.5 h-3.5" />
          <span class="hidden sm:inline">移除</span>
        </button>
      </div>
    </div>

    <!-- Chart or Table Body -->
    <div v-if="activeType !== 'table'" class="p-3">
      <div ref="chartContainer" class="w-full" :class="heightClass" />
    </div>

    <div v-else class="max-h-72 overflow-auto">
      <table class="w-full text-left border-collapse text-xs">
        <thead class="sticky top-0 bg-[#131e36] text-slate-300 border-b border-slate-800">
          <tr>
            <th
              v-for="col in chart.columns"
              :key="col"
              class="px-3.5 py-2.5 font-semibold whitespace-nowrap"
            >
              {{ col }}
            </th>
          </tr>
        </thead>
        <tbody class="divide-y divide-slate-800/60">
          <tr
            v-for="(row, rIdx) in chart.rows"
            :key="rIdx"
            class="hover:bg-slate-800/40 transition-colors"
          >
            <td
              v-for="col in chart.columns"
              :key="col"
              class="px-3.5 py-2 whitespace-nowrap text-slate-300"
              :class="{ 'font-mono text-sky-300': typeof row[col] === 'number' }"
            >
              {{ formatCell(row[col]) }}
            </td>
          </tr>
          <tr v-if="!chart.rows || chart.rows.length === 0">
            <td :colspan="Math.max(1, chart.columns?.length || 1)" class="px-4 py-6 text-center text-slate-500">
              暂无查询数据
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>
