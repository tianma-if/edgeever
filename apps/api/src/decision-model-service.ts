import type { AiDecisionModelSettings, AiDecisionModelProviderId, AiPreparedDecisionModel } from "@edgeever/shared";
import { AI_DECISION_MODEL_PROVIDER_PRESETS, isAiDecisionModelProviderId } from "@edgeever/shared";
import { AppError } from "./app-error";
import {
  decryptAiCredential,
  normalizeAiBaseUrl,
  type AiCredentialEnvironment,
} from "./ai-service";
import type { DatabaseAdapter } from "./storage-contract";

type DecisionModelConfigRow = {
  workspace_id: string;
  provider: AiDecisionModelProviderId;
  base_url: string;
  model_id: string;
  api_key_encrypted: string;
  is_enabled: number;
  created_at: string;
  updated_at: string;
};

const selectDecisionModelConfigSql = `SELECT workspace_id, provider, base_url, model_id,
  api_key_encrypted, is_enabled, created_at, updated_at FROM ai_decision_model_configs`;

export const getDecisionModelConfig = (db: DatabaseAdapter, workspaceId: string) => db.prepare(
  `${selectDecisionModelConfigSql} WHERE workspace_id = ? LIMIT 1`,
).bind(workspaceId).first<DecisionModelConfigRow>();

export const getDecisionModelSettings = async (
  db: DatabaseAdapter,
  workspaceId: string,
  encryptionConfigured: boolean,
  readOnly: boolean,
  environment?: AiCredentialEnvironment,
): Promise<AiDecisionModelSettings> => {
  const row = await getDecisionModelConfig(db, workspaceId);
  const fallback = AI_DECISION_MODEL_PROVIDER_PRESETS.typesafe;
  const rowProvider = row?.provider;
  const provider = isAiDecisionModelProviderId(rowProvider) ? rowProvider : fallback.id;
  const preset = AI_DECISION_MODEL_PROVIDER_PRESETS[provider];
  if (!row) {
    return {
      provider,
      configured: false,
      hasApiKey: false,
      baseUrl: preset.baseUrl,
      modelId: preset.modelId,
      isEnabled: true,
      encryptionConfigured,
      readOnly,
    };
  }
  let credentialsUnavailable = false;
  if (encryptionConfigured && environment && row.api_key_encrypted) {
    try {
      await decryptAiCredential(row.api_key_encrypted, environment);
    } catch {
      credentialsUnavailable = true;
    }
  }
  return {
    provider,
    configured: Boolean(encryptionConfigured && row.is_enabled && row.api_key_encrypted && !credentialsUnavailable),
    hasApiKey: Boolean(row.api_key_encrypted),
    baseUrl: row.base_url,
    modelId: row.model_id,
    isEnabled: Boolean(row.is_enabled),
    encryptionConfigured,
    readOnly,
    ...(credentialsUnavailable ? { credentialsUnavailable: true } : {}),
  };
};

export const resolveDecisionModelCredentials = async (
  db: DatabaseAdapter,
  workspaceId: string,
  environment: AiCredentialEnvironment,
): Promise<AiPreparedDecisionModel> => {
  const row = await getDecisionModelConfig(db, workspaceId);
  if (!row || !row.is_enabled) {
    throw new AppError("decision_model_not_configured", "Configure and enable a decision model first.", 409);
  }
  if (!isAiDecisionModelProviderId(row.provider)) {
    throw new AppError("decision_model_not_configured", "The saved decision model provider is invalid.", 409);
  }
  let apiKey: string;
  try {
    apiKey = await decryptAiCredential(row.api_key_encrypted, environment);
  } catch (error) {
    if (error instanceof AppError) throw new AppError("decision_model_credentials_unavailable", error.message, error.status);
    throw new AppError(
      "decision_model_credentials_unavailable",
      "The saved decision model API key cannot be decrypted. Enter and save the API key again.",
      503,
    );
  }
  return {
    provider: row.provider,
    protocol: "system-one",
    baseUrl: normalizeAiBaseUrl(row.base_url),
    apiKey,
    modelId: row.model_id,
  };
};
