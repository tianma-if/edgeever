import { describe, expect, test } from "bun:test";
import { requestDesktopBillingHandoffUrl } from "./cloud-billing-handoff.ts";

describe("cloud-billing-handoff", () => {
  test("exchanges desktop bearer token for a one-time same-origin handoff URL", async () => {
    const calls = [];
    const url = await requestDesktopBillingHandoffUrl("https://app.edgeever.app/_cloud/billing", {
      token: "eec1.ten_123.raw_tok",
      fetchImpl: async (input, init) => {
        calls.push({ url: String(input), method: init?.method, auth: new Headers(init?.headers).get("Authorization") });
        return Response.json({
          ok: true,
          url: "https://app.edgeever.app/_cloud/billing/handoff?code=abc1234567890abcdef",
        });
      },
    });
    expect(url).toBe("https://app.edgeever.app/_cloud/billing/handoff?code=abc1234567890abcdef");
    expect(calls).toEqual([
      {
        url: "https://app.edgeever.app/_cloud/billing/handoff",
        method: "POST",
        auth: "Bearer eec1.ten_123.raw_tok",
      },
    ]);
  });

  test("falls back safely to the raw billing URL on error or cross-origin redirect", async () => {
    const fallbackErr = await requestDesktopBillingHandoffUrl("https://app.edgeever.app/_cloud/billing", {
      token: "eec1.ten_123.raw_tok",
      fetchImpl: async () => Response.json({ error: "unauthorized" }, { status: 401 }),
    });
    expect(fallbackErr).toBe("https://app.edgeever.app/_cloud/billing");

    const fallbackCrossOrigin = await requestDesktopBillingHandoffUrl("https://app.edgeever.app/_cloud/billing", {
      token: "eec1.ten_123.raw_tok",
      fetchImpl: async () => Response.json({ ok: true, url: "https://evil.example/_cloud/billing/handoff?code=1" }),
    });
    expect(fallbackCrossOrigin).toBe("https://app.edgeever.app/_cloud/billing");
  });
});
