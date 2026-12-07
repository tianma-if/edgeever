export * from "./contract";
export { ConnectorRegistry } from "./registry";
export { htmlToCleanMarkdown, decodeHtmlEntities } from "./html-to-markdown";
export { notionManifest, notionProvider, normalizeNotionId, normalizeNotionMarkdown } from "./providers/notion/index";
export {
  feishuDocsManifest,
  feishuDocsProvider,
  extractFeishuDocToken,
  normalizeFeishuMarkdown,
} from "./providers/feishu-docs/index";
export { emailImapManifest } from "./providers/email-imap/manifest";
export { decodeRfc2047Header, parseRawMimeEmail, type ParsedEmailMessage } from "./providers/email-imap/mime-parser";

import { ConnectorRegistry } from "./registry";
import { notionProvider } from "./providers/notion/index";
import { feishuDocsProvider } from "./providers/feishu-docs/index";
import { emailImapManifest } from "./providers/email-imap/manifest";

/**
 * Pure Web/Edge-safe registry shared by all server runtimes (Cloudflare Workers and
 * self-hosted Docker), Web UI, and API validation.
 * Registers universal HTTP providers (Notion, Feishu Docs) plus the declarative manifest for
 * desktop-only providers (Email IMAP) so UI and config validation work identically everywhere
 * without coupling server runtimes to Node TCP sockets.
 */
export const createUniversalConnectorRegistry = (): ConnectorRegistry =>
  new ConnectorRegistry()
    .registerProvider(notionProvider)
    .registerProvider(feishuDocsProvider)
    .registerManifest(emailImapManifest);
