import type { Duplex } from "node:stream";
import {
  ConnectorError,
  type ConnectorBrowseItem,
  type ConnectorBrowseParams,
  type ConnectorBrowseResult,
  type ConnectorDocument,
  type ConnectorExecutionContext,
  type ConnectorProvider,
  type ConnectorPullParams,
  type ConnectorPullResult,
  type ConnectorTestResult,
} from "../../contract";
import { MinimalImapClient, type ImapConnectionConfig } from "./imap-client";
import { emailImapManifest } from "./manifest";
import { parseRawMimeEmail } from "./mime-parser";

export interface EmailImapProviderOptions {
  createSocket?: (options: { host: string; port: number; tls: boolean }) => Promise<Duplex>;
  timeoutMs?: number;
}

const buildImapConfig = (
  context: ConnectorExecutionContext,
  options?: EmailImapProviderOptions,
): ImapConnectionConfig => {
  const host = String(context.config.host ?? "").trim();
  const port = Number(context.config.port ?? 993);
  const tls = context.config.tls !== false;
  const username = String(context.config.username ?? "").trim();
  const password = String(context.secrets.password ?? "").trim();
  if (!host || !username || !password || !Number.isFinite(port) || port <= 0) {
    throw new ConnectorError(
      "missing_connector_field",
      "IMAP host, port, username, and authorization password are required.",
      400,
    );
  }
  return {
    host,
    port,
    tls,
    username,
    password,
    timeoutMs: options?.timeoutMs,
    createSocket: options?.createSocket,
  };
};

const parseCursorUid = (cursor: string | null | undefined, mailbox: string): number => {
  if (!cursor) return 0;
  const prefix = `${mailbox}:`;
  if (cursor.startsWith(prefix)) {
    const parsed = Number.parseInt(cursor.slice(prefix.length), 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  }
  const numeric = Number.parseInt(cursor, 10);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : 0;
};

const matchesSenderFilter = (fromHeader: string, filterRaw: unknown): boolean => {
  const filterText = typeof filterRaw === "string" ? filterRaw.trim() : "";
  if (!filterText) return true;
  const patterns = filterText.split(/[\n,]+/).map((item) => item.trim().toLowerCase()).filter(Boolean);
  if (patterns.length === 0) return true;
  const haystack = fromHeader.toLowerCase();
  return patterns.some((pattern) => haystack.includes(pattern));
};

const matchesSubjectFilter = (subject: string, filterRaw: unknown): boolean => {
  const filterText = typeof filterRaw === "string" ? filterRaw.trim().toLowerCase() : "";
  if (!filterText) return true;
  return subject.toLowerCase().includes(filterText);
};

export const createEmailImapProvider = (options?: EmailImapProviderOptions): ConnectorProvider => ({
  manifest: emailImapManifest,

  async testConnection(context: ConnectorExecutionContext): Promise<ConnectorTestResult> {
    const config = buildImapConfig(context, options);
    const client = new MinimalImapClient(config);
    await client.connect();
    try {
      await client.login();
      const mailboxes = await client.listMailboxes();
      return {
        ok: true,
        accountLabel: `${config.username} (${mailboxes.length} folders)`,
      };
    } finally {
      await client.logout();
    }
  },

  async browse(
    context: ConnectorExecutionContext,
    params: ConnectorBrowseParams,
  ): Promise<ConnectorBrowseResult> {
    const config = buildImapConfig(context, options);
    const client = new MinimalImapClient(config);
    await client.connect();
    try {
      await client.login();
      const mailboxes = await client.listMailboxes();
      const needle = params.query?.trim().toLowerCase() ?? "";
      const items: ConnectorBrowseItem[] = mailboxes
        .filter((name) => !needle || name.toLowerCase().includes(needle))
        .map((name) => ({
          id: name,
          title: name,
          kind: "mailbox",
          selectable: false,
        }));
      return { items, nextCursor: null };
    } finally {
      await client.logout();
    }
  },

  async pull(
    context: ConnectorExecutionContext,
    params: ConnectorPullParams,
  ): Promise<ConnectorPullResult> {
    const config = buildImapConfig(context, options);
    const mailbox = String(params.bindingConfig.mailbox ?? "INBOX").trim() || "INBOX";
    const maxItems = Math.max(1, Math.min(Number(params.limit ?? params.bindingConfig.maxItems ?? 20), 50));
    const lastUid = parseCursorUid(params.cursor, mailbox);

    const client = new MinimalImapClient(config);
    await client.connect();
    try {
      await client.login();
      await client.selectMailbox(mailbox);

      const candidateUids = await client.searchUidsAfter(lastUid);
      if (candidateUids.length === 0) {
        return {
          documents: [],
          nextCursor: params.cursor ?? (lastUid > 0 ? `${mailbox}:${lastUid}` : null),
          hasMore: false,
        };
      }

      // First run with no cursor pulls the most recent `maxItems` messages instead of scanning the whole mailbox history.
      const batchUids = lastUid === 0 && candidateUids.length > maxItems
        ? candidateUids.slice(-maxItems)
        : candidateUids.slice(0, maxItems);
      const hasMore = lastUid > 0 && candidateUids.length > batchUids.length;

      const fetched = await client.fetchMessagesByUid(batchUids);
      const documents: ConnectorDocument[] = [];
      let highestUid = lastUid;

      for (const message of fetched) {
        if (message.uid > highestUid) highestUid = message.uid;
        const parsed = parseRawMimeEmail(message.raw);
        if (!matchesSenderFilter(parsed.from, params.bindingConfig.senderFilter)) continue;
        if (!matchesSubjectFilter(parsed.subject, params.bindingConfig.subjectFilter)) continue;

        const externalId = parsed.messageId
          ? `imap:${mailbox}:${parsed.messageId}`
          : `imap:${mailbox}:uid:${message.uid}`;

        const fallbackDate = message.internalDate && Number.isFinite(Date.parse(message.internalDate))
          ? new Date(Date.parse(message.internalDate)).toISOString()
          : undefined;

        documents.push({
          externalId,
          title: parsed.subject,
          markdown: parsed.markdown,
          sourceCreatedAt: parsed.date ?? fallbackDate,
          sourceUpdatedAt: parsed.date ?? fallbackDate,
          revision: String(message.uid),
          metadata: {
            mailbox,
            uid: message.uid,
            from: parsed.from,
          },
        });
      }

      return {
        documents,
        nextCursor: highestUid > 0 ? `${mailbox}:${highestUid}` : params.cursor ?? null,
        hasMore,
      };
    } finally {
      await client.logout();
    }
  },
});

export const emailImapProvider = createEmailImapProvider();
