# Database operations

## Credential boundaries

The web app uses `DATABASE_URL` (CRM runtime) and `AUTH_DATABASE_URL` (Better Auth). These are different non-owner logins. Runtime cannot read password/session tables; auth cannot read CRM tables. Neither can create schema objects or bypass RLS.

Keep `MIGRATION_DATABASE_URL` and `PROVISION_DATABASE_URL` only in mode-0600 `.secrets/operator.env`, not the web environment. See `ops/operator.env.example`. `npm run db:migrate` explicitly loads this operator file. Migrations are checksummed, transactional and advisory-locked; do not edit applied migrations.

Provision after migrations with `npm run db:provision`. The DBA connection must be allowed to create roles and grant BYPASSRLS to the SELECT-only backup role. Some managed providers require a separate DBA procedure; do not solve this by granting the web app elevated rights. Provisioning writes mode-0600 `.secrets/database.env` and **rotates passwords every run**. Update runtime, auth and backup secret consumers together, then restart their processes. Do not copy the backup credential into the web environment.

For a disposable database ending `_test`, migrate with its owner URL, then provision with `MIGRATION_DATABASE_URL` set to that test owner URL and `PROVISION_OUTPUT=.secrets/test-database.env`. Copy the generated runtime/auth URLs to `TEST_RUNTIME_DATABASE_URL` / `TEST_AUTH_DATABASE_URL`; `TEST_DATABASE_URL` is the test-only owner for migrations/cleanup. Browser tests refuse owner-only fallback and verify actual restricted privileges before running. Never run tests against production or concurrently against the same test DB.

## Local configuration verified

Local PostgreSQL 17 serves only loopback. `relay` and `relay_test` now require SCRAM password authentication for TCP loopback; an incorrect password was rejected. The targeted rules are at the top of `/opt/homebrew/var/postgresql@17/pg_hba.conf`; a prior copy is in ignored `.secrets/pg_hba.before-kinlo.conf`. Other databases' rules were not changed. Unix-socket administration remains a trusted local-operator boundary, not a hardened shared-host deployment.

Local connections are not TLS. Production startup requires certificate-verified TLS (`sslmode=verify-full`) for both web logins; provision/backup connections must also use verified TLS on a real host. Never disable certificate verification. Database disk encryption and provider access controls are separate deployment requirements.

## Encrypted backups

`ops/backup.sh` streams `pg_dump --format=custom --no-owner --no-acl` directly through age encryption. No plaintext dump file is created. It atomically publishes ciphertext, uses restrictive permissions, updates `last-success.txt`, and only then removes completed ciphertext older than the configured retention. It uses a SELECT-only, BYPASSRLS backup login, never the runtime login. The recipient is a **public** age recipient; the backup job does not need the private recovery key.

Local setup is already present in ignored `.secrets/backup.env`, with a 14-day retention and output under ignored `backups/`. Run:

```sh
npm run backup
# Inspect scheduling status; this command does not display credentials.
launchctl print gui/$(id -u)/com.kinlo.backup
```

The installed user LaunchAgent runs at load and every 86,400 seconds while the user session/machine is available. Its initial run exited 0. Logs are in `.secrets/backup-status.log`; the installer is `npm run backup:install-local`. To uninstall:

```sh
launchctl bootout gui/$(id -u) "$HOME/Library/LaunchAgents/com.kinlo.backup.plist"
rm "$HOME/Library/LaunchAgents/com.kinlo.backup.plist"
```

**This is local automation, not offsite protection or a guaranteed production recovery objective.** The current recovery identity is `.secrets/backup-identity.txt` (mode 0600). Securely escrow it offline/offsite and test retrieval. Losing this machine and its only key copy makes these backups unrecoverable. Never commit or paste this key into chat/logs. Back up the deployment secrets separately in an access-controlled recovery vault.

`ops/compose.production.yaml` includes a daily encrypted-backup service using `ops/backup.Dockerfile`. Supply its own env/password file, public recipient and an offsite-backed host directory writable by the container's postgres user. The health check fails when the last success is older than 26 hours; connect it to external alerting. Docker/offsite replication and alerts have not been exercised here. Logical daily backups do not provide PITR; configure managed PostgreSQL PITR/WAL retention and test it before promising a tighter RPO.

## Restore and recovery drill

Never restore over the only database. Keep restored targets offline until sanitization, membership reconciliation, privilege provisioning and application smoke tests finish. Restore using a trusted operator, not runtime/auth/backup credentials.

The local encrypted drill creates a uniquely named temporary DB and drops it afterward:

```sh
RESTORE_AGE_IDENTITY="$PWD/.secrets/backup-identity.txt" \
  npm run backup:restore-check -- backups/CHOSEN-FILE.dump.age
```

It uses `.secrets/operator.env` and `.secrets/backup.env`. Run against a quiescent source or known snapshot: it compares the current source counts against the chosen backup. A later write can legitimately cause a mismatch. `PG_BIN_DIR` can override the PostgreSQL client-tool directory.

For a real recovery, create a NEW EMPTY database, set libpq connection variables (`PGHOST`, `PGPORT`, `PGDATABASE`, `PGUSER`, protected `PGPASSWORD_FILE`, `PGSSLMODE=verify-full` and any CA path), then run:

```sh
RESTORE_CONFIRM_DATABASE="$PGDATABASE" \
RESTORE_AGE_IDENTITY=/protected/offline-recovery-identity \
  bash ops/restore.sh /protected/CHOSEN-FILE.dump.age
```

The script requires exact target confirmation, refuses a nonempty public schema, streams decryption into transactional `pg_restore`, clears all restored sessions/verification links, revokes unused invitations and PUBLIC privileges. A failed command is not a usable recovery. Reconcile deleted users/workspaces and revoked memberships against an independently retained deletion/revocation ledger; old backups can otherwise resurrect old data/permissions. Re-run role provisioning for the target, distribute its newly rotated secrets, and verify real login, tenant boundaries, role denial, export/deletion and backup scheduling before enabling traffic. Never use old sessions as a recovery shortcut.

**Verified local drill:** 17 non-ephemeral table counts matched; 13 RLS-enabled tables and validated constraints were present; sessions/recovery links were empty. This tested the current auth/RLS schema with fictional data, not a production disaster, offsite-key retrieval, PITR or recovery-time commitment.

## Deletion and retention

Settings provides an admin-only workspace JSON export and password-confirmed whole-workspace deletion. Deletion requires the exact workspace name, a fresh password check, a durable retry budget and a final locked admin check. Cascades remove its CRM records/memberships/invitations/audit history. Migration `005_enforce_deletion_audit.sql` makes PostgreSQL write the minimal actor ID/target ID/timestamp event in the same transaction as every workspace row deletion. Unscoped operator deletes identify the database login; the web role cannot write the ledger directly. No message bodies, names, passwords or tokens are recorded there. Accounts/other workspaces are not deleted.

For the `005` rollout, back up first and stop or drain the old app before migrating. Start the updated app only after the migration; the old deletion handler writes to the ledger directly and is incompatible with the new permissions. Verify with a disposable workspace, not an existing customer workspace.

Existing encrypted backups retain their old data until retention expires. Legal retention, deletion-ledger retention, account erasure, offsite expiry and recovery reconciliation need an operator policy. Account deletion is not yet implemented. Never describe workspace deletion as immediate erasure from every backup.
