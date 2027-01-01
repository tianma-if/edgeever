import { describe, expect, test } from "bun:test";
import { resolveMobileClientAheadNotice } from "./mobile-system-info-notice";

const copy = {
  clientAheadOfCloudInstance: "cloud-managed-update",
  clientAheadOfInstanceCloudflare: "self-hosted-cloudflare-workflow",
  clientAheadOfInstanceDocker: "self-hosted-docker-update",
  clientAheadOfInstanceUnknown: "self-hosted-unknown-update",
};

describe("resolveMobileClientAheadNotice", () => {
  test("returns undefined when client is not ahead of instance", () => {
    expect(resolveMobileClientAheadNotice({
      clientVersion: "2.87.0",
      copy,
      instanceUrl: "https://app.edgeever.app",
      instanceVersion: "2.87.0",
      runtime: "cloudflare-workers",
    })).toBeUndefined();
  });

  test("shows managed EdgeEver Cloud notice instead of self-hosted Cloudflare workflow for official cloud", () => {
    expect(resolveMobileClientAheadNotice({
      clientVersion: "2.87.0",
      copy,
      edition: "cloud",
      instanceUrl: "https://cloud.example.com",
      instanceVersion: "2.84.3",
      runtime: "cloudflare-workers",
    })).toBe("cloud-managed-update");

    expect(resolveMobileClientAheadNotice({
      clientVersion: "2.87.0",
      copy,
      instanceUrl: "https://app.edgeever.app",
      instanceVersion: "2.84.3",
      runtime: "cloudflare-workers",
    })).toBe("cloud-managed-update");

    expect(resolveMobileClientAheadNotice({
      clientVersion: "2.87.0",
      copy,
      instanceVersion: "2.84.3",
      isCloudSession: true,
      runtime: "cloudflare-workers",
    })).toBe("cloud-managed-update");
  });

  test("keeps self-hosted platform notices for self-hosted Cloudflare, Docker, and unknown instances", () => {
    expect(resolveMobileClientAheadNotice({
      clientVersion: "2.87.0",
      copy,
      edition: "self-hosted",
      instanceUrl: "https://notes.example.com",
      instanceVersion: "2.84.3",
      runtime: "cloudflare-workers",
    })).toBe("self-hosted-cloudflare-workflow");

    expect(resolveMobileClientAheadNotice({
      clientVersion: "2.87.0",
      copy,
      instanceUrl: "https://notes.example.com",
      instanceVersion: "2.84.3",
      runtime: "self-hosted-bun",
    })).toBe("self-hosted-docker-update");

    expect(resolveMobileClientAheadNotice({
      clientVersion: "2.87.0",
      copy,
      instanceUrl: "https://notes.example.com",
      instanceVersion: "2.84.3",
      runtime: null,
    })).toBe("self-hosted-unknown-update");
  });
});
