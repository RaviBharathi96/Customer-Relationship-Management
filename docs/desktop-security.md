# Installed-app security and database boundary

## Architecture

The SwiftUI client contains native UI and a public API origin, **not PostgreSQL credentials, migration/backup credentials, SMTP credentials, proxy tokens or AI-provider secrets**. It authenticates over HTTPS and sends session-cookie-authenticated requests to `/api/desktop`. The cloud backend validates the real session, membership and role, then accesses PostgreSQL through restricted runtime/auth pools. Desktop form fields and workspace IDs are never authorization.

The app does not need to run a local server when packaged with a hosted HTTPS API origin. A hosted authentication/API/database backend is still required. That backend is not deployed by these changes: no domain, managed DB or provider account was available. Existing browser administration/verification/recovery routes remain part of the backend; this is not a completed API-only deployment or offline-sync system.

## Builds

```sh
# Explicit local developer build only; separate bundle to avoid confusing it
# with a distributable build. Requires the local backend for testing.
KINLO_DESKTOP_BUILD=debug npm run desktop:build
open "desktop/dist/Kinlo Development.app"

# Distribution-mode packaging requires a real canonical HTTPS origin.
# Use the SAME origin as the service's BETTER_AUTH_URL.
KINLO_API_ORIGIN=https://YOUR-CONTROLLED-API-HOST npm run desktop:build
```

Release packaging refuses a missing endpoint, HTTP, URL credentials and paths/query/fragment components. The native code independently validates its bundle configuration, permits no release HTTP fallback and normalizes the canonical origin/default port. HTTP is allowed only in debug for literal `127.0.0.1` / `::1`, never arbitrary LAN hosts or DNS aliases. Release Info.plist has no development App Transport Security exceptions. Redirects are refused rather than forwarding authentication to a different destination. TLS uses platform certificate verification and a TLS 1.2 minimum; no custom certificate-bypass handler exists.

The packaging script currently applies **ad-hoc local signing**, not Developer ID signing/notarization. A distributable installer requires your Apple developer identity, hardened-runtime/entitlement review, notarization, secure update channel and an actual-host acceptance run. Older generated `Relay.app` copies are not retroactively updated: rebuild and replace them. Do not distribute a bundle pointing to the nonpublic test domain used during packaging checks.

## Session/data lifecycle

The native URLSession is ephemeral: no persistent cookie jar, response cache or URL credential storage. There is no saved password/token in UserDefaults or a plaintext settings file. Login is required after quitting. We have not added persistent Keychain login; implementing remember-me later needs explicit token lifecycle/rotation and OS Keychain review.

Logout clears in-memory profile/workspace data and cookies even when the network request fails. An offline logout **cannot confirm server-side revocation**; a stolen/copied server session can remain valid until server expiry/revocation. The UI reports connectivity failures rather than claiming successful revocation. Server 401 clears the local session; 403 clears the loaded workspace data. The client has no durable offline CRM cache or sync/conflict handling.

## API protections

- CRM requests use verified DB sessions with no cookie-cache authorization shortcut. Production requires verified email.
- Every operation goes through server membership/role checks and transaction-local RLS identity. A spoofed canonical Origin alone never grants access. Mutations require canonical Origin and JSON content type.
- JSON bodies are limited to **64 KiB of actual streamed bytes**, including bodies with absent/forged Content-Length. Invalid UTF-8/JSON and unsupported body encodings are rejected. Whole-workspace responses are not paginated yet; large-dataset load testing remains necessary.
- Independent committed budgets allow **1,200 reads and 300 writes per account per hour**. Requests reaching authenticated dispatch consume budget even when body validation or the CRM operation fails; rolling back a CRM operation does not refund it. Database counters work across server instances. Unauthenticated flooding still needs edge/provider limits.
- Errors are generic/redacted; request/response bodies, credentials and tokens are not logged by the route. Responses are `Cache-Control: no-store`.

## Database protections strengthened in this pass

Runtime/auth readiness rejects privileged roles, inherited roles, database/table/function/schema ownership, schema/temp creation and CRM/auth privilege crossover across **all DML privileges**, not just SELECT. Auth credentials cannot execute tenant routines. Runtime cannot directly mutate memberships, erase audits, or delete/truncate normal CRM tables. A regression test temporarily grants an unsafe auth-table UPDATE privilege and verifies startup checks reject it, then restores the grant.

Provisioning now removes stale function/schema/database grants before applying its allowlist. Provisioning still rotates passwords; coordinate all consumers. Runtime/auth pools have a 10s statement timeout, 5s lock timeout and 15s idle-transaction timeout. Failed rollback discards the connection; per-client error handlers prevent disconnected checked-out clients from crashing the process. A test terminates a real transaction connection and confirms the next query succeeds. These limits do not replace provider connection limits, monitoring or query/index capacity planning.

## Verification and limits

`npm test` covers streamed-body limits, unsafe privilege rejection, committed budgets and connection recovery. Browser tests exercise native API workflow, malformed/oversized requests, canonical Origin, viewer-write denial and tenant boundaries against restricted DB logins. `npm run desktop:test` compiles/runs three native endpoint-check groups without XCTest (unavailable in the installed Command Line Tools). Debug and release compilation/packaging/signature validation passed; release packaging was inspected for absent HTTP exceptions in a temporary test-origin bundle that was removed.

These are not native UI automation, a real hosted login/SMTP check, a notarized installer test, an independent penetration test or production certification. Complete the live gates in [production deployment](production-deployment.md) before using real customer data.
