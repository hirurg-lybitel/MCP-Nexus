# 🔌 MCP Nexus

> Read-only MCP server and chat for Gedemin accounting databases on Firebird 5.

[![Next.js](https://img.shields.io/badge/Next.js-16-black)](https://nextjs.org/)
[![Database](https://img.shields.io/badge/Gedemin-Firebird_5-green)](#supported-database)

## Overview

MCP Nexus connects the web chat and external Model Context Protocol (MCP) clients to a Gedemin accounting database on Firebird 5. Use it to look up account balances, review turnover for a period and find the documents behind a posting. The chat can present results as a table or chart.

## Connect to the hosted service

| Client | Address | Sign-in |
|--------|---------|---------|
| Web browser | [Open the Nexus chat](https://nexus.gdmn.app/chat) | Enter your Nexus access key on the sign-in page. The chat uses a secure session cookie. |
| Cursor or another Streamable HTTP MCP client | `https://nexus.gdmn.app/mcp` | Send the same key in the `Authorization: Bearer <key>` header. |

The public domain uses a publicly trusted TLS certificate. The reverse proxy on **gsoft** forwards `/mcp` over HTTPS to the MCP service on port 4005 and all other paths to the web gateway on port 4004. Both services run on the Windows host in the LAN. The proxy trusts the LAN certificate authority for these internal connections. Users connecting through the public domain only need the access key.

### Cursor mcp.json

Copy the [ready-to-use mcp.json](examples/cursor/mcp.json) to `~/.cursor/mcp.json` (on Windows, `%USERPROFILE%\.cursor\mcp.json`). For a project-specific connection, use `.cursor/mcp.json` in the project directory. If the file already exists, add the `nexus` entry under its existing `mcpServers` object.

```json
{
  "mcpServers": {
    "nexus": {
      "url": "https://nexus.gdmn.app/mcp",
      "headers": {
        "Authorization": "Bearer ${env:MCP_API_KEY}"
      }
    }
  }
}
```

Set `MCP_API_KEY` in the environment that launches Cursor and restart Cursor. To enter the key directly in your **personal** config, replace the entire `${env:MCP_API_KEY}` placeholder with your key, keeping `Bearer` and the space that follows it. Keep the actual key out of version control.

### Supported database

The accounting tools use Gedemin's chart of accounts, postings and document tables (`AC_*` and `GD_*`). The catalog uses Gedemin metadata (`AT_*`) for local names and references where available. Some catalog operations and read-only SQL queries can work with other Firebird schemas. Accounting support is specific to Gedemin.

Most tools read the database directly. Running a saved Gedemin report with `run_report_config` additionally requires a Gedemin report worker connected to the same database.

## 🚀 Getting Started

### Prerequisites

- **Node.js** 23 or higher as declared in the root package manifest (the Docker images use Node.js 24)
- **pnpm** 10.28.1 as pinned in `package.json`
- A Gedemin accounting database on Firebird 5 and a database user with read access

### Installation

```bash
pnpm install
```

### Environment Variables

For local development, create `.env` in the repository root so both the MCP server and web chat load it. For the two-container deployment, use the [stack environment template](.env.stack.example).

```bash
# Server Configuration
NODE_ENV=development
HOST=localhost
PORT=4004
MCP_PORT=4005
NEXT_PUBLIC_MCP_PORT=4005

# Server-side OpenAI credentials
OPENAI_API_KEY=sk-...
OPENAI_PROJECT_KEY=proj_...
# Optional, for standalone installations using the GPT proxy
# OPENAI_SECURITY_KEY=your-proxy-key

# Access key required by the standalone HTTP MCP server
MCP_API_KEY=generate-a-long-random-secret

# Gedemin accounting database on the Firebird 5 host
ISC_USER=SYSDBA
ISC_PASSWORD=your_password
NODE_FB_HOST=localhost
NODE_FB_PORT=3050
NODE_FB_DB=D:/path/to/gedemin.fdb
# FIREBIRD_MAX_ROWS=500
# FIREBIRD_QUERY_TIMEOUT_MS=30000
# FIREBIRD_SQL_DIALECT=3
```


Set `MCP_API_KEY` to a long random secret before deploying. On the hosted server, `MCP_PUBLIC_ORIGIN=https://nexus.gdmn.app` enables browser requests from the public site. When using the local development web client directly, enter the key in **Settings**.

The chat reads `OPENAI_API_KEY` from the web server environment. Users authenticate through MCP.

The `.env` file is in `.gitignore`. The v2 server checks that the database connection settings are present at startup. `NODE_FB_DB` is a path or alias on the Firebird host.

### Firebird native driver (Windows / local dev)

`node-firebird-driver-native` depends on a native addon (`node-firebird-native-api`). After `pnpm install`, if tools fail with **Could not locate the bindings file**:

1. Ensure [Firebird client](https://firebirdsql.org/) (`fbclient.dll`) is installed and on `PATH`.
2. Build the addon (requires Visual Studio Build Tools and Python for `node-gyp`):

```bash
pnpm firebird:build-native
```

If that does not produce `addon.node`, run manually inside the package:

```bash
cd node_modules/node-firebird-native-api
npm run gyp:configure
npm run gyp:build
```

Smoke test (read-only) against your `.env`:

```bash
# optional: use another project's .env without copying secrets into apps/web
$env:FIREBIRD_ENV_FILE="D:\git\gdmn-nxt\.env"   # PowerShell
pnpm firebird:smoke
```

### Development

Build the database package and start the v2 MCP server and web chat in separate terminals from the repository root:

```bash
pnpm --filter @mcp-nexus/db-firebird build
pnpm --filter @mcp-nexus/mcp-server start:http
```

```bash
pnpm --filter web dev
```

Open `http://localhost:4004/chat`. The chat forwards MCP requests through `/api/mcp` to the server on port 4005. External clients can use the same server over HTTP or launch it over stdio. [MCP server setup](apps/mcp-server/README.md)

### Cleanup

Remove all `node_modules` and cache files:

```bash
pnpm clean
```

This will remove:
- All `node_modules` directories
- Turbo cache (`.turbo`)
- Next.js build cache (`.next`)
- TypeScript build info (`.tsbuildinfo`)
- Build and dist directories

## Docker deployment

### Gedemin stack

The supported accounting stack runs the web chat and v2 MCP server as separate services. Configure the Gedemin database connection before running `pnpm docker:stack:up`. The Windows deployment guide also covers the report worker. [Deployment guide](docs/deploy-remote-docker-stack.md)

### Web image for local development

Build and run from source on your machine. Secrets come from `apps/web/.env` at **runtime** only (not baked into the image).

```bash
pnpm docker:s:up
pnpm docker:s:down
```

`.env` files are excluded from the Docker build context via `.dockerignore`. Do not pass `MCP_API_KEY`, Firebird credentials, or OpenAI keys as Docker build-args.

### CI: GitHub Actions → GHCR

On every push to `main` (and on version tags `v*`), [`.github/workflows/docker-publish.yml`](.github/workflows/docker-publish.yml) builds the image and pushes it to:

`ghcr.io/hirurg-lybitel/mcp-nexus`

Only `NEXT_PUBLIC_MCP_PORT` is passed at build time (not a secret). All sensitive values stay on the server.

#### Make the GHCR package private (recommended)

A public GitHub repo can still use a **private** container package:

1. Push to `main` once so the workflow creates the package.
2. Open **GitHub → your profile/org → Packages → mcp-nexus**.
3. **Package settings → Change visibility → Private**.

Only accounts with `read:packages` (or your org) can `docker pull` the image.

### Alternative deployment on a VPS

On the server, keep secrets outside the git repo:

```bash
sudo mkdir -p /opt/mcp-nexus
sudo nano /opt/mcp-nexus/.env          # configure the web service for this deployment
sudo chmod 600 /opt/mcp-nexus/.env
```

Create a GitHub Personal Access Token with `read:packages`, then log in to GHCR:

```bash
echo "$GITHUB_PAT" | docker login ghcr.io -u YOUR_GITHUB_USERNAME --password-stdin
```

Copy [`docker-compose.prod.yaml`](docker-compose.prod.yaml) to the server (or clone the repo without `.env`):

```bash
cd /opt/mcp-nexus
docker compose -f docker-compose.prod.yaml pull
docker compose -f docker-compose.prod.yaml --env-file .env up -d
```

To update after a new push to `main`:

```bash
docker compose -f docker-compose.prod.yaml pull
docker compose -f docker-compose.prod.yaml --env-file .env up -d
```

Configure the web container with `MCP_UPSTREAM_URL` pointing to the v2 server. Ensure the MCP server can reach the Gedemin database host (`NODE_FB_HOST`). A LAN IP will not work from a public server without VPN or a tunnel.

## 🛠️ API Endpoints

| Method | Path                        | Description                              | Response              |
|--------|-----------------------------|------------------------------------------|-----------------------|
| `POST` | `/mcp`                      | Public Streamable HTTP endpoint for MCP clients | MCP response, or `401` without a key |
| `GET`  | `/chat`                     | Hosted web client | Chat page, or `303` to sign-in |
| `GET`  | `/api/health-check`         | Web application liveness | `OK` (200) when accessed directly or through an authenticated gateway session |
| `POST` | `/api/mcp`                  | Web client's proxy to the MCP server | MCP response for an authenticated request |

For local development, the standalone MCP endpoint is `http://127.0.0.1:4005/mcp`. Its local listener also exposes `GET /health` and `GET /ready`.

## Gedemin MCP server

Use `tools/list` to discover the available tools. The standalone v2 server provides the following accounting and discovery tools, among others.

| Tool | Purpose |
|------|---------|
| `get_chart_of_accounts`, `get_balance`, `get_trial_balance` | Read the Gedemin chart of accounts, balances and period turnover |
| `get_documents`, `get_document` | Find documents and inspect their postings |
| `list_report_configs`, `run_report_config` | Find saved report configurations and run one through the Gedemin worker |
| `search_tables`, `list_tables`, `describe_table`, `search_fields` | Explore tables, columns and labels in the connected database |
| `run_sql` | Execute a validated, read-only Firebird query |

Database access lives in [db-firebird](packages/db-firebird). The [v2 tool implementations](apps/mcp-server/src/tools/) are registered by the [standalone MCP server](apps/mcp-server/src/create-server.ts). The optional legacy server embedded in the web app exposes a smaller catalog and calls its SQL tool `execute_sql`.

### Read-only guarantees

All SQL goes through a single executor ([`ReadQueryExecutor`](packages/db-firebird/src/infrastructure/read-query-executor.ts)) with defense in depth:

1. **SQL text guard** ([`assertReadOnlySql`](packages/db-firebird/src/infrastructure/read-only-sql-guard.ts)) — only `SELECT` / `WITH`; blocks `;`, DML/DDL keywords, `EXECUTE`, `GEN_ID`, `FOR UPDATE`, `INTO`.
2. **Engine gate** — on connect, `rdb$get_context('SYSTEM','ENGINE_VERSION')` must be major ≥ 5 (`FirebirdUnsupportedEngineError`). Override floor with `FIREBIRD_MIN_ENGINE_MAJOR` only for emergency local experiments.
3. **D13** — session `SET BIND OF INT128/DECFLOAT TO LEGACY`; query rows normalize non-integer numerics to decimal strings and text BLOBs to UTF-8.
4. **D14** — `getCompatibilityProfile()` probes UDFs used by computed fields and lists `unavailableTables` when modules are missing.
3. **Dialect guard** ([`assertDialectCompatibleSql`](packages/db-firebird/src/infrastructure/firebird-sql-dialect-guard.ts)) — target is **Firebird 5** (`FIREBIRD_SQL_DIALECT=3` by default): CTE, `WITH RECURSIVE`, window functions, `OFFSET/FETCH` allowed. Clients on Firebird 2.5 must upgrade the database. Legacy `FIREBIRD_SQL_DIALECT=2.5` is a local override only. Mirror the value in `NEXT_PUBLIC_FIREBIRD_SQL_DIALECT` for the chat system prompt.
4. **Firebird transaction** — every query runs in `accessMode: 'READ_ONLY'`.
5. **Preflight on `run_sql` and legacy `execute_sql`** — table names validated against the schema; `SELECT *` blocked on tables with sensitive columns; row and timeout limits.

There is **no** runtime switch to allow writes (`FIREBIRD_ALLOW_WRITE` is not implemented).

| Attack vector | Blocked? |
|---------------|----------|
| `INSERT` / `UPDATE` / `DELETE` / `MERGE` | Yes (guard) |
| DDL / `EXECUTE BLOCK` | Yes (guard) |
| Multi-statement (`;`) | Yes (guard) |
| `GEN_ID`, `FOR UPDATE`, `SELECT … INTO` | Yes (guard) |
| Write tools on MCP | Yes (not registered) |

**Residual risks** (documented, not eliminated in code alone):

- **Selectable stored procedures** (`SELECT * FROM MY_PROC(...)`) may have side effects depending on procedure body; `READ_ONLY` transactions should reject data modifications but this is environment-specific.
- **Privileged DB user** — use a dedicated read-only Firebird user in production. Connection variables are listed in the [stack environment template](.env.stack.example).
- **Table-name preflight** does not parse quoted or schema-qualified identifiers; this affects discovery validation, not write access.

Verify locally:

```bash
pnpm --filter @mcp-nexus/db-firebird test
pnpm --filter @mcp-nexus/db-firebird test:integration   # needs Firebird in apps/web/.env
```

## MCP-Nexus web agent (host-only tools)

The Next.js chat registers these host tools in `GptFunctions`.

| Tool | Description |
|------|-------------|
| `create_query_plan` | Structured plan → To-dos UI |
| `present_query_result` | Final rows → chat table (uses `db-firebird` for AT_* labels when configured) |

Implementation: [`apps/web/lib/agent/`](apps/web/lib/agent/).

External MCP clients receive the Gedemin server tools. The planning and presentation tools above run inside the web assistant.

## 🛠️ Tech Stack

- **Framework**: Next.js 16
- **Language**: TypeScript
- **Monorepo**: Turbo
- **Package Manager**: pnpm
- **MCP SDK**: `@modelcontextprotocol/server` (v2 server), `@modelcontextprotocol/sdk` (web client)
- **Database**: Gedemin on Firebird 5 via `node-firebird-driver-native` (`@mcp-nexus/db-firebird`)

## 📚 Learn More

- [Model Context Protocol Documentation](https://modelcontextprotocol.io/)
- [Next.js Documentation](https://nextjs.org/docs)
- [Turbo Documentation](https://turbo.build/repo/docs)

## 📄 License

This project is licensed under the [MIT License](LICENSE).
