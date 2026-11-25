export type ChartKind = 'bar' | 'line' | 'pie' | 'table';

export interface ChartPayload {
  chartType: ChartKind;
  title: string;
  option: Record<string, unknown>;
  columns: string[];
  rows: Record<string, unknown>[];
}

export interface ChatSession {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
}

export interface ChatMessage {
  id: string;
  sessionId: string;
  role: 'user' | 'assistant';
  content: string;
  sql?: string;
  table?: string;
  engine?: 'deterministic' | 'llm';
  steps?: string[];
  chart?: ChartPayload;
  streaming?: boolean;
  createdAt: string;
}

export interface PinnedInsight {
  id: string;
  title: string;
  question: string;
  sql: string;
  chartType: ChartKind;
  option: Record<string, unknown>;
  table: {
    columns: string[];
    rows: Record<string, unknown>[];
  };
  summary: string;
  createdAt: string;
}

export interface TableSchemaInfo {
  tableName: string;
  displayName: string;
  description: string;
  rowCount: number;
  columns: Array<{ name: string; type: string; label: string }>;
  sampleRows: Record<string, unknown>[];
}

export interface LlmSettings {
  apiKey: string;
  baseUrl: string;
  model: string;
}
