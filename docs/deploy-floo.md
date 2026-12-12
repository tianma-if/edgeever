# Deploy EdgeEver on Floo

EdgeEver uses the same web application, Hono routes, services, authentication,
MCP implementation, and append-only migrations on Floo as on Docker. A Floo
deployment runs the official Docker image as a hosted service, so it uses the
Bun runtime with SQLite and local files (or S3-compatible object storage) from
[Deploy EdgeEver with Docker](deploy-docker.md). Only the hosting layer
differs: Floo runs the container, terminates HTTPS, and stores the instance
configuration as secrets, so there is no host, Docker installation, or reverse
proxy to maintain.

[Floo](https://getfloo.com) is a platform agents use to build and run
production web apps: hosting, Postgres, auth, scheduled jobs and storage,
managed through its MCP server and API. An agent connected to Floo deploys and
operates the EdgeEver service for you.

## Requirements

- A Floo account and a Floo API key, supplied to your agent as the `FLOO_KEY`
  environment variable.
- An agent connected to the Floo MCP server (see below).
- A strong administrator password for the new EdgeEver database. There is no
  default production password.

## Connect your agent to Floo

Floo exposes a remote MCP server using Streamable HTTP at
`https://api.getfloo.com/mcp`. Configure it in your agent's MCP settings with
your API key as a Bearer token:

```json
{
  "mcpServers": {
    "floo": {
      "type": "streamable-http",
      "url": "https://api.getfloo.com/mcp",
      "headers": { "Authorization": "Bearer ${FLOO_KEY}" }
    }
  }
}
```

See the [Floo MCP guide](https://getfloo.com/docs/guides/mcp) for OAuth and
per-client setup details.

## Deploy

Ask your agent to create the service with these settings, modeled on the
repository's `compose.yaml`:

| Setting | Value |
| ------- | ----- |
| Image | `ghcr.io/tianma-if/edgeever`, pinned to a release tag such as `vX.Y.Z` instead of `latest` |
| Port | `8787` (the image default; the health check is `GET /api/health`) |
| Persistent storage | A persistent volume mounted at `/data` |
| Restart | Restart automatically unless stopped |

Set the instance configuration as Floo secrets and environment variables,
never in tracked files:

| Variable | Default | Purpose |
| -------- | ------- | ------- |
| `EDGE_EVER_AUTH_USERNAME` | `admin` | Initial administrator username |
| `EDGE_EVER_AUTH_PASSWORD` | none | Initial password; required for a new database, store it as a secret |
| `EDGE_EVER_AUTH_PASSWORD_HASH` | none | PBKDF2 hash alternative to the plaintext bootstrap password |
| `EDGE_EVER_SESSION_TTL_DAYS` | `400` | Login session lifetime |
| `EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY` | persisted on `/data` | Optional independent AI credential encryption key. If unset, EdgeEver stores a generated key in `/data/edgeever-secrets.json`. |
| `EDGE_EVER_CONTAINER_IMAGE` | none | Set to `ghcr.io/tianma-if/edgeever` so System information reports the image source |

`EDGE_EVER_ALLOW_UNAUTHENTICATED=true` is available for isolated development
only. Do not expose an unauthenticated instance to a network.

Optional S3-compatible attachment storage works exactly as in the Docker
guide: set `EDGE_EVER_STORAGE_BACKEND=s3` and the `EDGE_EVER_S3_*` variables as
Floo secrets and environment variables. SQLite stays on the `/data` volume.

## Verify

After the deployment finishes, confirm:

- `https://<your-floo-domain>/api/health` returns `200` with `"ok": true`
- `admin` (or your configured `EDGE_EVER_AUTH_USERNAME`) can log in with the
  password supplied through the `EDGE_EVER_AUTH_PASSWORD` secret

Floo serves the instance over HTTPS on its domain; you can also attach a
custom domain in Floo. Do not publish SQLite, `/data`, or an object-store
administration port.

## Data, backup, and restore

Everything that must survive a redeploy is on the persistent `/data` volume,
the same layout as Docker:

```text
/data/edgeever.sqlite            SQLite database
/data/edgeever-secrets.json      credential encryption secret
/data/resources/                 local images and attachments
```

Use EdgeEver's ZIP export for portable content backups. For complete instance
recovery, also snapshot the `/data` volume while the service is stopped, and
keep any explicit `EDGE_EVER_CREDENTIALS_ENCRYPTION_KEY` in a separate secret
backup. Restore only into an empty volume while EdgeEver is stopped. When S3
storage is enabled, back up the bucket separately.

## Upgrade and rollback

Take a backup first, then ask your agent to redeploy the service with the new
release tag:

```text
EDGE_EVER_VERSION=vX.Y.Z
```

The container applies the same append-only `migrations/*.sql` files used by
D1 before it starts accepting traffic. Application rollback does not reverse
a database migration; restore the pre-upgrade volume backup when a data
rollback is required. The notebook-restricted token rollback warning in the
Docker guide applies here unchanged, because the same image and migrations
run on Floo.

To move between Floo, Docker, and Cloudflare, use EdgeEver's full
backup/export and restore flow. Do not copy a live database file or rewrite
migration history.
