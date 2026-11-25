<script setup lang="ts">
import { nextTick, ref, watch } from 'vue';
import {
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Code2,
  Copy,
  Database,
  Loader2,
  Send,
  Sparkles,
  User,
} from 'lucide-vue-next';
import { useCopilotStore } from '../stores/copilot';
import type { ChartKind } from '../types/chatbi';
import { renderNarrativeHtml } from '../utils/formatMarkdown';
import EChartsCard from './EChartsCard.vue';

const store = useCopilotStore();

const promptInput = ref('');
const streamScrollEl = ref<HTMLDivElement | null>(null);
const expandedSqlIds = ref<Record<string, boolean>>({});
const copiedSqlId = ref<string>('');

const presetPrompts = [
  {
    tag: '经营趋势',
    text: '分析 2026 全年月度营收与毛利趋势',
  },
  {
    tag: '区域对比',
    text: '对比华东、华北、华南、西南四大区营收表现',
  },
  {
    tag: '品类结构',
    text: '拆解各产品品类的营收占比与毛利结构',
  },
  {
    tag: '供应风险',
    text: '排查中高风险供应商的准时交付率与缺陷率',
  },
  {
    tag: '库存预警',
    text: '查看当前严重缺货与低库存预警 SKU 清单',
  },
  {
    tag: '高潜增长',
    text: '分析 2026 下半年 AI助手 品类月度增长趋势',
  },
];

function scrollToBottom() {
  void nextTick(() => {
    if (streamScrollEl.value) {
      streamScrollEl.value.scrollTop = streamScrollEl.value.scrollHeight;
    }
  });
}

watch(
  () => [
    store.messages.length,
    store.messages[store.messages.length - 1]?.content,
    store.messages[store.messages.length - 1]?.steps?.length,
    store.messages[store.messages.length - 1]?.chart,
  ],
  () => {
    scrollToBottom();
  }
);

function toggleSql(msgId: string) {
  expandedSqlIds.value[msgId] = !expandedSqlIds.value[msgId];
}

async function copySql(msgId: string, sql: string) {
  try {
    await navigator.clipboard.writeText(sql);
    copiedSqlId.value = msgId;
    setTimeout(() => {
      if (copiedSqlId.value === msgId) copiedSqlId.value = '';
    }, 1800);
  } catch {
    store.showToast('复制 SQL 失败，请手动复制');
  }
}

function getPrecedingQuestion(index: number): string {
  for (let i = index - 1; i >= 0; i--) {
    if (store.messages[i]?.role === 'user') {
      return store.messages[i].content;
    }
  }
  return '';
}

async function submitPrompt(text?: string) {
  const q = (text ?? promptInput.value).trim();
  if (!q || store.isStreaming) return;
  if (!text) promptInput.value = '';
  await store.sendPrompt(q);
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    void submitPrompt();
  }
}

async function handlePin(
  index: number,
  msg: (typeof store.messages)[number],
  override: { chartType: ChartKind; option: Record<string, unknown> }
) {
  if (!msg.chart) return;
  await store.pinChart({
    title: msg.chart.title,
    question: getPrecedingQuestion(index) || msg.chart.title,
    sql: msg.sql || '',
    chart: {
      ...msg.chart,
      chartType: override.chartType,
      option: override.option,
    },
    summary: msg.content,
  });
}
</script>

<template>
  <div class="flex-1 h-full flex flex-col min-w-0 bg-[#090e1a]">
    <!-- Top Header -->
    <header class="h-14 pl-14 pr-4 md:px-6 border-b border-slate-800/80 flex items-center justify-between gap-3 bg-[#0b1120]/80 backdrop-blur shrink-0">
      <div class="min-w-0 flex items-center gap-2.5">
        <span class="text-sm font-semibold text-slate-100 truncate">
          {{ store.sessions.find((s) => s.id === store.activeSessionId)?.title || '智能问数工作台' }}
        </span>
        <span
          class="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] border"
          :class="
            store.llmSettings.apiKey
              ? 'bg-violet-500/15 text-violet-300 border-violet-500/30'
              : 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25'
          "
        >
          <Sparkles class="w-3 h-3" />
          {{ store.llmSettings.apiKey ? `LLM (${store.llmSettings.model})` : '确定性中文 NL2SQL + SQLite' }}
        </span>
      </div>

      <button
        type="button"
        class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium bg-slate-800/80 hover:bg-slate-700/80 text-slate-200 border border-slate-700/80 transition-colors cursor-pointer shrink-0"
        @click="
          store.warehouseDrawerOpen = true;
          if (store.warehouseTables.length === 0) store.fetchWarehousePreview();
        "
      >
        <Database class="w-3.5 h-3.5 text-sky-400" />
        数仓 Schema
      </button>
    </header>

    <!-- Scrollable Stream Area -->
    <div ref="streamScrollEl" class="flex-1 overflow-y-auto px-4 sm:px-8 py-6">
      <!-- Welcome / Empty State -->
      <div v-if="store.messages.length === 0" class="max-w-4xl mx-auto pt-4 sm:pt-10 pb-8">
        <div class="text-center mb-8">
          <div class="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-sky-500/10 border border-sky-500/25 text-sky-300 text-xs mb-4">
            <Sparkles class="w-3.5 h-3.5" />
            零配置开箱可用 · 真实 SQLite 分析数仓 · SSE 全链路流式洞察
          </div>
          <h2 class="text-2xl sm:text-3xl font-bold text-slate-100 tracking-tight">
            用自然语言直接向企业数仓提问
          </h2>
          <p class="text-sm text-slate-400 mt-2.5 max-w-2xl mx-auto leading-relaxed">
            输入中文业务问题，自动完成维度识别、只读 SQL 生成、真实查库计算、分析师流式结论与交互式 ECharts 图表渲染，并支持一键钉选至高管洞察看板。
          </p>
        </div>

        <div class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          <button
            v-for="item in presetPrompts"
            :key="item.text"
            type="button"
            class="group text-left p-4 rounded-xl border border-slate-800 bg-[#0e1729] hover:bg-[#132038] hover:border-sky-500/40 transition-all cursor-pointer"
            @click="submitPrompt(item.text)"
          >
            <div class="flex items-center justify-between mb-1.5">
              <span class="px-2 py-0.5 rounded text-[10px] font-medium bg-sky-500/15 text-sky-300">
                {{ item.tag }}
              </span>
              <Send class="w-3.5 h-3.5 text-slate-600 group-hover:text-sky-400 transition-colors" />
            </div>
            <p class="text-xs sm:text-sm text-slate-200 font-medium leading-snug">
              {{ item.text }}
            </p>
          </button>
        </div>
      </div>

      <!-- Conversational Stream -->
      <div v-else class="max-w-4xl mx-auto space-y-6 pb-4">
        <div
          v-for="(msg, idx) in store.messages"
          :key="msg.id"
          class="flex gap-3 sm:gap-4"
          :class="msg.role === 'user' ? 'justify-end' : 'justify-start'"
        >
          <!-- Assistant Avatar -->
          <div
            v-if="msg.role === 'assistant'"
            class="w-8 h-8 rounded-lg bg-gradient-to-br from-sky-500/25 to-emerald-500/20 border border-sky-400/30 flex items-center justify-center text-sky-300 shrink-0 mt-0.5"
          >
            <Bot class="w-4 h-4" />
          </div>

          <!-- User Message -->
          <div
            v-if="msg.role === 'user'"
            class="max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-tr-sm px-4 py-2.5 bg-sky-500/20 border border-sky-500/35 text-slate-100 text-sm leading-relaxed"
          >
            {{ msg.content }}
          </div>

          <!-- Assistant Message -->
          <div v-else class="flex-1 min-w-0 space-y-3">
            <!-- Reasoning Steps -->
            <div
              v-if="msg.steps && msg.steps.length > 0"
              class="rounded-xl border border-slate-800/80 bg-[#0d1424]/90 px-3.5 py-2.5 space-y-1.5"
            >
              <div class="flex items-center gap-2 text-[11px] font-medium text-slate-400">
                <Loader2 v-if="msg.streaming && !msg.chart" class="w-3.5 h-3.5 text-sky-400 animate-spin" />
                <Sparkles v-else class="w-3.5 h-3.5 text-emerald-400" />
                <span>{{ msg.streaming && !msg.chart ? '正在流式推理与查询数仓...' : '推理链路已完成' }}</span>
              </div>
              <div class="space-y-1 pl-1">
                <div
                  v-for="(step, sIdx) in msg.steps"
                  :key="sIdx"
                  class="flex items-start gap-2 text-xs text-slate-300"
                >
                  <span class="w-1.5 h-1.5 rounded-full bg-sky-400/80 mt-1.5 shrink-0" />
                  <span>{{ step }}</span>
                </div>
              </div>
            </div>

            <!-- Collapsible SQL Panel -->
            <div
              v-if="msg.sql"
              class="rounded-xl border border-slate-800/90 bg-[#0c1322] overflow-hidden"
            >
              <div
                class="px-3.5 py-2 flex items-center justify-between gap-2 cursor-pointer hover:bg-slate-800/40 transition-colors"
                @click="toggleSql(msg.id)"
              >
                <div class="flex items-center gap-2 min-w-0 text-xs">
                  <component
                    :is="expandedSqlIds[msg.id] ? ChevronDown : ChevronRight"
                    class="w-3.5 h-3.5 text-slate-400 shrink-0"
                  />
                  <Code2 class="w-3.5 h-3.5 text-sky-400 shrink-0" />
                  <span class="font-medium text-slate-200">生成的只读 SQL</span>
                  <span
                    v-if="msg.table"
                    class="px-1.5 py-0.5 rounded text-[10px] font-mono bg-slate-800 text-sky-300 truncate"
                  >
                    {{ msg.table }}
                  </span>
                  <span
                    v-if="msg.engine"
                    class="hidden sm:inline px-1.5 py-0.5 rounded text-[10px] bg-emerald-500/15 text-emerald-300"
                  >
                    {{ msg.engine === 'llm' ? 'LLM引擎' : '确定性引擎' }}
                  </span>
                </div>

                <button
                  type="button"
                  class="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] text-slate-400 hover:text-slate-100 hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                  @click.stop="copySql(msg.id, msg.sql)"
                >
                  <Check v-if="copiedSqlId === msg.id" class="w-3 h-3 text-emerald-400" />
                  <Copy v-else class="w-3 h-3" />
                  <span>{{ copiedSqlId === msg.id ? '已复制' : '复制' }}</span>
                </button>
              </div>

              <pre
                v-if="expandedSqlIds[msg.id]"
                class="px-4 py-3 text-xs font-mono text-sky-200 bg-[#080d18] border-t border-slate-800/80 overflow-x-auto whitespace-pre-wrap leading-relaxed"
              >{{ msg.sql }}</pre>
            </div>

            <!-- Narrative Analysis -->
            <div
              v-if="msg.content"
              class="rounded-xl border border-slate-800/80 bg-[#0e1628] px-4 py-3.5"
            >
              <div class="narrative-md" v-html="renderNarrativeHtml(msg.content)" />
              <span
                v-if="msg.streaming"
                class="inline-block w-1.5 h-4 bg-sky-400 animate-pulse align-middle ml-1 rounded-sm"
              />
            </div>

            <!-- Interactive Chart Card -->
            <EChartsCard
              v-if="msg.chart"
              :chart="msg.chart"
              :question="getPrecedingQuestion(idx)"
              :sql="msg.sql"
              :summary="msg.content"
              @pin="(payload) => handlePin(idx, msg, payload)"
            />
          </div>

          <!-- User Avatar -->
          <div
            v-if="msg.role === 'user'"
            class="w-8 h-8 rounded-lg bg-slate-800 border border-slate-700 flex items-center justify-center text-slate-300 shrink-0 mt-0.5"
          >
            <User class="w-4 h-4" />
          </div>
        </div>
      </div>
    </div>

    <!-- Bottom Prompt Input Bar -->
    <div class="px-4 sm:px-8 py-3.5 border-t border-slate-800/80 bg-[#0b1120]/90 backdrop-blur shrink-0">
      <div class="max-w-4xl mx-auto">
        <!-- Quick suggestion chips when chatting -->
        <div v-if="store.messages.length > 0" class="flex items-center gap-1.5 overflow-x-auto pb-2.5">
          <button
            v-for="item in presetPrompts.slice(0, 4)"
            :key="item.tag"
            type="button"
            :disabled="store.isStreaming"
            class="px-2.5 py-1 rounded-full text-[11px] bg-slate-800/80 hover:bg-slate-700/80 text-slate-300 border border-slate-700/70 whitespace-nowrap transition-colors cursor-pointer disabled:opacity-50"
            @click="submitPrompt(item.text)"
          >
            {{ item.tag }}：{{ item.text.slice(0, 14) }}…
          </button>
        </div>

        <div class="flex items-end gap-2.5 rounded-xl border border-slate-700/90 bg-[#0f172a] px-3.5 py-2.5 focus-within:border-sky-500/60 transition-colors">
          <textarea
            v-model="promptInput"
            rows="1"
            placeholder="输入业务问题，例如：分析各产品品类的营收占比与毛利结构，按 Enter 发送..."
            class="flex-1 bg-transparent text-sm text-slate-100 placeholder-slate-500 resize-none outline-none max-h-32 leading-relaxed"
            :disabled="store.isStreaming"
            @keydown="handleKeydown"
          />
          <button
            type="button"
            :disabled="store.isStreaming || !promptInput.trim()"
            class="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-semibold bg-sky-500 hover:bg-sky-400 disabled:bg-slate-800 disabled:text-slate-500 text-slate-950 transition-colors cursor-pointer shrink-0"
            @click="submitPrompt()"
          >
            <Loader2 v-if="store.isStreaming" class="w-4 h-4 animate-spin" />
            <Send v-else class="w-4 h-4" />
            <span>{{ store.isStreaming ? '分析中' : '提问' }}</span>
          </button>
        </div>
      </div>
    </div>
  </div>
</template>
