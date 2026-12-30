import { expect, test } from "bun:test";
import { bindDeferredMemoSync, scheduleBeforeSuspend } from "./deferred-web-save";
import { SYNC_QUEUE_CHANGED_EVENT, SYNC_QUEUE_DEFERRED_EVENT } from "./sync-events";

function browser() {
  const timers = new Map();
  const host = Object.assign(new EventTarget(), {
    document: Object.assign(new EventTarget(), { visibilityState: "visible" }),
    setTimeout(callback, delay) { timers.set(callback, delay); return callback; },
    clearTimeout(callback) { timers.delete(callback); },
  });
  const hide = () => {
    host.document.visibilityState = "hidden";
    host.document.dispatchEvent(new Event("visibilitychange"));
    host.dispatchEvent(new Event("pagehide"));
  };
  const defer = () => host.dispatchEvent(new Event(SYNC_QUEUE_DEFERRED_EVENT));
  return { host, timers, hide, defer };
}

test("flushes an edit once on suspend, even if the queue event arrives after pagehide", async () => {
  const { host, timers, hide, defer } = browser();
  let saves = 0, uploads = 0;
  const stop = bindDeferredMemoSync(async () => { uploads++; }, host);
  scheduleBeforeSuspend(async () => { saves++; await Promise.resolve(); defer(); }, 1200, host);
  hide();
  await Promise.resolve();
  expect([saves, uploads, timers.size]).toEqual([1, 1, 0]);
  stop();
});

test("coalesces edits, throttles subsequent uploads and cancels stale timers", async () => {
  const { host, timers, hide, defer } = browser();
  let uploads = 0;
  const stop = bindDeferredMemoSync(async () => { uploads++; }, host);
  defer();
  defer();
  expect([...timers.values()]).toEqual([3000]);
  await [...timers.keys()][0]();
  await Promise.resolve();
  defer();
  expect([...timers.values()][0]).toBeGreaterThan(29000);
  host.dispatchEvent(new Event(SYNC_QUEUE_CHANGED_EVENT));
  expect(uploads).toBe(2);
  defer();
  stop();
  hide();
  expect([timers.size, uploads]).toEqual([0, 2]);
});

test("a late hidden commit retries after the in-flight snapshot without overlapping", async () => {
  const { host, hide, defer } = browser();
  let finish, uploads = 0;
  const stop = bindDeferredMemoSync(async () => {
    uploads++;
    if (uploads === 1) await new Promise(resolve => { finish = resolve; });
  }, host);
  defer();
  hide();
  defer();
  defer();
  expect(uploads).toBe(1);
  finish();
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(uploads).toBe(2);
  stop();
});

test("a pagehide before visibilitychange flushes a late commit until pageshow", async () => {
  const { host, timers, defer } = browser();
  let uploads = 0;
  const stop = bindDeferredMemoSync(async () => { uploads++; }, host);
  scheduleBeforeSuspend(async () => { await Promise.resolve(); defer(); }, 1200, host);
  host.dispatchEvent(new Event("pagehide"));
  await Promise.resolve();
  expect([uploads, timers.size]).toEqual([1, 0]);
  host.dispatchEvent(new Event("pageshow"));
  defer();
  expect(uploads).toBe(1);
  expect([...timers.values()][0]).toBeGreaterThan(29000);
  stop();
});

test("desktop stays on the original timer across suspension", () => {
  const { host, timers, hide, defer } = browser();
  host.edgeeverDesktop = { isAvailable: true };
  let uploads = 0;
  const stop = bindDeferredMemoSync(async () => { uploads++; }, host);
  defer();
  hide();
  defer();
  expect(uploads).toBe(0);
  expect([...timers.values()]).toEqual([30000]);
  stop();
  expect(timers.size).toBe(0);
});
