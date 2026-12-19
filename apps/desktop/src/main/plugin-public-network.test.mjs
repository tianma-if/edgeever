import { EventEmitter } from "node:events";
import { expect, test } from "bun:test";
import { createElectronPublicFetch, createPluginPublicNetworkRuntime, usesConfiguredProxy } from "./plugin-public-network.mjs";
const input = { url: "https://example.org/feed", method: "GET", headers: { Accept: "text/plain" } };

const createFakeClientRequest = (onEnd) => {
  const req = new EventEmitter();
  req.headers = {};
  req.aborted = false;
  req.setHeader = (key, value) => { req.headers[key] = value; };
  req.abort = () => { req.aborted = true; };
  req.end = () => { onEnd(req); };
  return req;
};

test("desktop public requests stay local, preserve safe metadata, and release their slot", async () => {
  let received;
  const runtime = createPluginPublicNetworkRuntime({ fetchPublic: async (url, init) => {
    received = { url, init };
    return new Response("desktop", { status: 202, headers: { "Content-Type": "text/plain", "Set-Cookie": "hidden" } });
  } });
  const result = await runtime.fetch("one", input);
  expect(received.url).toBe(input.url); expect(received.init.headers["User-Agent"]).toBe("EdgeEver-Plugins/1.0");
  expect(result.status).toBe(202); expect(new TextDecoder().decode(result.body)).toBe("desktop");
  expect(result.headers).toEqual({ "content-type": "text/plain" }); expect(runtime.activeCount).toBe(0);
});

test("desktop public requests enforce validation, concurrency, timeout and cancellation", async () => {
  let release; const gate = new Promise(resolve => { release = resolve; });
  const runtime = createPluginPublicNetworkRuntime({ maxConcurrent: 1, timeoutMs: 10_000, fetchPublic: async () => { await gate; return new Response("ok"); } });
  const pending = runtime.fetch("one", input).catch(error => error);
  const busy = await runtime.fetch("two", input).catch(error => error); expect(busy.message).toContain("Too many");
  expect(runtime.cancel("one")).toBe(true); const cancelled = await pending; expect(cancelled.message).toContain("cancelled"); expect(runtime.activeCount).toBe(0); release();
  await expect(runtime.fetch("private", { ...input, url: "https://127.0.0.1" })).rejects.toThrow();
  await expect(runtime.fetch("post", { ...input, method: "POST" })).rejects.toThrow();
});

test("electron public fetch allows TUN fake-ip and configured proxies while blocking private direct DNS", async () => {
  expect(usesConfiguredProxy("PROXY 127.0.0.1:7897")).toBe(true);
  expect(usesConfiguredProxy("SOCKS5 127.0.0.1:7897; DIRECT")).toBe(true);
  expect(usesConfiguredProxy("DIRECT")).toBe(false);
  expect(usesConfiguredProxy("")).toBe(false);

  const requestCalls = [];
  const runtime = createPluginPublicNetworkRuntime({
    fetchPublic: createElectronPublicFetch({
      resolveProxy: async () => "DIRECT",
      lookup: async () => [{ address: "198.18.1.9", family: 4 }, { address: "fc00::1", family: 6 }],
      request: (options) => {
        requestCalls.push(options);
        return createFakeClientRequest((req) => {
          const incoming = new EventEmitter();
          incoming.statusCode = 200;
          incoming.statusMessage = "OK";
          incoming.headers = { "content-type": "application/xml", "set-cookie": "ignored=1" };
          req.emit("response", incoming);
          incoming.emit("data", Buffer.from("<rss/>"));
          incoming.emit("end");
        });
      },
    }),
  });
  const ok = await runtime.fetch("tun-fake-ip", input);
  expect(ok.status).toBe(200);
  expect(new TextDecoder().decode(ok.body)).toBe("<rss/>");
  expect(ok.headers).toEqual({ "content-type": "application/xml" });
  expect(requestCalls[0]).toMatchObject({
    url: input.url,
    method: "GET",
    redirect: "manual",
    credentials: "omit",
    bypassCustomProtocolHandlers: true,
  });

  const blockedRuntime = createPluginPublicNetworkRuntime({
    fetchPublic: createElectronPublicFetch({
      resolveProxy: async () => "DIRECT",
      lookup: async () => [{ address: "127.0.0.1", family: 4 }],
      request: () => { throw new Error("should not connect"); },
    }),
  });
  await expect(blockedRuntime.fetch("direct-loopback", input)).rejects.toThrow(/public addresses/);

  let lookupCount = 0;
  let redirectRequest;
  const proxiedRuntime = createPluginPublicNetworkRuntime({
    fetchPublic: createElectronPublicFetch({
      resolveProxy: async () => "PROXY 127.0.0.1:7897",
      lookup: async () => { lookupCount += 1; return [{ address: "127.0.0.1", family: 4 }]; },
      request: () => {
        redirectRequest = createFakeClientRequest((req) => {
          req.emit("redirect", 302, "GET", "https://example.org/final-feed", { location: ["https://example.org/final-feed"], "set-cookie": "hidden=1" });
        });
        return redirectRequest;
      },
    }),
  });
  const redirected = await proxiedRuntime.fetch("proxied-redirect", input);
  expect(lookupCount).toBe(0);
  expect(redirectRequest.aborted).toBe(true);
  expect(redirected.status).toBe(302);
  expect(redirected.headers).toEqual({ location: "https://example.org/final-feed" });
  expect(redirected.body.byteLength).toBe(0);
});

test("desktop preload and main process expose the local transport pair", async () => {
  const [main, preload] = await Promise.all([
    Promise.all([
      Bun.file(new URL("./index.mjs", import.meta.url)).text(),
      Bun.file(new URL("./main-ipc-handlers.mjs", import.meta.url)).text(),
    ]).then((parts) => parts.join("\n")),
    Bun.file(new URL("../preload/index.cjs", import.meta.url)).text(),
  ]);
  expect(main).toContain("createElectronPublicFetch(");
  expect(main).toContain("session.defaultSession.resolveProxy(url)");
  expect(main).toContain('ipcMain.handle("desktop:public-network-fetch"');
  expect(main).toContain('ipcMain.on("desktop:cancel-public-network-fetch"');
  expect(preload).toContain('publicNetworkFetch: (requestId, input) => ipcRenderer.invoke("desktop:public-network-fetch"');
  expect(preload).toContain('ipcRenderer.send("desktop:cancel-public-network-fetch"');
});
