export * from "./contract";
export { ConnectorRegistry } from "./registry";
export { htmlToCleanMarkdown, decodeHtmlEntities } from "./html-to-markdown";
export { notionManifest, notionProvider, normalizeNotionId } from "./providers/notion/index";
export { feishuDocsManifest, feishuDocsProvider, extractFeishuDocToken } from "./providers/feishu-docs/index";
export { emailImapManifest } from "./providers/email-imap/manifest";
export { decodeRfc2047Header, parseRawMimeEmail, type ParsedEmailMessage } from "./providers/email-imap/mime-parser";

import { ConnectorRegistry } from "./registry";
import { notionProvider } from "./providers/notion/index";
import { feishuDocsProvider } from "./providers/feishu-docs/index";
import { emailImapManifest } from "./providers/email-imap/manifest";

/**
 * Pure Web/Edge-safe registry for Cloudflare Workers, Web UI, and shared API validation.
 * Registers universal providers (Notion, Feishu Docs) plus the declarative manifest for
 * desktop/Node-only providers (Email IMAP) so UI and config validation work everywhere
 * without bundling Node TCP sockets into Cloudflare Workers.
 */
export const createUniversalConnectorRegistry = (): ConnectorRegistry =>
  new ConnectorRegistry()
    .registerProvider(notionProvider)
    .registerProvider(feishuDocsProvider)
    .registerManifest(emailImapManifest);
