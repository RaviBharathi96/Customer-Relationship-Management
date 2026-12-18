# Production deployment gates

The repository has local security regression coverage and deployment scaffolding. **No public host, live SMTP provider, offsite backup system or real-customer deployment has been verified.** Do not upload customer data until the checks below pass on the intended host.

## Required external inputs

- A controlled domain and Linux/Docker host, firewall and deployment access.
- PostgreSQL 17 with verified TLS, separate owner/runtime/auth/backup credentials, encrypted storage and tested PITR/retention.
- SMTP provider credentials, verified sending domain/address, SPF/DKIM/DMARC and delivery/bounce monitoring.
- Offsite encrypted-backup storage, offline recovery-key custody and external health/security alerts.

Enter credentials into protected local files or your secret manager, never chat, Git or build arguments.

## Prepare

1. On an operator machine, configure `ops/operator.env.example` privately as `.secrets/operator.env`. Migrate and provision roles; see [database operations](database-operations.md). Do not run destructive tests against production.
2. Copy `ops/production-web.env.example`, `production-ingress.env.example`, and `production-backup.env.example` to matching names without `.example` inside `.secrets/`. Set mode 0600 and directory mode 0700. Do not commit generated secrets.
3. Set the runtime/auth URLs from provisioning, both `sslmode=verify-full` to the same database, with distinct non-owner logins. Mount the provider CA if needed. Only the two web URLs go to the web container.
4. Set `AUTH_LOCAL_DEVELOPMENT=false`; use the exact public HTTPS origin. Generate independent `BETTER_AUTH_SECRET` and `KINLO_PROXY_TOKEN` values with `openssl rand -hex 32`. The proxy token must match between ingress and web. Keep the auth secret stable across replicas/restarts; plan explicit rotation/session invalidation.
5. Configure an authenticated TLS SMTP URL and `MAIL_FROM`; URL-encode credentials. Use verified TLS, not insecure certificate overrides. Startup performs an SMTP connection/authentication check; only real mailbox tests prove delivery. Verification remains required before sign-in. Test signup, verification, resend, password reset and old-session rejection with a controlled mailbox. Verification links expire after one hour and return users to sign in; a verification link does not create a session.
6. Configure the backup-only password in `.secrets/production-backup-password`, backup public age recipient, verified DB TLS and `KINLO_BACKUP_HOST_DIR` pointing at an offsite-backed filesystem. Make the host directory writable by the backup container's postgres user (check the image UID on the chosen platform). Escrow the private recovery identity elsewhere; it is never mounted into web/ingress/backup jobs.

## Launch scaffold

```sh
export KINLO_BACKUP_HOST_DIR=/your/offsite-backed/backup-directory
docker compose -f ops/compose.production.yaml config --quiet
docker compose -f ops/compose.production.yaml up -d --build
```

Docker is unavailable in the implementation environment, so these images/Compose services are **not runtime-verified**. The Caddyfile itself passed the installed Caddy validator with nonpublic test configuration. Validate platform-specific file permissions, resources and network behavior before rollout; pin reviewed image digests in your deployment.

Only ingress publishes ports 80/443. Do not publish app port 3000 or PostgreSQL publicly. Caddy terminates TLS and replaces forwarded host/protocol/client-IP headers, adding the ingress token. Next's production Proxy rejects non-health requests without that token, the canonical forwarded HTTPS host and a valid client IP. It sanitizes forwarded IPs and removes the token before application handling. Production auth rate limiting uses only the sanitized `x-kinlo-client-ip`.

`npm start` validates production configuration, database role ownership/privileges/RLS and authenticated TLS SMTP before starting Next. It refuses operator/backup credentials in the web process, development verification bypass, weak/missing secrets, plain HTTP and unverified DB TLS. Default direct binding is loopback; the container explicitly binds inside its private network. Use this entrypoint rather than bypassing checks with a raw `next start` command.

Proxy responses include nonce-based script CSP, HSTS and no-referrer policy. Health is an ingress-auth exception but exposes no records or credentials. Add host-level DDoS/connection limits and provider WAF/abuse controls; the scaffold does not claim distributed edge protection. Do not enable raw request logging, CSP reporting with full document URLs, auth debug logs or URL-preserving APM without redaction. Recovery URLs can contain tokens. Caddy access logs are disabled and default error-log request/response-header structures are removed. Configure uptime/backup alerts with redacted event metadata, not request bodies or session cookies.

## Required deployed acceptance checks

- Only HTTPS is public; HTTP redirects; certificates and renewal work. Port 3000/DB are unreachable externally. Direct/malformed ingress requests are refused. Canonical Host/Origin checks hold.
- Browser signup cannot assert `emailVerified`; an actual mailbox receives verification and reset links. Unverified login fails. Reset is single-use and revokes old sessions. SMTP outage fails safely without logging tokens/passwords.
- Inspect cookies: Secure, HttpOnly, SameSite and canonical domain/path. Test Chrome/Safari and native-client connectivity through canonical HTTPS. Check CSP console failures before release.
- Using separate controlled tenants, replay writes as viewer, forge workspace cookies, request foreign IDs/search/export, revoke membership, and replay the old session. Confirm denial and inspect redacted logs. Do not run destructive fixture suites against customer data.
- Confirm app DB roles cannot bypass RLS, own tables, create objects, cross-read auth/CRM tables, or read foreign rows via unscoped SQL. Confirm operator/backup/private recovery secrets are absent from the web process/image.
- Confirm an unattended encrypted backup lands offsite, an alert fires for a failed/stale backup, and an offline key decrypts it on an isolated recovery host. Restore, reconcile deletions/revocations, reprovision grants and perform browser acceptance checks. Record RPO/RTO. Test PITR separately.
- Review export/deletion scope and retained backups/audit IDs, account-erasure procedure, privacy notices and retention. Obtain an independent security review and establish incident response/patch ownership.

Completion of unit/browser tests or a clean dependency audit alone does not certify production security or compliance.
