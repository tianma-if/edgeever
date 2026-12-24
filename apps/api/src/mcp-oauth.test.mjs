import { describe, expect, test } from "bun:test";
import { globSync, readFileSync } from "node:fs";
import { Database } from "bun:sqlite";
import { fetchEdgeEverApp } from "./index.ts";

class SqliteD1PreparedStatement {
  constructor(db, sql, bindings = []) {
    this.db = db;
    this.sql = sql;
    this.bindings = bindings;
  }

  bind(...bindings) {
    return new SqliteD1PreparedStatement(this.db, this.sql, bindings);
  }

  async all() {
    return { results: this.db.query(this.sql).all(...this.bindings), success: true, meta: {} };
  }

  async first() {
    return this.db.query(this.sql).get(...this.bindings) ?? null;
  }

  async run() {
    this.db.query(this.sql).run(...this.bindings);
    return { success: true, meta: {} };
  }
}

class SqliteD1Database {
  constructor(db) {
    this.db = db;
  }

  prepare(sql) {
    return new SqliteD1PreparedStatement(this.db, sql);
  }

  async batch(statements) {
    return this.db.transaction(() =>
      statements.map((statement) => this.db.query(statement.sql).run(...statement.bindings)),
    )();
  }
}

const createPkcePair = async (verifier) => {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  let binary = "";
  for (const byte of new Uint8Array(digest)) {
    binary += String.fromCharCode(byte);
  }
  const challenge = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  return { verifier, challenge };
};

const createTestEnv = ({ publicNetworkFetch } = {}) => {
  const sqlite = new Database(":memory:");
  for (const migration of globSync("migrations/*.sql").sort()) {
    sqlite.exec(readFileSync(migration, "utf8"));
  }
  sqlite.query("INSERT INTO workspaces (id, name, is_personal) VALUES ('ws_owner', 'Owner', 1)").run();

  const runtimeEnv = {
    EDGE_EVER_AUTH_USERNAME: "owner",
    EDGE_EVER_AUTH_PASSWORD: "test-password-12345",
    storage: { db: new SqliteD1Database(sqlite), resources: {} },
    publicNetworkFetch:
      publicNetworkFetch
      ?? (async (url) => {
        if (url === "https://claude.ai/oauth/client-metadata.json") {
          return new Response(
            JSON.stringify({
              client_id: "https://claude.ai/oauth/client-metadata.json",
              client_name: "Claude Web",
              client_uri: "https://claude.ai",
              redirect_uris: ["https://claude.ai/api/mcp/auth_callback", "http://127.0.0.1/callback"],
              grant_types: ["authorization_code", "refresh_token"],
              response_types: ["code"],
              token_endpoint_auth_method: "none",
              scope: "mcp:read mcp:write",
            }),
            { status: 200, headers: { "Content-Type": "application/json" } },
          );
        }
        return new Response("not found", { status: 404 });
      }),
  };

  const ctx = { waitUntil() {}, passThroughOnException() {} };
  const callApp = (path, init = {}) =>
    fetchEdgeEverApp(
      new Request(path.startsWith("http") ? path : `https://notes.example${path}`, init),
      runtimeEnv,
      ctx,
    );

  const loginAsOwner = async () => {
    const loginRes = await callApp("/api/v1/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: "owner", password: "test-password-12345" }),
    });
    expect(loginRes.status).toBe(200);
    const body = await loginRes.json();
    const cookie = loginRes.headers.get("set-cookie")?.split(";")[0];
    return { cookie, sessionToken: body.sessionToken };
  };

  return { sqlite, runtimeEnv, callApp, loginAsOwner };
};

describe("Remote MCP OAuth 2.1 with CIMD and PKCE (#1223)", () => {
  test("executes discovery, consent, PKCE code exchange, scoped MCP calls, refresh rotation, and revocation", async () => {
    const { sqlite, callApp, loginAsOwner } = createTestEnv();

    // 1. Unauthenticated /mcp advertises RFC 9728 resource_metadata.
    const unauthMcp = await callApp("/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(unauthMcp.status).toBe(401);
    expect(unauthMcp.headers.get("WWW-Authenticate")).toBe(
      'Bearer realm="EdgeEver MCP", resource_metadata="https://notes.example/.well-known/oauth-protected-resource/mcp"',
    );

    // 2. Protected resource & authorization server metadata endpoints work with public CORS.
    const prmRes = await callApp("/.well-known/oauth-protected-resource/mcp");
    expect(prmRes.status).toBe(200);
    expect(prmRes.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(await prmRes.json()).toEqual({
      resource: "https://notes.example/mcp",
      authorization_servers: ["https://notes.example"],
      bearer_methods_supported: ["header"],
      scopes_supported: ["mcp:read", "mcp:write"],
    });

    const asRes = await callApp("/.well-known/oauth-authorization-server");
    expect(asRes.status).toBe(200);
    expect(asRes.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(await asRes.json()).toMatchObject({
      issuer: "https://notes.example",
      authorization_endpoint: "https://notes.example/oauth/authorize",
      token_endpoint: "https://notes.example/api/v1/oauth/token",
      revocation_endpoint: "https://notes.example/api/v1/oauth/revoke",
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none", "private_key_jwt"],
      token_endpoint_auth_signing_alg_values_supported: ["RS256", "PS256", "ES256", "ES384", "ES512"],
      client_id_metadata_document_supported: true,
    });

    const pkce = await createPkcePair("verifier_abcdefghijklmnopqrstuvwxyz_0123456789_ABCDEF");
    const { cookie } = await loginAsOwner();

    const createNb = async (name) => {
      const res = await callApp("/api/v1/notebooks", {
        method: "POST",
        headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ name }),
      });
      expect(res.status).toBe(201);
      return (await res.json()).notebook.id;
    };
    const allowedNotebookId = await createNb("Allowed");
    const secretNotebookId = await createNb("Secret");

    // 3. Authenticated consent client-metadata verification respects read-only scope default.
    const metaQuery = new URLSearchParams({
      client_id: "https://claude.ai/oauth/client-metadata.json",
      redirect_uri: "https://claude.ai/api/mcp/auth_callback",
      code_challenge: pkce.challenge,
      code_challenge_method: "S256",
      resource: "https://notes.example/mcp",
      scope: "mcp:read",
    });
    const metaRes = await callApp(`/api/v1/oauth/client-metadata?${metaQuery.toString()}`, {
      headers: { Cookie: cookie },
    });
    expect(metaRes.status).toBe(200);
    const meta = await metaRes.json();
    expect(meta.clientName).toBe("Claude Web");
    expect(meta.defaultGrantedScopes).toEqual([
      "read:notebooks",
      "read:memos",
      "read:resources",
      "read:tags",
    ]);

    // 4. User deny returns access_denied redirect without creating a code.
    const denyRes = await callApp("/api/v1/oauth/authorize", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        clientId: "https://claude.ai/oauth/client-metadata.json",
        redirectUri: "https://claude.ai/api/mcp/auth_callback",
        state: "state_deny",
        codeChallenge: pkce.challenge,
        codeChallengeMethod: "S256",
        decision: "deny",
      }),
    });
    expect(denyRes.status).toBe(200);
    const denyUrl = new URL((await denyRes.json()).redirectUrl);
    expect(denyUrl.searchParams.get("error")).toBe("access_denied");
    expect(denyUrl.searchParams.get("state")).toBe("state_deny");

    // 5. User approve creates a single-use eec_ code restricted to nb_allowed read-only.
    const approveRes = await callApp("/api/v1/oauth/authorize", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        clientId: "https://claude.ai/oauth/client-metadata.json",
        redirectUri: "https://claude.ai/api/mcp/auth_callback",
        state: "state_ok",
        codeChallenge: pkce.challenge,
        codeChallengeMethod: "S256",
        resource: "https://notes.example/mcp",
        scope: "mcp:read",
        decision: "approve",
        scopes: ["read:notebooks", "read:memos"],
        notebookAccess: [{ notebookId: allowedNotebookId, read: true, write: false }],
        notebookAccessLevel: "read",
      }),
    });
    const approveBody = await approveRes.json();
    expect(approveRes.status, JSON.stringify(approveBody)).toBe(200);
    const approveUrl = new URL(approveBody.redirectUrl);
    const code = approveUrl.searchParams.get("code");
    expect(code).toMatch(/^eec_/);
    expect(approveUrl.searchParams.get("state")).toBe("state_ok");

    // 6. Exchange code with PKCE verifier via form-urlencoded /api/v1/oauth/token.
    const tokenRes = await callApp("/api/v1/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: "https://claude.ai/api/mcp/auth_callback",
        client_id: "https://claude.ai/oauth/client-metadata.json",
        code_verifier: pkce.verifier,
        resource: "https://notes.example/mcp",
      }).toString(),
    });
    expect(tokenRes.status).toBe(200);
    expect(tokenRes.headers.get("Cache-Control")).toBe("no-store");
    expect(tokenRes.headers.get("Access-Control-Allow-Origin")).toBe("*");
    const tokens = await tokenRes.json();
    expect(tokens.access_token).toMatch(/^eeo_/);
    expect(tokens.refresh_token).toMatch(/^eer_/);
    expect(tokens.token_type).toBe("Bearer");
    expect(tokens.scope).toBe("mcp:read");

    // Replaying the same authorization code must fail.
    const replayRes = await callApp("/api/v1/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: "https://claude.ai/api/mcp/auth_callback",
        client_id: "https://claude.ai/oauth/client-metadata.json",
        code_verifier: pkce.verifier,
      }).toString(),
    });
    expect(replayRes.status).toBe(400);
    expect((await replayRes.json()).error).toBe("invalid_grant");

    // 7. /mcp calls authenticate with eeo_ token and enforce notebook whitelist & scopes.
    const listNotebooksRes = await callApp("/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${tokens.access_token}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: { name: "list_notebooks", arguments: {} },
      }),
    });
    expect(listNotebooksRes.status).toBe(200);
    const notebooksResult = await listNotebooksRes.json();
    expect(notebooksResult.result.structuredContent.notebooks.map((nb) => nb.id)).toEqual([allowedNotebookId]);

    // Write tool call must be blocked for read-only OAuth grant.
    const createMemoRes = await callApp("/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${tokens.access_token}`,
      },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 21,
        method: "tools/call",
        params: { name: "create_memo", arguments: { notebookId: allowedNotebookId, content: "Blocked write" } },
      }),
    });
    expect(createMemoRes.status).toBe(200);
    const createMemoBody = await createMemoRes.json();
    expect(createMemoBody.result?.isError || Boolean(createMemoBody.error)).toBe(true);
    expect(secretNotebookId).toBeTruthy();

    // Agent token cannot call user-only OAuth consent/grants routes.
    const agentGrantListRes = await callApp("/api/v1/oauth/grants", {
      headers: { Authorization: `Bearer ${tokens.access_token}` },
    });
    expect(agentGrantListRes.status).toBe(403);

    // 8. Refresh token rotates access_token & refresh_token; old refresh token becomes invalid.
    const refreshRes = await callApp("/api/v1/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: tokens.refresh_token,
        client_id: "https://claude.ai/oauth/client-metadata.json",
      }).toString(),
    });
    expect(refreshRes.status).toBe(200);
    const rotated = await refreshRes.json();
    expect(rotated.access_token).toMatch(/^eeo_/);
    expect(rotated.refresh_token).toMatch(/^eer_/);
    expect(rotated.access_token).not.toBe(tokens.access_token);
    expect(rotated.refresh_token).not.toBe(tokens.refresh_token);

    const oldRefreshReplay = await callApp("/api/v1/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: tokens.refresh_token,
      }).toString(),
    });
    expect(oldRefreshReplay.status).toBe(400);

    // 9. Owner lists and revokes grant; access token & refresh token stop working immediately.
    const grantsRes = await callApp("/api/v1/oauth/grants", {
      headers: { Cookie: cookie },
    });
    expect(grantsRes.status).toBe(200);
    const { grants } = await grantsRes.json();
    expect(grants).toHaveLength(1);
    expect(grants[0].clientName).toBe("Claude Web");

    const deleteRes = await callApp(`/api/v1/oauth/grants/${grants[0].id}`, {
      method: "DELETE",
      headers: { Cookie: cookie },
    });
    expect(deleteRes.status).toBe(200);

    const revokedMcpRes = await callApp("/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${rotated.access_token}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 3, method: "tools/list" }),
    });
    expect(revokedMcpRes.status).toBe(401);
    expect(revokedMcpRes.headers.get("WWW-Authenticate")).toContain('error="invalid_token"');

    const storedRow = sqlite.query("SELECT revoked_at FROM mcp_oauth_grants WHERE id = ?").get(grants[0].id);
    expect(storedRow.revoked_at).toBeTruthy();
  });

  test("rejects invalid CIMD client_id URLs, redirects, mismatched client_id, unregistered redirect_uri, and bad PKCE", async () => {
    const { callApp, loginAsOwner } = createTestEnv({
      publicNetworkFetch: async (url) => {
        if (url === "https://redirect-test.anthropic.com/meta.json") {
          return new Response(null, { status: 302, headers: { Location: "https://other.anthropic.com/meta.json" } });
        }
        if (url === "https://mismatch-test.anthropic.com/meta.json") {
          return Response.json({
            client_id: "https://someone-else.anthropic.com/meta.json",
            redirect_uris: ["https://mismatch-test.anthropic.com/cb"],
          });
        }
        return Response.json({
          client_id: "https://good-client.anthropic.com/client.json",
          client_name: "Good Client",
          redirect_uris: ["http://127.0.0.1/callback"],
          token_endpoint_auth_method: "none",
        });
      },
    });
    const { cookie } = await loginAsOwner();
    const pkce = await createPkcePair("verifier_abcdefghijklmnopqrstuvwxyz_0123456789_ABCDEF");

    // SSRF / root-only / http client_id
    for (const badClientId of [
      "http://claude.ai/meta.json",
      "https://claude.ai/",
      "https://127.0.0.1/meta.json",
      "https://reserved.example/meta.json",
    ]) {
      const q = new URLSearchParams({
        client_id: badClientId,
        redirect_uri: "https://claude.ai/cb",
        code_challenge: pkce.challenge,
        code_challenge_method: "S256",
      });
      const res = await callApp(`/api/v1/oauth/client-metadata?${q.toString()}`, { headers: { Cookie: cookie } });
      expect(res.status).toBe(400);
    }

    // Redirecting CIMD URL & mismatched doc.client_id
    for (const [clientId, redirectUri] of [
      ["https://redirect-test.anthropic.com/meta.json", "https://redirect-test.anthropic.com/cb"],
      ["https://mismatch-test.anthropic.com/meta.json", "https://mismatch-test.anthropic.com/cb"],
      ["https://good-client.anthropic.com/client.json", "https://evil.com/steal"],
    ]) {
      const q = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        code_challenge: pkce.challenge,
        code_challenge_method: "S256",
      });
      const res = await callApp(`/api/v1/oauth/client-metadata?${q.toString()}`, { headers: { Cookie: cookie } });
      expect(res.status).toBe(400);
    }

    // Loopback dynamic port RFC 8252 matches http://127.0.0.1/callback, and PKCE failure consumes code.
    const approveRes = await callApp("/api/v1/oauth/authorize", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        clientId: "https://good-client.anthropic.com/client.json",
        redirectUri: "http://127.0.0.1:54321/callback",
        state: "loopback",
        codeChallenge: pkce.challenge,
        codeChallengeMethod: "S256",
        decision: "approve",
        notebookAccess: null,
      }),
    });
    const approveBody = await approveRes.json();
    expect(approveRes.status, JSON.stringify(approveBody)).toBe(200);
    const code = new URL(approveBody.redirectUrl).searchParams.get("code");

    const badPkce = await callApp("/api/v1/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        grant_type: "authorization_code",
        code,
        redirect_uri: "http://127.0.0.1:54321/callback",
        client_id: "https://good-client.anthropic.com/client.json",
        code_verifier: "wrong_verifier_abcdefghijklmnopqrstuvwxyz_0123456789",
      }),
    });
    expect(badPkce.status).toBe(400);
    expect((await badPkce.json()).error).toBe("invalid_grant");

    // Even with the right verifier afterward, the failed attempt invalidated the code.
    const retryGoodPkce = await callApp("/api/v1/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        grant_type: "authorization_code",
        code,
        redirect_uri: "http://127.0.0.1:54321/callback",
        client_id: "https://good-client.anthropic.com/client.json",
        code_verifier: pkce.verifier,
      }),
    });
    expect(retryGoodPkce.status).toBe(400);
  });

  test("supports RFC 7009 /api/v1/oauth/revoke", async () => {
    const { callApp, loginAsOwner } = createTestEnv();
    const { cookie } = await loginAsOwner();
    const pkce = await createPkcePair("verifier_abcdefghijklmnopqrstuvwxyz_0123456789_ABCDEF");

    const approveRes = await callApp("/api/v1/oauth/authorize", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        clientId: "https://claude.ai/oauth/client-metadata.json",
        redirectUri: "https://claude.ai/api/mcp/auth_callback",
        codeChallenge: pkce.challenge,
        codeChallengeMethod: "S256",
        decision: "approve",
        notebookAccess: null,
      }),
    });
    const code = new URL((await approveRes.json()).redirectUrl).searchParams.get("code");
    const tokenRes = await callApp("/api/v1/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: "https://claude.ai/api/mcp/auth_callback",
        client_id: "https://claude.ai/oauth/client-metadata.json",
        code_verifier: pkce.verifier,
      }).toString(),
    });
    const tokens = await tokenRes.json();

    const revokeRes = await callApp("/api/v1/oauth/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: tokens.refresh_token }).toString(),
    });
    expect(revokeRes.status).toBe(200);
    expect(revokeRes.headers.get("Cache-Control")).toBe("no-store");

    const mcpAfterRevoke = await callApp("/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${tokens.access_token}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(mcpAfterRevoke.status).toBe(401);
  });

  test("accepts long OAuth state values (e.g. Google Account Linking) up to 16384 chars and rejects oversized state", async () => {
    const { callApp, loginAsOwner } = createTestEnv({
      publicNetworkFetch: async (url) => {
        if (url === "https://accountlinking.google.com/oauth/client.json") {
          return Response.json({
            client_id: "https://accountlinking.google.com/oauth/client.json",
            client_name: "Gemini",
            redirect_uris: ["https://oauth-redirect.googleusercontent.com/r/edgeever"],
            token_endpoint_auth_method: "none",
          });
        }
        return new Response("not found", { status: 404 });
      },
    });
    const { cookie } = await loginAsOwner();
    const pkce = await createPkcePair("verifier_google_long_state_abcdefghijklmnopqrstuvwxyz_0123456");
    const longState = "g".repeat(4096);

    const approveRes = await callApp("/api/v1/oauth/authorize", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        clientId: "https://accountlinking.google.com/oauth/client.json",
        redirectUri: "https://oauth-redirect.googleusercontent.com/r/edgeever",
        state: longState,
        codeChallenge: pkce.challenge,
        codeChallengeMethod: "S256",
        decision: "approve",
        notebookAccess: null,
      }),
    });
    const approveBody = await approveRes.json();
    expect(approveRes.status, JSON.stringify(approveBody)).toBe(200);
    const redirectUrl = new URL(approveBody.redirectUrl);
    expect(redirectUrl.searchParams.get("state")).toBe(longState);
    expect(redirectUrl.searchParams.get("code")).toMatch(/^eec_/);

    const oversizedRes = await callApp("/api/v1/oauth/authorize", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        clientId: "https://accountlinking.google.com/oauth/client.json",
        redirectUri: "https://oauth-redirect.googleusercontent.com/r/edgeever",
        state: "x".repeat(16385),
        codeChallenge: pkce.challenge,
        codeChallengeMethod: "S256",
        decision: "approve",
        notebookAccess: null,
      }),
    });
    expect(oversizedRes.status).toBe(400);
  });

  test("supports RFC 7523 private_key_jwt with jwks_uri (RS256), jti replay defense, key rotation, and authenticated revoke", async () => {
    const encodeBase64Url = (bytes) => {
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
    };
    const encodeJsonBase64Url = (obj) => encodeBase64Url(new TextEncoder().encode(JSON.stringify(obj)));
    const signRsaJwt = async (privateKey, header, payload) => {
      const signingInput = `${encodeJsonBase64Url(header)}.${encodeJsonBase64Url(payload)}`;
      const sig = new Uint8Array(
        await crypto.subtle.sign(
          { name: "RSASSA-PKCS1-v1_5" },
          privateKey,
          new TextEncoder().encode(signingInput),
        ),
      );
      return `${signingInput}.${encodeBase64Url(sig)}`;
    };

    const keyPair1 = await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    );
    const keyPair2 = await crypto.subtle.generateKey(
      {
        name: "RSASSA-PKCS1-v1_5",
        modulusLength: 2048,
        publicExponent: new Uint8Array([1, 0, 1]),
        hash: "SHA-256",
      },
      true,
      ["sign", "verify"],
    );
    const pubJwk1 = { ...(await crypto.subtle.exportKey("jwk", keyPair1.publicKey)), kid: "chatgpt-k1", use: "sig", alg: "RS256" };
    const pubJwk2 = { ...(await crypto.subtle.exportKey("jwk", keyPair2.publicKey)), kid: "chatgpt-k2", use: "sig", alg: "RS256" };

    const clientId = "https://oauth.chatgpt.com/connectors/client.json";
    const redirectUri = "https://chatgpt.com/connector/oauth/callback";
    let activeJwksUri = "https://oauth.chatgpt.com/oauth/jwks-v1.json";

    const { callApp, loginAsOwner } = createTestEnv({
      publicNetworkFetch: async (url) => {
        if (url === clientId) {
          return Response.json({
            client_id: clientId,
            client_name: "ChatGPT",
            client_uri: "https://chatgpt.com",
            redirect_uris: [redirectUri],
            grant_types: ["authorization_code", "refresh_token"],
            response_types: ["code"],
            token_endpoint_auth_method: "private_key_jwt",
            token_endpoint_auth_signing_alg: "RS256",
            jwks_uri: activeJwksUri,
          });
        }
        if (url === "https://oauth.chatgpt.com/oauth/jwks-v1.json") {
          return Response.json({ keys: [pubJwk1] });
        }
        if (url === "https://oauth.chatgpt.com/oauth/jwks-v2.json") {
          return Response.json({ keys: [pubJwk2] });
        }
        return new Response("not found", { status: 404 });
      },
    });

    const { cookie } = await loginAsOwner();
    const pkce = await createPkcePair("verifier_chatgpt_private_key_jwt_abcdefghijklmnopqrstuvwxyz_01");

    // 1. Metadata endpoint accepts private_key_jwt CIMD and hides internal JWKS details from consent UI payload.
    const metaQuery = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      code_challenge: pkce.challenge,
      code_challenge_method: "S256",
    });
    const metaRes = await callApp(`/api/v1/oauth/client-metadata?${metaQuery.toString()}`, {
      headers: { Cookie: cookie },
    });
    expect(metaRes.status).toBe(200);
    const metaBody = await metaRes.json();
    expect(metaBody.clientName).toBe("ChatGPT");
    expect(metaBody.jwksUri).toBeUndefined();
    expect(metaBody.jwks).toBeUndefined();

    // 2. Approve consent to obtain authorization code.
    const approveRes = await callApp("/api/v1/oauth/authorize", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        clientId,
        redirectUri,
        state: "chatgpt_state",
        codeChallenge: pkce.challenge,
        codeChallengeMethod: "S256",
        decision: "approve",
        notebookAccess: null,
      }),
    });
    expect(approveRes.status).toBe(200);
    const code = new URL((await approveRes.json()).redirectUrl).searchParams.get("code");

    const nowSec = Math.floor(Date.now() / 1000);
    const assertionType = "urn:ietf:params:oauth:client-assertion-type:jwt-bearer";

    // 3. Missing client_assertion is rejected without consuming the authorization code.
    const missingAssertionRes = await callApp("/api/v1/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        client_id: clientId,
        code_verifier: pkce.verifier,
      }).toString(),
    });
    expect(missingAssertionRes.status).toBe(400);
    expect((await missingAssertionRes.json()).error).toBe("invalid_client");

    // 4. Wrong audience & wrong signature are rejected.
    const badAudAssertion = await signRsaJwt(
      keyPair1.privateKey,
      { alg: "RS256", typ: "JWT", kid: "chatgpt-k1" },
      { iss: clientId, sub: clientId, aud: "https://other.example/token", exp: nowSec + 120, iat: nowSec, jti: "jti_bad_aud" },
    );
    const badAudRes = await callApp("/api/v1/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        code_verifier: pkce.verifier,
        client_assertion_type: assertionType,
        client_assertion: badAudAssertion,
      }).toString(),
    });
    expect(badAudRes.status).toBe(400);
    expect((await badAudRes.json()).error).toBe("invalid_client");

    // 5. Valid RS256 client_assertion (with client_id omitted per RFC 7523 §2.2) exchanges code for tokens.
    const validAssertion1 = await signRsaJwt(
      keyPair1.privateKey,
      { alg: "RS256", typ: "client-authentication+jwt", kid: "chatgpt-k1" },
      {
        iss: clientId,
        sub: clientId,
        aud: "https://notes.example/api/v1/oauth/token",
        exp: nowSec + 120,
        iat: nowSec,
        jti: "jti_exchange_1",
      },
    );
    const tokenRes = await callApp("/api/v1/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: redirectUri,
        code_verifier: pkce.verifier,
        client_assertion_type: assertionType,
        client_assertion: validAssertion1,
      }).toString(),
    });
    const tokens = await tokenRes.json();
    expect(tokenRes.status, JSON.stringify(tokens)).toBe(200);
    expect(tokens.access_token).toMatch(/^eeo_/);
    expect(tokens.refresh_token).toMatch(/^eer_/);

    // 6. Replaying the same jti on refresh_token must be rejected.
    const replayJtiRes = await callApp("/api/v1/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: tokens.refresh_token,
        client_assertion_type: assertionType,
        client_assertion: validAssertion1,
      }).toString(),
    });
    expect(replayJtiRes.status).toBe(400);
    expect((await replayJtiRes.json()).error).toBe("invalid_client");

    // 7. Refreshing after CIMD rotates to a new jwks_uri + new kid succeeds via metadata refresh.
    activeJwksUri = "https://oauth.chatgpt.com/oauth/jwks-v2.json";
    const rotatedKeyAssertion = await signRsaJwt(
      keyPair2.privateKey,
      { alg: "RS256", typ: "JWT", kid: "chatgpt-k2" },
      {
        iss: clientId,
        sub: clientId,
        aud: "https://notes.example",
        exp: nowSec + 120,
        iat: nowSec,
        jti: "jti_refresh_rotated_key",
      },
    );
    const refreshRes = await callApp("/api/v1/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "refresh_token",
        refresh_token: tokens.refresh_token,
        client_assertion_type: assertionType,
        client_assertion: rotatedKeyAssertion,
      }).toString(),
    });
    const refreshed = await refreshRes.json();
    expect(refreshRes.status, JSON.stringify(refreshed)).toBe(200);
    expect(refreshed.access_token).toMatch(/^eeo_/);
    expect(refreshed.refresh_token).toMatch(/^eer_/);

    // 8. Revoking a private_key_jwt grant requires valid client_assertion.
    const unauthRevoke = await callApp("/api/v1/oauth/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: refreshed.refresh_token }).toString(),
    });
    expect(unauthRevoke.status).toBe(400);
    expect((await unauthRevoke.json()).error).toBe("invalid_client");

    const revokeAssertion = await signRsaJwt(
      keyPair2.privateKey,
      { alg: "RS256", typ: "JWT", kid: "chatgpt-k2" },
      {
        iss: clientId,
        sub: clientId,
        aud: "https://notes.example/api/v1/oauth/revoke",
        exp: nowSec + 120,
        iat: nowSec,
        jti: "jti_revoke_1",
      },
    );
    const authRevoke = await callApp("/api/v1/oauth/revoke", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        token: refreshed.refresh_token,
        client_assertion_type: assertionType,
        client_assertion: revokeAssertion,
      }).toString(),
    });
    expect(authRevoke.status).toBe(200);

    const mcpAfterRevoke = await callApp("/mcp", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${refreshed.access_token}`,
      },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
    });
    expect(mcpAfterRevoke.status).toBe(401);
  });

  test("supports inline jwks with ES256 private_key_jwt and rejects invalid private_key_jwt metadata", async () => {
    const encodeBase64Url = (bytes) => {
      let binary = "";
      for (const byte of bytes) binary += String.fromCharCode(byte);
      return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
    };
    const encodeJsonBase64Url = (obj) => encodeBase64Url(new TextEncoder().encode(JSON.stringify(obj)));

    const ecKeyPair = await crypto.subtle.generateKey(
      { name: "ECDSA", namedCurve: "P-256" },
      true,
      ["sign", "verify"],
    );
    const ecPublicJwk = { ...(await crypto.subtle.exportKey("jwk", ecKeyPair.publicKey)), kid: "ec-1", use: "sig" };
    const ecPrivateJwk = await crypto.subtle.exportKey("jwk", ecKeyPair.privateKey);

    const goodClientId = "https://ec-client.anthropic.com/oauth/client.json";
    const missingJwksClientId = "https://missing-jwks.anthropic.com/client.json";
    const privateJwkClientId = "https://private-jwk.anthropic.com/client.json";
    const unsupportedMethodClientId = "https://secret-client.anthropic.com/client.json";
    const badAlgClientId = "https://hs256-client.anthropic.com/client.json";

    const { callApp, loginAsOwner } = createTestEnv({
      publicNetworkFetch: async (url) => {
        if (url === goodClientId) {
          return Response.json({
            client_id: goodClientId,
            client_name: "EC Client",
            redirect_uris: ["https://ec-client.anthropic.com/cb"],
            token_endpoint_auth_method: "private_key_jwt",
            token_endpoint_auth_signing_alg: "ES256",
            jwks: { keys: [ecPublicJwk] },
          });
        }
        if (url === missingJwksClientId) {
          return Response.json({
            client_id: missingJwksClientId,
            redirect_uris: ["https://missing-jwks.anthropic.com/cb"],
            token_endpoint_auth_method: "private_key_jwt",
          });
        }
        if (url === privateJwkClientId) {
          return Response.json({
            client_id: privateJwkClientId,
            redirect_uris: ["https://private-jwk.anthropic.com/cb"],
            token_endpoint_auth_method: "private_key_jwt",
            jwks: { keys: [ecPrivateJwk] },
          });
        }
        if (url === unsupportedMethodClientId) {
          return Response.json({
            client_id: unsupportedMethodClientId,
            redirect_uris: ["https://secret-client.anthropic.com/cb"],
            token_endpoint_auth_method: "client_secret_post",
          });
        }
        if (url === badAlgClientId) {
          return Response.json({
            client_id: badAlgClientId,
            redirect_uris: ["https://hs256-client.anthropic.com/cb"],
            token_endpoint_auth_method: "private_key_jwt",
            token_endpoint_auth_signing_alg: "HS256",
            jwks: { keys: [ecPublicJwk] },
          });
        }
        return new Response("not found", { status: 404 });
      },
    });

    const { cookie } = await loginAsOwner();
    const pkce = await createPkcePair("verifier_ec_inline_jwks_abcdefghijklmnopqrstuvwxyz_0123456789");

    // Invalid private_key_jwt metadata documents are rejected at consent time.
    for (const [badClient, cb] of [
      [missingJwksClientId, "https://missing-jwks.anthropic.com/cb"],
      [privateJwkClientId, "https://private-jwk.anthropic.com/cb"],
      [unsupportedMethodClientId, "https://secret-client.anthropic.com/cb"],
      [badAlgClientId, "https://hs256-client.anthropic.com/cb"],
    ]) {
      const q = new URLSearchParams({
        client_id: badClient,
        redirect_uri: cb,
        code_challenge: pkce.challenge,
        code_challenge_method: "S256",
      });
      const res = await callApp(`/api/v1/oauth/client-metadata?${q.toString()}`, { headers: { Cookie: cookie } });
      expect(res.status, badClient).toBe(400);
    }

    // Valid inline JWKS + ES256 succeeds end-to-end.
    const approveRes = await callApp("/api/v1/oauth/authorize", {
      method: "POST",
      headers: { "Content-Type": "application/json", Cookie: cookie },
      body: JSON.stringify({
        clientId: goodClientId,
        redirectUri: "https://ec-client.anthropic.com/cb",
        codeChallenge: pkce.challenge,
        codeChallengeMethod: "S256",
        decision: "approve",
        notebookAccess: null,
      }),
    });
    expect(approveRes.status).toBe(200);
    const code = new URL((await approveRes.json()).redirectUrl).searchParams.get("code");

    const nowSec = Math.floor(Date.now() / 1000);
    const header = { alg: "ES256", typ: "JWT", kid: "ec-1" };
    const payload = {
      iss: goodClientId,
      sub: goodClientId,
      aud: ["https://notes.example/api/v1/oauth/token"],
      exp: nowSec + 120,
      iat: nowSec,
      jti: "ec_jti_1",
    };
    const signingInput = `${encodeJsonBase64Url(header)}.${encodeJsonBase64Url(payload)}`;
    const sig = new Uint8Array(
      await crypto.subtle.sign(
        { name: "ECDSA", hash: "SHA-256" },
        ecKeyPair.privateKey,
        new TextEncoder().encode(signingInput),
      ),
    );
    const assertion = `${signingInput}.${encodeBase64Url(sig)}`;

    const tokenRes = await callApp("/api/v1/oauth/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: "https://ec-client.anthropic.com/cb",
        client_id: goodClientId,
        code_verifier: pkce.verifier,
        client_assertion_type: "urn:ietf:params:oauth:client-assertion-type:jwt-bearer",
        client_assertion: assertion,
      }).toString(),
    });
    const tokens = await tokenRes.json();
    expect(tokenRes.status, JSON.stringify(tokens)).toBe(200);
    expect(tokens.access_token).toMatch(/^eeo_/);
  });
});
