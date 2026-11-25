<script setup lang="ts">
import { computed } from 'vue';
import {
  BarChart3,
  Cpu,
  Database,
  LayoutDashboard,
  MessageSquarePlus,
  MessagesSquare,
  Pin,
  Sparkles,
  Trash2,
} from 'lucide-vue-next';
import { useCopilotStore } from '../stores/copilot';

const emit = defineEmits<{
  closeMobile: [];
}>();

const store = useCopilotStore();

const hasLlmKey = computed(() => Boolean(store.llmSettings.apiKey.trim()));

function formatTime(iso: string): string {
  try {
    const d = new Date(iso);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return `${mm}-${dd} ${hh}:${mi}`;
  } catch {
    return '';
  }
}

async function handleNewChat() {
  await store.createSession('新问数对话');
  emit('closeMobile');
}

async function handleSelectSession(id: string) {
  await store.selectSession(id);
  emit('closeMobile');
}

function openWarehouse() {
  store.warehouseDrawerOpen = true;
  if (store.warehouseTables.length === 0) {
    void store.fetchWarehousePreview();
  }
  emit('closeMobile');
}

function openSettings() {
  store.settingsModalOpen = true;
  emit('closeMobile');
}

function switchView(view: 'workspace' | 'pinboard') {
  store.activeView = view;
  if (view === 'pinboard') {
    void store.fetchPins();
  }
  emit('closeMobile');
}
</script>

<template>
  <aside class="w-72 h-full flex flex-col bg-[#0d1424] border-r border-slate-800/80 select-none">
    <!-- Brand -->
    <div class="px-4 py-4 border-b border-slate-800/80 flex items-center gap-3">
      <div class="w-9 h-9 rounded-xl bg-gradient-to-br from-sky-500/25 to-emerald-500/20 border border-sky-400/30 flex items-center justify-center text-sky-300 shadow-inner">
        <BarChart3 class="w-5 h-5" />
      </div>
      <div class="min-w-0">
        <div class="flex items-center gap-1.5">
          <h1 class="text-sm font-semibold text-slate-100 tracking-wide truncate">智问数舱</h1>
          <span class="px-1.5 py-0.5 text-[10px] font-medium rounded bg-sky-500/15 text-sky-300 border border-sky-500/25">
            Copilot
          </span>
        </div>
        <p class="text-[11px] text-slate-400 truncate">AI 自然语言流式问数台</p>
      </div>
    </div>

    <!-- Primary Nav -->
    <div class="p-3 space-y-1.5 border-b border-slate-800/70">
      <button
        type="button"
        class="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer"
        :class="
          store.activeView === 'workspace'
            ? 'bg-sky-500/15 text-sky-300 border border-sky-500/30'
            : 'text-slate-300 hover:bg-slate-800/60 border border-transparent'
        "
        @click="switchView('workspace')"
      >
        <span class="flex items-center gap-2">
          <Sparkles class="w-4 h-4" />
          问数工作台
        </span>
        <span class="text-[10px] px-1.5 py-0.5 rounded bg-slate-800/90 text-slate-400">SSE</span>
      </button>

      <button
        type="button"
        class="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium transition-colors cursor-pointer"
        :class="
          store.activeView === 'pinboard'
            ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
            : 'text-slate-300 hover:bg-slate-800/60 border border-transparent'
        "
        @click="switchView('pinboard')"
      >
        <span class="flex items-center gap-2">
          <LayoutDashboard class="w-4 h-4" />
          高管洞察钉板
        </span>
        <span
          class="inline-flex items-center gap-1 text-[10px] px-1.5 py-0.5 rounded-full"
          :class="
            store.pins.length > 0
              ? 'bg-emerald-500/20 text-emerald-300'
              : 'bg-slate-800 text-slate-400'
          "
        >
          <Pin class="w-2.5 h-2.5" />
          {{ store.pins.length }}
        </span>
      </button>

      <button
        type="button"
        class="w-full flex items-center justify-center gap-2 mt-1 px-3 py-2 rounded-lg text-xs font-medium bg-sky-500 hover:bg-sky-400 text-slate-950 transition-colors cursor-pointer shadow-sm"
        @click="handleNewChat"
      >
        <MessageSquarePlus class="w-4 h-4" />
        新建问数对话
      </button>
    </div>

    <!-- Session List -->
    <div class="flex-1 overflow-y-auto px-2.5 py-3">
      <div class="px-2 pb-2 flex items-center justify-between text-[11px] font-medium text-slate-400">
        <span>历史会话 ({{ store.sessions.length }})</span>
      </div>

      <div v-if="store.sessions.length === 0" class="px-3 py-6 text-center text-xs text-slate-500">
        暂无历史会话，点击上方按钮或直接提问开启分析
      </div>

      <div class="space-y-1">
        <div
          v-for="session in store.sessions"
          :key="session.id"
          class="group flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs cursor-pointer transition-colors"
          :class="
            store.activeSessionId === session.id && store.activeView === 'workspace'
              ? 'bg-slate-800/90 text-slate-100 border border-slate-700/80'
              : 'text-slate-400 hover:bg-slate-800/45 hover:text-slate-200 border border-transparent'
          "
          @click="handleSelectSession(session.id)"
        >
          <MessagesSquare class="w-3.5 h-3.5 shrink-0 text-slate-500 group-hover:text-sky-400" />
          <div class="min-w-0 flex-1">
            <div class="truncate font-medium">{{ session.title }}</div>
            <div class="text-[10px] text-slate-500 mt-0.5">{{ formatTime(session.updated_at) }}</div>
          </div>
          <button
            type="button"
            title="删除会话"
            class="opacity-0 group-hover:opacity-100 p-1 rounded hover:bg-rose-500/20 text-slate-500 hover:text-rose-300 transition-all cursor-pointer"
            @click.stop="store.deleteSession(session.id)"
          >
            <Trash2 class="w-3.5 h-3.5" />
          </button>
        </div>
      </div>
    </div>

    <!-- Bottom Controls -->
    <div class="p-3 border-t border-slate-800/80 space-y-1.5 bg-[#0b1120]/70">
      <button
        type="button"
        class="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs text-slate-300 hover:bg-slate-800/70 transition-colors cursor-pointer"
        @click="openWarehouse"
      >
        <span class="flex items-center gap-2">
          <Database class="w-4 h-4 text-sky-400" />
          分析型数仓模型
        </span>
        <span class="text-[10px] text-slate-400">{{ store.warehouseTables.length || 3 }} 张表</span>
      </button>

      <button
        type="button"
        class="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs text-slate-300 hover:bg-slate-800/70 transition-colors cursor-pointer"
        @click="openSettings"
      >
        <span class="flex items-center gap-2">
          <Cpu class="w-4 h-4 text-emerald-400" />
          NL2SQL 引擎设置
        </span>
        <span
          class="text-[10px] px-1.5 py-0.5 rounded"
          :class="hasLlmKey ? 'bg-violet-500/20 text-violet-300' : 'bg-emerald-500/15 text-emerald-300'"
        >
          {{ hasLlmKey ? 'LLM增强' : '内置引擎' }}
        </span>
      </button>

      <div class="pt-1 px-2 flex items-center justify-between text-[10px] text-slate-500">
        <span>曹杰 (calmjade)</span>
        <span>MIT · Port 8093</span>
      </div>
    </div>
  </aside>
</template>
