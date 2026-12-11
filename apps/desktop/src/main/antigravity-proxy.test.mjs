import { describe, expect, test } from "bun:test";
import { antigravityProxyEnv, withAntigravityProxy } from "./antigravity-proxy.mjs";

const macSystemProxy = `<dictionary> {
  HTTPEnable : 1
  HTTPProxy : 127.0.0.1
  HTTPPort : 10808
  HTTPSEnable : 1
  HTTPSProxy : 127.0.0.1
  HTTPSPort : 10809
  SOCKSEnable : 1
  SOCKSProxy : 127.0.0.1
  SOCKSPort : 10808
}`;

const gnomeManualSameProxy = `org.gnome.system.proxy autoconfig-url ''
org.gnome.system.proxy ignore-hosts ['localhost', '127.0.0.1', '192.168.0.0/16', '::1', '<local>']
org.gnome.system.proxy mode 'manual'
org.gnome.system.proxy use-same-proxy true
org.gnome.system.proxy.http authentication-password ''
org.gnome.system.proxy.http authentication-user ''
org.gnome.system.proxy.http enabled false
org.gnome.system.proxy.http host '127.0.0.1'
org.gnome.system.proxy.http port 12334
org.gnome.system.proxy.http use-authentication false
org.gnome.system.proxy.https host ''
org.gnome.system.proxy.https port 0
org.gnome.system.proxy.socks host '127.0.0.1'
org.gnome.system.proxy.socks port 12334`;

const gnomeManualSeparateProxy = `org.gnome.system.proxy mode 'manual'
org.gnome.system.proxy use-same-proxy false
org.gnome.system.proxy ignore-hosts @as []
org.gnome.system.proxy.http host '127.0.0.1'
org.gnome.system.proxy.http port 7890
org.gnome.system.proxy.http use-authentication false
org.gnome.system.proxy.https host '::1'
org.gnome.system.proxy.https port 7891`;

describe("Antigravity system proxy", () => {
  test("macOS: uses the system HTTP endpoints when SOCKS would break the bundled ACP server", () => {
    const options = { platform: "darwin", env: {}, readProxy: () => macSystemProxy };
    expect(antigravityProxyEnv(options)).toEqual({
      HTTP_PROXY: "http://127.0.0.1:10808",
      HTTPS_PROXY: "http://127.0.0.1:10809",
    });
    expect(withAntigravityProxy({ command: "/tmp/agy_acp_server.par", args: [] }, options).env).toEqual(antigravityProxyEnv(options));
  });

  test("macOS: preserves explicit proxy choices and ignores non-SOCKS or other platforms", () => {
    const readProxy = () => macSystemProxy;
    expect(antigravityProxyEnv({ platform: "darwin", env: { https_proxy: "socks5://localhost:9999" }, readProxy })).toBeNull();
    expect(antigravityProxyEnv({ platform: "win32", env: {}, readProxy })).toBeNull();
    expect(antigravityProxyEnv({ platform: "darwin", env: {}, readProxy: () => macSystemProxy.replace("SOCKSEnable : 1", "SOCKSEnable : 0") })).toBeNull();
  });

  test("macOS: does not use a SOCKS-only or malformed HTTP proxy", () => {
    expect(antigravityProxyEnv({ platform: "darwin", env: {}, readProxy: () => "SOCKSEnable : 1\nSOCKSProxy : localhost\nSOCKSPort : 1080" })).toBeNull();
    expect(antigravityProxyEnv({ platform: "darwin", env: {}, readProxy: () => macSystemProxy.replaceAll("127.0.0.1", "user@untrusted.example") })).toBeNull();
  });

  test("Linux: reads GNOME manual proxy with use-same-proxy and sanitized NO_PROXY", () => {
    const options = { platform: "linux", env: {}, readLinuxProxy: () => gnomeManualSameProxy };
    expect(antigravityProxyEnv(options)).toEqual({
      HTTP_PROXY: "http://127.0.0.1:12334",
      HTTPS_PROXY: "http://127.0.0.1:12334",
      NO_PROXY: "localhost,127.0.0.1,192.168.0.0/16,::1",
    });
    expect(withAntigravityProxy({ command: "/tmp/agy_acp_server.par", args: [] }, options).env).toEqual(antigravityProxyEnv(options));
  });

  test("Linux: reads separate GNOME HTTP/HTTPS endpoints, supports IPv6, and ensures loopback NO_PROXY", () => {
    const options = { platform: "linux", env: {}, readLinuxProxy: () => gnomeManualSeparateProxy };
    expect(antigravityProxyEnv(options)).toEqual({
      HTTP_PROXY: "http://127.0.0.1:7890",
      HTTPS_PROXY: "http://[::1]:7891",
      NO_PROXY: "localhost,127.0.0.1,::1",
    });
    expect(antigravityProxyEnv({
      platform: "linux",
      env: { no_proxy: "localhost,127.0.0.1" },
      readLinuxProxy: () => gnomeManualSeparateProxy,
    })).toEqual({
      HTTP_PROXY: "http://127.0.0.1:7890",
      HTTPS_PROXY: "http://[::1]:7891",
    });
  });

  test("Linux: preserves explicit proxy choices and ignores non-manual, auth-required, SOCKS-only, or malformed configs", () => {
    const readLinuxProxy = () => gnomeManualSameProxy;
    expect(antigravityProxyEnv({ platform: "linux", env: { HTTPS_PROXY: "http://127.0.0.1:8080" }, readLinuxProxy })).toBeNull();
    expect(antigravityProxyEnv({ platform: "linux", env: {}, readLinuxProxy: () => gnomeManualSameProxy.replace("'manual'", "'none'") })).toBeNull();
    expect(antigravityProxyEnv({ platform: "linux", env: {}, readLinuxProxy: () => gnomeManualSameProxy.replace("'manual'", "'auto'") })).toBeNull();
    expect(antigravityProxyEnv({ platform: "linux", env: {}, readLinuxProxy: () => gnomeManualSameProxy.replace("use-authentication false", "use-authentication true") })).toBeNull();
    expect(antigravityProxyEnv({ platform: "linux", env: {}, readLinuxProxy: () => "org.gnome.system.proxy mode 'manual'\norg.gnome.system.proxy.socks host '127.0.0.1'\norg.gnome.system.proxy.socks port 1080" })).toBeNull();
    expect(antigravityProxyEnv({ platform: "linux", env: {}, readLinuxProxy: () => gnomeManualSameProxy.replaceAll("127.0.0.1", "user@untrusted.example") })).toBeNull();
    expect(antigravityProxyEnv({ platform: "linux", env: {}, readLinuxProxy: () => { throw new Error("ENOENT"); } })).toBeNull();
  });
});
