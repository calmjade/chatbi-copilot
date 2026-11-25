<script setup lang="ts">
import { ref } from 'vue';
import { Code2, LayoutDashboard, RefreshCw, Sparkles } from 'lucide-vue-next';
import { useCopilotStore } from '../stores/copilot';
import EChartsCard from './EChartsCard.vue';

const store = useCopilotStore();
const refreshing = ref(false);
const openSqlMap = ref<Record<string, boolean>>({});

async function refreshPins() {
  refreshing.value = true;
  try {
    await store.fetchPins();
    store.showToast('看板数据已刷新');
  } finally {
    refreshing.value = false;
  }
}

function togglePinSql(id: string) {
  openSqlMap.value[id] = !openSqlMap.value[id];
}

function formatDate(iso: string): string {
  try {
    const d = new Date(iso);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  } catch {
    return iso;
  }
}
</script>

<template>
  <div class="flex-1 h-full flex flex-col min-w-0 bg-[#090e1a]">
    <!-- Header -->
    <header class="h-14 pl-14 pr-4 md:px-6 border-b border-slate-800/80 flex items-center justify-between gap-3 bg-[#0b1120]/80 backdrop-blur shrink-0">
      <div class="flex items-center gap-2.5 min-w-0">
        <LayoutDashboard class="w-4 h-4 text-emerald-400 shrink-0" />
        <h2 class="text-sm font-semibold text-slate-100 truncate">高管洞察钉板 · Executive Pinboard</h2>
        <span class="px-2 py-0.5 rounded-full text-[11px] bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
          {{ store.pins.length }} 项指标
        </span>
      </div>

      <div class="flex items-center gap-2">
        <button
          type="button"
          class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800/80 hover:bg-slate-700/80 text-slate-200 border border-slate-700/80 transition-colors cursor-pointer"
          @click="refreshPins"
        >
          <RefreshCw class="w-3.5 h-3.5" :class="{ 'animate-spin': refreshing }" />
          刷新看板
        </button>
        <button
          type="button"
          class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-sky-500 hover:bg-sky-400 text-slate-950 transition-colors cursor-pointer"
          @click="store.activeView = 'workspace'"
        >
          <Sparkles class="w-3.5 h-3.5" />
          返回问数
        </button>
      </div>
    </header>

    <!-- Pinboard Grid -->
    <div class="flex-1 overflow-y-auto p-4 sm:p-6">
      <div v-if="store.pins.length === 0" class="max-w-lg mx-auto mt-16 text-center p-8 rounded-2xl border border-slate-800 bg-[#0d1526]">
        <LayoutDashboard class="w-10 h-10 text-slate-600 mx-auto mb-3" />
        <h3 class="text-base font-semibold text-slate-200">洞察钉板暂无图表</h3>
        <p class="text-xs text-slate-400 mt-2 leading-relaxed">
          前往「问数工作台」发起自然语言分析，点击图表右上角的「钉到看板」即可永久沉淀到此处。
        </p>
        <button
          type="button"
          class="mt-4 px-4 py-2 rounded-lg text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 transition-colors cursor-pointer"
          @click="store.activeView = 'workspace'"
        >
          立即前往问数
        </button>
      </div>

      <div v-else class="max-w-7xl mx-auto grid grid-cols-1 xl:grid-cols-2 gap-5">
        <div
          v-for="pin in store.pins"
          :key="pin.id"
          class="rounded-2xl border border-slate-800/90 bg-[#0b1220] p-4 space-y-3 shadow-lg shadow-black/20"
        >
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <div class="text-xs text-sky-400 font-medium truncate">问数问题：{{ pin.question }}</div>
              <div class="text-[11px] text-slate-500 mt-0.5">钉选时间：{{ formatDate(pin.createdAt) }}</div>
            </div>
            <button
              v-if="pin.sql"
              type="button"
              class="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] bg-slate-800/80 hover:bg-slate-700 text-slate-300 border border-slate-700/70 transition-colors cursor-pointer shrink-0"
              @click="togglePinSql(pin.id)"
            >
              <Code2 class="w-3 h-3 text-sky-400" />
              {{ openSqlMap[pin.id] ? '收起 SQL' : '查看 SQL' }}
            </button>
          </div>

          <pre
            v-if="openSqlMap[pin.id] && pin.sql"
            class="px-3 py-2 rounded-lg text-[11px] font-mono text-sky-200 bg-[#070b14] border border-slate-800 overflow-x-auto whitespace-pre-wrap"
          >{{ pin.sql }}</pre>

          <EChartsCard
            :chart="{
              chartType: pin.chartType,
              title: pin.title,
              option: pin.option,
              columns: pin.table?.columns || [],
              rows: pin.table?.rows || [],
            }"
            :pinnable="false"
            :removable="true"
            height-class="h-64"
            @remove="store.deletePin(pin.id)"
          />

          <p v-if="pin.summary" class="text-xs text-slate-400 leading-relaxed line-clamp-3">
            {{ pin.summary.replace(/[#*`>-]/g, ' ').replace(/\s+/g, ' ').trim() }}
          </p>
        </div>
      </div>
    </div>
  </div>
</template>
