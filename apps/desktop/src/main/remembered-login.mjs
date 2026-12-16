import { restrictFile } from "./file-permissions.mjs";

export const REMEMBERED_LOGIN_VERSION = 1;

const normalizeInstanceUrl = (value) => (
  typeof value === "string" ? value.trim().replace(/\/+$/, "") : ""
);

export const encodeRememberedLogin = ({ instanceUrl, username, password }) => JSON.stringify({
  version: REMEMBERED_LOGIN_VERSION,
  instanceUrl: normalizeInstanceUrl(instanceUrl),
  username,
  password,
});

export const decodeRememberedLogin = (plaintext, expectedInstanceUrl) => {
  let value;
  try {
    value = JSON.parse(plaintext);
  } catch {
    return null;
  }
  if (!value || typeof value !== "object") return null;
  if (value.version !== REMEMBERED_LOGIN_VERSION) return null;
  if (typeof value.instanceUrl !== "string" || typeof value.username !== "string" || typeof value.password !== "string") return null;
  const instanceUrl = normalizeInstanceUrl(value.instanceUrl);
  const username = value.username.trim();
  const password = value.password;
  if (!instanceUrl || !username || !password || username.length > 200 || password.length > 4096) return null;
  const expected = normalizeInstanceUrl(expectedInstanceUrl);
  if (expected && instanceUrl !== expected) return null;
  return { instanceUrl, username, password };
};

export const readRememberedLogin = async ({
  path, expectedInstanceUrl, secureStorage, readFile,
}) => {
  try {
    if (!secureStorage?.isEncryptionAvailable?.()) return null;
    const encrypted = await readFile(path);
    const plaintext = secureStorage.decryptString(encrypted);
    return decodeRememberedLogin(plaintext, expectedInstanceUrl);
  } catch {
    return null;
  }
};

export const writeRememberedLogin = async ({
  path, credential, secureStorage, writeFile, rename, rm,
}) => {
  if (!credential) {
    await rm(path, { force: true });
    return { stored: false };
  }
  const instanceUrl = normalizeInstanceUrl(credential.instanceUrl);
  const username = typeof credential.username === "string" ? credential.username.trim() : "";
  const password = typeof credential.password === "string" ? credential.password : "";
  if (!instanceUrl || !username || !password || username.length > 200 || password.length > 4096) {
    throw new Error("remembered_login_invalid");
  }
  if (!secureStorage?.isEncryptionAvailable?.()) {
    throw new Error("remembered_login_secure_storage_unavailable");
  }
  const encrypted = secureStorage.encryptString(encodeRememberedLogin({ instanceUrl, username, password }));
  const temporaryPath = `${path}.tmp`;
  await writeFile(temporaryPath, encrypted, { mode: 0o600 });
  await restrictFile(temporaryPath);
  try {
    await rename(temporaryPath, path);
    await restrictFile(path);
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => {});
    throw error;
  }
  return { stored: true };
};
