import { htmlToCleanMarkdown } from "../../html-to-markdown";

export interface ParsedEmailMessage {
  subject: string;
  from: string;
  to: string;
  date: string | null;
  messageId: string | null;
  textBody: string;
  htmlBody: string;
  markdown: string;
  attachments: Array<{
    filename: string;
    mimeType: string;
    sizeBytes: number;
  }>;
}

const decodeBytesWithCharset = (bytes: Uint8Array, charsetRaw?: string): string => {
  const charset = (charsetRaw ?? "utf-8").trim().toLowerCase().replace(/^["']|["']$/g, "");
  const mapped = charset === "gb2312" || charset === "gbk" ? "gb18030" : charset;
  try {
    return new TextDecoder(mapped, { fatal: false }).decode(bytes);
  } catch {
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  }
};

const base64ToBytes = (value: string): Uint8Array => {
  const cleaned = value.replace(/\s+/g, "");
  const binary = atob(cleaned);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
};

const quotedPrintableToBytes = (value: string, isHeaderQ = false): Uint8Array => {
  const normalized = isHeaderQ
    ? value.replace(/_/g, " ")
    : value.replace(/=\r?\n/g, "");
  const bytes: number[] = [];
  for (let i = 0; i < normalized.length; i += 1) {
    if (normalized[i] === "=" && i + 2 < normalized.length) {
      const hex = normalized.slice(i + 1, i + 3);
      if (/^[0-9a-fA-F]{2}$/.test(hex)) {
        bytes.push(Number.parseInt(hex, 16));
        i += 2;
        continue;
      }
    }
    bytes.push(normalized.charCodeAt(i) & 0xff);
  }
  return new Uint8Array(bytes);
};

export const decodeRfc2047Header = (raw: string): string => {
  if (!raw) return "";
  // Collapse whitespace between adjacent encoded-words per RFC 2047 §6.2
  const collapsed = raw.replace(/\?=\s+=\?/g, "?==?");
  return collapsed.replace(/=\?([^?]+)\?([bBqQ])\?([^?]*)\?=/g, (_match, charset: string, encoding: string, text: string) => {
    try {
      const bytes = encoding.toUpperCase() === "B"
        ? base64ToBytes(text)
        : quotedPrintableToBytes(text, true);
      return decodeBytesWithCharset(bytes, charset);
    } catch {
      return text;
    }
  });
};

const splitHeaderAndBody = (raw: string): { headerBlock: string; body: string } => {
  const crlfIndex = raw.indexOf("\r\n\r\n");
  const lfIndex = raw.indexOf("\n\n");
  if (crlfIndex >= 0 && (lfIndex < 0 || crlfIndex <= lfIndex)) {
    return { headerBlock: raw.slice(0, crlfIndex), body: raw.slice(crlfIndex + 4) };
  }
  if (lfIndex >= 0) {
    return { headerBlock: raw.slice(0, lfIndex), body: raw.slice(lfIndex + 2) };
  }
  return { headerBlock: raw, body: "" };
};

const parseHeaders = (headerBlock: string): Record<string, string> => {
  const unfolded = headerBlock.replace(/\r?\n[ \t]+/g, " ");
  const headers: Record<string, string> = {};
  for (const line of unfolded.split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (!headers[key]) headers[key] = value;
  }
  return headers;
};

const extractHeaderParam = (headerValue: string | undefined, name: string): string | undefined => {
  if (!headerValue) return undefined;
  const quoted = new RegExp(`(?:^|;)\\s*${name}\\s*=\\s*"([^"]*)"`, "i").exec(headerValue);
  if (quoted) return quoted[1];
  const bare = new RegExp(`(?:^|;)\\s*${name}\\s*=\\s*([^;\\s]+)`, "i").exec(headerValue);
  return bare?.[1];
};

const decodeTransferBody = (body: string, transferEncoding: string | undefined, charset?: string): string => {
  const encoding = (transferEncoding ?? "").trim().toLowerCase();
  if (encoding === "base64") {
    try {
      return decodeBytesWithCharset(base64ToBytes(body), charset);
    } catch {
      return body;
    }
  }
  if (encoding === "quoted-printable") {
    return decodeBytesWithCharset(quotedPrintableToBytes(body, false), charset);
  }
  const bytes = new Uint8Array(body.length);
  for (let i = 0; i < body.length; i += 1) {
    bytes[i] = body.charCodeAt(i) & 0xff;
  }
  return decodeBytesWithCharset(bytes, charset);
};

interface CollectedParts {
  textParts: string[];
  htmlParts: string[];
  attachments: Array<{ filename: string; mimeType: string; sizeBytes: number }>;
}

const collectMimeParts = (rawEntity: string, collected: CollectedParts, depth = 0): void => {
  if (depth > 8) return;
  const { headerBlock, body } = splitHeaderAndBody(rawEntity);
  const headers = parseHeaders(headerBlock);
  const contentType = headers["content-type"] ?? "text/plain; charset=utf-8";
  const mimeType = contentType.split(";")[0].trim().toLowerCase();
  const disposition = (headers["content-disposition"] ?? "").toLowerCase();
  const transferEncoding = headers["content-transfer-encoding"];
  const charset = extractHeaderParam(contentType, "charset");

  if (mimeType.startsWith("multipart/")) {
    const boundary = extractHeaderParam(contentType, "boundary");
    if (!boundary) return;
    const delimiter = `--${boundary}`;
    const segments = body.split(delimiter);
    for (let i = 1; i < segments.length; i += 1) {
      const segment = segments[i];
      if (segment.startsWith("--")) break;
      const trimmed = segment.replace(/^\r?\n/, "").replace(/\r?\n$/, "");
      if (trimmed) collectMimeParts(trimmed, collected, depth + 1);
    }
    return;
  }

  const filename = decodeRfc2047Header(
    extractHeaderParam(headers["content-disposition"], "filename")
    ?? extractHeaderParam(contentType, "name")
    ?? "",
  ).trim();

  if (disposition.startsWith("attachment") || (filename && mimeType !== "text/plain" && mimeType !== "text/html")) {
    const estimatedBytes = transferEncoding?.toLowerCase() === "base64"
      ? Math.floor(body.replace(/\s+/g, "").length * 0.75)
      : body.length;
    collected.attachments.push({
      filename: filename || "attachment",
      mimeType,
      sizeBytes: estimatedBytes,
    });
    return;
  }

  const decoded = decodeTransferBody(body, transferEncoding, charset).trim();
  if (!decoded) return;
  if (mimeType === "text/html") {
    collected.htmlParts.push(decoded);
  } else if (mimeType === "text/plain") {
    collected.textParts.push(decoded);
  }
};

export const parseRawMimeEmail = (rawEmail: string): ParsedEmailMessage => {
  const { headerBlock } = splitHeaderAndBody(rawEmail);
  const headers = parseHeaders(headerBlock);
  const subject = decodeRfc2047Header(headers.subject ?? "").trim() || "(No Subject)";
  const from = decodeRfc2047Header(headers.from ?? "").trim();
  const to = decodeRfc2047Header(headers.to ?? "").trim();
  const messageId = headers["message-id"]?.trim() ?? null;

  let dateIso: string | null = null;
  if (headers.date) {
    const parsed = Date.parse(headers.date);
    if (Number.isFinite(parsed)) dateIso = new Date(parsed).toISOString();
  }

  const collected: CollectedParts = { textParts: [], htmlParts: [], attachments: [] };
  collectMimeParts(rawEmail, collected);

  const textBody = collected.textParts.join("\n\n").trim();
  const htmlBody = collected.htmlParts.join("\n\n").trim();
  const bodyMarkdown = htmlBody
    ? htmlToCleanMarkdown(htmlBody)
    : textBody;

  const metaLines: string[] = [];
  if (from) metaLines.push(`- **From**: ${from}`);
  if (to) metaLines.push(`- **To**: ${to}`);
  if (dateIso) metaLines.push(`- **Date**: ${dateIso}`);
  if (collected.attachments.length > 0) {
    const names = collected.attachments.map((item) => item.filename).join(", ");
    metaLines.push(`- **Attachments**: ${names}`);
  }

  const headerSection = metaLines.length > 0 ? `${metaLines.join("\n")}\n\n---\n\n` : "";
  const markdown = `${headerSection}${bodyMarkdown || "(Empty email body)"}`.trim();

  return {
    subject,
    from,
    to,
    date: dateIso,
    messageId,
    textBody,
    htmlBody,
    markdown,
    attachments: collected.attachments,
  };
};
