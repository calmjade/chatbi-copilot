<script setup lang="ts">
import { reactive, ref, watch } from 'vue';
import { Cpu, Eye, EyeOff, RotateCcw, X } from 'lucide-vue-next';
import { useCopilotStore } from '../stores/copilot';

const store = useCopilotStore();

const showKey = ref(false);
const form = reactive({
  apiKey: store.llmSettings.apiKey,
  baseUrl: store.llmSettings.baseUrl,
  model: store.llmSettings.model,
});

watch(
  () => store.settingsModalOpen,
  (open) => {
    if (open) {
      form.apiKey = store.llmSettings.apiKey;
      form.baseUrl = store.llmSettings.baseUrl || 'https://api.openai.com/v1';
      form.model = store.llmSettings.model || 'gpt-4o-mini';
    }
  }
);

function resetToBuiltIn() {
  form.apiKey = '';
  form.baseUrl = 'https://api.openai.com/v1';
  form.model = 'gpt-4o-mini';
  store.saveLlmSettings({ ...form });
  store.settingsModalOpen = false;
}

function handleSave() {
  store.saveLlmSettings({
    apiKey: form.apiKey.trim(),
    baseUrl: form.baseUrl.trim() || 'https://api.openai.com/v1',
    model: form.model.trim() || 'gpt-4o-mini',
  });
  store.settingsModalOpen = false;
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="store.settingsModalOpen"
      class="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/65 backdrop-blur-sm"
      @click.self="store.settingsModalOpen = false"
    >
      <div class="w-full max-w-md rounded-2xl border border-slate-800 bg-[#0d1424] shadow-2xl overflow-hidden">
        <div class="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
          <div class="flex items-center gap-2">
            <Cpu class="w-4 h-4 text-emerald-400" />
            <h3 class="text-sm font-semibold text-slate-100">NL2SQL 引擎与大模型配置</h3>
          </div>
          <button
            type="button"
            class="p-1 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-slate-800 cursor-pointer"
            @click="store.settingsModalOpen = false"
          >
            <X class="w-4 h-4" />
          </button>
        </div>

        <div class="p-5 space-y-4">
          <div class="p-3 rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-xs text-emerald-200 leading-relaxed">
            <strong>零配置开箱可用：</strong>留空 API Key 时默认使用内置「确定性中文语义 NL2SQL 引擎」；填入 OpenAI 兼容 Key 后可开启大模型自由 SQL 扩展，并在异常时自动降级兜底。
          </div>

          <div class="space-y-1.5">
            <label class="block text-xs font-medium text-slate-300">API Key（可选）</label>
            <div class="flex items-center rounded-lg border border-slate-700 bg-[#090e1a] px-3">
              <input
                v-model="form.apiKey"
                :type="showKey ? 'text' : 'password'"
                placeholder="sk-...（留空即使用内置确定性引擎）"
                class="flex-1 py-2 bg-transparent text-xs text-slate-100 placeholder-slate-500 outline-none"
              />
              <button
                type="button"
                class="text-slate-400 hover:text-slate-200 p-1 cursor-pointer"
                @click="showKey = !showKey"
              >
                <EyeOff v-if="showKey" class="w-3.5 h-3.5" />
                <Eye v-else class="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div class="space-y-1.5">
            <label class="block text-xs font-medium text-slate-300">Base URL</label>
            <input
              v-model="form.baseUrl"
              type="text"
              placeholder="https://api.openai.com/v1"
              class="w-full px-3 py-2 rounded-lg border border-slate-700 bg-[#090e1a] text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-sky-500"
            />
          </div>

          <div class="space-y-1.5">
            <label class="block text-xs font-medium text-slate-300">模型名称 (Model)</label>
            <input
              v-model="form.model"
              type="text"
              placeholder="gpt-4o-mini"
              class="w-full px-3 py-2 rounded-lg border border-slate-700 bg-[#090e1a] text-xs text-slate-100 placeholder-slate-500 outline-none focus:border-sky-500"
            />
          </div>
        </div>

        <div class="px-5 py-3.5 border-t border-slate-800 bg-[#0a101d] flex items-center justify-between gap-2">
          <button
            type="button"
            class="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs text-slate-300 hover:bg-slate-800 border border-slate-700 cursor-pointer"
            @click="resetToBuiltIn"
          >
            <RotateCcw class="w-3.5 h-3.5" />
            恢复内置引擎
          </button>

          <div class="flex items-center gap-2">
            <button
              type="button"
              class="px-3 py-1.5 rounded-lg text-xs text-slate-400 hover:text-slate-200 cursor-pointer"
              @click="store.settingsModalOpen = false"
            >
              取消
            </button>
            <button
              type="button"
              class="px-4 py-1.5 rounded-lg text-xs font-semibold bg-sky-500 hover:bg-sky-400 text-slate-950 cursor-pointer"
              @click="handleSave"
            >
              保存配置
            </button>
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
