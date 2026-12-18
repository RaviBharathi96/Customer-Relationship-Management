# Kinlo — Customer Relationship Management

**Remember what you promised, who needs a follow-up, and why.** Kinlo is a relationship-first CRM for small teams. It connects customer conversations to the commitments that come out of them and puts the next action on a daily dashboard.

[Run locally](#fresh-local-setup-with-docker) · [macOS app](#native-macos-app) · [Deployment checklist](docs/production-deployment.md)

## What makes Kinlo different?

| Instead of relying on… | Kinlo gives you… |
|---|---|
| A pipeline stage to tell you what needs attention | A **Today** dashboard that shows overdue commitments and customers who haven’t been contacted within your team’s chosen threshold. Log a conversation and the inactivity reminder clears. |
| A task with no context | A **source-linked commitment**. From a suggested follow-up, open the note it came from, edit the wording or due date, then approve or reject it. Nothing becomes a commitment without approval. |
| Notes scattered across tools | A customer timeline that keeps notes, meetings, and manually logged email alongside contacts, goals, deals, and open commitments. |
| A browser tab as the only interface | A **native SwiftUI macOS app** and a Next.js web app backed by the same accounts, workspaces, and server permissions. |

### Try the core workflow

1. Add a customer and log a note: “We will send the updated proposal.”
2. Run mock analysis, then open **AI review**. Follow the source link before editing and approving the suggestion.
3. Open **Today** to see and complete the commitment. To try inactivity reminders, change the threshold under **Settings** and look for an older relationship in the fictional sample workspace.

**Project status:** A working local CRM with PostgreSQL, workspace roles, and web and macOS clients. The suggestion engine is a deterministic mock, not a live AI model. Gmail sync is not implemented, and no Gmail or AI provider receives customer content. A live deployment hasn’t been validated; use fictional data until the [production checks](docs/production-deployment.md) pass.

## Native macOS app

The SwiftUI app has no browser window or embedded web view. It uses the same accounts, workspaces and server permissions through the protected API, **never a direct database connection**. macOS 14+ and Swift 6 are required. Release builds support a configured cloud HTTPS API without a local server; the cloud backend itself is not deployed yet. Signing is currently ad-hoc, not a notarized installer. See [desktop security](docs/desktop-security.md).

Build with Swift 6 (Xcode 16+ or equivalent Command Line Tools):

```sh
npm ci
KINLO_DESKTOP_BUILD=debug npm run desktop:build
open "desktop/dist/Kinlo Development.app"

# For a release build, use your actual hosted backend origin:
# KINLO_API_ORIGIN=https://YOUR-CONTROLLED-API-HOST npm run desktop:build
```

For the debug build only, ensure PostgreSQL is running, apply `npm run db:migrate`, and run `npm run dev -- --port 3000` in a separate Terminal. Its default endpoint is `http://127.0.0.1:3000`, matching local `BETTER_AUTH_URL`; use fictional data. Release builds require a configured HTTPS origin and have no automatic localhost fallback or HTTP transport exceptions. Replace any older generated/installed Relay.app copies; source changes do not update them automatically.

The desktop app supports signup/sign-in, workspace selection and creation, customer/contact/activity/commitment/deal/goal creation, commitment completion, deal stages, and reviewing mock AI suggestions. Sessions are in memory; sign in again after quitting. Use the web client for workspace administration (invitations, membership, or settings) and account recovery.

## Run with an existing local PostgreSQL server

Use Node.js 24 and PostgreSQL 17. Start PostgreSQL on loopback and configure the local environment and restricted roles as described in [database operations](docs/database-operations.md). For a new setup with Docker, use the [fresh install steps](#fresh-local-setup-with-docker).

```sh
npm ci
npm run db:migrate
npm run dev
```

Open **http://127.0.0.1:3000/signup**. Register with a unique password of at least 12 characters. There are no shared demo credentials. Create a workspace, optionally select fictional sample data, and continue manually without Gmail. The creator becomes its administrator. New accounts never automatically inherit an existing workspace.

Local email verification is explicitly disabled by `AUTH_LOCAL_DEVELOPMENT=true`. A visible notice explains this on signup/login. **Use fictional data in this mode.** Authentication refuses this mode with `NODE_ENV=production` or a non-loopback canonical URL.

## Fresh local setup with Docker

Requires Node.js 24, npm and Docker Compose. Only run one PostgreSQL server on port 5432.

```sh
npm ci
cp .env.example .env
# Set POSTGRES_PASSWORD and a fresh auth secret in .env.
# Generate the auth secret with: openssl rand -hex 32
# Configure .secrets/operator.env from ops/operator.env.example with
# the owner/DBA URLs for this database; chmod 600 the file.
docker compose up -d --wait
npm run db:migrate
npm run db:provision
# Copy only generated DATABASE_URL and AUTH_DATABASE_URL from
# .secrets/database.env into .env (not backup/operator credentials).
npm run dev
```

Then register and create a workspace in the browser. `compose.yaml` publishes PostgreSQL on loopback only and stores data in a named volume. `docker compose down` preserves it; **`docker compose down -v` deletes it**. Compose has not been executed on this machine because Docker is unavailable here.

`.env.local` takes precedence over `.env`. Move it aside deliberately if switching databases; Compose reads `.env`, not `.env.local`.

## Team membership and permissions

| Action | Admin | Member | Viewer |
|---|---|---|---|
| View records, timeline, search, review queue | Yes | Yes | Yes |
| Create records, complete commitments, move deals | Yes | Yes | No |
| Run mock analysis and approve/reject suggestions | Yes | Yes | No |
| Change workspace/AI settings | Yes | No | No |
| Invite, revoke invites, change roles, remove members | Yes | No | No |
| Export workspace / password-confirmed workspace deletion | Yes | No | No |

In **Settings**, administrators invite teammates and manage roles. Invitations expire after seven days, are email-bound and single-use, and are stored as hashes. They cannot silently increase an existing member's role. Role changes are explicit and audited. The last admin cannot be removed or demoted, including under concurrent requests.

In local development only, the admin receives a private invitation link to copy; no email is sent. The teammate registers/signs in with the invited email, then opens the link and accepts. If sign-in interrupted the flow, reopen the original link afterward. The token is carried in a URL fragment, not a logged route path; it is removed from browser history after loading. In non-local mode, verified SMTP delivery is required and invitations are emailed instead.

Workspace selection is an HttpOnly cookie but **not authorization**: membership is checked from PostgreSQL on each protected operation. Use the workspace switcher or `/onboarding` to select/create a workspace. A member can belong to several workspaces with different roles. Removing membership affects the next request without requiring logout.

Sign out from the sidebar, mobile workspace bar, onboarding or Settings. Sign-out revokes the backing session, not just the cookie. The unauthenticated demo bypass and browser-accessible reset were removed. `RELAY_LOCAL_DEMO` is now used only by optional legacy CLI seed/import tools.

## Tests and build

Create a separate disposable database ending in `_test` and set `TEST_DATABASE_URL`. For Compose:

```sh
docker compose exec postgres createdb -U relay -O relay relay_test
```

Migrate/provision that test database with its owner URL using the operator instructions in [database operations](docs/database-operations.md), then set `TEST_RUNTIME_DATABASE_URL` and `TEST_AUTH_DATABASE_URL` to its distinct generated logins. Browser tests reject owner-only fallback and verify restricted privileges.

Then:

```sh
npm test
npx playwright install chromium
npm run test:e2e
npm run build
```

- Unit/integration tests cover input validation, persistence, workspace and role enforcement, concurrent approvals, rollback, membership revocation, concurrent last-admin protection, invitations, and verified signup/password recovery through an in-process SMTP test server.
- Browser tests create fresh accounts/workspaces and exercise the core CRM flow plus signup/login/logout, invitation acceptance, viewer denial by replaying an admin's actual server-action request, forged workspace cookies, cross-tenant URLs/search, session revocation and login rate limiting. Main screens are checked at 390px and 1440px.
- Tests use only the separate test database. They clean their fixtures; the browser setup resets auth rate counters there. Do not run the DB/browser suites concurrently against the same test database. One integration test temporarily adds a test-only audit constraint.
- Screenshots and traces are in ignored `test-results/`; they contain fictional test identities. Treat traces as sensitive when adapting tests to other environments.

## Non-local authentication configuration

Set `AUTH_LOCAL_DEVELOPMENT=false`, a long unique `BETTER_AUTH_SECRET`, canonical `BETTER_AUTH_URL=https://your-domain`, authenticated TLS `SMTP_URL`, and `MAIL_FROM`. Configure the email domain's SPF/DKIM/DMARC and provider delivery monitoring. Verification email is required before sign-in; password recovery is available at `/forgot-password`. Reset links expire according to Better Auth's defaults and are single-use; successful password reset revokes existing sessions.

Use the [production deployment runbook](docs/production-deployment.md). `npm start` now refuses unsafe production configuration and validates separate restricted DB roles, all 13 RLS tables and authenticated TLS SMTP before launching. The ingress requires a strong shared proxy token and canonical forwarded HTTPS host/IP; responses get nonce CSP/HSTS. Direct binding defaults to loopback. Production Compose/Caddy and backup templates are under `ops/`; Docker execution and public deployment remain unverified.

SMTP verification and recovery were tested with a local test server, **not a live email provider**. Hosted HTTPS, production proxy behavior and deployment infrastructure have not been verified. Do not regard these commands alone as a production rollout plan.

## Architecture and operations

- [GitHub setup and contribution workflow](docs/github.md)
- [Architecture](docs/architecture.md)
- [Security gate and threat boundaries](docs/security.md)
- [Database backup/restore](docs/database-operations.md)
- [Verification report](docs/implementation-report.md)
- [Production deployment gates](docs/production-deployment.md)
- [Installed-app security](docs/desktop-security.md)

PostgreSQL migrations are applied explicitly, never at application startup. `pg` parameterized SQL is used instead of an ORM to keep composite foreign keys and locking visible. There is no JSON fallback.

## Remaining release blockers

Live SMTP delivery, hosted HTTPS/proxy acceptance tests, offsite backup/key custody, production PITR/restore drills, observability/alerts and independent security review remain. Restricted runtime/auth roles, RLS, local daily encrypted backups and a post-auth/RLS restore drill are implemented/tested. Admin workspace export and password-confirmed deletion are implemented; deletion/retention reconciliation across old backups still needs an operational policy. MFA, account-email changes and user deletion are not enabled. Account recovery depends on configured SMTP; there is no unsafe local password-reset shortcut.

Product work still pending: Gmail integration, a real AI provider, durable background jobs, relationship summaries, reply drafting, Ask your CRM, and paginated SQL search. Customer and contact editing, archiving, and restoration are available in the web app. The UI still loads a workspace snapshot rather than paginated records. No regulatory compliance or production-readiness certification is claimed.
