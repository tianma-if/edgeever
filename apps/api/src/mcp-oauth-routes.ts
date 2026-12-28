import type { Hono } from "hono";
import { McpOAuthAuthorizeSchema, type McpOAuthGrant, type TokenNotebookAccess } from "@edgeever/shared";
import type { AppContext, AppEnv } from "./api-context";
import { AppError } from "./app-error";
import { auditStatement } from "./audit";
import { randomToken } from "./auth-crypto";
import { API_TOKEN_WORKSPACE_ENABLED_SQL } from "./auth-service";
import { createId, isoNow, parseJsonArray } from "./entity-utils";
import { apiError, badRequest } from "./http-errors";
import {
  fetchAndVerifyClientMetadata,
  isSupportedSigningAlg,
  MCP_OAUTH_SUPPORTED_SCOPES,
  MCP_OAUTH_SUPPORTED_SIGNING_ALGS,
  MCP_OAUTH_SUPPORTED_TOKEN_AUTH_METHODS,
  type McpOAuthSigningAlg,
  type McpOAuthTokenAuthMethod,
  resolveOAuthResource,
  validateCodeChallenge,
  verifyPkceS256,
} from "./mcp-oauth-cimd";
import {
  extractClientIdFromAssertion,
  parseStoredJwksJson,
  verifyPrivateKeyJwtClientAssertion,
} from "./mcp-oauth-jwt";
import { ALL_TOKEN_SCOPES, getWorkspaceId, normalizeTokenScopes, requireUser } from "./request-auth";
import { resolvePublicRequestOrigin } from "./request-origin";
import {
  isCorruptedNotebookAccess,
  notebookIdsBind,
  parseNotebookAccessJson,
  parseNotebookAccessLevel,
} from "./token-notebook-access";

const OAUTH_CODE_TTL_MS = 5 * 60 * 1000;
const OAUTH_ACCESS_TOKEN_TTL_SECONDS = 60 * 60;
const OAUTH_REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export type McpOAuthRouteDependencies = {
  sha256: (value: string) => Promise<string>;
};

type McpOAuthCodeRow = {
  code_hash: string;
  workspace_id: string;
  user_id: string;
  client_id: string;
  client_name: string;
  client_uri: string | null;
  logo_uri: string | null;
  redirect_uri: string;
  code_challenge: string;
  resource: string | null;
  scopes_json: string;
  notebook_access_json: string | null;
  notebook_access_level: string;
  token_endpoint_auth_method: McpOAuthTokenAuthMethod;
  client_jwks_uri: string | null;
  client_jwks_json: string | null;
  client_auth_signing_alg: string | null;
  expires_at: string;
  used_at: string | null;
};

export type McpOAuthGrantRow = {
  id: string;
  workspace_id: string;
  user_id: string;
  client_id: string;
  client_name: string;
  client_uri: string | null;
  logo_uri: string | null;
  redirect_uri: string;
  scopes_json: string;
  notebook_access_json: string | null;
  notebook_access_level: string;
  token_endpoint_auth_method?: McpOAuthTokenAuthMethod;
  client_jwks_uri?: string | null;
  client_jwks_json?: string | null;
  client_auth_signing_alg?: string | null;
  access_token_hash: string;
  access_token_expires_at: string;
  refresh_token_hash: string | null;
  refresh_token_expires_at: string | null;
  last_used_at: string | null;
  revoked_at: string | null;
  created_at: string;
  updated_at: string;
};

const PUBLIC_OAUTH_CORS_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, MCP-Protocol-Version",
};

const NO_STORE_HEADERS: Record<string, string> = {
  "Cache-Control": "no-store",
  Pragma: "no-cache",
};

const withPublicOAuthCors = (context: AppContext, allowMethods: string) => {
  for (const [name, value] of Object.entries(PUBLIC_OAUTH_CORS_HEADERS)) {
    context.header(name, value);
  }
  context.header("Access-Control-Allow-Methods", allowMethods);
};

const oauthError = (context: AppContext, error: string, errorDescription: string, status = 400) => {
  withPublicOAuthCors(context, "POST, OPTIONS");
  context.header("Cache-Control", NO_STORE_HEADERS["Cache-Control"]);
  context.header("Pragma", NO_STORE_HEADERS.Pragma);
  return context.json({ error, error_description: errorDescription }, status as 400);
};

const resolveDefaultGrantedScopes = (requestedScopes: string[]) => {
  const onlyReadRequested =
    requestedScopes.includes("mcp:read") && !requestedScopes.includes("mcp:write");
  return onlyReadRequested
    ? ALL_TOKEN_SCOPES.filter((scope) => scope.startsWith("read:"))
    : [...ALL_TOKEN_SCOPES];
};

const formatGrantedOAuthScopes = (scopes: string[]) => {
  const granted = ["mcp:read"];
  if (scopes.some((scope) => scope.startsWith("write:") || scope === "ai:generate")) {
    granted.push("mcp:write");
  }
  return granted.join(" ");
};

const parseTokenRequestBody = async (context: AppContext): Promise<Record<string, string>> => {
  const contentType = (context.req.header("content-type") || "").toLowerCase();
  const rawBody = await context.req.text();
  if (!rawBody.trim()) return {};

  if (contentType.includes("application/json")) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawBody);
    } catch {
      throw new AppError("invalid_request", "Invalid JSON token request body.", 400);
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new AppError("invalid_request", "Token request body must be a JSON object.", 400);
    }
    const output: Record<string, string> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof value === "string") output[key] = value;
    }
    return output;
  }

  const params = new URLSearchParams(rawBody);
  const output: Record<string, string> = {};
  for (const [key, value] of params.entries()) {
    output[key] = value;
  }
  return output;
};

const validateNotebookAccess = async (
  context: AppContext,
  workspaceId: string,
  entries: TokenNotebookAccess[],
): Promise<Response | null> => {
  if (entries.length === 0) return null;
  const ids = Array.from(new Set(entries.map((entry) => entry.notebookId)));
  const rows = await context.env.storage.db
    .prepare(
      "SELECT id FROM notebooks WHERE workspace_id = ? AND is_deleted = 0 AND id IN (SELECT value FROM json_each(?))",
    )
    .bind(workspaceId, notebookIdsBind(ids))
    .all<{ id: string }>();
  const known = new Set(rows.results.map((row) => row.id));
  const unknown = ids.filter((id) => !known.has(id));
  if (unknown.length === 0) return null;
  return apiError(
    context,
    "unknown_notebook",
    `notebookAccess references unknown notebooks: ${unknown.join(", ")}`,
    400,
  );
};

const toPublicGrant = (row: McpOAuthGrantRow): McpOAuthGrant => ({
  id: row.id,
  clientId: row.client_id,
  clientName: row.client_name,
  clientUri: row.client_uri,
  logoUri: row.logo_uri,
  scopes: parseJsonArray(row.scopes_json),
  notebookAccess: parseNotebookAccessJson(row.notebook_access_json),
  notebookAccessLevel: isCorruptedNotebookAccess(row.notebook_access_json)
    ? "read"
    : parseNotebookAccessLevel(row.notebook_access_level),
  lastUsedAt: row.last_used_at,
  accessTokenExpiresAt: row.access_token_expires_at,
  createdAt: row.created_at,
});

const buildProtectedResourceMetadata = (origin: string) => ({
  resource: `${origin}/mcp`,
  authorization_servers: [origin],
  bearer_methods_supported: ["header"],
  scopes_supported: [...MCP_OAUTH_SUPPORTED_SCOPES],
});

const buildAuthorizationServerMetadata = (origin: string) => ({
  issuer: origin,
  authorization_endpoint: `${origin}/oauth/authorize`,
  token_endpoint: `${origin}/api/v1/oauth/token`,
  revocation_endpoint: `${origin}/api/v1/oauth/revoke`,
  response_types_supported: ["code"],
  response_modes_supported: ["query"],
  grant_types_supported: ["authorization_code", "refresh_token"],
  token_endpoint_auth_methods_supported: [...MCP_OAUTH_SUPPORTED_TOKEN_AUTH_METHODS],
  token_endpoint_auth_signing_alg_values_supported: [...MCP_OAUTH_SUPPORTED_SIGNING_ALGS],
  code_challenge_methods_supported: ["S256"],
  scopes_supported: [...MCP_OAUTH_SUPPORTED_SCOPES],
  client_id_metadata_document_supported: true,
});

const parseStoredSigningAlg = (raw: string | null | undefined): McpOAuthSigningAlg | null =>
  isSupportedSigningAlg(raw) ? raw : null;

const authenticateConfidentialClient = async (
  context: AppContext,
  dependencies: McpOAuthRouteDependencies,
  input: {
    clientId: string;
    authMethod: McpOAuthTokenAuthMethod | undefined;
    jwksUri: string | null | undefined;
    jwksJson: string | null | undefined;
    signingAlg: string | null | undefined;
    body: Record<string, string>;
    expectedAudiences: string[];
    nowMs: number;
  },
): Promise<{
  jwksUri: string | null;
  jwksJson: string | null;
  signingAlg: McpOAuthSigningAlg | null;
} | null> => {
  if (input.authMethod !== "private_key_jwt") {
    return null;
  }

  const verified = await verifyPrivateKeyJwtClientAssertion({
    clientAssertionType: input.body.client_assertion_type ?? "",
    clientAssertion: input.body.client_assertion ?? "",
    expectedClientId: input.clientId,
    expectedAudiences: input.expectedAudiences,
    jwksUri: input.jwksUri ?? null,
    jwks: parseStoredJwksJson(input.jwksJson ?? null),
    expectedSigningAlg: parseStoredSigningAlg(input.signingAlg),
    publicNetworkFetch: context.env.publicNetworkFetch,
    nowMs: input.nowMs,
  });

  const now = new Date(input.nowMs).toISOString();
  const jtiHash = await dependencies.sha256(`${input.clientId}\0${verified.jti}`);

  await context.env.storage.db
    .prepare(
      `DELETE FROM mcp_oauth_assertion_jtis
       WHERE jti_hash IN (SELECT jti_hash FROM mcp_oauth_assertion_jtis WHERE expires_at <= ? LIMIT 50)`,
    )
    .bind(now)
    .run();

  const inserted = await context.env.storage.db
    .prepare(
      `INSERT INTO mcp_oauth_assertion_jtis (jti_hash, client_id, expires_at, created_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(jti_hash) DO NOTHING
       RETURNING jti_hash`,
    )
    .bind(jtiHash, input.clientId, verified.expiresAt, now)
    .first<{ jti_hash: string }>();

  if (!inserted) {
    throw new AppError("invalid_client", "Client assertion jti has already been used.", 400);
  }

  if (!verified.refreshedAuthMetadata) {
    return null;
  }

  return {
    jwksUri: verified.refreshedAuthMetadata.jwksUri,
    jwksJson: verified.refreshedAuthMetadata.jwks
      ? JSON.stringify(verified.refreshedAuthMetadata.jwks)
      : null,
    signingAlg: verified.refreshedAuthMetadata.signingAlg,
  };
};

const handleProtectedResourceMetadata = (context: AppContext) => {
  withPublicOAuthCors(context, "GET, OPTIONS");
  context.header("Cache-Control", "public, max-age=300");
  return context.json(buildProtectedResourceMetadata(resolvePublicRequestOrigin(context)));
};

const handleAuthorizationServerMetadata = (context: AppContext) => {
  withPublicOAuthCors(context, "GET, OPTIONS");
  context.header("Cache-Control", "public, max-age=300");
  return context.json(buildAuthorizationServerMetadata(resolvePublicRequestOrigin(context)));
};

const handlePublicOAuthPreflight = (allowMethods: string) => (context: AppContext) => {
  withPublicOAuthCors(context, allowMethods);
  return context.body(null, 204);
};

export const registerMcpOAuthRoutes = (
  app: Hono<AppEnv>,
  dependencies: McpOAuthRouteDependencies,
) => {
  for (const path of ["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"]) {
    app.options(path, handlePublicOAuthPreflight("GET, OPTIONS"));
    app.get(path, handleProtectedResourceMetadata);
  }

  for (const path of ["/.well-known/oauth-authorization-server", "/.well-known/oauth-authorization-server/mcp"]) {
    app.options(path, handlePublicOAuthPreflight("GET, OPTIONS"));
    app.get(path, handleAuthorizationServerMetadata);
  }

  app.get("/api/v1/oauth/client-metadata", async (context) => {
    const userOnly = requireUser(context);
    if (userOnly) return userOnly;

    const clientId = context.req.query("client_id") ?? "";
    const redirectUri = context.req.query("redirect_uri") ?? "";
    const codeChallenge = context.req.query("code_challenge");
    const codeChallengeMethod = context.req.query("code_challenge_method");
    const rawResource = context.req.query("resource");
    const scope = context.req.query("scope");

    try {
      validateCodeChallenge(codeChallenge, codeChallengeMethod);
      resolveOAuthResource(rawResource, resolvePublicRequestOrigin(context));
      const metadata = await fetchAndVerifyClientMetadata({
        clientId,
        redirectUri,
        scope,
        publicNetworkFetch: context.env.publicNetworkFetch,
      });
      return context.json({
        clientId: metadata.clientId,
        clientName: metadata.clientName,
        clientUri: metadata.clientUri,
        logoUri: metadata.logoUri,
        redirectUri: metadata.redirectUri,
        requestedScopes: metadata.requestedScopes,
        defaultGrantedScopes: resolveDefaultGrantedScopes(metadata.requestedScopes),
      });
    } catch (error) {
      if (error instanceof AppError) {
        return apiError(context, error.code, error.message, error.status);
      }
      throw error;
    }
  });

  app.post("/api/v1/oauth/authorize", async (context) => {
    const userOnly = requireUser(context);
    if (userOnly) return userOnly;

    let rawPayload: unknown;
    try {
      rawPayload = await context.req.json();
    } catch {
      return badRequest(context, "Invalid JSON request body.");
    }
    const parsed = McpOAuthAuthorizeSchema.safeParse(rawPayload);
    if (!parsed.success) {
      return badRequest(context, parsed.error.issues[0]?.message ?? "Invalid authorization payload.");
    }

    const payload = parsed.data;
    const origin = resolvePublicRequestOrigin(context);

    let metadata;
    let normalizedResource: string | null = null;
    try {
      validateCodeChallenge(payload.codeChallenge, payload.codeChallengeMethod);
      normalizedResource = resolveOAuthResource(payload.resource, origin);
      metadata = await fetchAndVerifyClientMetadata({
        clientId: payload.clientId,
        redirectUri: payload.redirectUri,
        scope: payload.scope,
        publicNetworkFetch: context.env.publicNetworkFetch,
      });
    } catch (error) {
      if (error instanceof AppError) {
        return apiError(context, error.code, error.message, error.status);
      }
      throw error;
    }

    const redirectTarget = new URL(metadata.redirectUri);
    if (payload.decision === "deny") {
      redirectTarget.searchParams.set("error", "access_denied");
      redirectTarget.searchParams.set("error_description", "The user denied authorization.");
      if (payload.state) redirectTarget.searchParams.set("state", payload.state);
      return context.json({ redirectUrl: redirectTarget.toString() });
    }

    const workspaceId = getWorkspaceId(context);
    const auth = context.get("auth");
    const scopes = payload.scopes?.length ? normalizeTokenScopes(payload.scopes) : [...ALL_TOKEN_SCOPES];
    if (!scopes || scopes.length === 0) {
      return apiError(context, "validation_error", "At least one valid scope is required.", 400);
    }

    if (Array.isArray(payload.notebookAccess) && payload.notebookAccess.length > 0) {
      const validationError = await validateNotebookAccess(context, workspaceId, payload.notebookAccess);
      if (validationError) return validationError;
    }

    const effectiveNotebookAccess = payload.notebookAccess === undefined ? [] : payload.notebookAccess;
    const notebookAccessJson = effectiveNotebookAccess === null ? null : JSON.stringify(effectiveNotebookAccess);
    const notebookAccessLevel = payload.notebookAccessLevel ?? "write";

    const code = `eec_${randomToken(32)}`;
    const codeHash = await dependencies.sha256(code);
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const expiresAt = new Date(nowMs + OAUTH_CODE_TTL_MS).toISOString();

    await context.env.storage.db.batch([
      context.env.storage.db
        .prepare(
          `DELETE FROM mcp_oauth_codes
           WHERE code_hash IN (SELECT code_hash FROM mcp_oauth_codes WHERE expires_at <= ? LIMIT 50)`,
        )
        .bind(now),
      context.env.storage.db
        .prepare(
          `INSERT INTO mcp_oauth_codes (
            code_hash, workspace_id, user_id, client_id, client_name, client_uri, logo_uri,
            redirect_uri, code_challenge, resource, scopes_json, notebook_access_json,
            notebook_access_level, token_endpoint_auth_method, client_jwks_uri,
            client_jwks_json, client_auth_signing_alg, expires_at, used_at, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)`,
        )
        .bind(
          codeHash,
          workspaceId,
          auth.actorId ?? auth.username,
          metadata.clientId,
          metadata.clientName,
          metadata.clientUri,
          metadata.logoUri,
          metadata.redirectUri,
          payload.codeChallenge,
          normalizedResource,
          JSON.stringify(scopes),
          notebookAccessJson,
          notebookAccessLevel,
          metadata.tokenEndpointAuthMethod,
          metadata.jwksUri,
          metadata.jwks ? JSON.stringify(metadata.jwks) : null,
          metadata.tokenEndpointAuthSigningAlg,
          expiresAt,
          now,
        ),
      auditStatement(context.env.storage.db, auth.actorType, auth.actorId, "mcp_oauth.authorize", "mcp_oauth", metadata.clientId, {
        clientName: metadata.clientName,
        scopes,
        notebookRestricted: notebookAccessJson !== null,
      }),
    ]);

    redirectTarget.searchParams.set("code", code);
    if (payload.state) redirectTarget.searchParams.set("state", payload.state);
    return context.json({ redirectUrl: redirectTarget.toString() });
  });

  app.options("/api/v1/oauth/token", handlePublicOAuthPreflight("POST, OPTIONS"));
  app.post("/api/v1/oauth/token", async (context) => {
    let body: Record<string, string>;
    try {
      body = await parseTokenRequestBody(context);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Invalid request body.";
      return oauthError(context, "invalid_request", message, 400);
    }

    const grantType = body.grant_type ?? "";
    const origin = resolvePublicRequestOrigin(context);

    if (grantType === "authorization_code") {
      const code = body.code ?? "";
      const redirectUri = body.redirect_uri ?? "";
      const assertionClientId = body.client_assertion
        ? extractClientIdFromAssertion(body.client_assertion)
        : null;
      const clientId = body.client_id || assertionClientId || "";
      const codeVerifier = body.code_verifier ?? "";
      if (!code || !redirectUri || !clientId || !codeVerifier) {
        return oauthError(
          context,
          "invalid_request",
          "code, redirect_uri, client_id, and code_verifier are required.",
          400,
        );
      }
      if (!code.startsWith("eec_")) {
        return oauthError(context, "invalid_grant", "Authorization code is invalid or expired.", 400);
      }

      let requestedResource: string | null = null;
      try {
        requestedResource = resolveOAuthResource(body.resource, origin);
      } catch (error) {
        return oauthError(
          context,
          "invalid_target",
          error instanceof Error ? error.message : "Invalid resource.",
          400,
        );
      }

      const codeHash = await dependencies.sha256(code);
      const nowMs = Date.now();
      const now = new Date(nowMs).toISOString();
      const pendingRow = await context.env.storage.db
        .prepare(
          `SELECT * FROM mcp_oauth_codes
           WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?`,
        )
        .bind(codeHash, now)
        .first<McpOAuthCodeRow>();

      if (!pendingRow) {
        return oauthError(context, "invalid_grant", "Authorization code is invalid, expired, or already used.", 400);
      }

      let refreshedAuth: {
        jwksUri: string | null;
        jwksJson: string | null;
        signingAlg: McpOAuthSigningAlg | null;
      } | null = null;
      if (pendingRow.token_endpoint_auth_method === "private_key_jwt") {
        if (body.client_id && body.client_id !== pendingRow.client_id) {
          return oauthError(context, "invalid_client", "client_id does not match authorization.", 400);
        }
        try {
          refreshedAuth = await authenticateConfidentialClient(context, dependencies, {
            clientId: pendingRow.client_id,
            authMethod: pendingRow.token_endpoint_auth_method,
            jwksUri: pendingRow.client_jwks_uri,
            jwksJson: pendingRow.client_jwks_json,
            signingAlg: pendingRow.client_auth_signing_alg,
            body,
            expectedAudiences: [`${origin}/api/v1/oauth/token`, origin],
            nowMs,
          });
        } catch (error) {
          if (error instanceof AppError) {
            return oauthError(context, error.code, error.message, error.status);
          }
          throw error;
        }
      }

      const row = await context.env.storage.db
        .prepare(
          `UPDATE mcp_oauth_codes
           SET used_at = ?
           WHERE code_hash = ? AND used_at IS NULL AND expires_at > ?
           RETURNING *`,
        )
        .bind(now, codeHash, now)
        .first<McpOAuthCodeRow>();

      if (!row) {
        return oauthError(context, "invalid_grant", "Authorization code is invalid, expired, or already used.", 400);
      }
      if (row.client_id !== clientId || row.redirect_uri !== redirectUri) {
        return oauthError(context, "invalid_grant", "client_id or redirect_uri does not match authorization.", 400);
      }
      if (row.resource && requestedResource && row.resource !== requestedResource) {
        return oauthError(context, "invalid_target", "resource does not match authorized target.", 400);
      }
      if (!(await verifyPkceS256(codeVerifier, row.code_challenge))) {
        return oauthError(context, "invalid_grant", "PKCE code_verifier verification failed.", 400);
      }

      const grantId = createId("oauth");
      const accessToken = `eeo_${randomToken(32)}`;
      const refreshToken = `eer_${randomToken(32)}`;
      const [accessHash, refreshHash] = await Promise.all([
        dependencies.sha256(accessToken),
        dependencies.sha256(refreshToken),
      ]);
      const accessExpiresAt = new Date(nowMs + OAUTH_ACCESS_TOKEN_TTL_SECONDS * 1000).toISOString();
      const refreshExpiresAt = new Date(nowMs + OAUTH_REFRESH_TOKEN_TTL_MS).toISOString();
      const scopes = parseJsonArray(row.scopes_json);
      const effectiveJwksUri = refreshedAuth ? refreshedAuth.jwksUri : row.client_jwks_uri;
      const effectiveJwksJson = refreshedAuth ? refreshedAuth.jwksJson : row.client_jwks_json;
      const effectiveSigningAlg = refreshedAuth ? refreshedAuth.signingAlg : row.client_auth_signing_alg;

      await context.env.storage.db.batch([
        context.env.storage.db
          .prepare(
            `INSERT INTO mcp_oauth_grants (
              id, workspace_id, user_id, client_id, client_name, client_uri, logo_uri, redirect_uri,
              scopes_json, notebook_access_json, notebook_access_level,
              token_endpoint_auth_method, client_jwks_uri, client_jwks_json, client_auth_signing_alg,
              access_token_hash, access_token_expires_at, refresh_token_hash, refresh_token_expires_at,
              last_used_at, revoked_at, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`,
          )
          .bind(
            grantId,
            row.workspace_id,
            row.user_id,
            row.client_id,
            row.client_name,
            row.client_uri,
            row.logo_uri,
            row.redirect_uri,
            row.scopes_json,
            row.notebook_access_json,
            row.notebook_access_level,
            row.token_endpoint_auth_method,
            effectiveJwksUri,
            effectiveJwksJson,
            effectiveSigningAlg,
            accessHash,
            accessExpiresAt,
            refreshHash,
            refreshExpiresAt,
            now,
            now,
          ),
        auditStatement(context.env.storage.db, "agent", grantId, "mcp_oauth.token_issue", "mcp_oauth_grant", grantId, {
          clientId: row.client_id,
          clientName: row.client_name,
        }),
      ]);

      withPublicOAuthCors(context, "POST, OPTIONS");
      context.header("Cache-Control", NO_STORE_HEADERS["Cache-Control"]);
      context.header("Pragma", NO_STORE_HEADERS.Pragma);
      return context.json({
        access_token: accessToken,
        token_type: "Bearer",
        expires_in: OAUTH_ACCESS_TOKEN_TTL_SECONDS,
        refresh_token: refreshToken,
        scope: formatGrantedOAuthScopes(scopes),
      });
    }

    if (grantType === "refresh_token") {
      const refreshToken = body.refresh_token ?? "";
      const assertionClientId = body.client_assertion
        ? extractClientIdFromAssertion(body.client_assertion)
        : null;
      const clientId = body.client_id || assertionClientId || "";
      if (!refreshToken || !refreshToken.startsWith("eer_")) {
        return oauthError(context, "invalid_grant", "Refresh token is invalid or expired.", 400);
      }

      const oldRefreshHash = await dependencies.sha256(refreshToken);
      const nowMs = Date.now();
      const now = new Date(nowMs).toISOString();
      const grant = await context.env.storage.db
        .prepare(
          `SELECT t.id, t.workspace_id, t.client_id, t.scopes_json,
                  t.token_endpoint_auth_method, t.client_jwks_uri, t.client_jwks_json, t.client_auth_signing_alg
           FROM mcp_oauth_grants t
           WHERE t.refresh_token_hash = ?
             AND t.revoked_at IS NULL
             AND (t.refresh_token_expires_at IS NULL OR t.refresh_token_expires_at > ?)
             AND ${API_TOKEN_WORKSPACE_ENABLED_SQL}`,
        )
        .bind(oldRefreshHash, now)
        .first<
          Pick<
            McpOAuthGrantRow,
            | "id"
            | "workspace_id"
            | "client_id"
            | "scopes_json"
            | "token_endpoint_auth_method"
            | "client_jwks_uri"
            | "client_jwks_json"
            | "client_auth_signing_alg"
          >
        >();

      if (!grant || (clientId && grant.client_id !== clientId)) {
        return oauthError(context, "invalid_grant", "Refresh token is invalid, expired, or revoked.", 400);
      }

      let refreshedAuth: {
        jwksUri: string | null;
        jwksJson: string | null;
        signingAlg: McpOAuthSigningAlg | null;
      } | null = null;
      if (grant.token_endpoint_auth_method === "private_key_jwt") {
        try {
          refreshedAuth = await authenticateConfidentialClient(context, dependencies, {
            clientId: grant.client_id,
            authMethod: grant.token_endpoint_auth_method,
            jwksUri: grant.client_jwks_uri,
            jwksJson: grant.client_jwks_json,
            signingAlg: grant.client_auth_signing_alg,
            body,
            expectedAudiences: [`${origin}/api/v1/oauth/token`, origin],
            nowMs,
          });
        } catch (error) {
          if (error instanceof AppError) {
            return oauthError(context, error.code, error.message, error.status);
          }
          throw error;
        }
      }

      const nextAccessToken = `eeo_${randomToken(32)}`;
      const nextRefreshToken = `eer_${randomToken(32)}`;
      const [nextAccessHash, nextRefreshHash] = await Promise.all([
        dependencies.sha256(nextAccessToken),
        dependencies.sha256(nextRefreshToken),
      ]);
      const accessExpiresAt = new Date(nowMs + OAUTH_ACCESS_TOKEN_TTL_SECONDS * 1000).toISOString();
      const refreshExpiresAt = new Date(nowMs + OAUTH_REFRESH_TOKEN_TTL_MS).toISOString();
      const nextJwksUri = refreshedAuth ? refreshedAuth.jwksUri : (grant.client_jwks_uri ?? null);
      const nextJwksJson = refreshedAuth ? refreshedAuth.jwksJson : (grant.client_jwks_json ?? null);
      const nextSigningAlg = refreshedAuth ? refreshedAuth.signingAlg : (grant.client_auth_signing_alg ?? null);

      const updated = await context.env.storage.db
        .prepare(
          `UPDATE mcp_oauth_grants
           SET access_token_hash = ?,
               access_token_expires_at = ?,
               refresh_token_hash = ?,
               refresh_token_expires_at = ?,
               client_jwks_uri = ?,
               client_jwks_json = ?,
               client_auth_signing_alg = ?,
               updated_at = ?
           WHERE id = ? AND refresh_token_hash = ? AND revoked_at IS NULL
           RETURNING id`,
        )
        .bind(
          nextAccessHash,
          accessExpiresAt,
          nextRefreshHash,
          refreshExpiresAt,
          nextJwksUri,
          nextJwksJson,
          nextSigningAlg,
          now,
          grant.id,
          oldRefreshHash,
        )
        .first<{ id: string }>();

      if (!updated) {
        return oauthError(context, "invalid_grant", "Refresh token is already rotated or revoked.", 400);
      }

      withPublicOAuthCors(context, "POST, OPTIONS");
      context.header("Cache-Control", NO_STORE_HEADERS["Cache-Control"]);
      context.header("Pragma", NO_STORE_HEADERS.Pragma);
      return context.json({
        access_token: nextAccessToken,
        token_type: "Bearer",
        expires_in: OAUTH_ACCESS_TOKEN_TTL_SECONDS,
        refresh_token: nextRefreshToken,
        scope: formatGrantedOAuthScopes(parseJsonArray(grant.scopes_json)),
      });
    }

    return oauthError(
      context,
      "unsupported_grant_type",
      "Only authorization_code and refresh_token grant types are supported.",
      400,
    );
  });

  app.options("/api/v1/oauth/revoke", handlePublicOAuthPreflight("POST, OPTIONS"));
  app.post("/api/v1/oauth/revoke", async (context) => {
    let body: Record<string, string>;
    try {
      body = await parseTokenRequestBody(context);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Invalid request body.";
      return oauthError(context, "invalid_request", message, 400);
    }

    const token = body.token ?? "";
    if (!token) {
      return oauthError(context, "invalid_request", "token is required.", 400);
    }

    const tokenHash = await dependencies.sha256(token);
    const nowMs = Date.now();
    const now = new Date(nowMs).toISOString();
    const existingGrant = await context.env.storage.db
      .prepare(
        `SELECT id, client_id, token_endpoint_auth_method, client_jwks_uri, client_jwks_json, client_auth_signing_alg
         FROM mcp_oauth_grants
         WHERE revoked_at IS NULL
           AND (access_token_hash = ? OR refresh_token_hash = ?)`,
      )
      .bind(tokenHash, tokenHash)
      .first<
        Pick<
          McpOAuthGrantRow,
          | "id"
          | "client_id"
          | "token_endpoint_auth_method"
          | "client_jwks_uri"
          | "client_jwks_json"
          | "client_auth_signing_alg"
        >
      >();

    if (existingGrant) {
      if (existingGrant.token_endpoint_auth_method === "private_key_jwt") {
        const origin = resolvePublicRequestOrigin(context);
        try {
          await authenticateConfidentialClient(context, dependencies, {
            clientId: existingGrant.client_id,
            authMethod: existingGrant.token_endpoint_auth_method,
            jwksUri: existingGrant.client_jwks_uri,
            jwksJson: existingGrant.client_jwks_json,
            signingAlg: existingGrant.client_auth_signing_alg,
            body,
            expectedAudiences: [`${origin}/api/v1/oauth/revoke`, `${origin}/api/v1/oauth/token`, origin],
            nowMs,
          });
        } catch (error) {
          if (error instanceof AppError) {
            return oauthError(context, error.code, error.message, error.status);
          }
          throw error;
        }
      }

      await context.env.storage.db
        .prepare(
          `UPDATE mcp_oauth_grants
           SET revoked_at = ?, updated_at = ?
           WHERE id = ? AND revoked_at IS NULL`,
        )
        .bind(now, now, existingGrant.id)
        .run();
    }

    withPublicOAuthCors(context, "POST, OPTIONS");
    context.header("Cache-Control", NO_STORE_HEADERS["Cache-Control"]);
    context.header("Pragma", NO_STORE_HEADERS.Pragma);
    return context.json({});
  });

  app.get("/api/v1/oauth/grants", async (context) => {
    const userOnly = requireUser(context);
    if (userOnly) return userOnly;

    const rows = await context.env.storage.db
      .prepare(
        `SELECT id, workspace_id, user_id, client_id, client_name, client_uri, logo_uri, redirect_uri,
                scopes_json, notebook_access_json, notebook_access_level, access_token_hash,
                access_token_expires_at, refresh_token_hash, refresh_token_expires_at,
                last_used_at, revoked_at, created_at, updated_at
         FROM mcp_oauth_grants
         WHERE workspace_id = ? AND revoked_at IS NULL
         ORDER BY created_at DESC
         LIMIT 200`,
      )
      .bind(getWorkspaceId(context))
      .all<McpOAuthGrantRow>();

    return context.json({
      grants: rows.results.map(toPublicGrant),
    });
  });

  app.delete("/api/v1/oauth/grants/:id", async (context) => {
    const userOnly = requireUser(context);
    if (userOnly) return userOnly;

    const grantId = context.req.param("id");
    const workspaceId = getWorkspaceId(context);
    const auth = context.get("auth");
    const now = isoNow();

    const revoked = await context.env.storage.db
      .prepare(
        `UPDATE mcp_oauth_grants
         SET revoked_at = ?, updated_at = ?
         WHERE id = ? AND workspace_id = ? AND revoked_at IS NULL
         RETURNING id, client_id, client_name`,
      )
      .bind(now, now, grantId, workspaceId)
      .first<{ id: string; client_id: string; client_name: string }>();

    if (!revoked) {
      return apiError(context, "not_found", "OAuth client authorization not found.", 404);
    }

    await auditStatement(
      context.env.storage.db,
      auth.actorType,
      auth.actorId,
      "mcp_oauth.grant_revoke",
      "mcp_oauth_grant",
      grantId,
      { clientId: revoked.client_id, clientName: revoked.client_name },
    ).run();

    return context.json({ ok: true });
  });
};
