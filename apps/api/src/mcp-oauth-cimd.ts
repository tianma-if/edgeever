import { AppError } from "./app-error";
import { PUBLIC_NETWORK_TIMEOUT_MS, publicRequestHeaders, readPublicBody, validatePublicUrl } from "./public-network-policy";

export const MCP_OAUTH_CLIENT_METADATA_MAX_BYTES = 64 * 1024;
export const MCP_OAUTH_SUPPORTED_SCOPES = ["mcp:read", "mcp:write"] as const;
export const MCP_OAUTH_SUPPORTED_TOKEN_AUTH_METHODS = ["none", "private_key_jwt"] as const;
export const MCP_OAUTH_SUPPORTED_SIGNING_ALGS = ["RS256", "PS256", "ES256", "ES384", "ES512"] as const;

export type McpOAuthTokenAuthMethod = (typeof MCP_OAUTH_SUPPORTED_TOKEN_AUTH_METHODS)[number];
export type McpOAuthSigningAlg = (typeof MCP_OAUTH_SUPPORTED_SIGNING_ALGS)[number];
export type McpOAuthJwksDocument = { keys: Record<string, unknown>[] };

export type PublicNetworkFetch = (input: string, init: RequestInit) => Promise<Response>;

export type ResolvedOAuthClientMetadataDocument = {
  clientId: string;
  clientName: string;
  clientUri: string | null;
  logoUri: string | null;
  redirectUris: string[];
  defaultScope: string | undefined;
  tokenEndpointAuthMethod: McpOAuthTokenAuthMethod;
  jwksUri: string | null;
  jwks: McpOAuthJwksDocument | null;
  tokenEndpointAuthSigningAlg: McpOAuthSigningAlg | null;
};

export type ResolvedOAuthClientMetadata = {
  clientId: string;
  clientName: string;
  clientUri: string | null;
  logoUri: string | null;
  redirectUri: string;
  requestedScopes: string[];
  tokenEndpointAuthMethod: McpOAuthTokenAuthMethod;
  jwksUri: string | null;
  jwks: McpOAuthJwksDocument | null;
  tokenEndpointAuthSigningAlg: McpOAuthSigningAlg | null;
};

const DANGEROUS_REDIRECT_SCHEMES = new Set([
  "javascript:",
  "data:",
  "vbscript:",
  "file:",
  "blob:",
  "about:",
  "ws:",
  "wss:",
]);

const CODE_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43,128}$/;
const CODE_VERIFIER_PATTERN = /^[A-Za-z0-9\-._~]{43,128}$/;

export const isLoopbackRedirectUrl = (url: URL) =>
  url.protocol === "http:"
  && (url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]");

export const validateCimdClientId = (rawClientId: string): URL => {
  const trimmed = rawClientId.trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new AppError("invalid_client_metadata", "Invalid client_id URL.", 400);
  }
  let url: URL;
  try {
    url = validatePublicUrl(trimmed);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid client_id URL.";
    throw new AppError("invalid_client_metadata", message, 400);
  }
  if (url.protocol !== "https:") {
    throw new AppError("invalid_client_metadata", "client_id metadata URL must use https.", 400);
  }
  if (!url.pathname || url.pathname === "/") {
    throw new AppError("invalid_client_metadata", "client_id metadata URL must include a non-root path.", 400);
  }
  if (url.hash) {
    throw new AppError("invalid_client_metadata", "client_id metadata URL must not contain a fragment.", 400);
  }
  return url;
};

export const validateOAuthRedirectUri = (rawRedirectUri: string): URL => {
  const trimmed = rawRedirectUri.trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new AppError("invalid_request", "redirect_uri is required.", 400);
  }
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new AppError("invalid_request", "Invalid redirect_uri.", 400);
  }
  if (url.hash || url.username || url.password) {
    throw new AppError("invalid_request", "redirect_uri must not contain fragments or credentials.", 400);
  }
  if (url.protocol === "https:" || isLoopbackRedirectUrl(url)) {
    return url;
  }
  if (url.protocol === "http:" || DANGEROUS_REDIRECT_SCHEMES.has(url.protocol.toLowerCase())) {
    throw new AppError("invalid_request", "redirect_uri scheme is not allowed.", 400);
  }
  return url;
};

export const matchesRegisteredRedirectUri = (requestedRaw: string, registeredList: unknown[]): boolean => {
  let requestedUrl: URL;
  try {
    requestedUrl = validateOAuthRedirectUri(requestedRaw);
  } catch {
    return false;
  }

  for (const candidate of registeredList) {
    if (typeof candidate !== "string") continue;
    if (candidate === requestedRaw) return true;
    if (!isLoopbackRedirectUrl(requestedUrl)) continue;
    try {
      const candidateUrl = new URL(candidate);
      if (
        isLoopbackRedirectUrl(candidateUrl)
        && candidateUrl.protocol === requestedUrl.protocol
        && candidateUrl.hostname === requestedUrl.hostname
        && candidateUrl.pathname === requestedUrl.pathname
        && candidateUrl.search === requestedUrl.search
        && !candidateUrl.hash
        && !candidateUrl.username
        && !candidateUrl.password
      ) {
        return true;
      }
    } catch {
      // Ignore malformed candidate entries in remote metadata.
    }
  }
  return false;
};

export const validateCodeChallenge = (codeChallenge: string | null | undefined, method: string | null | undefined) => {
  if (method !== "S256") {
    throw new AppError("invalid_request", "code_challenge_method must be S256.", 400);
  }
  if (!codeChallenge || !CODE_CHALLENGE_PATTERN.test(codeChallenge.trim())) {
    throw new AppError("invalid_request", "code_challenge must be a valid PKCE S256 challenge.", 400);
  }
};

export const verifyPkceS256 = async (codeVerifier: string, expectedChallenge: string): Promise<boolean> => {
  if (!CODE_VERIFIER_PATTERN.test(codeVerifier) || !CODE_CHALLENGE_PATTERN.test(expectedChallenge)) {
    return false;
  }
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(codeVerifier));
  let binary = "";
  for (const byte of new Uint8Array(digest)) {
    binary += String.fromCharCode(byte);
  }
  const actual = btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
  if (actual.length !== expectedChallenge.length) return false;
  let diff = 0;
  for (let index = 0; index < actual.length; index += 1) {
    diff |= actual.charCodeAt(index) ^ expectedChallenge.charCodeAt(index);
  }
  return diff === 0;
};

export const resolveOAuthResource = (rawResource: string | null | undefined, origin: string): string | null => {
  const trimmed = rawResource?.trim();
  if (!trimmed) return null;
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new AppError("invalid_target", "Invalid resource indicator.", 400);
  }
  if (url.hash || url.search) {
    throw new AppError("invalid_target", "Resource indicator must not contain query or fragment components.", 400);
  }
  const expectedMcp = `${origin}/mcp`;
  const normalizedPathname = url.pathname.replace(/\/+$/, "") || "/";
  const normalized = `${url.origin}${normalizedPathname === "/" ? "" : normalizedPathname}`;
  if (normalized !== expectedMcp && normalized !== origin) {
    throw new AppError("invalid_target", "Requested resource does not match this EdgeEver MCP server.", 400);
  }
  return expectedMcp;
};

const sanitizeOptionalHttpsUrl = (value: unknown): string | null => {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 2048) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" && !parsed.username && !parsed.password ? parsed.toString() : null;
  } catch {
    return null;
  }
};

export const parseRequestedOAuthScopes = (scopeInput: string | null | undefined): string[] => {
  if (!scopeInput) return [];
  const unique = new Set<string>();
  for (const part of scopeInput.trim().split(/\s+/)) {
    if (part) unique.add(part);
  }
  return Array.from(unique);
};

const SUPPORTED_SIGNING_ALG_SET = new Set<string>(MCP_OAUTH_SUPPORTED_SIGNING_ALGS);
const PRIVATE_JWK_FIELDS = ["d", "p", "q", "dp", "dq", "qi", "oth", "k"] as const;
const MAX_INLINE_JWKS_KEYS = 64;

export const isSupportedSigningAlg = (value: unknown): value is McpOAuthSigningAlg =>
  typeof value === "string" && SUPPORTED_SIGNING_ALG_SET.has(value);

export const validateJwksUri = (rawJwksUri: unknown): string => {
  if (typeof rawJwksUri !== "string") {
    throw new AppError("invalid_client_metadata", "jwks_uri must be a valid https URL.", 400);
  }
  const trimmed = rawJwksUri.trim();
  if (!trimmed || trimmed.length > 2048) {
    throw new AppError("invalid_client_metadata", "jwks_uri must be a valid https URL.", 400);
  }
  let url: URL;
  try {
    url = validatePublicUrl(trimmed);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Invalid jwks_uri URL.";
    throw new AppError("invalid_client_metadata", message, 400);
  }
  if (url.protocol !== "https:") {
    throw new AppError("invalid_client_metadata", "jwks_uri must use https.", 400);
  }
  if (url.hash || url.username || url.password) {
    throw new AppError("invalid_client_metadata", "jwks_uri must not contain fragments or credentials.", 400);
  }
  return url.toString();
};

export const validateInlineJwks = (rawJwks: unknown): McpOAuthJwksDocument => {
  if (!rawJwks || typeof rawJwks !== "object" || Array.isArray(rawJwks)) {
    throw new AppError("invalid_client_metadata", "jwks must be a JSON object with a keys array.", 400);
  }
  const keys = (rawJwks as Record<string, unknown>).keys;
  if (!Array.isArray(keys) || keys.length === 0 || keys.length > MAX_INLINE_JWKS_KEYS) {
    throw new AppError("invalid_client_metadata", "jwks.keys must be a non-empty array of public keys.", 400);
  }
  const normalizedKeys: Record<string, unknown>[] = [];
  for (const entry of keys) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const keyObj = entry as Record<string, unknown>;
    for (const privateField of PRIVATE_JWK_FIELDS) {
      if (keyObj[privateField] !== undefined) {
        throw new AppError("invalid_client_metadata", "jwks must contain public keys only.", 400);
      }
    }
    if (keyObj.kty === "RSA" || keyObj.kty === "EC") {
      normalizedKeys.push(keyObj);
    }
  }
  if (normalizedKeys.length === 0) {
    throw new AppError("invalid_client_metadata", "jwks must contain at least one supported RSA or EC public key.", 400);
  }
  const serialized = JSON.stringify({ keys: normalizedKeys });
  if (new TextEncoder().encode(serialized).byteLength > MCP_OAUTH_CLIENT_METADATA_MAX_BYTES) {
    throw new AppError("invalid_client_metadata", "Inline jwks exceeds size limit.", 400);
  }
  return { keys: normalizedKeys };
};

export const fetchClientMetadataDocument = async (input: {
  clientId: string;
  publicNetworkFetch?: PublicNetworkFetch;
}): Promise<ResolvedOAuthClientMetadataDocument> => {
  const clientUrl = validateCimdClientId(input.clientId);

  const fetcher = input.publicNetworkFetch ?? ((target: string, init: RequestInit) => fetch(target, init));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PUBLIC_NETWORK_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetcher(clientUrl.toString(), {
      method: "GET",
      headers: publicRequestHeaders({
        Accept: "application/oauth-client-metadata+json, application/json;q=0.9",
      }),
      redirect: "manual",
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timer);
    if (error instanceof AppError) throw error;
    throw new AppError("invalid_client_metadata", "Could not fetch client_id metadata document.", 400);
  }

  try {
    if (response.redirected || (response.status >= 300 && response.status < 400)) {
      throw new AppError("invalid_client_metadata", "Client metadata endpoint must not redirect.", 400);
    }
    if (!response.ok) {
      throw new AppError(
        "invalid_client_metadata",
        `Client metadata endpoint returned HTTP ${response.status}.`,
        400,
      );
    }
    const contentLengthHeader = response.headers.get("content-length");
    if (contentLengthHeader) {
      const contentLength = Number(contentLengthHeader);
      if (Number.isFinite(contentLength) && contentLength > MCP_OAUTH_CLIENT_METADATA_MAX_BYTES) {
        throw new AppError("invalid_client_metadata", "Client metadata document exceeds size limit.", 400);
      }
    }
    const bytes = await readPublicBody(response, controller.signal);
    if (bytes.byteLength > MCP_OAUTH_CLIENT_METADATA_MAX_BYTES) {
      throw new AppError("invalid_client_metadata", "Client metadata document exceeds size limit.", 400);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw new AppError("invalid_client_metadata", "Client metadata response is not valid JSON.", 400);
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      throw new AppError("invalid_client_metadata", "Client metadata document must be a JSON object.", 400);
    }
    const doc = parsed as Record<string, unknown>;
    if (doc.client_id !== input.clientId.trim()) {
      throw new AppError(
        "invalid_client_metadata",
        "Client metadata client_id does not match requested client_id.",
        400,
      );
    }
    if (!Array.isArray(doc.redirect_uris) || doc.redirect_uris.length === 0) {
      throw new AppError(
        "invalid_client_metadata",
        "Client metadata document must declare at least one redirect_uri.",
        400,
      );
    }
    const redirectUris = doc.redirect_uris.filter((entry): entry is string => typeof entry === "string");
    if (redirectUris.length === 0) {
      throw new AppError(
        "invalid_client_metadata",
        "Client metadata document must declare at least one redirect_uri.",
        400,
      );
    }

    let tokenEndpointAuthMethod: McpOAuthTokenAuthMethod = "none";
    if (doc.token_endpoint_auth_method !== undefined) {
      if (doc.token_endpoint_auth_method === "none" || doc.token_endpoint_auth_method === "private_key_jwt") {
        tokenEndpointAuthMethod = doc.token_endpoint_auth_method;
      } else {
        throw new AppError(
          "invalid_client_metadata",
          'Only "none" and "private_key_jwt" token_endpoint_auth_method values are supported.',
          400,
        );
      }
    }

    let jwksUri: string | null = null;
    let jwks: McpOAuthJwksDocument | null = null;
    let tokenEndpointAuthSigningAlg: McpOAuthSigningAlg | null = null;

    if (tokenEndpointAuthMethod === "private_key_jwt") {
      if (doc.jwks_uri !== undefined && doc.jwks_uri !== null) {
        jwksUri = validateJwksUri(doc.jwks_uri);
      }
      if (doc.jwks !== undefined && doc.jwks !== null) {
        jwks = validateInlineJwks(doc.jwks);
      }
      if (!jwksUri && !jwks) {
        throw new AppError(
          "invalid_client_metadata",
          "Clients using private_key_jwt must declare jwks_uri or jwks.",
          400,
        );
      }
      if (doc.token_endpoint_auth_signing_alg !== undefined && doc.token_endpoint_auth_signing_alg !== null) {
        if (!isSupportedSigningAlg(doc.token_endpoint_auth_signing_alg)) {
          throw new AppError(
            "invalid_client_metadata",
            `Unsupported token_endpoint_auth_signing_alg: ${String(doc.token_endpoint_auth_signing_alg)}.`,
            400,
          );
        }
        tokenEndpointAuthSigningAlg = doc.token_endpoint_auth_signing_alg;
      }
    }

    const rawName = typeof doc.client_name === "string" ? doc.client_name.trim() : "";
    const clientName = rawName ? rawName.slice(0, 120) : clientUrl.hostname;

    return {
      clientId: input.clientId.trim(),
      clientName,
      clientUri: sanitizeOptionalHttpsUrl(doc.client_uri),
      logoUri: sanitizeOptionalHttpsUrl(doc.logo_uri),
      redirectUris,
      defaultScope: typeof doc.scope === "string" ? doc.scope : undefined,
      tokenEndpointAuthMethod,
      jwksUri,
      jwks,
      tokenEndpointAuthSigningAlg,
    };
  } finally {
    clearTimeout(timer);
  }
};

export const fetchAndVerifyClientMetadata = async (input: {
  clientId: string;
  redirectUri: string;
  scope?: string | null;
  publicNetworkFetch?: PublicNetworkFetch;
}): Promise<ResolvedOAuthClientMetadata> => {
  validateOAuthRedirectUri(input.redirectUri);
  const doc = await fetchClientMetadataDocument({
    clientId: input.clientId,
    publicNetworkFetch: input.publicNetworkFetch,
  });
  if (!matchesRegisteredRedirectUri(input.redirectUri.trim(), doc.redirectUris)) {
    throw new AppError(
      "invalid_request",
      "redirect_uri is not registered in the client metadata document.",
      400,
    );
  }

  return {
    clientId: doc.clientId,
    clientName: doc.clientName,
    clientUri: doc.clientUri,
    logoUri: doc.logoUri,
    redirectUri: input.redirectUri.trim(),
    requestedScopes: parseRequestedOAuthScopes(input.scope ?? doc.defaultScope),
    tokenEndpointAuthMethod: doc.tokenEndpointAuthMethod,
    jwksUri: doc.jwksUri,
    jwks: doc.jwks,
    tokenEndpointAuthSigningAlg: doc.tokenEndpointAuthSigningAlg,
  };
};
