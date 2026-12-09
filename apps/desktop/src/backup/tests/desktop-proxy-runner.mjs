import assert from "node:assert/strict";
import { readFile, rename, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { app, net, session } from "electron";
import { createDesktopProxyController, desktopProxyConfig } from "../../main/desktop-proxy.mjs";

// Exercises the real desktop proxy controller against the real Electron
// sessions with the production wiring: the saved "custom" preference must
// route both the default session and the electron-updater partition through
// the fixture forwarder, and live updates to "direct"/"system" must re-apply
// both sessions.
const settings = JSON.parse(await readFile(process.argv.at(-1), "utf8"));
app.setPath("userData", join(settings.directory, "electron"));
app.whenReady().then(async () => {
  const controller = createDesktopProxyController({
    preferencePath: join(settings.directory, "desktop-proxy.json"),
    readFile, writeFile, rename, unlink,
    applyProxy: async (config) => {
      await session.defaultSession.setProxy(config);
      await session.fromPartition("electron-updater", { cache: false }).setProxy(config);
    },
  });
  const sync = async () => {
    const config = desktopProxyConfig(controller.current());
    await session.defaultSession.setProxy(config);
    await session.fromPartition("electron-updater", { cache: false }).setProxy(config);
  };
  const resolve = (url) => session.defaultSession.resolveProxy(url);
  const resolveUpdater = (url) => session.fromPartition("electron-updater", { cache: false }).resolveProxy(url);
  try {
    const state = await controller.load();
    await sync();
    // Chromium implicitly bypasses loopback hosts, so the "custom" phase
    // resolves and fetches a non-loopback fixture host that the parent's
    // forwarder rewrites onto the loopback target.
    const custom = await resolve(settings.proxiedTarget);
    const updater = await resolveUpdater(settings.proxiedTarget);
    await net.fetch(`${settings.proxiedTarget}/__fixture/ping`, { cache: "no-store" });

    const direct = await controller.update({ mode: "direct" });
    await sync();
    const directProxy = await resolve(settings.target);
    await net.fetch(`${settings.target}/__fixture/ping`, { cache: "no-store" });

    const system = await controller.update({ mode: "system" });
    await sync();
    const systemProxy = await resolve(settings.proxiedTarget);

    const invalid = await controller.update({ mode: "custom", address: "broken" });
    const stored = JSON.parse(await readFile(join(settings.directory, "desktop-proxy.json"), "utf8"));

    assert.equal(direct.error, undefined);
    assert.equal(system.error, undefined);
    console.log(JSON.stringify({
      loadedMode: state.mode,
      loadedAddress: state.address,
      custom: String(custom),
      updater: String(updater),
      directMode: direct.mode,
      direct: String(directProxy),
      systemMode: system.mode,
      system: String(systemProxy),
      invalidError: invalid.error ?? null,
      storedMode: stored.mode,
      storedAddress: stored.address,
    }));
    app.exit(0);
  } catch (error) {
    console.error(error);
    app.exit(1);
  }
}).catch((error) => { console.error(error); app.exit(1); });
