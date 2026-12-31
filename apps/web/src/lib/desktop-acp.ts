export type DesktopAcpAdapterId = "codex" | "claudeCode" | "antigravity" | "openClaw" | "openCode" | "hermesAgent" | "grokBuild" | "deepseekHarness" | "piAgent" | "workbuddyCn" | "workbuddyIntl" | "codebuddy";
export type DesktopAcpAdapterState = "not_installed" | "not_probed" | "installing" | "needs_login" | "available" | "failed";
export type DesktopAntigravityMode = "standalone" | "cli";

export type DesktopAcpPromptCapabilities = {
  image?: boolean;
  embeddedContext?: boolean;
};

export type DesktopAcpConfigSelectEntry = {
  value: string;
  name: string;
  description?: string;
  group?: string;
};

export type DesktopAcpConfigOption =
  | {
    id: string;
    name: string;
    category?: string;
    description?: string;
    type: "select";
    currentValue: string;
    options: DesktopAcpConfigSelectEntry[];
  }
  | {
    id: string;
    name: string;
    category?: string;
    description?: string;
    type: "boolean";
    currentValue: boolean;
  };

export type DesktopAcpConfigValues = Record<string, string | boolean>;

export type DesktopAcpAdapter = {
  id: DesktopAcpAdapterId;
  label: string;
  state: DesktopAcpAdapterState;
  detail?: string;
  promptCapabilities?: DesktopAcpPromptCapabilities;
  version?: string;
  managed?: boolean;
  updateError?: string;
  customPath?: string;
  antigravityMode?: DesktopAntigravityMode;
  authMethods?: Array<{ id: string; name: string }>;
  configOptions?: DesktopAcpConfigOption[];
};

export const desktopAcpUpdateErrorHintKey = (reason: string) => {
  if (/timeout|timed.?out/i.test(reason)) return "aiAssistant.agentSource.updateTimeoutHint";
  if (/fetch failed|ERR_(?:NETWORK|PROXY|CONNECTION)|ECONN|ENOTFOUND|EAI_AGAIN/i.test(reason)) return "aiAssistant.agentSource.updateNetworkHint";
  return null;
};

// Offer only login methods advertised by the agent. Unreadable saved tokens
// require a different remedy and must not invite a futile sign-in loop.
export const desktopAcpLoginRetryAvailable = (adapter: DesktopAcpAdapter | undefined) => Boolean(
  adapter?.state === "failed" &&
  (adapter.id === "workbuddyCn" || adapter.id === "workbuddyIntl") &&
  adapter.detail !== "workbuddy_credentials_unavailable" &&
  adapter.authMethods?.some((method) => adapter.id === "workbuddyCn" ? method.id !== "external" : method.id !== "internal")
);

export const displayedDesktopAcpAdapter = ({
  id,
  path,
  listed,
  probed,
}: {
  id: DesktopAcpAdapterId;
  path: string;
  listed: DesktopAcpAdapter[];
  probed: DesktopAcpAdapter | null;
}): DesktopAcpAdapter | undefined => {
  const current = listed.find((adapter) => adapter.id === id);
  const checked = probed?.id === id ? probed : undefined;
  if (id === "antigravity" && path.trim()) {
    return current?.customPath === path.trim() ? current : checked;
  }
  if (current?.customPath) return checked;
  if (current?.state === "installing" || (current?.managed && (!checked?.managed || current.version !== checked.version))) return current;
  if (checked?.state === "available" && (current?.state === "needs_login" || current?.state === "failed" || current?.state === "not_installed")) return current;
  return checked && current ? { ...checked, updateError: current.updateError } : checked ?? current;
};

export const desktopAcpSelectorVisible = (adapter: DesktopAcpAdapter, customPath: string) => (
  adapter.state !== "not_installed" || (adapter.id === "antigravity" && Boolean(customPath.trim()))
);

export const desktopAcpAutomaticProbeInput = (adapter: DesktopAcpAdapter, customPath: string) => {
  if (adapter.state === "installing") return null;
  if (adapter.id === "antigravity" && customPath.trim()) return { id: adapter.id, path: customPath.trim() };
  if (adapter.state === "not_probed" || adapter.detail === "not_probed" || adapter.state === "failed") return { id: adapter.id };
  return null;
};

export type DesktopAcpAttachment = {
  filename: string;
  mediaType: string;
  dataBase64: string;
};

export type DesktopAcpPromptInput = {
  adapterId: DesktopAcpAdapterId;
  path?: string;
  prompt: string;
  contextText?: string;
  // Replayed only when this chat has no live ACP process. A live session already contains it.
  historyText?: string;
  // Keeps one agent process for this sidebar chat. Omit it for a one-shot call.
  sessionKey?: string;
  attachments?: DesktopAcpAttachment[];
  // Infographic edits apply a validated proposal in the editor. They must not
  // also grant the agent write access to the note document.
  noteAccess?: boolean;
  // Plugin text generation processes untrusted input and must reject ACP
  // permission prompts instead of automatically approving tool requests.
  allowPermissions?: boolean;
  // Requests a non-persisted session for stateless one-shot prompts when supported by the adapter.
  ephemeral?: boolean;
  configValues?: DesktopAcpConfigValues;
};

export type DesktopAcpPromptResult = {
  requestId: string;
  rejectedAttachments?: Array<{ filename: string; reason: string }>;
};

export type DesktopAcpEvent =
  | { requestId: string; type: "text-delta"; text: string; messageId?: string }
  | { requestId: string; type: "reasoning"; text: string }
  | { requestId: string; type: "tool"; name: string; status: string; title?: string }
  | { requestId: string; type: "image"; id: string; mediaType: string; base64: string }
  | { requestId: string; type: "done" }
  | { requestId: string; type: "error"; message: string };

export const AI_SIDEBAR_WIDTH_KEY = "edgeever.aiSidebar.width";
export const AI_SIDEBAR_OPEN_KEY = "edgeever.aiSidebar.open";
export const AI_SIDEBAR_THREAD_KEY = "edgeever.aiSidebar.thread";
export const AI_SIDEBAR_LOCAL_THREAD_KEY = "edgeever.aiSidebar.localThread";
export const AI_SIDEBAR_LOCAL_THREADS_KEY = "edgeever.aiSidebar.localThreads";
export const AI_SIDEBAR_SOURCE_KEY = "edgeever.aiSidebar.source";
export const AI_SIDEBAR_ADAPTER_KEY = "edgeever.aiSidebar.adapterId";
export const AI_SIDEBAR_ADAPTER_PATH_KEY = "edgeever.aiSidebar.adapterPath";
export const AI_SIDEBAR_SELECTION_EVENT = "edgeever:ai-sidebar-selection";
export const AI_SIDEBAR_ACP_CONFIG_EVENT = "edgeever:ai-sidebar-acp-config";

const THOUGHT_OPTION_IDS = new Set([
  "thinking_level",
  "reasoning_effort",
  "thought_level",
  "thinking",
  "effort",
  "thinking_effort",
]);

export const isDesktopAcpModelOption = (
  option: DesktopAcpConfigOption | null | undefined,
): option is Extract<DesktopAcpConfigOption, { type: "select" }> => Boolean(
  option && option.type === "select" && (option.category === "model" || option.category === "model_config" || option.id === "model"),
);

export const isDesktopAcpThoughtOption = (
  option: DesktopAcpConfigOption | null | undefined,
): option is DesktopAcpConfigOption => Boolean(
  option && (option.category === "thought_level" || option.category === "reasoning_effort" || THOUGHT_OPTION_IDS.has(option.id)),
);

export const selectDesktopAcpModelAndThought = (configOptions: DesktopAcpConfigOption[] | null | undefined) => {
  const list = Array.isArray(configOptions) ? configOptions : [];
  const modelOption = list.find(isDesktopAcpModelOption) ?? null;
  const thoughtOption = list.find(isDesktopAcpThoughtOption) ?? null;
  return { modelOption, thoughtOption };
};

export const acpConfigStorageKey = (adapterId: DesktopAcpAdapterId) => `edgeever.aiSidebar.acpConfig.${adapterId}`;

export const readDesktopAcpConfigPrefs = (
  adapterId: DesktopAcpAdapterId | null | undefined,
): DesktopAcpConfigValues | null => {
  if (!adapterId) return null;
  const raw = readStorageItem(acpConfigStorageKey(adapterId));
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const clean: DesktopAcpConfigValues = {};
    let count = 0;
    for (const [key, value] of Object.entries(parsed)) {
      if (!key || key.length > 120) continue;
      if (typeof value === "boolean" || (typeof value === "string" && value.length > 0 && value.length <= 120)) {
        clean[key] = value;
        count += 1;
      }
      if (count >= 16) break;
    }
    return count > 0 ? clean : null;
  } catch {
    return null;
  }
};

export const writeDesktopAcpConfigPrefs = (
  adapterId: DesktopAcpAdapterId,
  patch: DesktopAcpConfigValues,
  configOptions?: DesktopAcpConfigOption[],
) => {
  if (typeof window === "undefined") return;
  try {
    const current = readDesktopAcpConfigPrefs(adapterId) ?? {};
    const next: DesktopAcpConfigValues = { ...current, ...patch };
    window.localStorage.setItem(acpConfigStorageKey(adapterId), JSON.stringify(next));
    window.dispatchEvent(new CustomEvent(AI_SIDEBAR_ACP_CONFIG_EVENT, {
      detail: { adapterId, prefs: next, ...(configOptions ? { configOptions } : {}) },
    }));
  } catch { /* Ignore storage quota failures. */ }
};

export const syncDesktopAcpConfigPrefs = (
  adapterId: DesktopAcpAdapterId,
  configOptions: DesktopAcpConfigOption[],
) => {
  const { modelOption, thoughtOption } = selectDesktopAcpModelAndThought(configOptions);
  const patch: DesktopAcpConfigValues = {};
  if (modelOption?.currentValue) patch[modelOption.id] = modelOption.currentValue;
  if (thoughtOption) {
    if (thoughtOption.type === "boolean") patch[thoughtOption.id] = thoughtOption.currentValue;
    else if (thoughtOption.currentValue) patch[thoughtOption.id] = thoughtOption.currentValue;
  }
  if (Object.keys(patch).length) {
    writeDesktopAcpConfigPrefs(adapterId, patch, configOptions);
  } else if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(AI_SIDEBAR_ACP_CONFIG_EVENT, {
      detail: { adapterId, configOptions },
    }));
  }
};

export const applyDesktopAcpConfigValuesPreview = (
  configOptions: DesktopAcpConfigOption[] | null | undefined,
  prefs: DesktopAcpConfigValues | null | undefined,
): DesktopAcpConfigOption[] => {
  if (!Array.isArray(configOptions) || !configOptions.length) return [];
  if (!prefs) return configOptions;
  return configOptions.map((option) => {
    if (!Object.hasOwn(prefs, option.id)) return option;
    const desired = prefs[option.id];
    if (option.type === "boolean") {
      return typeof desired === "boolean" && desired !== option.currentValue
        ? { ...option, currentValue: desired }
        : option;
    }
    if (typeof desired === "string" && option.options.some((entry) => entry.value === desired) && desired !== option.currentValue) {
      return { ...option, currentValue: desired };
    }
    return option;
  });
};

export const formatDesktopAcpSelectorLabels = ({
  agentLabel,
  configOptions,
  onLabel,
  offLabel,
}: {
  agentLabel: string;
  configOptions: DesktopAcpConfigOption[] | null | undefined;
  onLabel: string;
  offLabel: string;
}) => {
  const { modelOption, thoughtOption } = selectDesktopAcpModelAndThought(configOptions);
  const modelName = modelOption
    ? (modelOption.options.find((entry) => entry.value === modelOption.currentValue)?.name || modelOption.currentValue || null)
    : null;
  const thoughtName = thoughtOption
    ? (thoughtOption.type === "boolean"
      ? (thoughtOption.currentValue ? onLabel : offLabel)
      : (thoughtOption.options.find((entry) => entry.value === thoughtOption.currentValue)?.name || thoughtOption.currentValue || null))
    : null;
  const compactParts = [modelName, thoughtName].filter(Boolean) as string[];
  const buttonLabel = compactParts.length ? compactParts.join(" · ") : agentLabel;
  const fullLabel = compactParts.length ? [agentLabel, ...compactParts].join(" · ") : agentLabel;
  return { buttonLabel, fullLabel, modelName, thoughtName };
};

export type AiSidebarSource = "builtin" | "local";

export const startsNewLocalAgentThread = (
  previous: { source: AiSidebarSource; adapterId: DesktopAcpAdapterId | null },
  next: { source: AiSidebarSource; adapterId: DesktopAcpAdapterId | null },
) => next.source === "local" && (previous.source !== "local" || previous.adapterId !== next.adapterId);

const AI_SIDEBAR_ADAPTER_IDS = new Set<string>([
  "codex", "claudeCode", "antigravity", "openClaw", "openCode", "hermesAgent", "grokBuild", "deepseekHarness", "piAgent", "workbuddyCn", "workbuddyIntl", "codebuddy",
]);

export const aiSidebarSourceFromStorage = (value: string | null, desktopAvailable: boolean): AiSidebarSource => (
  value === "local" && desktopAvailable ? "local" : "builtin"
);

export const aiSidebarAdapterFromStorage = (id: string | null, path: string | null): { id: DesktopAcpAdapterId; path?: string } | null => {
  if (!id || !AI_SIDEBAR_ADAPTER_IDS.has(id)) return null;
  const adapterId = id as DesktopAcpAdapterId;
  const trimmed = path?.trim() ?? "";
  return adapterId === "antigravity" && trimmed ? { id: adapterId, path: trimmed } : { id: adapterId };
};

const readStorageItem = (key: string) => {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};

export const readAiSidebarSource = (): AiSidebarSource => (
  aiSidebarSourceFromStorage(readStorageItem(AI_SIDEBAR_SOURCE_KEY), desktopAcpAvailable())
);

export const readAiSidebarAdapter = () => aiSidebarAdapterFromStorage(
  readStorageItem(AI_SIDEBAR_ADAPTER_KEY),
  readStorageItem(AI_SIDEBAR_ADAPTER_PATH_KEY),
);

// Keep the settings page and sidebar on the same existing preference keys.
export const selectAiSidebarAgent = (source: AiSidebarSource, adapterId?: DesktopAcpAdapterId) => {
  const storage = window.localStorage;
  const previousSource = storage.getItem(AI_SIDEBAR_SOURCE_KEY);
  const previousAdapter = storage.getItem(AI_SIDEBAR_ADAPTER_KEY);
  try {
    if (adapterId) storage.setItem(AI_SIDEBAR_ADAPTER_KEY, adapterId);
    storage.setItem(AI_SIDEBAR_SOURCE_KEY, source);
  } catch (error) {
    try {
      const preferences: Array<[string, string | null]> = [[AI_SIDEBAR_SOURCE_KEY, previousSource], [AI_SIDEBAR_ADAPTER_KEY, previousAdapter]];
      for (const [key, value] of preferences) {
        if (value === null) storage.removeItem(key);
        else storage.setItem(key, value);
      }
    } catch { /* Report the original preference-write failure. */ }
    throw error;
  }
  window.dispatchEvent(new Event(AI_SIDEBAR_SELECTION_EVENT));
};

const bridge = () => (typeof window === "undefined" ? undefined : window.edgeeverDesktop);

export const desktopAcpAvailable = () => Boolean(bridge()?.listAcpAdapters);

export const listDesktopAcpAdapters = async (): Promise<DesktopAcpAdapter[]> => {
  const desktop = bridge();
  if (!desktop?.listAcpAdapters) return [];
  const adapters = await desktop.listAcpAdapters();
  // Older desktop hosts encoded an unchecked connector as a failed connection.
  return adapters.map((adapter) => adapter.detail === "not_probed"
    ? { ...adapter, state: "not_probed" as const } : adapter);
};

export const probeDesktopAcpAdapter = async (input: { id: DesktopAcpAdapterId; path?: string }): Promise<DesktopAcpAdapter> => {
  const desktop = bridge();
  if (!desktop?.probeAcpAdapter) {
    return { id: input.id, label: input.id, state: "failed", detail: "desktop_unavailable" };
  }
  return desktop.probeAcpAdapter(input);
};

export const installDesktopAcpAdapter = async (id: Extract<DesktopAcpAdapterId, "codex" | "claudeCode" | "antigravity" | "piAgent">) => {
  const desktop = bridge();
  if (!desktop?.installAcpAdapter) throw new Error("desktop_acp_unavailable");
  return desktop.installAcpAdapter(id);
};

export const authenticateDesktopAcpAdapter = async (input: { id: DesktopAcpAdapterId; path?: string; methodId: string }): Promise<DesktopAcpAdapter> => {
  const desktop = bridge();
  if (!desktop?.authenticateAcpAdapter) throw new Error("desktop_acp_unavailable");
  return desktop.authenticateAcpAdapter(input);
};

export const cancelDesktopAcpAuthentication = async (id: "codebuddy") => {
  const desktop = bridge();
  if (!desktop?.cancelAcpAuthentication) return { cancelled: false };
  return desktop.cancelAcpAuthentication(id);
};

export const reopenDesktopAcpLoginPage = async (id: "codebuddy") => {
  const desktop = bridge();
  if (!desktop?.reopenAcpLoginPage) return { opened: false };
  return desktop.reopenAcpLoginPage(id);
};

// Region hints only for login methods verified end to end (#758); other
// methods keep the name the CLI reports.
export const codeBuddyAuthMethodLabelKey = (methodId: string) => (
  methodId === "internal" ? "aiAssistant.agentSource.codebuddyMethodInternal" : null
);

export const prepareDesktopAcp = async (input: Omit<DesktopAcpPromptInput, "prompt" | "contextText" | "historyText" | "attachments">) => {
  const desktop = bridge();
  if (!desktop?.prepareAcp || !input.sessionKey) return { ready: false as const };
  const configValues = input.configValues ?? readDesktopAcpConfigPrefs(input.adapterId) ?? undefined;
  const result = await desktop.prepareAcp(configValues ? { ...input, configValues } : input);
  if (result?.ready && Array.isArray(result.configOptions) && result.configOptions.length && typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent(AI_SIDEBAR_ACP_CONFIG_EVENT, {
      detail: { adapterId: input.adapterId, sessionKey: input.sessionKey, configOptions: result.configOptions, live: true },
    }));
  }
  return result;
};

export const getDesktopAcpConfigOptions = async (input: {
  adapterId: DesktopAcpAdapterId;
  path?: string;
  sessionKey?: string;
  noteAccess?: boolean;
  allowPermissions?: boolean;
  configValues?: DesktopAcpConfigValues;
  prepareIfMissing?: boolean;
}) => {
  const desktop = bridge();
  if (!desktop?.getAcpConfigOptions) return { ok: false as const, configOptions: [] as DesktopAcpConfigOption[] };
  const configValues = input.configValues ?? readDesktopAcpConfigPrefs(input.adapterId) ?? undefined;
  return desktop.getAcpConfigOptions(configValues ? { ...input, configValues } : input);
};

export const setDesktopAcpConfigOption = async (input: {
  adapterId: DesktopAcpAdapterId;
  path?: string;
  sessionKey?: string;
  noteAccess?: boolean;
  allowPermissions?: boolean;
  configId: string;
  value: string | boolean;
  configValues?: DesktopAcpConfigValues;
}) => {
  const desktop = bridge();
  if (!desktop?.setAcpConfigOption) throw new Error("desktop_acp_unavailable");
  const configValues = input.configValues ?? readDesktopAcpConfigPrefs(input.adapterId) ?? undefined;
  const result = await desktop.setAcpConfigOption(configValues ? { ...input, configValues } : input);
  if (result?.ok) {
    if (Array.isArray(result.configOptions) && result.configOptions.length) {
      syncDesktopAcpConfigPrefs(input.adapterId, result.configOptions);
    } else {
      writeDesktopAcpConfigPrefs(input.adapterId, { [input.configId]: input.value });
    }
  }
  return result;
};

export const promptDesktopAcp = async (input: DesktopAcpPromptInput): Promise<DesktopAcpPromptResult> => {
  const desktop = bridge();
  if (!desktop?.promptAcp) throw new Error("desktop_acp_unavailable");
  const configValues = input.configValues ?? readDesktopAcpConfigPrefs(input.adapterId) ?? undefined;
  return desktop.promptAcp(configValues ? { ...input, configValues } : input);
};

export const cancelDesktopAcp = async (requestId: string) => {
  const desktop = bridge();
  if (!desktop?.cancelAcp) return { ok: true as const };
  return desktop.cancelAcp(requestId);
};

export const subscribeDesktopAcp = (callback: (event: DesktopAcpEvent) => void) => {
  const desktop = bridge();
  if (!desktop?.onAcpEvent) return () => undefined;
  return desktop.onAcpEvent(callback);
};

export const desktopAcpNoteAccessErrorKey = (message: string) => {
  switch (message) {
    case "note_access_network": return "aiAssistant.sidebar.noteAccessNetwork";
    case "note_access_login_required": return "aiAssistant.sidebar.noteAccessLoginRequired";
    case "note_access_changed": return "aiAssistant.sidebar.noteAccessChanged";
    case "note_access_unavailable": return "aiAssistant.sidebar.noteAccessUnavailable";
    default: return null;
  }
};
