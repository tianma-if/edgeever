import { expect, test } from "bun:test";
import { isPublicAddress, isTunnelFakeIpAddress, publicRequestHeaders, publicResponseHeaders, readPublicBody, validatePublicUrl } from "../src/policy.mjs";

test("shared public policy blocks local targets and sensitive headers", () => {
  for (const address of ["127.0.0.1", "10.0.0.1", "169.254.169.254", "198.18.0.1", "::1", "::ffff:127.0.0.1", "2001:db8::1", "fc00::1"]) expect(isPublicAddress(address)).toBe(false);
  expect(isPublicAddress("8.8.8.8")).toBe(true);
  for (const url of ["http://example.org", "https://localhost", "https://127.0.0.1", "https://metadata.google.internal"]) expect(() => validatePublicUrl(url)).toThrow();
  expect(() => publicRequestHeaders({ Authorization: "secret" })).toThrow();
});

test("tunnel fake-ip helper recognizes common desktop TUN fake-ip ranges without matching private or loopback addresses", () => {
  for (const address of ["198.18.0.1", "198.19.255.254", "::ffff:198.18.1.9", "fc00::1", "fc00:3fff::1", "fdfe:dcba:9876::1"]) {
    expect(isTunnelFakeIpAddress(address)).toBe(true);
  }
  for (const address of ["127.0.0.1", "10.0.0.1", "172.16.0.1", "192.168.1.1", "169.254.169.254", "198.17.255.255", "198.20.0.0", "8.8.8.8", "::1", "fe80::1", "fd12:3456:789a::1", "fc00:4000::1", "not-an-ip"]) {
    expect(isTunnelFakeIpAddress(address)).toBe(false);
  }
});

test("shared public policy bounds bodies and response metadata", async () => {
  const headers = publicResponseHeaders(new Headers({ "Content-Type": "text/plain", "Set-Cookie": "secret", "X-Other": "hidden" }));
  expect(headers).toEqual({ "content-type": "text/plain" });
  const signal = new AbortController().signal;
  expect(new TextDecoder().decode(await readPublicBody(new Response("ok"), signal))).toBe("ok");
  await expect(readPublicBody(new Response(new Uint8Array(2_000_001)), signal)).rejects.toThrow("size limit");
});
