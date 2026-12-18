#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${PGHOST:?required}" "${PGDATABASE:?required}" "${PGUSER:?required}"
: "${RESTORE_CONFIRM_DATABASE:?must exactly match the NEW EMPTY target database}"
: "${RESTORE_AGE_IDENTITY:?path to private recovery identity}"
[[ "$RESTORE_CONFIRM_DATABASE" == "$PGDATABASE" ]] || exit 1
[[ $# == 1 && -f "$1" && -f "$RESTORE_AGE_IDENTITY" ]] || exit 1
if [[ -n "${PGPASSWORD_FILE:-}" ]]; then export PGPASSWORD; PGPASSWORD="$(<"$PGPASSWORD_FILE")"; fi
count="$(psql -X -At -v ON_ERROR_STOP=1 -c "SELECT count(*) FROM pg_tables WHERE schemaname='public'")"
[[ "$count" == 0 ]] || { echo 'Restore refused: target database is not empty.' >&2; exit 1; }
# Decryption streams directly into a transactional restore; no plaintext dump file.
age --decrypt --identity "$RESTORE_AGE_IDENTITY" "$1" | pg_restore --single-transaction --exit-on-error --no-owner --no-acl --dbname "$PGDATABASE"
# Do not revive backup-era sessions, recovery links, or unused invitations.
psql -X -v ON_ERROR_STOP=1 >/dev/null <<'SQL'
BEGIN;
DELETE FROM auth_sessions;
DELETE FROM auth_verifications;
UPDATE invitations SET revoked_at=coalesce(revoked_at,now()) WHERE accepted_at IS NULL;
REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM PUBLIC;
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
SELECT format('REVOKE CONNECT,TEMPORARY ON DATABASE %I FROM PUBLIC',current_database()) \gexec
COMMIT;
SQL
printf 'Restore complete. Sessions and recovery links invalidated. Reconcile memberships and re-provision restricted grants before enabling traffic.\n'
