# Forge

Forge is the first production-oriented slice of an AI coding workspace. It currently provides email/password accounts, secure browser sessions, persisted projects and files, an in-browser Monaco editor, and streaming project-contextual AI chat through an OpenAI-compatible provider.

This is deliberately a working foundation, not a claim that the broader platform brief is complete. There are no simulated provider responses. Deployment orchestration, Git hosting, billing, teams, and the other requested product areas are not implemented in this slice.

## Requirements

- Node.js 22 or later and npm
- Docker with Compose (for local PostgreSQL and container deployment)
- An API key for an OpenAI-compatible chat-completions provider to use AI chat

## Local development

The simplest local setup uses the checked-in SQLite development profile. SQLite persistence is for local development only; Docker and Kubernetes use PostgreSQL.

1. Copy `.env.example` to `.env` and set `JWT_SECRET` to a random value of at least 32 characters. Keep `.env` private.
2. Set `DATABASE_URL` to a reachable PostgreSQL database.
3. Configure `AI_API_KEY`, `AI_BASE_URL`, and `AI_MODEL`. AI chat returns an explicit service-unavailable error until configured; other workspace features work without AI credentials.
4. Install and generate the Prisma client:

   ```sh
   npm install
   npm run db:generate
   npm run db:migrate
   ```

5. Start both applications:

   ```sh
   npm run dev
   ```

   The Next.js app is at `http://localhost:3000`; the API listens on `http://localhost:4000`. `npm run dev:local` generates and pushes the local SQLite schema before starting both processes.

For a local PostgreSQL instance using Docker Compose, start only the database with `docker compose up -d postgres`. Ensure `DATABASE_URL` uses `localhost` for this host-run development setup.

## Docker Compose

Set unique, strong `POSTGRES_PASSWORD` and `JWT_SECRET` values in the shell or a private `.env` file, then run. Use a URL-safe database password because Compose interpolates it into `DATABASE_URL`.

```sh
docker compose up --build
```

Compose starts PostgreSQL, runs the committed Prisma migration before starting the API, and serves the web and API on ports 3000 and 4000. The browser-facing `NEXT_PUBLIC_API_URL` is compiled into the web bundle, so set it to the API's public URL before building outside local development.

## Kubernetes

Manifests are in `k8s/`. Build the images with the manifest tags (`forge-api:local` and `forge-web:local`) and make them available to the cluster, then create the required secrets in the target namespace:

```sh
docker build -f apps/api/Dockerfile -t forge-api:local .
docker build -f apps/web/Dockerfile --build-arg NEXT_PUBLIC_API_URL=https://api.forge.example.com -t forge-web:local .
```

```sh
kubectl create namespace forge
kubectl -n forge create secret generic forge-runtime \
  --from-literal=database-url='postgresql://...' \
  --from-literal=postgres-password='...' \
  --from-literal=jwt-secret='replace-with-a-random-value-of-at-least-32-characters' \
  --from-literal=ai-api-key='your-provider-key'
kubectl apply -n forge -f k8s/
```

Update the image names, `WEB_ORIGIN`, and the web image's build-time `NEXT_PUBLIC_API_URL` for the target cluster. The manifests are a deployment starting point, not a substitute for production ingress, managed database, TLS, backups, network policies, resource sizing, or cluster-specific secret management.

## API

All routes are prefixed with `/api`.

| Method | Route | Auth | Purpose |
|---|---|---|---|
| POST | `/auth/register` | No | Create account and secure session |
| POST | `/auth/login` | No | Start secure session |
| POST | `/auth/logout` | No | Clear session cookie |
| POST | `/auth/me` | Yes | Get the current account |
| GET | `/health/live` | No | Check API process liveness |
| GET | `/health/ready` | No | Check database readiness |
| GET | `/projects` | Yes | List owned projects |
| POST | `/projects` | Yes | Create a project and initial README |
| GET | `/projects/:id/files` | Yes | List project files |
| PUT | `/projects/:id/files` | Yes | Create or update a project file |
| POST | `/ai/stream` | Yes | Stream contextual AI response as server-sent events |

Sessions are signed, one-hour JWTs in `HttpOnly`, `SameSite=Strict` cookies; they are not exposed to browser JavaScript. API request validation rejects unknown fields, project queries are owner-scoped, file paths are constrained to relative paths, and an API-wide request throttle is enabled.

## Operational notes

- Configure secrets through a secret manager in deployed environments. Never commit `.env`.
- Use TLS and set `NODE_ENV=production` so session cookies are marked `Secure`.
- AI requests send the selected project's file content to the configured provider. Review that provider's data retention and privacy terms before enabling this for user projects.
- `AI_BASE_URL` must be a trusted provider endpoint. Do not allow end users to set it; doing so would create an SSRF risk.
- Database backups, migrations, alerting, OAuth/MFA, AI usage metering, and enterprise security controls remain follow-up work before a commercial launch.

### AI provider configuration

Set `AI_PROVIDER` to `openai`, `anthropic`, `gemini`, or `azure`. The API never exposes the provider key to the browser.

OpenAI-compatible:

```env
AI_PROVIDER=openai
AI_BASE_URL=https://api.openai.com/v1
AI_API_KEY=your-key
AI_MODEL=gpt-4o-mini
```

Anthropic:

```env
AI_PROVIDER=anthropic
AI_BASE_URL=https://api.anthropic.com
AI_API_KEY=your-key
AI_API_VERSION=2023-06-01
AI_MODEL=claude-sonnet-4-20250514
```

Gemini:

```env
AI_PROVIDER=gemini
AI_BASE_URL=https://generativelanguage.googleapis.com/v1beta
AI_API_KEY=your-key
AI_MODEL=gemini-2.5-flash
```

Azure OpenAI:

```env
AI_PROVIDER=azure
AI_BASE_URL=https://your-resource.openai.azure.com
AI_API_KEY=your-key
AI_API_VERSION=2025-01-01-preview
AI_MODEL=your-deployment-name
```
