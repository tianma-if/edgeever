import { describe, expect, it } from "bun:test";
import { Database } from "bun:sqlite";
import { readdirSync, readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fetchEdgeEverApp } from "./index.ts";
import { createSelfHostedStorageAdapter } from "./self-hosted-storage-adapter.ts";
import { createS3CompatibleStorageAdapter } from "./s3-compatible-storage-adapter.ts";
import { renderPublicMemoSharePage } from "./share-page.ts";

const PROJECT_ROOT = resolve(import.meta.dir, "../../..");

const createTestEnv = (overrides = {}) => {
  const dir = mkdtempSync(join(tmpdir(), "edgeever-policy-test-"));
  const sqlite = new Database(":memory:");
  sqlite.exec("PRAGMA foreign_keys = ON;");
  const migrationsDir = join(PROJECT_ROOT, "migrations");
  for (const file of readdirSync(migrationsDir).filter((f) => f.endsWith(".sql")).sort()) {
    sqlite.exec(readFileSync(join(migrationsDir, file), "utf8"));
  }
  const storage = createSelfHostedStorageAdapter(sqlite, dir);
  const env = {
    storage,
    EDGE_EVER_ALLOW_UNAUTHENTICATED: "true",
    ...overrides,
  };
  const ctx = {
    waitUntil: () => undefined,
    passThroughOnException: () => undefined,
  };
  const cleanup = () => {
    sqlite.close();
    rmSync(dir, { recursive: true, force: true });
  };
  return { env, ctx, sqlite, cleanup };
};

describe("instance policy hooks (P0/P1)", () => {
  it("exposes policy flags in /api/v1/auth/session", async () => {
    const { env, ctx, cleanup } = createTestEnv({
      EDGE_EVER_PUBLIC_SHARE_ORIGIN: "https://alice.edgeever.link/",
      EDGE_EVER_PUBLIC_SHARING_ENABLED: "false",
      EDGE_EVER_READ_ONLY: "true",
      EDGE_EVER_ALLOW_EXTERNAL_OBJECT_STORAGE: "false",
    });
    try {
      const res = await fetchEdgeEverApp(new Request("https://alice.edgeever.app/api/v1/auth/session"), env, ctx);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.publicShareOrigin).toBe("https://alice.edgeever.link");
      expect(body.publicSharingEnabled).toBe(false);
      expect(body.readOnly).toBe(true);
      expect(body.allowExternalObjectStorage).toBe(false);
      expect(body.cloud).toBeUndefined();
    } finally {
      cleanup();
    }
  });

  it("exposes managed cloud metadata in /api/health and authenticated /api/v1/auth/session only", async () => {
    const { env, ctx, cleanup } = createTestEnv({
      EDGE_EVER_ALLOW_UNAUTHENTICATED: "false",
      EDGE_EVER_AUTH_USERNAME: "owner",
      EDGE_EVER_AUTH_PASSWORD: "StrongPassword123!",
      EDGE_EVER_EDITION: "cloud",
      EDGE_EVER_CLOUD_NAME: "EdgeEver Cloud",
      EDGE_EVER_CLOUD_PLAN: "pro",
      EDGE_EVER_CLOUD_TRIAL: "true",
      EDGE_EVER_CLOUD_TRIAL_ENDS_AT: "2027-01-21T00:00:00.000Z",
      EDGE_EVER_CLOUD_BILLING_URL: "https://app.edgeever.app/_cloud/billing",
      EDGE_EVER_CLOUD_PROMO_DISCOUNT_PERCENT: "25",
      EDGE_EVER_CLOUD_PROMO_CAMPAIGN: "new_year_early_bird",
      EDGE_EVER_CLOUD_PROMO_ENDS_AT: "2099-01-15T15:59:59.000Z",
    });
    try {
      const healthRes = await fetchEdgeEverApp(new Request("https://app.edgeever.app/api/health"), env, ctx);
      expect(healthRes.status).toBe(200);
      const health = await healthRes.json();
      expect(health.edition).toBe("cloud");
      expect(health.cloudName).toBe("EdgeEver Cloud");

      const unauthSessionRes = await fetchEdgeEverApp(new Request("https://app.edgeever.app/api/v1/auth/session"), env, ctx);
      expect(unauthSessionRes.status).toBe(200);
      const unauthSession = await unauthSessionRes.json();
      expect(unauthSession.authenticated).toBe(false);
      expect(unauthSession.cloud).toBeUndefined();

      const loginRes = await fetchEdgeEverApp(
        new Request("https://app.edgeever.app/api/v1/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: "owner", password: "StrongPassword123!" }),
        }),
        env,
        ctx,
      );
      expect(loginRes.status).toBe(200);
      const { sessionToken } = await loginRes.json();

      const authSessionRes = await fetchEdgeEverApp(
        new Request("https://app.edgeever.app/api/v1/auth/session", {
          headers: { Authorization: `Bearer ${sessionToken}` },
        }),
        env,
        ctx,
      );
      expect(authSessionRes.status).toBe(200);
      const authSession = await authSessionRes.json();
      expect(authSession.authenticated).toBe(true);
      expect(authSession.cloud).toEqual({
        name: "EdgeEver Cloud",
        planCode: "pro",
        isTrial: true,
        trialEndsAt: "2027-01-21T00:00:00.000Z",
        billingUrl: "https://app.edgeever.app/_cloud/billing",
        promo: {
          campaign: "new_year_early_bird",
          discountPercent: 25,
          endsAt: "2099-01-15T15:59:59.000Z",
        },
      });

      // Expired promos are omitted from session.cloud
      env.EDGE_EVER_CLOUD_PROMO_ENDS_AT = "2020-01-01T00:00:00.000Z";
      const expiredPromoRes = await fetchEdgeEverApp(
        new Request("https://app.edgeever.app/api/v1/auth/session", {
          headers: { Authorization: `Bearer ${sessionToken}` },
        }),
        env,
        ctx,
      );
      expect(expiredPromoRes.status).toBe(200);
      expect((await expiredPromoRes.json()).cloud.promo).toBeUndefined();
    } finally {
      cleanup();
    }
  });

  it("reports healthy without RESOURCES when external S3 storage is active", async () => {
    const { env, ctx, sqlite, cleanup } = createTestEnv();
    try {
      // 无 R2 绑定的部署（如 Backblaze B2）：resources 缺失但 S3 配置启用。
      env.storage = { ...env.storage, resources: undefined };
      sqlite.exec("UPDATE object_storage_configs SET is_active = 0");
      sqlite.query(
        `INSERT INTO object_storage_configs (
           id, provider, display_name, endpoint, region, bucket, access_key_id,
           secret_access_key_encrypted, force_path_style, object_prefix, is_active
         ) VALUES ('instance-s3', 's3', 'Backblaze B2', 'https://s3.us-west-004.backblazeb2.com',
           'us-west-004', 'edgeeveren', 'FAKE-access-key-id', 'encrypted', 1, '', 1)`,
      ).run();

      const res = await fetchEdgeEverApp(new Request("https://note.example.test/api/health"), env, ctx);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.ok).toBe(true);
      expect(body.objectStorageProvider).toBe("s3");

      // S3 未启用且无 RESOURCES 时仍应 503。
      sqlite.exec("UPDATE object_storage_configs SET is_active = 0");
      const notReadyRes = await fetchEdgeEverApp(new Request("https://note.example.test/api/health"), env, ctx);
      expect(notReadyRes.status).toBe(503);
      expect((await notReadyRes.json()).error.code).toBe("object_storage_not_ready");
    } finally {
      cleanup();
    }
  });

  it("blocks writes in EDGE_EVER_READ_ONLY while allowing reads and exports", async () => {
    const { env, ctx, cleanup } = createTestEnv({
      EDGE_EVER_READ_ONLY: "true",
    });
    try {
      const writeRes = await fetchEdgeEverApp(
        new Request("https://alice.edgeever.app/api/v1/memos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ contentMarkdown: "blocked write" }),
        }),
        env,
        ctx,
      );
      expect(writeRes.status).toBe(403);
      expect((await writeRes.json()).error.code).toBe("instance_read_only");

      const readRes = await fetchEdgeEverApp(
        new Request("https://alice.edgeever.app/api/v1/memos"),
        env,
        ctx,
      );
      expect(readRes.status).toBe(200);

      const exportRes = await fetchEdgeEverApp(
        new Request("https://alice.edgeever.app/api/v1/backups/json"),
        env,
        ctx,
      );
      expect(exportRes.status).toBe(200);
    } finally {
      cleanup();
    }
  });

  it("enforces EDGE_EVER_PUBLIC_SHARING_ENABLED=false and EDGE_EVER_PUBLIC_SHARE_ORIGIN", async () => {
    const { env, ctx, cleanup } = createTestEnv({
      EDGE_EVER_PUBLIC_SHARING_ENABLED: "false",
    });
    try {
      const notebooksRes = await fetchEdgeEverApp(new Request("https://alice.edgeever.app/api/v1/notebooks"), env, ctx);
      const { notebooks } = await notebooksRes.json();
      const createMemoRes = await fetchEdgeEverApp(
        new Request("https://alice.edgeever.app/api/v1/memos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ notebookId: notebooks[0].id, contentMarkdown: "# Hello" }),
        }),
        env,
        ctx,
      );
      expect(createMemoRes.status).toBe(201);
      const { memo } = await createMemoRes.json();

      const shareCreateRes = await fetchEdgeEverApp(
        new Request(`https://alice.edgeever.app/api/v1/memos/${memo.id}/share`, { method: "POST" }),
        env,
        ctx,
      );
      expect(shareCreateRes.status).toBe(403);
      expect((await shareCreateRes.json()).error.code).toBe("public_sharing_disabled");

      const publicRes = await fetchEdgeEverApp(
        new Request("https://alice.edgeever.link/api/public/shares/some-token"),
        env,
        ctx,
      );
      expect(publicRes.status).toBe(403);
      expect((await publicRes.json()).error.code).toBe("public_sharing_disabled");

      // Now verify canonical origin + report link when sharing is enabled
      env.EDGE_EVER_PUBLIC_SHARING_ENABLED = "true";
      const createdShare = await fetchEdgeEverApp(
        new Request(`https://alice.edgeever.app/api/v1/memos/${memo.id}/share`, { method: "POST" }),
        env,
        ctx,
      );
      expect(createdShare.status).toBe(201);
      const { share } = await createdShare.json();

      const htmlRes = await renderPublicMemoSharePage(
        new Request(`https://alice.edgeever.app/share/note/${share.token}`),
        env.storage.db,
        async () => new Response("<!doctype html><html><head></head><body><div id=\"root\"></div></body></html>"),
        undefined,
        {
          publicShareOrigin: "https://alice.edgeever.link",
          publicSharingEnabled: true,
          reportAbuseUrl: "https://cloud.edgeever.org/report",
        },
      );
      expect(htmlRes?.status).toBe(200);
      const html = await htmlRes.text();
      expect(html).toContain(`https://alice.edgeever.link/share/note/${share.token}`);
      expect(html).toContain("User-published content, not endorsed by EdgeEver");
      expect(html).toContain("https://cloud.edgeever.org/report?url=");

      // Public share JSON API also exposes reportAbuseUrl for the hydrated React footer,
      // and SSR still enforces disclaimer + report link even when show_branding = 0.
      env.EDGE_EVER_PUBLIC_SHARE_ORIGIN = "https://alice.edgeever.link";
      env.EDGE_EVER_PUBLIC_SHARE_REPORT_URL = "https://cloud.edgeever.org/report";
      const jsonRes = await fetchEdgeEverApp(
        new Request(`https://alice.edgeever.link/api/public/shares/${share.token}`),
        env,
        ctx,
      );
      expect(jsonRes.status).toBe(200);
      const jsonPayload = await jsonRes.json();
      expect(jsonPayload.share.reportAbuseUrl).toBe(
        `https://cloud.edgeever.org/report?url=${encodeURIComponent(`https://alice.edgeever.link/share/note/${share.token}`)}`,
      );

      await env.storage.db.prepare("UPDATE memo_shares SET show_branding = 0 WHERE token = ?").bind(share.token).run();
      const noBrandRes = await renderPublicMemoSharePage(
        new Request(`https://alice.edgeever.link/share/note/${share.token}`),
        env.storage.db,
        async () => new Response("<!doctype html><html><head></head><body><div id=\"root\"></div></body></html>"),
        undefined,
        {
          publicShareOrigin: "https://alice.edgeever.link",
          publicSharingEnabled: true,
          reportAbuseUrl: "https://cloud.edgeever.org/report",
        },
      );
      const noBrandHtml = await noBrandRes.text();
      expect(noBrandHtml).not.toContain("Powered by EdgeEver");
      expect(noBrandHtml).toContain("User-published content, not endorsed by EdgeEver");
      expect(noBrandHtml).toContain("https://cloud.edgeever.org/report?url=");
      expect(noBrandHtml).not.toContain("> · <a");
    } finally {
      cleanup();
    }
  });

  it("enforces EDGE_EVER_STORAGE_QUOTA_BYTES and EDGE_EVER_MAX_UPLOAD_BYTES", async () => {
    const { env, ctx, cleanup } = createTestEnv({
      EDGE_EVER_MAX_UPLOAD_BYTES: "150",
    });
    try {
      const notebooksRes = await fetchEdgeEverApp(new Request("https://alice.edgeever.app/api/v1/notebooks"), env, ctx);
      const { notebooks } = await notebooksRes.json();
      const memoRes = await fetchEdgeEverApp(
        new Request("https://alice.edgeever.app/api/v1/memos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ notebookId: notebooks[0].id, contentMarkdown: "Upload test" }),
        }),
        env,
        ctx,
      );
      const { memo } = await memoRes.json();
      const existingRow = await env.storage.db.prepare(
        "SELECT COALESCE(SUM(byte_size), 0) AS total_bytes FROM resources WHERE is_deleted = 0",
      ).first();
      env.EDGE_EVER_STORAGE_QUOTA_BYTES = String(Number(existingRow?.total_bytes ?? 0) + 200);

      const upload = async (bytesLen, name) => {
        const form = new FormData();
        form.append("file", new File([new Uint8Array(bytesLen)], name, { type: "text/plain" }));
        return fetchEdgeEverApp(
          new Request(`https://alice.edgeever.app/api/v1/memos/${memo.id}/resources`, {
            method: "POST",
            body: form,
          }),
          env,
          ctx,
        );
      };

      const tooLarge = await upload(160, "big.txt");
      expect(tooLarge.status).toBe(413);
      expect((await tooLarge.json()).error.code).toBe("upload_too_large");

      const firstOk = await upload(120, "ok1.txt");
      expect(firstOk.status).toBe(201);

      const overQuota = await upload(100, "ok2.txt");
      expect(overQuota.status).toBe(413);
      expect((await overQuota.json()).error.code).toBe("storage_quota_exceeded");
    } finally {
      cleanup();
    }
  });

  it("enforces EDGE_EVER_MAX_USERS and EDGE_EVER_ALLOW_EXTERNAL_OBJECT_STORAGE", async () => {
    const { env, ctx, cleanup } = createTestEnv({
      EDGE_EVER_ALLOW_UNAUTHENTICATED: "false",
      EDGE_EVER_AUTH_USERNAME: "owner",
      EDGE_EVER_AUTH_PASSWORD: "StrongPassword123!",
      EDGE_EVER_MAX_USERS: "1",
      EDGE_EVER_ALLOW_EXTERNAL_OBJECT_STORAGE: "false",
    });
    try {
      const loginRes = await fetchEdgeEverApp(
        new Request("https://alice.edgeever.app/api/v1/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: "owner", password: "StrongPassword123!" }),
        }),
        env,
        ctx,
      );
      expect(loginRes.status).toBe(200);
      const { sessionToken } = await loginRes.json();

      const createUserRes = await fetchEdgeEverApp(
        new Request("https://alice.edgeever.app/api/v1/users", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify({ username: "member2", password: "MemberPassword123!" }),
        }),
        env,
        ctx,
      );
      expect(createUserRes.status).toBe(403);
      expect((await createUserRes.json()).error.code).toBe("max_users_exceeded");

      const extStorageRes = await fetchEdgeEverApp(
        new Request("https://alice.edgeever.app/api/v1/instance/object-storage", {
          method: "PUT",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${sessionToken}`,
          },
          body: JSON.stringify({
            provider: "s3",
            displayName: "My S3",
            endpoint: "https://s3.example.com",
            region: "auto",
            bucket: "my-bucket",
            accessKeyId: "AKIA",
            secretAccessKey: "SECRET",
            forcePathStyle: true,
            objectPrefix: "",
          }),
        }),
        env,
        ctx,
      );
      expect(extStorageRes.status).toBe(403);
      expect((await extStorageRes.json()).error.code).toBe("external_object_storage_disabled");
    } finally {
      cleanup();
    }
  });

  it("disables user management routes when EDGE_EVER_EDITION=cloud", async () => {
    const { env, ctx, cleanup } = createTestEnv({
      EDGE_EVER_ALLOW_UNAUTHENTICATED: "false",
      EDGE_EVER_EDITION: "cloud",
      EDGE_EVER_AUTH_USERNAME: "owner",
      EDGE_EVER_AUTH_PASSWORD: "StrongPassword123!",
      EDGE_EVER_MAX_USERS: "5",
    });
    try {
      const loginRes = await fetchEdgeEverApp(
        new Request("https://app.edgeever.app/api/v1/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ username: "owner", password: "StrongPassword123!" }),
        }),
        env,
        ctx,
      );
      expect(loginRes.status).toBe(200);
      const { sessionToken } = await loginRes.json();
      const authHeaders = {
        "Content-Type": "application/json",
        Authorization: `Bearer ${sessionToken}`,
      };

      const listRes = await fetchEdgeEverApp(
        new Request("https://app.edgeever.app/api/v1/users", {
          method: "GET",
          headers: authHeaders,
        }),
        env,
        ctx,
      );
      expect(listRes.status).toBe(403);
      expect((await listRes.json()).error.code).toBe("user_management_disabled");

      const createRes = await fetchEdgeEverApp(
        new Request("https://app.edgeever.app/api/v1/users", {
          method: "POST",
          headers: authHeaders,
          body: JSON.stringify({ username: "member2", password: "MemberPassword123!" }),
        }),
        env,
        ctx,
      );
      expect(createRes.status).toBe(403);
      expect((await createRes.json()).error.code).toBe("user_management_disabled");

      const patchRes = await fetchEdgeEverApp(
        new Request("https://app.edgeever.app/api/v1/users/usr_owner", {
          method: "PATCH",
          headers: authHeaders,
          body: JSON.stringify({ displayName: "Renamed" }),
        }),
        env,
        ctx,
      );
      expect(patchRes.status).toBe(403);
      expect((await patchRes.json()).error.code).toBe("user_management_disabled");

      const deleteRes = await fetchEdgeEverApp(
        new Request("https://app.edgeever.app/api/v1/users/usr_member", {
          method: "DELETE",
          headers: authHeaders,
        }),
        env,
        ctx,
      );
      expect(deleteRes.status).toBe(403);
      expect((await deleteRes.json()).error.code).toBe("user_management_disabled");
    } finally {
      cleanup();
    }
  });

  it("prefixes keys and rejects path traversal in S3CompatibleStorageAdapter", async () => {
    const sqlite = new Database(":memory:");
    const sent = [];
    const fakeClient = {
      async send(command) {
        sent.push(command.input);
        return {};
      },
    };
    const adapter = createS3CompatibleStorageAdapter(
      sqlite,
      { bucket: "edgeever-prod", keyPrefix: "/tenants/ten_123/" },
      fakeClient,
    );
    await adapter.resources.put("workspaces/default/file.png", new Uint8Array([1, 2, 3]));
    expect(sent[0].Key).toBe("tenants/ten_123/workspaces/default/file.png");

    await expect(
      adapter.resources.put("../ten_other/secret.png", new Uint8Array([1])),
    ).rejects.toThrow("traversal");
    sqlite.close();
  });
});
