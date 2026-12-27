import { describe, expect, it } from "bun:test";
import {
  deleteMobileCloudAccount,
  fetchMobileCloudAccountStatus,
  isCloudMobileSession,
  isManagedCloudOrigin,
  MobileCloudAccountError,
  resolveMobileAvatarInitials,
  resolveSafeMobileAvatarUrl,
  revokeAllMobileCloudSessions,
  unlinkMobileCloudIdentity,
} from "./mobile-cloud-account";

describe("mobile-cloud-account helpers", () => {
  it("identifies managed Cloud origins and distinguishes self-hosted instances", () => {
    expect(isManagedCloudOrigin("https://app.edgeever.app")).toBe(true);
    expect(isManagedCloudOrigin("https://app.edgeever.app/")).toBe(true);
    expect(isManagedCloudOrigin("https://alice.edgeever.app")).toBe(true);
    expect(isManagedCloudOrigin("https://notes.example.com")).toBe(false);
    expect(isManagedCloudOrigin("https://edgeever.app.evil.test")).toBe(false);
    expect(isManagedCloudOrigin("")).toBe(false);
    expect(isManagedCloudOrigin(null)).toBe(false);

    expect(isCloudMobileSession(null)).toBe(false);
    expect(
      isCloudMobileSession({
        baseUrl: "https://custom.domain.com",
        cloud: { name: "EdgeEver Cloud" },
      }),
    ).toBe(true);
    expect(
      isCloudMobileSession({
        baseUrl: "https://app.edgeever.app",
        cloud: null,
      }),
    ).toBe(true);
    expect(
      isCloudMobileSession({
        baseUrl: "https://notes.example.com",
        cloud: null,
      }),
    ).toBe(false);
  });

  it("validates avatar URLs and derives safe initials", () => {
    expect(resolveSafeMobileAvatarUrl("https://lh3.googleusercontent.com/a/avatar.png")).toBe(
      "https://lh3.googleusercontent.com/a/avatar.png",
    );
    expect(resolveSafeMobileAvatarUrl("javascript:alert(1)")).toBeNull();
    expect(resolveSafeMobileAvatarUrl("data:image/png;base64,abc")).toBeNull();
    expect(resolveSafeMobileAvatarUrl("")).toBeNull();

    expect(resolveMobileAvatarInitials({ displayName: "Ada Lovelace", username: "ada" })).toBe("AL");
    expect(resolveMobileAvatarInitials({ displayName: "天马", username: "tianma" })).toBe("天");
    expect(resolveMobileAvatarInitials({ displayName: null, username: "alice" }, "alice@example.com")).toBe("AL");
  });

  it("fetches status, unlinks identity, revokes all sessions, and deletes account with Bearer auth", async () => {
    const calls: Array<{ url: string; init: RequestInit | undefined }> = [];
    const mockFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push({ url, init });
      if (url.endsWith("/_cloud/billing/status")) {
        return new Response(
          JSON.stringify({
            ok: true,
            account: {
              id: "acc_1",
              email: "user@example.com",
              identities: [
                { provider: "google", email: "user@example.com", displayName: "User", linkedAt: "2026-01-01T00:00:00Z" },
                { provider: "github", email: "user@example.com", displayName: "user", linkedAt: "2026-01-02T00:00:00Z" },
              ],
            },
          }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      }
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }) as typeof fetch;

    const status = await fetchMobileCloudAccountStatus({
      baseUrl: "https://app.edgeever.app/api",
      token: "tok_123",
      fetchImpl: mockFetch,
    });
    expect(status.account.email).toBe("user@example.com");
    expect(status.account.identities?.length).toBe(2);

    await unlinkMobileCloudIdentity({
      baseUrl: "https://app.edgeever.app",
      token: "tok_123",
      provider: "github",
      fetchImpl: mockFetch,
    });
    await revokeAllMobileCloudSessions({
      baseUrl: "https://app.edgeever.app",
      token: "tok_123",
      fetchImpl: mockFetch,
    });
    await deleteMobileCloudAccount({
      baseUrl: "https://app.edgeever.app",
      token: "tok_123",
      confirmEmail: "user@example.com",
      fetchImpl: mockFetch,
    });

    expect(calls[0]?.url).toBe("https://app.edgeever.app/_cloud/billing/status");
    expect((calls[0]?.init?.headers as Record<string, string> | undefined)?.Authorization).toBe("Bearer tok_123");
    expect(calls[1]?.url).toBe("https://app.edgeever.app/_cloud/billing/identities/github");
    expect(calls[1]?.init?.method).toBe("DELETE");
    expect(calls[2]?.url).toBe("https://app.edgeever.app/_cloud/billing/sessions/revoke-all");
    expect(calls[2]?.init?.method).toBe("POST");
    expect(calls[3]?.url).toBe("https://app.edgeever.app/_cloud/billing/account");
    expect(calls[3]?.init?.method).toBe("DELETE");
    expect(calls[3]?.init?.body).toBe(JSON.stringify({ confirmEmail: "user@example.com" }));
  });

  it("throws MobileCloudAccountError on API failures", async () => {
    const failingFetch = (async () =>
      new Response(JSON.stringify({ error: "confirm_email_mismatch" }), {
        status: 400,
        headers: { "Content-Type": "application/json" },
      })) as typeof fetch;

    await expect(
      deleteMobileCloudAccount({
        baseUrl: "https://app.edgeever.app",
        token: "tok_123",
        confirmEmail: "wrong@example.com",
        fetchImpl: failingFetch,
      }),
    ).rejects.toThrow(MobileCloudAccountError);
  });
});
