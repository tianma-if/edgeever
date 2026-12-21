import {
  PLUGIN_AGENT_SESSION_SOURCES,
  type PluginAgentSessionScanInput,
  type PluginAgentSessionScanResult,
  type PluginAgentSessionSource,
  type PluginAgentSessionSourceStatus,
} from "@edgeever/plugin-api";
import { structuredApiError } from "./structured-note-api";

export interface PluginAgentSessionsAdapter {
  listSources(): Promise<PluginAgentSessionSourceStatus[]>;
  scan(input?: PluginAgentSessionScanInput): Promise<PluginAgentSessionScanResult>;
}

const VALID_SOURCES = new Set<string>(PLUGIN_AGENT_SESSION_SOURCES);

const normalizeScanInput = (input?: PluginAgentSessionScanInput): PluginAgentSessionScanInput => {
  if (input === undefined) return {};
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new Error("Agent session scan input must be an object.");
  }
  const normalized: PluginAgentSessionScanInput = {};
  if (input.sources !== undefined) {
    if (!Array.isArray(input.sources)) {
      throw new Error("Agent session scan sources must be an array.");
    }
    const invalid = input.sources.find((source) => typeof source !== "string" || !VALID_SOURCES.has(source));
    if (invalid !== undefined) {
      throw new Error(`Unsupported agent session source: ${String(invalid)}`);
    }
    normalized.sources = [...new Set(input.sources)] as PluginAgentSessionSource[];
  }
  if (input.since !== undefined) {
    if (typeof input.since !== "string" || !input.since.trim() || Number.isNaN(Date.parse(input.since))) {
      throw new Error("Agent session scan since must be a valid ISO-8601 timestamp.");
    }
    normalized.since = new Date(Date.parse(input.since)).toISOString();
  }
  for (const field of ["maxSessions", "maxMessagesPerSession", "maxCharsPerMessage", "maxTotalChars"] as const) {
    const value = input[field];
    if (value !== undefined) {
      if (typeof value !== "number" || !Number.isFinite(value) || value <= 0) {
        throw new Error(`Agent session scan ${field} must be a positive number.`);
      }
      normalized[field] = Math.floor(value);
    }
  }
  return normalized;
};

export const createDesktopAgentSessionsAdapter = (
  bridge?: Pick<EdgeEverDesktopBridge, "isAvailable" | "listAgentSessionSources" | "scanAgentSessions">,
): PluginAgentSessionsAdapter | undefined => {
  if (!bridge?.isAvailable) return undefined;
  const hasBridge = typeof bridge.listAgentSessionSources === "function"
    && typeof bridge.scanAgentSessions === "function";

  const requireHostSupport = () => {
    if (!hasBridge) {
      throw structuredApiError(
        "HOST_UPGRADE_REQUIRED",
        "This EdgeEver desktop version does not support local AI agent session scanning yet. Please upgrade the desktop app.",
      );
    }
  };

  return {
    async listSources() {
      requireHostSupport();
      const result = await bridge.listAgentSessionSources!();
      return Array.isArray(result) ? result : [];
    },
    async scan(input) {
      requireHostSupport();
      const normalized = normalizeScanInput(input);
      return await bridge.scanAgentSessions!(normalized);
    },
  };
};
