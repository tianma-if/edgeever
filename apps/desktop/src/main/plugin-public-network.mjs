import { lookup as defaultDnsLookup } from "node:dns/promises";
import { nodePublicFetch } from "@edgeever/public-network/node";
import {
  PUBLIC_NETWORK_TIMEOUT_MS,
  isPublicAddress,
  isTunnelFakeIpAddress,
  publicRequestHeaders,
  publicResponseHeaders,
  readPublicBody,
  validatePublicUrl,
} from "@edgeever/public-network/policy";

export function usesConfiguredProxy(proxyRules) {
  if (typeof proxyRules !== "string") return false;
  const first = proxyRules.split(";").map((entry) => entry.trim()).find(Boolean);
  return Boolean(first && !/^direct\b/i.test(first));
}

export function isDesktopPublicAddress(address) {
  return isPublicAddress(address) || isTunnelFakeIpAddress(address);
}

const toHeaders = (rawHeaders = {}) => {
  const headers = new Headers();
  for (const [key, value] of Object.entries(rawHeaders)) {
    if (value !== undefined) headers.set(key, Array.isArray(value) ? value.join(", ") : String(value));
  }
  return headers;
};

export function createElectronPublicFetch({
  request,
  resolveProxy = async () => "DIRECT",
  lookup = defaultDnsLookup,
}) {
  return async function electronPublicFetch(input, init = {}) {
    const url = validatePublicUrl(input);
    const signal = init.signal;
    signal?.throwIfAborted();
    const proxyRules = await Promise.resolve(resolveProxy(url.href)).catch(() => "DIRECT");
    signal?.throwIfAborted();
    if (!usesConfiguredProxy(proxyRules)) {
      const addresses = await lookup(url.hostname, { all: true, verbatim: true });
      signal?.throwIfAborted();
      if (!addresses.length || addresses.some((entry) => !isDesktopPublicAddress(entry.address))) {
        throw new Error("The destination does not resolve exclusively to public addresses.");
      }
    }
    const method = init.method ?? "GET";
    const headers = Object.fromEntries(new Headers(init.headers));
    return new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason ?? new Error("Public network request cancelled"));
        return;
      }
      let settled = false;
      const req = request({
        url: url.href,
        method,
        redirect: "manual",
        credentials: "omit",
        bypassCustomProtocolHandlers: true,
      });
      for (const [key, value] of Object.entries(headers)) req.setHeader(key, value);
      const cleanup = () => {
        signal?.removeEventListener("abort", onAbort);
      };
      const onAbort = () => {
        if (!settled) {
          settled = true;
          cleanup();
          reject(signal.reason ?? new Error("Public network request cancelled"));
        }
        req.abort();
      };
      signal?.addEventListener("abort", onAbort, { once: true });

      req.on("redirect", (statusCode, _redirectMethod, redirectUrl, responseHeaders) => {
        if (settled) return;
        settled = true;
        cleanup();
        const responseHeaderBag = toHeaders(responseHeaders);
        if (redirectUrl && !responseHeaderBag.has("location")) {
          responseHeaderBag.set("location", redirectUrl);
        }
        const status = statusCode >= 300 && statusCode < 400 ? statusCode : 302;
        req.abort();
        resolve(new Response(null, { status, headers: responseHeaderBag }));
      });

      req.on("response", (incoming) => {
        if (settled) return;
        settled = true;
        const responseHeaderBag = toHeaders(incoming.headers);
        const rawStatus = incoming.statusCode;
        const status = typeof rawStatus === "number" && rawStatus >= 200 && rawStatus <= 599 ? rawStatus : 502;
        if (method === "HEAD" || [204, 205, 304].includes(status) || (status >= 300 && status < 400)) {
          cleanup();
          req.abort();
          resolve(new Response(null, { status, statusText: incoming.statusMessage, headers: responseHeaderBag }));
          return;
        }
        const body = new ReadableStream({
          start(controller) {
            let closed = false;
            const finish = () => {
              if (closed) return;
              closed = true;
              cleanup();
              controller.close();
            };
            const fail = (error) => {
              if (closed) return;
              closed = true;
              cleanup();
              controller.error(error);
            };
            incoming.on("data", (chunk) => {
              if (!closed) controller.enqueue(new Uint8Array(chunk));
            });
            incoming.on("end", finish);
            incoming.on("aborted", () => fail(signal?.aborted ? signal.reason : new Error("Public network response aborted")));
            incoming.on("error", fail);
          },
          cancel() {
            cleanup();
            req.abort();
          },
        });
        resolve(new Response(body, { status, statusText: incoming.statusMessage, headers: responseHeaderBag }));
      });

      req.on("error", (error) => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(error);
      });
      req.end();
    });
  };
}

export function createPluginPublicNetworkRuntime({ fetchPublic = nodePublicFetch, timeoutMs = PUBLIC_NETWORK_TIMEOUT_MS, maxConcurrent = 4 } = {}) {
  const active = new Map();
  return {
    async fetch(requestId, input) {
      if (typeof requestId !== "string" || requestId.length < 1 || requestId.length > 100 || !input || typeof input !== "object") throw new Error("Invalid public network request");
      const url = validatePublicUrl(input.url);
      const method = input.method ?? "GET";
      if (!["GET", "HEAD"].includes(method)) throw new Error("Public transport supports GET/HEAD only");
      const headers = publicRequestHeaders(input.headers ?? {});
      if (active.size >= maxConcurrent || active.has(requestId)) throw new Error("Too many public network requests");
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(new Error("Public network request timed out")), timeoutMs);
      active.set(requestId, controller);
      try {
        const aborted = new Promise((_, reject) => {
          if (controller.signal.aborted) reject(controller.signal.reason);
          else controller.signal.addEventListener("abort", () => reject(controller.signal.reason), { once: true });
        });
        const response = await Promise.race([
          fetchPublic(url.href, { method, headers: { ...headers, "User-Agent": "EdgeEver-Plugins/1.0" }, redirect: "manual", signal: controller.signal }),
          aborted,
        ]);
        const bytes = await readPublicBody(response, controller.signal);
        return { url: url.href, status: response.status, statusText: response.statusText, headers: publicResponseHeaders(response.headers), body: bytes.buffer };
      } finally {
        clearTimeout(timeout);
        active.delete(requestId);
      }
    },
    cancel(requestId) {
      const controller = active.get(requestId);
      if (!controller) return false;
      controller.abort(new Error("Public network request cancelled"));
      return true;
    },
    get activeCount() { return active.size; },
  };
}
