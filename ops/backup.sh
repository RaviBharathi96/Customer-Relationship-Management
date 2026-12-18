#!/usr/bin/env bash
set -euo pipefail
umask 077
: "${PGHOST:?required}" "${PGDATABASE:?required}" "${PGUSER:?required}"
: "${BACKUP_DIR:?required}" "${BACKUP_AGE_RECIPIENT:?required}"
if [[ -n "${PGPASSWORD_FILE:-}" ]]; then export PGPASSWORD; PGPASSWORD="$(<"$PGPASSWORD_FILE")"; fi
[[ "$BACKUP_AGE_RECIPIENT" == age1* ]] || { echo 'An age public recipient is required.' >&2; exit 1; }
retention="${BACKUP_RETENTION_DAYS:-14}"
[[ "$retention" =~ ^[0-9]+$ ]] && ((retention>=1)) || exit 1
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"
tmp="$(mktemp "$BACKUP_DIR/.kinlo-XXXXXXXX.dump.age.tmp")"
trap 'rm -f "$tmp"' EXIT
# Only ciphertext touches disk. pipefail makes either process failure fatal.
pg_dump --format=custom --no-owner --no-acl | age --encrypt --recipient "$BACKUP_AGE_RECIPIENT" > "$tmp"
[[ -s "$tmp" ]] || exit 1
output="$BACKUP_DIR/kinlo-$(date -u +%Y%m%dT%H%M%SZ)-$$.dump.age"
mv "$tmp" "$output"
chmod 600 "$output"
printf '%s\n' "$(date -u +%FT%TZ) encrypted backup completed" > "$BACKUP_DIR/last-success.txt"
# Retention only removes this job's completed ciphertext files, after success.
find "$BACKUP_DIR" -type f -name 'kinlo-*.dump.age' -mtime "+$retention" -delete
printf 'Encrypted backup completed: %s\n' "$output"
