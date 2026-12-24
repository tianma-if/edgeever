import { AppError } from "./app-error";
import {
  fetchClientMetadataDocument,
  isSupportedSigningAlg,
  type McpOAuthJwksDocument,
  type McpOAuthSigningAlg,
  type PublicNetworkFetch,
  validateInlineJwks,
  validateJwksUri,
} from "./mcp-oauth-cimd";
import { PUBLIC_NETWORK_TIMEOUT_MS, publicRequestHeaders, readPublicBody } from "./public-network-policy";

export const MCP_OAUTH_JWT_BEARER_ASSERTION_TYPE =
  "urn:ietf:params:oauth:client-assertion-type:jwt-bearer";
export const MCP_OAUTH_JWKS_MAX_BYTES = 128 * 1024;
export const MCP_OAUTH_ASSERTION_MAX_LENGTH = 16384;
export const MCP_OAUTH_ASSERTION_CLOCK_SKEW_SECONDS = 60;
export const MCP_OAUTH_ASSERTION_MAX_LIFETIME_SECONDS = 3600;
const MCP_OAUTH_JTI_MIN_RETENTION_MS = 5 * 60 * 1000;
const MAX_CANDIDATE_KEYS = 10;

const BASE64URL_SEGMENT_PATTERN = /^[A-Za-z0-9_-]+$/;
const ALLOWED_ASSERTION_TYPES = new Set([
  "jwt",
  "application/jwt",
  "client-authentication+jwt",
  "application/client-authentication+jwt",
]);

type VerifiedPrivateKeyJwtResult = {
  jti: string;
  expiresAt: string;
  refreshedAuthMetadata: {
    jwksUri: string | null;
    jwks: McpOAuthJwksDocument | null;
    signingAlg: McpOAuthSigningAlg | null;
  } | null;
};

type AlgConfig =
  | {
      kind: "RSA";
      importParams: RsaHashedImportParams;
      verifyParams: AlgorithmIdentifier | RsaPssParams;
    }
  | {
      kind: "EC";
      crv: "P-256" | "P-384" | "P-521";
      signatureBytes: number;
      importParams: EcKeyImportParams;
      verifyParams: EcdsaParams;
    };

const ALG_CONFIGS: Record<McpOAuthSigningAlg, AlgConfig> = {
  RS256: {
    kind: "RSA",
    importParams: { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    verifyParams: { name: "RSASSA-PKCS1-v1_5" },
  },
  PS256: {
    kind: "RSA",
    importParams: { name: "RSA-PSS", hash: "SHA-256" },
    verifyParams: { name: "RSA-PSS", saltLength: 32 },
  },
  ES256: {
    kind: "EC",
    crv: "P-256",
    signatureBytes: 64,
    importParams: { name: "ECDSA", namedCurve: "P-256" },
    verifyParams: { name: "ECDSA", hash: "SHA-256" },
  },
  ES384: {
    kind: "EC",
    crv: "P-384",
    signatureBytes: 96,
    importParams: { name: "ECDSA", namedCurve: "P-384" },
    verifyParams: { name: "ECDSA", hash: "SHA-384" },
  },
  ES512: {
    kind: "EC",
    crv: "P-521",
    signatureBytes: 132,
    importParams: { name: "ECDSA", namedCurve: "P-521" },
    verifyParams: { name: "ECDSA", hash: "SHA-512" },
  },
};

const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
};

const decodeBase64UrlBytes = (segment: string): Uint8Array => {
  if (!segment || !BASE64URL_SEGMENT_PATTERN.test(segment)) {
    throw new AppError("invalid_client", "Malformed JWT client_assertion encoding.", 400);
  }
  const paddedLength = segment.length + ((4 - (segment.length % 4)) % 4);
  const base64 = segment.replace(/-/g, "+").replace(/_/g, "/").padEnd(paddedLength, "=");
  let binary: string;
  try {
    binary = atob(base64);
  } catch {
    throw new AppError("invalid_client", "Malformed JWT client_assertion encoding.", 400);
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
};

const decodeJsonObjectSegment = (segment: string, label: string): Record<string, unknown> => {
  const bytes = decodeBase64UrlBytes(segment);
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new AppError("invalid_client", `Malformed JWT client_assertion ${label}.`, 400);
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new AppError("invalid_client", `JWT client_assertion ${label} must be a JSON object.`, 400);
  }
  return parsed as Record<string, unknown>;
};

export const extractClientIdFromAssertion = (clientAssertion: string): string | null => {
  const trimmed = clientAssertion.trim();
  if (!trimmed || trimmed.length > MCP_OAUTH_ASSERTION_MAX_LENGTH) return null;
  const parts = trimmed.split(".");
  if (parts.length !== 3) return null;
  try {
    const payload = decodeJsonObjectSegment(parts[1]!, "payload");
    if (
      typeof payload.iss === "string"
      && typeof payload.sub === "string"
      && payload.iss === payload.sub
      && payload.iss.trim().length > 0
    ) {
      return payload.iss.trim();
    }
    return null;
  } catch {
    return null;
  }
};

const fetchRemoteJwks = async (
  rawJwksUri: string,
  publicNetworkFetch?: PublicNetworkFetch,
): Promise<McpOAuthJwksDocument> => {
  const jwksUrl = validateJwksUri(rawJwksUri);
  const fetcher = publicNetworkFetch ?? ((target: string, init: RequestInit) => fetch(target, init));
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PUBLIC_NETWORK_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetcher(jwksUrl, {
      method: "GET",
      headers: publicRequestHeaders({
        Accept: "application/jwk-set+json, application/json;q=0.9",
      }),
      redirect: "manual",
      signal: controller.signal,
    });
  } catch (error) {
    clearTimeout(timer);
    if (error instanceof AppError) throw error;
    throw new AppError("invalid_client", "Could not fetch client jwks_uri.", 400);
  }

  try {
    if (response.redirected || (response.status >= 300 && response.status < 400)) {
      throw new AppError("invalid_client", "Client jwks_uri must not redirect.", 400);
    }
    if (!response.ok) {
      throw new AppError("invalid_client", `Client jwks_uri returned HTTP ${response.status}.`, 400);
    }
    const contentLengthHeader = response.headers.get("content-length");
    if (contentLengthHeader) {
      const contentLength = Number(contentLengthHeader);
      if (Number.isFinite(contentLength) && contentLength > MCP_OAUTH_JWKS_MAX_BYTES) {
        throw new AppError("invalid_client", "Client JWKS response exceeds size limit.", 400);
      }
    }
    const bytes = await readPublicBody(response, controller.signal);
    if (bytes.byteLength > MCP_OAUTH_JWKS_MAX_BYTES) {
      throw new AppError("invalid_client", "Client JWKS response exceeds size limit.", 400);
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw new AppError("invalid_client", "Client JWKS response is not valid JSON.", 400);
    }
    try {
      return validateInlineJwks(parsed);
    } catch {
      throw new AppError("invalid_client", "Client JWKS document is invalid.", 400);
    }
  } finally {
    clearTimeout(timer);
  }
};

const toPublicCryptoJwk = (jwk: Record<string, unknown>, config: AlgConfig): JsonWebKey | null => {
  if (config.kind === "RSA") {
    if (jwk.kty !== "RSA" || typeof jwk.n !== "string" || typeof jwk.e !== "string") {
      return null;
    }
    return {
      kty: "RSA",
      n: jwk.n,
      e: jwk.e,
      ext: true,
    };
  }
  if (
    jwk.kty !== "EC"
    || jwk.crv !== config.crv
    || typeof jwk.x !== "string"
    || typeof jwk.y !== "string"
  ) {
    return null;
  }
  return {
    kty: "EC",
    crv: config.crv,
    x: jwk.x,
    y: jwk.y,
    ext: true,
  };
};

const isCandidateKey = (jwk: Record<string, unknown>, alg: McpOAuthSigningAlg, kid: string | null): boolean => {
  if (jwk.use !== undefined && jwk.use !== "sig") return false;
  if (Array.isArray(jwk.key_ops) && !jwk.key_ops.includes("verify")) return false;
  if (jwk.alg !== undefined && jwk.alg !== alg) return false;
  if (kid !== null && jwk.kid !== kid) return false;
  return true;
};

const verifySignatureAgainstKeys = async (input: {
  keys: Record<string, unknown>[];
  alg: McpOAuthSigningAlg;
  kid: string | null;
  signingInput: ArrayBuffer;
  signature: ArrayBuffer;
}): Promise<boolean> => {
  const config = ALG_CONFIGS[input.alg];
  if (config.kind === "EC" && input.signature.byteLength !== config.signatureBytes) {
    return false;
  }

  let attempted = 0;
  for (const jwk of input.keys) {
    if (!isCandidateKey(jwk, input.alg, input.kid)) continue;
    const publicJwk = toPublicCryptoJwk(jwk, config);
    if (!publicJwk) continue;
    attempted += 1;
    if (attempted > MAX_CANDIDATE_KEYS) break;

    try {
      const cryptoKey = await crypto.subtle.importKey(
        "jwk",
        publicJwk,
        config.importParams,
        false,
        ["verify"],
      );
      const valid = await crypto.subtle.verify(
        config.verifyParams,
        cryptoKey,
        input.signature,
        input.signingInput,
      );
      if (valid) return true;
    } catch {
      // Try next candidate key if this JWK cannot be imported or verified.
    }
  }
  return false;
};

const collectKeysFromSources = async (
  jwksUri: string | null,
  inlineJwks: McpOAuthJwksDocument | null,
  publicNetworkFetch?: PublicNetworkFetch,
): Promise<Record<string, unknown>[]> => {
  const keys: Record<string, unknown>[] = [];
  if (jwksUri) {
    try {
      const remote = await fetchRemoteJwks(jwksUri, publicNetworkFetch);
      keys.push(...remote.keys);
    } catch (error) {
      if (!inlineJwks) throw error;
    }
  }
  if (inlineJwks) {
    keys.push(...inlineJwks.keys);
  }
  return keys;
};

export const parseStoredJwksJson = (raw: string | null): McpOAuthJwksDocument | null => {
  if (!raw) return null;
  try {
    return validateInlineJwks(JSON.parse(raw));
  } catch {
    return null;
  }
};

export const verifyPrivateKeyJwtClientAssertion = async (input: {
  clientAssertionType: string;
  clientAssertion: string;
  expectedClientId: string;
  expectedAudiences: string[];
  jwksUri: string | null;
  jwks: McpOAuthJwksDocument | null;
  expectedSigningAlg: McpOAuthSigningAlg | null;
  publicNetworkFetch?: PublicNetworkFetch;
  nowMs?: number;
}): Promise<VerifiedPrivateKeyJwtResult> => {
  if (input.clientAssertionType !== MCP_OAUTH_JWT_BEARER_ASSERTION_TYPE) {
    throw new AppError(
      "invalid_client",
      `client_assertion_type must be ${MCP_OAUTH_JWT_BEARER_ASSERTION_TYPE}.`,
      400,
    );
  }
  const assertion = input.clientAssertion.trim();
  if (!assertion || assertion.length > MCP_OAUTH_ASSERTION_MAX_LENGTH) {
    throw new AppError("invalid_client", "client_assertion is required.", 400);
  }
  const segments = assertion.split(".");
  if (segments.length !== 3) {
    throw new AppError("invalid_client", "client_assertion must be a compact JWS.", 400);
  }

  const [headerSegment, payloadSegment, signatureSegment] = segments as [string, string, string];
  const header = decodeJsonObjectSegment(headerSegment, "header");
  const payload = decodeJsonObjectSegment(payloadSegment, "payload");
  const signatureBytes = decodeBase64UrlBytes(signatureSegment);

  if (!isSupportedSigningAlg(header.alg)) {
    throw new AppError("invalid_client", "Unsupported or missing JWT alg in client_assertion.", 400);
  }
  const alg: McpOAuthSigningAlg = header.alg;

  if (input.expectedSigningAlg && alg !== input.expectedSigningAlg) {
    throw new AppError(
      "invalid_client",
      `client_assertion alg must be ${input.expectedSigningAlg}.`,
      400,
    );
  }
  if (header.typ !== undefined) {
    if (typeof header.typ !== "string" || !ALLOWED_ASSERTION_TYPES.has(header.typ.trim().toLowerCase())) {
      throw new AppError("invalid_client", "Invalid JWT typ in client_assertion.", 400);
    }
  }
  if (header.crit !== undefined && (!Array.isArray(header.crit) || header.crit.length > 0)) {
    throw new AppError("invalid_client", "Unsupported critical JWT header extensions.", 400);
  }
  const kid = typeof header.kid === "string" && header.kid.trim() ? header.kid : null;

  if (payload.iss !== input.expectedClientId || payload.sub !== input.expectedClientId) {
    throw new AppError("invalid_client", "client_assertion iss and sub must match client_id.", 400);
  }

  const allowedAudiences = new Set(input.expectedAudiences);
  const rawAud = payload.aud;
  const audMatches =
    typeof rawAud === "string"
      ? allowedAudiences.has(rawAud)
      : Array.isArray(rawAud) && rawAud.some((entry) => typeof entry === "string" && allowedAudiences.has(entry));
  if (!audMatches) {
    throw new AppError("invalid_client", "client_assertion aud does not match this authorization server.", 400);
  }

  const nowMs = input.nowMs ?? Date.now();
  const nowSec = Math.floor(nowMs / 1000);
  if (typeof payload.exp !== "number" || !Number.isFinite(payload.exp)) {
    throw new AppError("invalid_client", "client_assertion exp claim is required.", 400);
  }
  if (payload.exp <= nowSec - MCP_OAUTH_ASSERTION_CLOCK_SKEW_SECONDS) {
    throw new AppError("invalid_client", "client_assertion has expired.", 400);
  }
  if (payload.exp > nowSec + MCP_OAUTH_ASSERTION_MAX_LIFETIME_SECONDS) {
    throw new AppError("invalid_client", "client_assertion exp lifetime exceeds allowed maximum.", 400);
  }
  if (payload.nbf !== undefined) {
    if (typeof payload.nbf !== "number" || !Number.isFinite(payload.nbf) || payload.nbf > nowSec + MCP_OAUTH_ASSERTION_CLOCK_SKEW_SECONDS) {
      throw new AppError("invalid_client", "client_assertion is not yet valid (nbf).", 400);
    }
  }
  if (payload.iat !== undefined) {
    if (typeof payload.iat !== "number" || !Number.isFinite(payload.iat) || payload.iat > nowSec + MCP_OAUTH_ASSERTION_CLOCK_SKEW_SECONDS) {
      throw new AppError("invalid_client", "client_assertion iat is in the future.", 400);
    }
  }
  if (typeof payload.jti !== "string" || !payload.jti.trim() || payload.jti.length > 512) {
    throw new AppError("invalid_client", "client_assertion jti claim is required.", 400);
  }

  const signingInput = toArrayBuffer(new TextEncoder().encode(`${headerSegment}.${payloadSegment}`));
  const signature = toArrayBuffer(signatureBytes);

  let initialKeys: Record<string, unknown>[] = [];
  try {
    initialKeys = await collectKeysFromSources(input.jwksUri, input.jwks, input.publicNetworkFetch);
  } catch {
    initialKeys = [];
  }

  const verifiedWithInitial =
    initialKeys.length > 0
    && (await verifySignatureAgainstKeys({
      keys: initialKeys,
      alg,
      kid,
      signingInput,
      signature,
    }));

  let refreshedAuthMetadata: VerifiedPrivateKeyJwtResult["refreshedAuthMetadata"] = null;
  if (!verifiedWithInitial) {
    let refreshedDoc;
    try {
      refreshedDoc = await fetchClientMetadataDocument({
        clientId: input.expectedClientId,
        publicNetworkFetch: input.publicNetworkFetch,
      });
    } catch {
      throw new AppError("invalid_client", "Client assertion signature verification failed.", 400);
    }
    if (refreshedDoc.tokenEndpointAuthMethod !== "private_key_jwt") {
      throw new AppError("invalid_client", "Client metadata no longer declares private_key_jwt.", 400);
    }
    if (refreshedDoc.tokenEndpointAuthSigningAlg && refreshedDoc.tokenEndpointAuthSigningAlg !== alg) {
      throw new AppError(
        "invalid_client",
        `client_assertion alg must be ${refreshedDoc.tokenEndpointAuthSigningAlg}.`,
        400,
      );
    }
    const refreshedKeys = await collectKeysFromSources(
      refreshedDoc.jwksUri,
      refreshedDoc.jwks,
      input.publicNetworkFetch,
    );
    const verifiedWithRefreshed = await verifySignatureAgainstKeys({
      keys: refreshedKeys,
      alg,
      kid,
      signingInput,
      signature,
    });
    if (!verifiedWithRefreshed) {
      throw new AppError("invalid_client", "Client assertion signature verification failed.", 400);
    }
    refreshedAuthMetadata = {
      jwksUri: refreshedDoc.jwksUri,
      jwks: refreshedDoc.jwks,
      signingAlg: refreshedDoc.tokenEndpointAuthSigningAlg,
    };
  }

  const expiresAtMs = Math.max(
    (payload.exp + MCP_OAUTH_ASSERTION_CLOCK_SKEW_SECONDS) * 1000,
    nowMs + MCP_OAUTH_JTI_MIN_RETENTION_MS,
  );

  return {
    jti: payload.jti,
    expiresAt: new Date(expiresAtMs).toISOString(),
    refreshedAuthMetadata,
  };
};
