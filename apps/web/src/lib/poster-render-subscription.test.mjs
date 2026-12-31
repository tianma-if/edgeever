import { afterEach, beforeEach, expect, mock, test } from "bun:test";
import { POSTER_RENDER_AVAILABLE } from "@edgeever/shared/poster-render-events";
import { subscribeToPosterRenders } from "./poster-render-subscription";

class TestSocket extends EventTarget {
  open() { this.dispatchEvent(new Event("open")); }
  notify() { this.dispatchEvent(new MessageEvent("message", { data: POSTER_RENDER_AVAILABLE })); }
  close() { this.dispatchEvent(new Event("close")); }
}

const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
let unsubscribe;
beforeEach(() => {
  Object.defineProperty(globalThis, "window", { configurable: true, value: new EventTarget() });
});
afterEach(() => {
  unsubscribe?.();
  unsubscribe = undefined;
  if (originalWindow) Object.defineProperty(globalThis, "window", originalWindow);
  else delete globalThis.window;
});

test("a notification received during an in-flight check is drained serially", async () => {
  const socket = new TestSocket();
  const check = Promise.withResolvers();
  const finished = Promise.withResolvers();
  const drain = mock(async () => {
    if (drain.mock.calls.length === 1) await check.promise;
    else finished.resolve();
  });
  unsubscribe = subscribeToPosterRenders(() => socket, drain);
  expect(drain).not.toHaveBeenCalled();
  socket.open();
  socket.notify();
  socket.notify();
  expect(drain).toHaveBeenCalledTimes(1);
  check.resolve();
  await finished.promise;
  expect(drain).toHaveBeenCalledTimes(2);
});

test("checks once on reconnection even without a new notification", async () => {
  const first = new TestSocket();
  const reconnecting = Promise.withResolvers();
  const openSocket = mock(() => {
    if (openSocket.mock.calls.length === 1) return first;
    const second = new TestSocket();
    reconnecting.resolve(second);
    return second;
  });
  const drain = mock(async () => {});
  unsubscribe = subscribeToPosterRenders(openSocket, drain);
  first.open();
  first.close();
  const second = await reconnecting.promise;
  expect(drain).toHaveBeenCalledTimes(1);
  second.open();
  expect(drain).toHaveBeenCalledTimes(2);
  unsubscribe();
  unsubscribe = undefined;
  second.notify();
  expect(drain).toHaveBeenCalledTimes(2);
});

test("stops automatic reconnect after consecutive handshake failures without ever opening", async () => {
  const originalSetTimeout = globalThis.setTimeout;
  const scheduled = [];
  globalThis.setTimeout = (fn) => {
    scheduled.push(fn);
    return scheduled.length;
  };
  try {
    const sockets = [];
    const openSocket = mock(() => {
      const socket = new TestSocket();
      sockets.push(socket);
      return socket;
    });
    const drain = mock(async () => {});
    unsubscribe = subscribeToPosterRenders(openSocket, drain);
    expect(openSocket).toHaveBeenCalledTimes(1);

    // 1st failure -> schedules retry #1
    sockets[0].close();
    expect(scheduled.length).toBe(1);
    scheduled.shift()();
    expect(openSocket).toHaveBeenCalledTimes(2);

    // 2nd failure -> schedules retry #2
    sockets[1].close();
    expect(scheduled.length).toBe(1);
    scheduled.shift()();
    expect(openSocket).toHaveBeenCalledTimes(3);

    // 3rd consecutive failure without ever opening -> stops reconnecting
    sockets[2].close();
    expect(scheduled.length).toBe(0);
    expect(openSocket).toHaveBeenCalledTimes(3);
  } finally {
    globalThis.setTimeout = originalSetTimeout;
  }
});
