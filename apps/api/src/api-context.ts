import type { Context } from "hono";
import type { ConnectorRegistry } from "@edgeever/connectors";
import type {
  TokenNotebookAccess,
  TokenNotebookAccessLevel,
  TokenResourceAccessLevel,
} from "@edgeever/shared";
import type { CloudflareStorageBindings } from "./cloudflare-storage-adapter";
import type { StorageAdapter } from "./storage-contract";
import type { PosterRenderRequest, requestPosterRender } from "./poster-render-service";

export type Bindings = {
  /** Runtime driver for public-only egress; no platform-specific business logic. */
  publicNetworkFetch?: (input: string, init: RequestInit) => Promise<Response>;
  /** Optional connector registry override (primarily for tests); Cloudflare and Docker servers share the universal registry. */
  connectorRegistry?: ConnectorRegistry;
  /** The only persistence dependency exposed to application code. */
  storage: StorageAdapter;
  enqueuePosterRender?: (input: PosterRenderRequest) => ReturnType<typeof requestPosterRender>;
  connectPosterRenderEvents?: (request: Request, workspace: string) => Response | Promise<Response>;
  EDGE_EVER_AUTH_USERNAME?: string;
  EDGE_EVER_RUNTIME?: string;
  EDGE_EVER_CONTAINER_IMAGE?: string;
  EDGE_EVER_DEPLOYMENT_TRIGGER?: string;
  EDGE_EVER_DEPLOYMENT_METHOD?: string;
  EDGE_EVER_BUILD_CREATED_AT?: string;
  EDGE_EVER_BUILD_TRIGGER?: string;
  EDGE_EVER_BUILD_METHOD?: string;
  /** Creation time of the active deployment version, supplied by a runtime adapter. */
  deploymentVersionCreatedAt?: string;
  EDGE_EVER_AUTH_PASSWORD?: string;
  EDGE_EVER_AUTH_PASSWORD_HASH?: string;
  EDGE_EVER_AUTH_PASSWORD_FALLBACK?: string;
  EDGE_EVER_SESSION_TTL_DAYS?: string;
  EDGE_EVER_AUTH_LOGIN_WINDOW_SECONDS?: string;
  EDGE_EVER_AUTH_LOGIN_USERNAME_MAX_ATTEMPTS?: string;
  EDGE_EVER_AUTH_LOGIN_USERNAME_COOLDOWN_SECONDS?: string;
  EDGE_EVER_AUTH_LOGIN_IP_MAX_ATTEMPTS?: string;
  EDGE_EVER_AUTH_LOGIN_IP_COOLDOWN_SECONDS?: string;
  EDGE_EVER_R2_BUCKET_NAME?: string;
  /** Legacy decryption fallback; new credentials use auth-derived keys. */
  EDGE_EVER_STORAGE_ENCRYPTION_KEY?: string;
  EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY?: string;
  EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY_PREVIOUS?: string;
  EDGE_EVER_DEMO_MODE?: string;
  EDGE_EVER_DEMO_RESET_CRON?: string;
  EDGE_EVER_LOCAL_DEMO_SEED?: string;
  EDGE_EVER_ALLOW_UNAUTHENTICATED?: string;
  /** HTTPS URL of the signed community registry. Unset disables the catalog. */
  EDGE_EVER_COMMUNITY_REGISTRY_URL?: string;
};

export type WorkerBindings = Omit<
  Bindings,
  "storage" | "publicNetworkFetch" | "connectorRegistry" | "deploymentVersionCreatedAt"
  | "enqueuePosterRender" | "connectPosterRenderEvents"
> & CloudflareStorageBindings & {
  ASSETS: Fetcher;
  CF_VERSION_METADATA?: { timestamp?: string };
  POSTER_RENDER_EVENTS?: DurableObjectNamespace;
};

export type AuthContext = {
  kind: "user" | "agent";
  actorType: "user" | "agent";
  actorId: string | null;
  username: string;
  displayName: string | null;
  scopes: string[];
  workspaceId: string;
  role: "owner" | "member";
  sessionId?: string;
  tokenId?: string;
  /**
   * Per-notebook grants from the API token. `null` for interactive sessions
   * and unrestricted tokens; resolved to effective notebook ids per request
   * through `resolveNotebookAccess`.
   */
  notebookAccess?: TokenNotebookAccess[] | null;
  /** The single access level applied to the whole notebook whitelist. */
  notebookAccessLevel?: TokenNotebookAccessLevel;
  /** Folder ids granted to an API token. `null` stays workspace-wide. */
  resourceAccess?: string[] | null;
  /** The single read/write level applied to the attachment folder whitelist. */
  resourceAccessLevel?: TokenResourceAccessLevel;
  /** Whether the directory ACL was explicitly configured after the migration. */
  resourceAccessConfigured?: boolean;
  /** Recovery-code session that must rebind TOTP before any other access. */
  mfaRestricted?: boolean;
};

export type AuditActor = {
  actorType: "user" | "agent";
  actorId: string | null;
};

export type AppEnv = {
  Bindings: Bindings;
  Variables: {
    auth: AuthContext;
  };
};

export type AppContext = Context<AppEnv>;
