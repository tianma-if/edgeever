import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile, unlink } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";

const configSchema = z.object({
  provider: z.enum(["typesafe", "alibaba-bailian", "volcengine-ark", "ant-dtmaas"]),
  baseUrl: z.string().trim().max(2048).url().refine(value => {
    try {
      const url = new URL(value);
      return ["https:", "http:"].includes(url.protocol) && !url.username && !url.password
        && !url.hash && !url.search && !/[{}<>]/.test(value);
    } catch { return false; }
  }).transform(value => value.replace(/\/+$/, "")),
  modelId: z.string().trim().min(1).max(200),
  isEnabled: z.boolean(),
  apiKey: z.string().trim().min(1).max(4096).optional(),
});

const canEncrypt = (storage) => {
  try {
    return storage.isEncryptionAvailable()
      && !(process.platform === "linux" && storage.getSelectedStorageBackend?.() === "basic_text");
  } catch {
    return false;
  }
};

// The directory and account scope are always selected by the main process.
export const localDecisionModel = async ({ directory, scope, storage, assertCurrent }, action, input) => {
  const path = join(directory, "decision-model.enc");
  const encryptionConfigured = canEncrypt(storage);
  let saved;
  let credentialsUnavailable = false;
  try {
    const encrypted = await readFile(path);
    assertCurrent();
    try {
      const record = JSON.parse(storage.decryptString(encrypted));
      if (record.scope !== scope) throw new Error("Invalid scope");
      saved = configSchema.required().parse(record.config);
    } catch { credentialsUnavailable = true; }
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  assertCurrent();
  if (action === "prepare") {
    if (credentialsUnavailable) throw new Error("decision_model_credentials_unavailable");
    if (!saved?.isEnabled) throw new Error("decision_model_not_configured");
    return { protocol: "system-one", ...saved };
  }
  if (action === "delete") {
    if (saved || credentialsUnavailable) await unlink(path);
    saved = undefined;
    credentialsUnavailable = false;
  } else if (action === "save") {
    if (!encryptionConfigured) throw new Error("decision_model_credentials_unavailable");
    const result = configSchema.safeParse(input);
    if (!result.success) throw new Error("Invalid decision model settings");
    const config = result.data;
    const reusable = saved?.provider === config.provider && saved.baseUrl === config.baseUrl;
    const apiKey = config.apiKey || (reusable && saved.apiKey);
    if (!apiKey) throw new Error("decision_model_api_key_required");
    saved = { ...config, apiKey };
    const encrypted = storage.encryptString(JSON.stringify({ scope, config: saved }));
    await mkdir(directory, { recursive: true });
    const temporary = `${path}.${randomUUID()}.tmp`;
    await writeFile(temporary, encrypted, { flag: "wx", mode: 0o600 });
    try {
      assertCurrent();
      await rename(temporary, path);
    } catch (error) {
      await unlink(temporary).catch(() => {});
      throw error;
    }
    credentialsUnavailable = false;
  } else if (action !== "get") throw new Error("Unknown decision model action");
  assertCurrent();
  return {
    ...(saved && { provider: saved.provider, baseUrl: saved.baseUrl, modelId: saved.modelId }),
    isEnabled: saved?.isEnabled ?? true,
    configured: Boolean(saved?.isEnabled && encryptionConfigured),
    hasApiKey: Boolean(saved || credentialsUnavailable),
    readOnly: false, credentialsUnavailable, encryptionConfigured,
  };
};
