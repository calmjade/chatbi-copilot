import { defineStore } from 'pinia';
import { ref } from 'vue';
import type {
  ChartPayload,
  ChatMessage,
  ChatSession,
  LlmSettings,
  PinnedInsight,
  TableSchemaInfo,
} from '../types/chatbi';

const LLM_STORAGE_KEY = 'chatbi_copilot_llm_settings_v1';
const API_BASE = `${import.meta.env.BASE_URL.replace(/\/$/, '')}/api`;

function loadLlmSettings(): LlmSettings {
  try {
    const raw = sessionStorage.getItem(LLM_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LlmSettings>;
      return {
        apiKey: parsed.apiKey || '',
        baseUrl: parsed.baseUrl || 'https://api.openai.com/v1',
        model: parsed.model || 'gpt-4o-mini',
      };
    }
  } catch {
    // ignore storage parse failures
  }
  return {
    apiKey: '',
    baseUrl: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
  };
}

export const useCopilotStore = defineStore('copilot', () => {
  const activeView = ref<'workspace' | 'pinboard'>('workspace');
  const sessions = ref<ChatSession[]>([]);
  const activeSessionId = ref<string>('');
  const messages = ref<ChatMessage[]>([]);
  const pins = ref<PinnedInsight[]>([]);
  const warehouseTables = ref<TableSchemaInfo[]>([]);
  const isStreaming = ref(false);
  const warehouseDrawerOpen = ref(false);
  const settingsModalOpen = ref(false);
  const llmSettings = ref<LlmSettings>(loadLlmSettings());
  const toastMessage = ref<string>('');

  function showToast(msg: string) {
    toastMessage.value = msg;
    setTimeout(() => {
      if (toastMessage.value === msg) {
        toastMessage.value = '';
      }
    }, 2600);
  }

  function saveLlmSettings(next: LlmSettings) {
    llmSettings.value = { ...next };
    sessionStorage.setItem(LLM_STORAGE_KEY, JSON.stringify(next));
    showToast(next.apiKey ? '已保存大模型增强配置（仅当前会话有效）' : '已切换为内置零配置中文 NL2SQL 引擎');
  }

  async function fetchSessions() {
    const res = await fetch(`${API_BASE}/sessions`);
    if (!res.ok) return;
    const data = (await res.json()) as { sessions: ChatSession[] };
    sessions.value = data.sessions;
    if (!activeSessionId.value && data.sessions.length > 0) {
      await selectSession(data.sessions[0].id);
    }
  }

  async function createSession(title = '新问数对话') {
    const res = await fetch(`${API_BASE}/sessions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title }),
    });
    if (!res.ok) return;
    const data = (await res.json()) as { session: ChatSession };
    sessions.value.unshift(data.session);
    activeSessionId.value = data.session.id;
    messages.value = [];
    activeView.value = 'workspace';
  }

  async function selectSession(id: string) {
    activeSessionId.value = id;
    activeView.value = 'workspace';
    const res = await fetch(`${API_BASE}/sessions/${encodeURIComponent(id)}/messages`);
    if (!res.ok) {
      messages.value = [];
      return;
    }
    const data = (await res.json()) as { messages: ChatMessage[] };
    messages.value = data.messages;
  }

  async function deleteSession(id: string) {
    await fetch(`${API_BASE}/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
    sessions.value = sessions.value.filter((s) => s.id !== id);
    if (activeSessionId.value === id) {
      if (sessions.value.length > 0) {
        await selectSession(sessions.value[0].id);
      } else {
        activeSessionId.value = '';
        messages.value = [];
      }
    }
  }

  async function fetchPins() {
    const res = await fetch(`${API_BASE}/pins`);
    if (!res.ok) return;
    const data = (await res.json()) as { pins: PinnedInsight[] };
    pins.value = data.pins;
  }

  async function pinChart(payload: {
    title: string;
    question: string;
    sql: string;
    chart: ChartPayload;
    summary: string;
  }) {
    const res = await fetch(`${API_BASE}/pins`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: payload.title,
        question: payload.question,
        sql: payload.sql,
        chartType: payload.chart.chartType,
        option: payload.chart.option,
        table: { columns: payload.chart.columns, rows: payload.chart.rows },
        summary: payload.summary,
      }),
    });
    if (!res.ok) {
      showToast('钉选失败，请稍后重试');
      return;
    }
    const data = (await res.json()) as { pin: PinnedInsight };
    pins.value.unshift(data.pin);
    showToast('已钉到高管洞察看板');
  }

  async function deletePin(id: string) {
    const res = await fetch(`${API_BASE}/pins/${encodeURIComponent(id)}`, { method: 'DELETE' });
    if (res.ok) {
      pins.value = pins.value.filter((p) => p.id !== id);
      showToast('已从洞察钉板移除');
    }
  }

  async function fetchWarehousePreview() {
    const res = await fetch(`${API_BASE}/warehouse/preview`);
    if (!res.ok) return;
    const data = (await res.json()) as { tables: TableSchemaInfo[] };
    warehouseTables.value = data.tables;
  }

  /** Stream NL2SQL reasoning, SQL, analyst narrative, and chart payload over SSE */
  async function sendPrompt(rawPrompt: string) {
    const prompt = rawPrompt.trim();
    if (!prompt || isStreaming.value) return;

    if (!activeSessionId.value) {
      await createSession(prompt.slice(0, 22));
    }
    const sessionId = activeSessionId.value;
    activeView.value = 'workspace';

    const userMsg: ChatMessage = {
      id: `local-u-${Date.now()}`,
      sessionId,
      role: 'user',
      content: prompt,
      createdAt: new Date().toISOString(),
    };
    const assistantMsg: ChatMessage = {
      id: `local-a-${Date.now()}`,
      sessionId,
      role: 'assistant',
      content: '',
      steps: [],
      streaming: true,
      createdAt: new Date().toISOString(),
    };

    messages.value.push(userMsg, assistantMsg);
    isStreaming.value = true;

    const targetIdx = messages.value.length - 1;

    try {
      const response = await fetch(`${API_BASE}/chat/stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          prompt,
          apiKey: llmSettings.value.apiKey || undefined,
          baseUrl: llmSettings.value.baseUrl || undefined,
          model: llmSettings.value.model || undefined,
        }),
      });

      if (!response.ok || !response.body) {
        throw new Error(`请求失败 (${response.status})`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const frames = buffer.split('\n\n');
        buffer = frames.pop() ?? '';

        for (const frame of frames) {
          if (!frame.trim()) continue;
          let eventName = 'message';
          const dataLines: string[] = [];

          for (const line of frame.split('\n')) {
            if (line.startsWith('event:')) {
              eventName = line.slice(6).trim();
            } else if (line.startsWith('data:')) {
              dataLines.push(line.slice(5).trim());
            }
          }

          if (dataLines.length === 0) continue;
          const payload = JSON.parse(dataLines.join('\n')) as Record<string, unknown>;
          const current = messages.value[targetIdx];
          if (!current) continue;

          if (eventName === 'step' && typeof payload.step === 'string') {
            current.steps = [...(current.steps || []), payload.step];
          } else if (eventName === 'sql') {
            current.sql = String(payload.sql || '');
            current.table = String(payload.table || '');
            current.engine = (payload.engine as 'deterministic' | 'llm') || 'deterministic';
          } else if (eventName === 'delta' && typeof payload.text === 'string') {
            current.content += payload.text;
          } else if (eventName === 'chart') {
            current.chart = payload as unknown as ChartPayload;
          } else if (eventName === 'done') {
            current.id = String(payload.messageId || current.id);
            current.streaming = false;
          } else if (eventName === 'error') {
            current.content += `\n\n**查询异常**：${String(payload.error || '未知错误')}`;
            current.streaming = false;
          }
        }
      }

      const target = messages.value[targetIdx];
      if (target) target.streaming = false;
      await fetchSessions();
    } catch (err) {
      const target = messages.value[targetIdx];
      if (target) {
        target.content = `请求处理失败：${err instanceof Error ? err.message : '网络错误'}`;
        target.streaming = false;
      }
    } finally {
      isStreaming.value = false;
    }
  }

  return {
    activeView,
    sessions,
    activeSessionId,
    messages,
    pins,
    warehouseTables,
    isStreaming,
    warehouseDrawerOpen,
    settingsModalOpen,
    llmSettings,
    toastMessage,
    showToast,
    saveLlmSettings,
    fetchSessions,
    createSession,
    selectSession,
    deleteSession,
    fetchPins,
    pinChart,
    deletePin,
    fetchWarehousePreview,
    sendPrompt,
  };
});
