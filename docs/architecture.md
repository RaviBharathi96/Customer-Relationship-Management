# Relay architecture

## Request path

1. A page or Server Action calls `lib/session.js` to validate the Better Auth database session and identify the user.
2. Workspace selection is read from an HttpOnly cookie, then checked against current database membership. No workspace ID or role from a form is trusted.
3. `lib/access.js` authorizes each read/write/admin operation inside the same database transaction as its work.
4. `lib/repository.js` validates record payloads with Zod and executes parameterized SQL. It is not exposed as an HTTP interface.

`app/actions.js` contains record actions; `app/workspace-actions.js` contains workspace/member/invitation actions. Client auth forms call Better Auth's `/api/auth/*` handlers. Onboarding creates a workspace and admin membership atomically, optionally inserting fictional fixtures. Existing data is never automatically assigned to the first signup.

See [security.md](security.md) for locking, session revocation, roles and threat boundaries.

## Storage and migrations

`lib/db.js` manages a bounded `pg` pool, env loading, transaction cleanup, timestamp handling and error redaction. `lib/store.js` is only an authenticated async UI read adapter. The application has no JSON persistence fallback.

`001_initial.sql` normalizes workspaces, companies, contacts, timeline items, suggestions, commitments, goals, deals and audit events. `002_auth_membership.sql` adds Better Auth users/sessions/accounts/verifications/rate limits, workspace memberships, hashed invitations and durable app rate counters. The migration runner serializes migrations with an advisory lock, applies them transactionally, records SHA-256 checksums and refuses modified historical migrations. Add new migrations rather than editing an applied one.

Workspace-owned record keys are `(workspace_id,id)`. Composite foreign keys prevent cross-tenant references and attaching a commitment/suggestion to another company's source. IDs remain text for legacy URLs; new records use UUIDs. Dates use `date`, timestamps use `timestamptz`, amounts use `numeric(14,2)`, and statuses/confidence have DB checks. Overdue is computed rather than stored. Triggers maintain update timestamps.

Indexes cover workspace/name, contact/email, company/timeline dates, pending reviews, commitment due dates, stages, goals, audit dates, membership lookups, session lookups and invite hashes. A timeline full-text index is provisioned, but the current UI search still filters a scoped workspace snapshot rather than issuing paginated search queries.

## Review and analysis

Approval locks the workspace-scoped suggestion row, verifies pending state, creates a commitment, marks the review with the authenticated reviewer, and inserts an audit event in one transaction. A unique workspace/suggestion constraint provides duplicate protection. Repeated completed reviews are no-ops; failed audit writes roll back the commitment and review.

Mock analysis checks workspace AI settings under a lock, retrieves only the workspace-scoped timeline item and inserts at most one suggestion per source. Reprocessing does not revive reviewed suggestions. It is synchronous deterministic processing, not a real provider or durable job queue. It does not infer missing dates/owners or perform external actions.

## UI and operations

Next.js App Router server components render the current workspace. Small client components handle auth forms, pending/error states and membership forms. Viewer mutation buttons are disabled, but the security boundary is the server transaction, not UI state. The original UI is JavaScript; a TypeScript conversion remains.

Legacy seed/import tools are explicit operator CLI operations. No HTTP reset/import endpoint exists. A local-only claim CLI can assign an unowned legacy demo workspace to an already registered account and audit that action. New-workspace fixture loading is separate and does not touch existing data.

Production deployment remains gated on DB least privilege/RLS, verified HTTPS/proxy/SMTP configuration, operations and security review. See [database-operations.md](database-operations.md) and [implementation-report.md](implementation-report.md).
