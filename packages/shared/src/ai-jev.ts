export const AI_JEV_PROVIDER = "typesafe" as const;
export const AI_JEV_MODEL_PRESETS = ["jev-latest", "jev-1.14.0", "jev-1.13.0"] as const;
export const DEFAULT_AI_JEV_MODEL_ID = "jev-latest";
export const DEFAULT_AI_JEV_BASE_URL = "https://api.typesafe.ai/v1";
export const MAX_AI_JEV_NOTEBOOK_OPTIONS = 255;

export type AiJevSettings = {
  configured: boolean;
  hasApiKey: boolean;
  modelId: string;
  baseUrl: string;
  isEnabled: boolean;
  encryptionConfigured: boolean;
  readOnly: boolean;
  credentialsUnavailable?: boolean;
};

export type AiJevSettingsUpdateInput = {
  modelId: string;
  baseUrl: string;
  apiKey?: string;
  isEnabled: boolean;
};

export type AiPreparedJev = {
  provider: typeof AI_JEV_PROVIDER;
  baseUrl: string;
  apiKey: string;
  modelId: string;
};

export type AiNotebookClassificationInput = {
  title: string;
  contentMarkdown: string;
  tags?: string[];
  currentNotebookId?: string | null;
  notebooks: Array<{ id: string; path: string }>;
};

export type AiNotebookClassificationResult = {
  notebookId: string;
  model: string;
  confidence: number | null;
  probabilities?: Record<string, number>;
};
