# Authentication, membership and roles

## Implemented boundary

Better Auth handles password hashing, email/password signup and sign-in, signed session cookies, database sessions, email verification, password recovery and auth-endpoint rate limiting. Schema is explicitly migrated in `002_auth_membership.sql`; runtime does not auto-create auth tables.

`lib/session.js` derives identity from the backing session on every protected request, with cookie caching disabled. Unauthenticated users are redirected to login. Non-local accounts must have verified email. Neither a form field, query string, role label nor a workspace cookie can establish identity or grant access.

`lib/access.js` is the request-facing record service. Every operation queries workspace membership and enforces read/write/admin policy inside the same transaction as the operation. Pages use `readForUser`; every record action uses the corresponding role-checked service. Workspace/AI settings require admin. Only admins can list full membership/invitation metadata or mutate membership. All current data retrieval—including search and source links—uses only the selected authorized workspace. Mock analysis also uses that workspace boundary. Real AI retrieval/jobs do not exist yet.

Low-level `repository.js` methods are deliberately not HTTP endpoints or Server Actions: they are used by the authorized service, operator import tools and database tests. Never import them directly into a new request handler. New endpoints/jobs must use the authorization layer or a separately reviewed service identity policy.

## Transactions and revocation

Protected operations acquire a shared workspace advisory lock before checking membership. Membership changes and invitation acceptance acquire the corresponding exclusive lock. This prevents a role check and its write from straddling a concurrent revocation: in-flight authorized work finishes before revocation commits, and subsequent operations observe the new role. Exclusive changes also serialize last-admin checks.

Review approval holds a suggestion row lock, inserts the approved commitment, updates the review metadata with the authenticated user ID, and appends an audit event in the same transaction. A unique constraint prevents duplicate commitments even if callers retry. Composite keys prevent references to other workspaces or other companies' sources.

Sign-out revokes its database session. Password reset revokes the user's existing sessions. Removing workspace membership does not delete the account or unrelated memberships. There is no session-role cache to wait out.

## Invitations

Only admins issue/revoke invitations. Tokens contain 32 random bytes; only SHA-256 hashes are persisted. Expiration is seven days. Acceptance checks hash, expiry, unused/unrevoked state and the signed-in account's email; non-local accounts must be verified. Acceptance locks and consumes the invitation transactionally. Existing members retain their role, preventing a stale invitation from silently escalating privileges. An explicit admin role change is required instead.

Tokens use URL fragments and are cleared from browser history after the client reads them. The server sees the token only in an authenticated Server Action body. Do not enable request-body logging or capture invitation states in analytics/error telemetry. A recipient who first needs to sign in must reopen the original invitation link afterward; tokens are not stored in persistent browser storage.

In non-local mode invitations are sent through SMTP. If delivery fails, a pending invitation can remain and be revoked from Settings. There is no automatic retry queue yet. In local development, admins receive a private one-time-visible link instead of an email. This mode skips proof of email ownership and is **not suitable for real data**.

## Local and production controls

`AUTH_LOCAL_DEVELOPMENT=true` only works with a loopback canonical URL and non-production Node environment. Production rejects this flag. Non-local auth requires SMTP and verification; production requires an HTTPS canonical URL. There is no public demo-login/reset/claim endpoint. The CLI-only legacy claim requires explicit local operation and an unassigned existing demo workspace; it cannot be invoked by signing up on the website.

Secure cookies are required for HTTPS URLs; session cookies are HttpOnly/SameSite=Lax. Active-workspace cookies use the same protections and are always rechecked against membership. Better Auth validates trusted origins and applies auth rate limits backed by PostgreSQL. Next Server Actions provide origin/host CSRF protections for application forms. Atomic database budgets limit workspace creation, invitations, invitation guesses and mock analysis. Set trustworthy client-IP handling and edge limits at the production reverse proxy; default IP parsing alone is not a complete abuse-control strategy.

Headers deny framing and MIME sniffing and set no-referrer/restricted device permissions. There is not yet a nonce-based Content Security Policy. React encodes rendered customer content; messages are never executed as commands. PostgreSQL constraint errors are redacted before framework logging because raw errors may contain full failing rows. Auth-library logging is disabled. Next development request, Server Function argument and browser-console forwarding logs are disabled as well: auth links and action arguments can contain secrets. Production needs reviewed, content-free operational telemetry, not raw debug logging. Configure any reverse proxy/APM to omit query strings and redact all auth/reset paths, bodies, cookies and response headers; Better Auth reset links can include a token in the URL path, not just its query string.

## Database defense in depth and destructive operations

The CRM pool and Better Auth pool use distinct non-owner/non-superuser/no-BYPASSRLS logins. RLS covers 13 tenant/context/event tables. Trusted server transactions set user/workspace identity with transaction-local settings, so pooled connections do not retain tenant identity. Scoped security-definer routines handle membership, creation and invitation acceptance; PUBLIC execution and schema creation are revoked. Normal record DELETE policies are absent; only an admin can delete a complete workspace through the confirmed application path. Deletion requires a fresh password check, exact name, durable retry budget and an exclusive membership lock. Export is admin-only, rate-limited, audited and excludes auth secrets.

RLS is defense in depth against missing application filters, not a separate identity provider: the trusted server can set database identity. It does not protect against compromise of the web process, migration owner, backup credentials or arbitrary identity-setting SQL injection. Parameterized SQL, application authorization and careful control of privileged routines remain necessary. Table owners are deliberately privileged operator-only; RLS is not forced onto migrations/recovery. Backup has SELECT-only BYPASSRLS and must never be mounted into the web process.

Production startup validates verified-TLS DB URLs, separate restricted roles, RLS, SMTP TLS/authentication and secrets, and refuses development auth bypass or owner/backup credentials. Token-authenticated ingress replaces forwarded headers; auth trusts only the sanitized client-IP header. Nonce CSP/HSTS and log redaction scaffolding are included. See [production gates](production-deployment.md) for what is and is not deployment-tested.

## Verification and remaining work

Tests cover actual session cookies, signup/login/logout, email verification/recovery with a local SMTP server, role enforcement for all existing mutations, tenant boundaries, revoked membership, invitations, concurrency, signed-out session reuse, cross-origin sign-out rejection and auth rate limiting. Browser tests replay an admin's real Server Action with a viewer session and a forged active-workspace cookie. These are regression tests, not an independent penetration test.

Locally verified: restricted-role isolation and pooled-context reset, admin export/password-confirmed workspace deletion, encrypted backup/restore on the current auth/RLS schema, a successful daily local backup job, SCRAM wrong-password rejection, production-config/proxy unit checks, Caddy configuration validation and a clean npm dependency audit. Still required before a real-data rollout: deployed TLS/proxy/access-control acceptance checks, actual mailbox delivery, account erasure/retention policies, offsite key custody and backup/PITR drills, external alerts, independent review and incident response. MFA, email changes and account deletion are not enabled. Gmail OAuth credentials and live model processing are not implemented. This gate does not certify the entire MVP for production or claim compliance.
