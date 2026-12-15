import type { AiJevSettings, AiPreparedJev } from "@edgeever/shared";
import {
  AI_JEV_PROVIDER,
  DEFAULT_AI_JEV_BASE_URL,
  DEFAULT_AI_JEV_MODEL_ID,
} from "@edgeever/shared";
import { AppError } from "./app-error";
import {
  decryptAiCredential,
  normalizeAiBaseUrl,
  type AiCredentialEnvironment,
} from "./ai-service";
import type { DatabaseAdapter } from "./storage-contract";

export type AiJevConfigRow = {
  workspace_id: string;
  model_id: string;
  base_url: string;
  api_key_encrypted: string;
  is_enabled: number;
  created_at: string;
  updated_at: string;
};

const selectJevConfigSql = `SELECT workspace_id, model_id, base_url, api_key_encrypted,
  is_enabled, created_at, updated_at FROM ai_jev_configs`;

export const getAiJevConfig = (db: DatabaseAdapter, workspaceId: string) => db.prepare(
  `${selectJevConfigSql} WHERE workspace_id = ? LIMIT 1`,
).bind(workspaceId).first<AiJevConfigRow>();

export const getAiJevSettings = async (
  db: DatabaseAdapter,
  workspaceId: string,
  encryptionConfigured: boolean,
  readOnly: boolean,
  environment?: AiCredentialEnvironment,
): Promise<AiJevSettings> => {
  const row = await getAiJevConfig(db, workspaceId);
  if (!row) {
    return {
      configured: false,
      hasApiKey: false,
      modelId: DEFAULT_AI_JEV_MODEL_ID,
      baseUrl: DEFAULT_AI_JEV_BASE_URL,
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
    configured: Boolean(row.is_enabled && row.api_key_encrypted && !credentialsUnavailable),
    hasApiKey: Boolean(row.api_key_encrypted),
    modelId: row.model_id,
    baseUrl: row.base_url,
    isEnabled: Boolean(row.is_enabled),
    encryptionConfigured,
    readOnly,
    ...(credentialsUnavailable ? { credentialsUnavailable: true } : {}),
  };
};

export const resolveAiJevCredentials = async (
  db: DatabaseAdapter,
  workspaceId: string,
  environment: AiCredentialEnvironment,
): Promise<AiPreparedJev> => {
  const row = await getAiJevConfig(db, workspaceId);
  if (!row || !row.is_enabled) {
    throw new AppError(
      "jev_not_configured",
      "Configure and enable the JEV model first.",
      409,
    );
  }
  let apiKey: string;
  try {
    apiKey = await decryptAiCredential(row.api_key_encrypted, environment);
  } catch (error) {
    if (error instanceof AppError) {
      throw new AppError("jev_credentials_unavailable", error.message, error.status);
    }
    throw new AppError(
      "jev_credentials_unavailable",
      "The saved JEV credential cannot be decrypted. Enter and save the API key again.",
      503,
    );
  }
  return {
    provider: AI_JEV_PROVIDER,
    baseUrl: normalizeAiBaseUrl(row.base_url),
    apiKey,
    modelId: row.model_id,
  };
};
