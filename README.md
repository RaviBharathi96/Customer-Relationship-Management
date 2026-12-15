# Relay

A PostgreSQL-backed relationship CRM with authenticated accounts, isolated workspaces, admin/member/viewer roles, customers, contacts, conversation timelines, goals, commitments, a pipeline and a review-before-creation mock AI workflow.

**Security gate implemented:** database-backed authentication, workspace membership, and server-enforced roles now protect existing CRM screens and actions. This is not a claim of production certification. Read the remaining release blockers below before using real customer data.

## Native macOS app

Relay also runs as a SwiftUI app: no browser window or embedded web view. It uses the same accounts, workspaces, PostgreSQL records, and server-side permissions as the web client. The desktop build is for **local development on macOS 14+**, not an offline database, production deployment, or notarized installer. Use fictional data with the local backend.

Build with Swift 6 (Xcode 16+ or equivalent Command Line Tools):

```sh
npm ci
npm run desktop:build
open desktop/dist/Relay.app
```

Start the backend in a separate Terminal before signing in: ensure PostgreSQL is running, apply `npm run db:migrate`, then leave `npm run dev -- --port 3000` running. The app connects only to `http://127.0.0.1:3000`; `BETTER_AUTH_URL` in the local backend configuration must match. No browser tab is needed for normal desktop use. You can copy `desktop/dist/Relay.app` to `~/Applications` and launch it from Finder or Spotlight.

The desktop app supports signup/sign-in, workspace selection and creation, customer/contact/activity/commitment/deal/goal creation, commitment completion, deal stages, and reviewing mock AI suggestions. Sessions are in memory; sign in again after quitting. Use the web client for workspace administration (invitations, membership, or settings) and account recovery.

## Run the backend and web client locally

Node.js 24 and Homebrew PostgreSQL 17 are installed. PostgreSQL was started on loopback port 5432; `relay` and `relay_test` databases exist. Local database credentials and a generated auth secret are stored in ignored `.env.local` with restricted file permissions.

```sh
cd /Users/ravibharathi/Project/CRM
npm install
npm run db:migrate
npm run dev
```

Open **http://127.0.0.1:3000/signup**. Register with a unique password of at least 12 characters. There are no shared demo credentials. Create a workspace, optionally select fictional sample data, and continue manually without Gmail. The creator becomes its administrator. New accounts never automatically inherit an existing workspace.

Local email verification is explicitly disabled by `AUTH_LOCAL_DEVELOPMENT=true`. A visible notice explains this on signup/login. **Use fictional data in this mode.** Authentication refuses this mode with `NODE_ENV=production` or a non-loopback canonical URL.

If PostgreSQL is stopped:

```sh
/opt/homebrew/opt/postgresql@17/bin/pg_ctl \
  -D /opt/homebrew/var/postgresql@17 \
  -l /tmp/relay-postgresql.log -o '-h 127.0.0.1 -p 5432' start
```

This server was started manually, not registered as a startup service. Homebrew's local authentication may default to `trust`; require SCRAM in `pg_hba.conf` before treating it as hardened.

### Access your existing prototype workspace

The old `.data/demo.json` was imported into PostgreSQL earlier; the file remains unchanged and is no longer read or written by the app. Its `local-demo` workspace is intentionally **not assigned automatically** to the first person who signs up. After registering, explicitly claim it from the local operator CLI:

```sh
npm run db:claim-demo -- your-registered-email@example.com
```

This command only runs in explicit local development, refuses a workspace that already has members, and writes an audit event. Return to `/onboarding` and select the workspace. The CLI never creates a password or account for you.

## Fresh local setup with Docker

Requires Node.js 20.9+, npm and Docker Compose. Only run one PostgreSQL server on port 5432.

```sh
npm ci
cp .env.example .env
# Edit .env: set your DB password/URLs and a freshly generated auth secret.
# Generate the auth secret with: openssl rand -hex 32
docker compose up -d --wait
npm run db:migrate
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

In **Settings**, administrators invite teammates and manage roles. Invitations expire after seven days, are email-bound and single-use, and are stored as hashes. They cannot silently increase an existing member's role. Role changes are explicit and audited. The last admin cannot be removed or demoted, including under concurrent requests.

In local development only, the admin receives a private invitation link to copy; no email is sent. The teammate registers/signs in with the invited email, then opens the link and accepts. If sign-in interrupted the flow, reopen the original link afterward. The token is carried in a URL fragment, not a logged route path; it is removed from browser history after loading. In non-local mode, verified SMTP delivery is required and invitations are emailed instead.

Workspace selection is an HttpOnly cookie but **not authorization**: membership is checked from PostgreSQL on each protected operation. Use the workspace switcher or `/onboarding` to select/create a workspace. A member can belong to several workspaces with different roles. Removing membership affects the next request without requiring logout.

Sign out from the sidebar, mobile workspace bar, onboarding or Settings. Sign-out revokes the backing session, not just the cookie. The unauthenticated demo bypass and browser-accessible reset were removed. `RELAY_LOCAL_DEMO` is now used only by optional legacy CLI seed/import tools.

## Verify the CRM workflow

1. Add a customer and contact.
2. Add a note containing “We will send the updated proposal.”
3. Analyze it with mock AI, then open AI review.
4. Follow the source link, edit the suggestion, set an optional due date and approve.
5. Find the commitment on the customer page and Today; complete it.
6. Add a deal and save a stage change.

The mock copies a sentence containing `will`, `send`, `follow up`, `share`, `prepare` or `schedule`. It is not real model reasoning and does not infer owners/dates. No customer content is sent to an external AI provider. No customer email is sent.

## Tests and build

Create a separate disposable database ending in `_test` and set `TEST_DATABASE_URL`. For Compose:

```sh
docker compose exec postgres createdb -U relay -O relay relay_test
```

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

Use `npm run build` then `npm start` behind an HTTPS reverse proxy. The npm start command still binds to loopback. Configure trusted proxy/IP handling and edge rate limits for your deployment; do not blindly trust forwarded headers. Local mode is intentionally rejected by `npm start` because Next runs it with `NODE_ENV=production`.

SMTP verification and recovery were tested with a local test server, **not a live email provider**. Hosted HTTPS, production proxy behavior and deployment infrastructure have not been verified. Do not regard these commands alone as a production rollout plan.

## Architecture and operations

- [Architecture](docs/architecture.md)
- [Security gate and threat boundaries](docs/security.md)
- [Database backup/restore](docs/database-operations.md)
- [Verification report](docs/implementation-report.md)

PostgreSQL migrations are applied explicitly, never at application startup. `pg` parameterized SQL is used instead of an ORM to keep composite foreign keys and locking visible. There is no JSON fallback.

## Remaining release blockers

Production database least-privilege/RLS defense-in-depth, verified TLS/proxy configuration, automated encrypted backups/PITR and restore drills, observability/alerting, independent security review, and complete data deletion/export workflows remain. MFA, account-email changes and user deletion are not enabled. Account recovery depends on configured SMTP; there is no unsafe local password-reset shortcut.

Product work still pending: durable background jobs, Gmail OAuth/sync/token encryption, real AI provider abstraction, relationship summaries, reply drafting, Ask your CRM, complete editing/archiving, pagination/SQL-backed search, and TypeScript conversion. The inactivity preference is stored but not yet used by dashboard alerts. The UI still loads a scoped workspace snapshot rather than paginated records.

Gmail has no implemented OAuth callback or live credentials configuration yet. No regulatory compliance or production-readiness certification is claimed.
