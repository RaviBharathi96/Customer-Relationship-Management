# Database operations

## Configuration and migrations

The application requires `DATABASE_URL`. CLI tools read `.env.local` then `.env`; explicit process environment wins. Use PostgreSQL 17+ and a non-superuser database owner for local migrations. A hosted installation should separate a migration owner from a runtime role with only necessary DML grants. Do not give runtime roles superuser or role-creation privileges.

```sh
npm run db:migrate
```

Migrations execute transactionally under a database advisory lock and are recorded with checksums. A failed batch is rolled back; previously applied migration files must not be changed. Review and back up before applying new migrations to important data. There is no automatic schema migration at app startup.

Connection strings for remote databases must use certificate-verified TLS. Configure a trusted CA with your PostgreSQL provider and `pg`; never use `rejectUnauthorized:false` as a production shortcut. Local Compose uses loopback without TLS. Encrypt database disks and backups separately.

## Local backup/restore (PostgreSQL client tools)

Use `PGSERVICE`/`.pgpass` or a secret manager rather than putting credentials directly on command lines. The following assumes `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE` and password authentication are configured for your current database. Node's env files are not automatically loaded by shell/PostgreSQL tools.

```sh
umask 077
pg_dump --format=custom --file=relay-backup.dump
# Restore into a NEW, EMPTY database; never overwrite the only copy.
createdb -O "$PGUSER" relay_restore
pg_restore --no-owner --no-acl --exit-on-error --dbname=relay_restore relay-backup.dump
```

For the development Compose service (do not print passwords):

```sh
umask 077
docker compose exec -T postgres pg_dump -U relay -d relay -Fc > relay-backup.dump
docker compose exec postgres createdb -U relay -O relay relay_restore
docker compose exec -T postgres pg_restore -U relay -d relay_restore --no-owner --no-acl --exit-on-error < relay-backup.dump
```

Change `DATABASE_URL` to the restored database in a separate local instance, run tests/smoke checks, and verify record counts, timeline/source links and approval history before considering the restore successful. Do not run seed/reset against restored customer data. Backups contain customer content: encrypt, restrict access, keep offsite copies, define retention and securely delete expired copies.

A local post-auth drill used two disposable databases and fictional records only. A custom-format `pg_dump` restored with `pg_restore --exit-on-error`; row counts matched across all 18 tables. A fresh sign-in on the restored database worked with the restored password hash, and the admin membership, authenticated reviewer, and commitment-to-source links were intact. Both temporary databases and the dump were removed. This does not verify production backups or PITR.

These are logical backup instructions. A production plan also needs scheduled backups with failure alerts, point-in-time recovery/WAL retention, recovery-time/recovery-point targets, restore drills, database and pool monitoring, and documented incident procedures. None of those services is configured automatically here.

## Destructive operations

- `db:seed` and `db:import-json` refuse an existing workspace; they do not overwrite it.
- The HTTP/UI demo reset has been removed. New sample data can be loaded only when creating a new authorized workspace. Legacy `db:seed`/`db:import-json` require CLI access and `RELAY_LOCAL_DEMO=true`; imported data remains unassigned until explicitly claimed by the local operator.
- Auth sessions, account password hashes, verification data and memberships are included in database backups. Treat these backups as authentication secrets, not just customer records. Restoring an old backup may revive sessions/memberships; plan session revocation and membership reconciliation as part of incident recovery.
- `docker compose down -v` removes the entire development database volume.
- The legacy `.data/demo.json` is not kept in sync. It is an archival input only, not a backup of new writes.
