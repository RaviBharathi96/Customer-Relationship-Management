# Implementation and verification report

## PostgreSQL foundation (previous slice)

Runtime JSON persistence was replaced with normalized PostgreSQL tables, scoped queries, Zod validation, parameterized SQL, indexed composite foreign keys, transactional review approval/rejection, idempotent mock analysis, migration checksums, and explicit seed/import tools. Existing local JSON was imported without modifying the source file. Homebrew PostgreSQL 17 and separate app/test databases are configured locally; credentials are ignored and not committed.

The prior local `pg_dump`/`pg_restore` check matched row counts across the then-existing 10 application/migration tables. That check predates the authentication migration; it is not evidence of a post-auth restore drill or production recovery plan.

## Security gate implemented

- Better Auth email/password accounts, database sessions and signed HttpOnly/SameSite cookies; signup, sign-in and sign-out UI.
- Explicit SMTP-backed verified-email mode plus verification/recovery delivery; password reset revokes existing sessions. A local-development-only mode skips email verification and clearly labels that limitation. It is rejected in production/non-loopback configuration.
- Workspace creation and admin membership in a single transaction; optional fictional fixtures in the new workspace only.
- Membership-checked workspace selection/switching and scoped reads. Forging the selected-workspace cookie does not authorize access.
- Server-enforced admin/member/viewer permissions for every current record mutation, analysis, review, setting and member/invitation operation.
- Membership authorization and mutations share a transaction. Shared/exclusive advisory locks serialize revocation with in-flight work and protect last-admin invariants under concurrent changes.
- Hashed random invitation tokens with seven-day expiry, email binding, single-use acceptance, revocation and no implicit role escalation for existing members.
- Audits for workspace/settings/membership/invitation changes and AI reviews; AI reviewer is the authenticated user ID.
- Database-backed auth rate limits and atomic app-level budgets for workspace creation, invitations, guesses and mock analysis.
- Removed the HTTP demo reset and unauthenticated demo access. Legacy data requires an explicit, local-only operator claim after registering an account; no automatic first-user takeover.
- Disabled user deletion and account-email changes pending full lifecycle controls. Added basic browser security headers and generic error UI.
- Fixed mobile grid overflow in the previous slice and short-height sidebar scrolling while testing this slice.

## Database and operations hardening

- Migrations 003/004 add tenant RLS and minimal deletion-event auditing. Distinct restricted runtime/auth logins and a separate SELECT-only BYPASSRLS backup login were provisioned on app/test databases. Operator credentials were moved out of the web env. Wrong-password TCP access is now rejected by SCRAM for local app/test DBs.
- Direct restricted-role tests cover unscoped foreign-tenant SQL, viewer writes, auth/CRM separation, schema/owner privileges, privileged-routine checks and pooled identity reset. Browser setup verifies restricted roles and refuses owner-only fallback.
- Admin-only JSON export excludes auth secrets. Whole-workspace deletion requires exact name, fresh password verification, a persistent retry budget and final locked admin authorization. A browser test denies a wrong password, then successfully deletes only the intended workspace.
- Production config/startup guards, SMTP TLS/auth verification, token-authenticated canonical ingress, sanitized client IP, nonce CSP/HSTS, secret-free build context and separate production service env templates are implemented. Caddy configuration validation passed; production Docker execution/public ingress is not verified.
- Daily local encrypted backups are installed as `com.kinlo.backup`; initial unattended run exited 0. The current-schema encrypted recovery drill matched 17 table counts, found 13 RLS tables/validated constraints and confirmed invalidated sessions/recovery links. No plaintext dump was written. Storage/private recovery key are currently local, not offsite.
- `npm audit` and `npm audit --omit=dev` reported zero known vulnerabilities in the installed dependency graph. This is not a comprehensive or independent security audit.

## Installed-app security pass

The native app now validates a configured HTTPS API origin for release, with literal-loopback HTTP restricted to debug. Release packaging requires the origin, has no ATS exceptions, and refuses credential-bearing URLs. Sessions stay ephemeral; logout clears local cookies/data even offline (server revocation cannot be promised offline). Desktop JSON uses an actual-streamed-byte 64 KiB limit and independently committed account read/write budgets. Broader DB readiness checks catch privilege crossover/ownership/temp creation; pools enforce lock/idle timeouts and recover safely from a terminated checked-out connection. See [desktop security](desktop-security.md).

Native endpoint checks (three groups), debug packaging, release compilation/temporary packaging and signature verification passed. Unsafe release endpoints were rejected and the temporary release bundle had no HTTP exceptions. The installed toolchain lacks XCTest/Swift Testing, so native endpoint checks use a framework-free Swift executable. No native UI automation or real hosted login was performed.

## Verification

- `npm test`: **42 passing unit/integration tests** against a real, separate PostgreSQL database.
  - Includes roles for every existing mutation, cross-workspace reads/references/analysis/reviews, invitations, revocation and concurrent last-admin demotion.
  - Retains concurrent/idempotent analysis, 16 simultaneous approvals creating exactly one commitment, audit-failure rollback, seed/import atomicity and parameterized-query tests.
  - Verified-email signup and password reset run against a real in-process SMTP test server. Tests reject a client-supplied `emailVerified` flag, block unverified sign-in, consume verification/reset links, revoke old sessions after reset, and reject reset-token reuse.
- `npm run test:e2e`: **6 passing Chromium tests**.
  - Authenticated customer → conversation → analysis → edited review → approval → Today → completion.
  - All seven main screens at 390px and 1440px without document-level horizontal overflow.
  - Browser signup/sign-in/sign-out, invite acceptance by the correct email, refusal for another account, read-only viewer UI, replay of an admin's actual Server Action under a viewer session, forged workspace cookie denial, cross-workspace record/search isolation, immediate removal of membership, CSRF-origin rejection, signed-out session reuse rejection, HttpOnly/SameSite cookie flags and login rate limiting.
- `npm run db:migrate`: authentication migration applied locally; repeat invocation reports current migrations.
- `npm run build`: passes.

Expected permission-denial errors appear in the development server log during adversarial browser tests. They contain no message bodies or credentials. Browser screenshots/traces contain only fictional test accounts and are ignored by Git.

## Not verified / remaining gates

No live SMTP provider, hosted HTTPS/proxy configuration, Gmail account or paid AI provider was used. Docker is unavailable here, so Compose was not executed. Local SMTP testing does not verify live delivery, DNS or mailbox security. There has been no independent security assessment or real customer-data deployment.

Before real-data rollout, complete deployed TLS/proxy/access-control validation, verified live SMTP mailbox delivery, offsite encrypted backups/key custody, PITR and a drill on the actual deployment, monitoring/incident response, account-erasure/retention procedures and independent security review. A separate local post-auth restore drill with fictional data passed (see [database operations](database-operations.md)). MFA, account-email changes and user deletion remain disabled/not implemented. Gmail, real AI, durable jobs, editing/archiving for other record types, relationship summaries, drafting, Ask your CRM, pagination/SQL-backed search and TypeScript conversion remain product work.

## Follow-up workflow

Today shows customers and leads past the workspace inactivity threshold, oldest first, and links directly to the conversation form. Customers without conversations start aging from their creation time; archived, inactive and former customers are excluded. A browser test simulates seven days of fictional conversations, changes the threshold and verifies a newly logged conversation clears the reminder. This exercise checks the workflow, not whether manual logging is a bottleneck in real use.

Admins and members can edit customer and contact details, archive records from their active lists, and restore them from the archived views. Archiving is not deletion: it keeps history and links intact. Viewers cannot make these changes.

The requested authentication/membership/role gate is implemented and regression-tested. This does not certify the entire application for production or imply regulatory compliance.
