import net from "node:net";
import tls from "node:tls";
import type { Duplex } from "node:stream";
import { ConnectorError } from "../../contract";

export interface ImapConnectionConfig {
  host: string;
  port: number;
  tls: boolean;
  username: string;
  password: string;
  timeoutMs?: number;
  createSocket?: (options: { host: string; port: number; tls: boolean }) => Promise<Duplex>;
}

export interface ImapFetchedMessage {
  uid: number;
  internalDate?: string;
  raw: string;
}

const escapeImapString = (value: string): string =>
  `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

const defaultCreateSocket = ({ host, port, tls: useTls }: { host: string; port: number; tls: boolean }) =>
  new Promise<Duplex>((resolve, reject) => {
    const socket = useTls
      ? tls.connect({ host, port, servername: host, rejectUnauthorized: true })
      : net.connect({ host, port });
    const onError = (error: Error) => {
      socket.removeListener("connect", onReady);
      socket.removeListener("secureConnect", onReady);
      reject(error);
    };
    const onReady = () => {
      socket.removeListener("error", onError);
      resolve(socket);
    };
    socket.once("error", onError);
    socket.once(useTls ? "secureConnect" : "connect", onReady);
  });

/**
 * Minimal, dependency-free IMAP4rev1 client for desktop/Node execution.
 * Supports tagged commands, literal `{N}` payload framing, LOGIN, LIST, SELECT,
 * UID SEARCH, UID FETCH (BODY.PEEK[]), and LOGOUT.
 */
export class MinimalImapClient {
  private socket: Duplex | null = null;
  private buffer = Buffer.alloc(0);
  private tagCounter = 0;
  private waiter: (() => void) | null = null;
  private closedError: Error | null = null;
  private readonly timeoutMs: number;

  constructor(private readonly config: ImapConnectionConfig) {
    this.timeoutMs = config.timeoutMs ?? 20_000;
  }

  async connect(): Promise<void> {
    const factory = this.config.createSocket ?? defaultCreateSocket;
    try {
      this.socket = await factory({
        host: this.config.host,
        port: this.config.port,
        tls: this.config.tls,
      });
    } catch (error) {
      throw new ConnectorError(
        "connector_connection_failed",
        `Failed to connect to IMAP server ${this.config.host}:${this.config.port}: ${error instanceof Error ? error.message : String(error)}`,
        502,
      );
    }

    this.socket.on("data", (chunk: Buffer | string) => {
      const next = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, "latin1");
      this.buffer = Buffer.concat([this.buffer, next]);
      const wake = this.waiter;
      this.waiter = null;
      wake?.();
    });
    this.socket.on("error", (error: Error) => {
      this.closedError = error;
      const wake = this.waiter;
      this.waiter = null;
      wake?.();
    });
    this.socket.on("close", () => {
      this.closedError ??= new Error("IMAP connection closed unexpectedly.");
      const wake = this.waiter;
      this.waiter = null;
      wake?.();
    });

    // Read server greeting
    const greeting = await this.readLine();
    if (!greeting.startsWith("* OK") && !greeting.startsWith("* PREAUTH")) {
      throw new ConnectorError("connector_connection_failed", `Unexpected IMAP greeting: ${greeting}`, 502);
    }
  }

  private waitForMoreData(): Promise<void> {
    if (this.closedError) return Promise.reject(this.closedError);
    return new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiter = null;
        reject(new ConnectorError("connector_timeout", "IMAP operation timed out.", 504));
      }, this.timeoutMs);
      this.waiter = () => {
        clearTimeout(timer);
        if (this.closedError && this.buffer.length === 0) {
          reject(this.closedError);
          return;
        }
        resolve();
      };
    });
  }

  private async readLine(): Promise<string> {
    while (true) {
      const index = this.buffer.indexOf("\r\n");
      if (index >= 0) {
        const line = this.buffer.subarray(0, index).toString("latin1");
        this.buffer = this.buffer.subarray(index + 2);
        return line;
      }
      await this.waitForMoreData();
    }
  }

  private async readExactBytes(length: number): Promise<Buffer> {
    while (this.buffer.length < length) {
      await this.waitForMoreData();
    }
    const slice = this.buffer.subarray(0, length);
    this.buffer = this.buffer.subarray(length);
    return slice;
  }

  private async sendCommand(command: string): Promise<{
    lines: string[];
    literals: Array<{ headerLine: string; data: Buffer }>;
    statusLine: string;
  }> {
    if (!this.socket) {
      throw new ConnectorError("connector_connection_failed", "IMAP socket is not connected.", 500);
    }
    this.tagCounter += 1;
    const tag = `A${String(this.tagCounter).padStart(4, "0")}`;
    this.socket.write(`${tag} ${command}\r\n`);

    const lines: string[] = [];
    const literals: Array<{ headerLine: string; data: Buffer }> = [];

    while (true) {
      const line = await this.readLine();
      if (line.startsWith(`${tag} `)) {
        const rest = line.slice(tag.length + 1);
        if (!rest.startsWith("OK")) {
          const isAuth = command.startsWith("LOGIN ");
          throw new ConnectorError(
            isAuth ? "connector_auth_failed" : "connector_upstream_error",
            `IMAP command failed: ${rest}`,
            isAuth ? 401 : 502,
          );
        }
        return { lines, literals, statusLine: rest };
      }

      const literalMatch = /\{(\d+)\}$/.exec(line);
      if (literalMatch) {
        const byteCount = Number.parseInt(literalMatch[1], 10);
        const data = await this.readExactBytes(byteCount);
        literals.push({ headerLine: line, data });
        // Consume the remainder of the untagged line after the literal
        const trailing = await this.readLine();
        lines.push(`${line} ${trailing}`);
      } else {
        lines.push(line);
      }
    }
  }

  async login(): Promise<void> {
    await this.sendCommand(
      `LOGIN ${escapeImapString(this.config.username)} ${escapeImapString(this.config.password)}`,
    );
  }

  async listMailboxes(): Promise<string[]> {
    const { lines } = await this.sendCommand('LIST "" "*"');
    const mailboxes: string[] = [];
    for (const line of lines) {
      if (!line.startsWith("* LIST ")) continue;
      // Match trailing quoted or unquoted mailbox name
      const quoted = /"([^"]+)"\s*$/.exec(line);
      if (quoted) {
        mailboxes.push(quoted[1]);
        continue;
      }
      const parts = line.trim().split(/\s+/);
      const last = parts[parts.length - 1];
      if (last) mailboxes.push(last);
    }
    return mailboxes;
  }

  async selectMailbox(mailbox: string): Promise<void> {
    await this.sendCommand(`EXAMINE ${escapeImapString(mailbox)}`);
  }

  async searchUidsAfter(lastUid: number): Promise<number[]> {
    const startUid = Math.max(1, Math.floor(lastUid) + 1);
    const { lines } = await this.sendCommand(`UID SEARCH UID ${startUid}:*`);
    const uids: number[] = [];
    for (const line of lines) {
      if (!line.startsWith("* SEARCH")) continue;
      const tokens = line.slice("* SEARCH".length).trim().split(/\s+/).filter(Boolean);
      for (const token of tokens) {
        const uid = Number.parseInt(token, 10);
        if (Number.isFinite(uid) && uid > lastUid) uids.push(uid);
      }
    }
    return uids.sort((a, b) => a - b);
  }

  async fetchMessagesByUid(uids: number[]): Promise<ImapFetchedMessage[]> {
    if (uids.length === 0) return [];
    const uidSet = uids.join(",");
    const { literals } = await this.sendCommand(`UID FETCH ${uidSet} (UID INTERNALDATE BODY.PEEK[])`);
    const messages: ImapFetchedMessage[] = [];
    for (const entry of literals) {
      const uidMatch = /\bUID\s+(\d+)/i.exec(entry.headerLine);
      const dateMatch = /\bINTERNALDATE\s+"([^"]+)"/i.exec(entry.headerLine);
      const uid = uidMatch ? Number.parseInt(uidMatch[1], 10) : 0;
      if (!uid) continue;
      messages.push({
        uid,
        internalDate: dateMatch?.[1],
        raw: entry.data.toString("latin1"),
      });
    }
    return messages.sort((a, b) => a.uid - b.uid);
  }

  async logout(): Promise<void> {
    if (!this.socket) return;
    try {
      await this.sendCommand("LOGOUT");
    } catch {
      // Ignore logout failure on closing sockets
    } finally {
      this.socket.destroy();
      this.socket = null;
    }
  }
}
