import { describe, expect, test } from "bun:test";
import {
  ConnectorError,
  createUniversalConnectorRegistry,
  decodeHtmlEntities,
  htmlToCleanMarkdown,
  splitAndValidateCredentialInput,
  validateBindingConfig,
} from "./index.ts";
import { createNodeConnectorRegistry } from "./node.ts";
import { assertConnectorProviderContract } from "./testing/contract-suite.ts";

const mockDocsManifest = {
  id: "mock-docs",
  category: "docs",
  name: "Mock Docs",
  nameZh: "示例文档",
  description: "Universal HTTP docs provider for contract verification.",
  runtimes: ["cloudflare", "docker", "desktop"],
  capabilities: ["browse", "pull", "push"],
  credentialFields: [
    { key: "baseUrl", type: "url", label: "Base URL", defaultValue: "https://docs.example.com" },
    { key: "apiToken", type: "secret", label: "API Token", requiredForCreate: true },
  ],
  bindingFields: [
    { key: "folderId", type: "text", label: "Folder ID" },
    { key: "limit", type: "number", label: "Limit", defaultValue: 20 },
  ],
  pushTargetFields: [
    { key: "folderId", type: "text", label: "Target Folder" },
  ],
};

const mockDocsProvider = {
  manifest: mockDocsManifest,
  async testConnection() {
    return { ok: true, accountLabel: "Mock Docs Workspace" };
  },
  async browse() {
    return { items: [], nextCursor: null };
  },
  async pull() {
    return { documents: [], nextCursor: null };
  },
  async push() {
    return { externalId: "doc_1", created: true };
  },
};

const mockDesktopMailManifest = {
  id: "mock-desktop-mail",
  category: "email",
  name: "Mock Desktop Mail",
  nameZh: "示例桌面邮箱",
  description: "Desktop-only provider manifest for runtime boundary verification.",
  runtimes: ["desktop"],
  capabilities: ["browse", "pull"],
  credentialFields: [
    { key: "host", type: "text", label: "Host", required: true },
    { key: "password", type: "secret", label: "Password", requiredForCreate: true },
  ],
  bindingFields: [
    { key: "mailbox", type: "text", label: "Mailbox", defaultValue: "INBOX" },
  ],
};

const mockDesktopMailProvider = {
  manifest: mockDesktopMailManifest,
  async testConnection() {
    return { ok: true, accountLabel: "Desktop Mailbox" };
  },
  async browse() {
    return { items: [], nextCursor: null };
  },
  async pull() {
    return { documents: [], nextCursor: null };
  },
};

describe("@edgeever/connectors open contract and registries", () => {
  test("default open-source registries ship empty with no built-in providers", () => {
    expect(createUniversalConnectorRegistry().listManifests()).toEqual([]);
    expect(createNodeConnectorRegistry().listManifests()).toEqual([]);
  });

  test("registered providers satisfy the standard connector contract and respect runtime boundaries", () => {
    const universal = createUniversalConnectorRegistry({
      providers: [mockDocsProvider],
      manifests: [mockDesktopMailManifest],
    });
    expect(universal.listManifests().map((item) => item.id)).toEqual(["mock-desktop-mail", "mock-docs"]);
    assertConnectorProviderContract(universal.requireProvider("mock-docs", "cloudflare"));
    expect(universal.getManifest("mock-desktop-mail")?.runtimes).toEqual(["desktop"]);
    expect(() => universal.requireProvider("mock-desktop-mail", "cloudflare")).toThrow(ConnectorError);
    expect(() => universal.requireProvider("mock-desktop-mail", "docker")).toThrow(ConnectorError);

    const nodeRegistry = createNodeConnectorRegistry({
      providers: [mockDocsProvider, mockDesktopMailProvider],
    });
    expect(() => nodeRegistry.requireProvider("mock-desktop-mail", "docker")).toThrow(ConnectorError);
    assertConnectorProviderContract(nodeRegistry.requireProvider("mock-desktop-mail", "desktop"));
  });

  test("credential and binding schema validation splits secrets and preserves existing values", () => {
    const initial = splitAndValidateCredentialInput(mockDocsManifest, {
      config: { baseUrl: "https://docs.example.com" },
      secrets: { apiToken: "tok_abc" },
      requireAll: true,
    });
    expect(initial.config).toEqual({ baseUrl: "https://docs.example.com" });
    expect(initial.secretsToUpdate).toEqual({ apiToken: "tok_abc" });
    expect(initial.configuredSecretKeys).toEqual(["apiToken"]);

    const updated = splitAndValidateCredentialInput(mockDocsManifest, {
      config: { baseUrl: "https://custom.example.com" },
      secrets: {},
      existingConfig: initial.config,
      existingSecretKeys: new Set(initial.configuredSecretKeys),
      requireAll: false,
    });
    expect(updated.config).toEqual({ baseUrl: "https://custom.example.com" });
    expect(updated.secretsToUpdate).toEqual({});
    expect(updated.configuredSecretKeys).toEqual(["apiToken"]);

    const bindingConfig = validateBindingConfig(mockDocsManifest, { folderId: "fld_1", limit: "50" });
    expect(bindingConfig).toEqual({ folderId: "fld_1", limit: 50 });
  });

  test("htmlToCleanMarkdown and decodeHtmlEntities normalize rich HTML safely", () => {
    expect(decodeHtmlEntities("A &amp; B &lt;3&gt; &quot;ok&quot;")).toBe('A & B <3> "ok"');
    const md = htmlToCleanMarkdown("<h1>Title</h1><p>Hello <strong>world</strong> &amp; friends</p>");
    expect(md).toContain("# Title");
    expect(md).toContain("Hello **world** & friends");
  });
});
