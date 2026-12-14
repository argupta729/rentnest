# RentNest Deployment Guide

## Prerequisites

1. Provision an isolated MySQL 8.4 instance on private networking with TLS enabled.
2. Create separate MySQL accounts:
   - A migration account with DDL privileges to run `database/migrations/`.
   - A least-privilege runtime account (`DB_USER`) with data privileges only on the application database (never grant access to `rentnest_test`).
   - An optional support operator account (`CONTACT_OPERATOR_DB_USER`) if running `npm run support` on the host.
3. Provision an HTTPS reverse proxy (Nginx, Caddy, or managed load balancer) in front of the Node.js process.

## Required production environment

Configure these values in your secret manager or host environment (never commit `.env` files):

- `NODE_ENV=production`
- `APP_ORIGIN=https://your-domain.example` (must be an exact HTTPS origin)
- `HOST=127.0.0.1` (use `0.0.0.0` only behind strict VPC/firewall controls)
- `PORT=5002`
- `TRUST_PROXY_HOPS=<exact hop count>` (configure the edge proxy to strip untrusted `X-Forwarded-*` headers)
- `JWT_SECRET=<random secret of at least 32 bytes>`
- `DB_HOST` (DNS hostname on the certificate), `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_TLS=true`, and `DB_CA_FILE` (if using a private CA)
- Leave `MAIL_ENABLED=false` unless the chosen mail account has a verified spending policy. Configure optional SMTP or Brevo HTTPS delivery in [operations](OPERATIONS.md).
- Leave the registration, contact and image flags off until ready. Enabled public forms require Turnstile, and uploads require private S3-compatible storage plus credentials and `IMAGE_UPLOAD_ENABLED=true`.

## Build and startup

```sh
npm ci --ignore-scripts
npm run build
npm run migrate
npm start
```

In production, Express serves both the built frontend assets (`frontend/dist`) and `/api/*` from the same origin, sets `Secure` cookies (`__Host-rentnest`), enforces `upgrade-insecure-requests` in CSP, and requires `DB_TLS=true` and `requireTLS` on STARTTLS SMTP.

## Scheduled maintenance jobs

When enabled in production, schedule:

- `npm run mail:process` — retries due pending Contact Us notifications.
- `npm run images:clean` — removes expired orphaned images from private storage.

## Pre-release verification gates

Before any public release:

1. Verify `GET /api/ready` returns `200 {"status":"ready"}`.
2. Smoke-test SPA deep links, sign-in, `Secure` cookie flags, listing writes, and Contact Us submission + email delivery over HTTPS.
3. Confirm historical credentials from initial commit `d7cef4a` or original team configuration examples are not active in any environment; rotate `JWT_SECRET` and DB passwords if any hosted service ever used those values.
4. Keep a tested database backup and previous build artifact ready for rollback.


## TLS and cost controls

- Use the provider’s private MySQL DNS name exactly as it appears in the certificate SAN and trust its issuing CA. Production refuses a missing TLS setting, a literal IP for TLS, or an invalid chain or hostname. The local readiness probe returns 503 when database verification fails. Do not work around it by disabling hostname or certificate checks.
- Use one exact public HTTPS origin, whether a platform subdomain such as a `runs-on.dev` address or a custom domain. Terminate HTTPS at a trusted edge with an exact proxy-hop count. Keep the app origin port private and strip untrusted forwarded headers. Cap request size, connection duration and request rate at the edge as well.
- Application quotas limit RentNest operations. Provider usage alerts only notify. A verified provider-level hard cap stops eligible charges. Confirm account-level controls across hosting, the database, backups, storage, operations, egress, observability, and email before enabling any integration. Choose resources that suspend or reject usage at their actual free-tier boundary. Leave uncapped billable integrations disabled until explicitly approved. No provider is assumed free for your account.
- Use the storage provider's private access controls and disable or account for bucket versioning, replication, logging, retained objects, and direct access. App accounting covers the namespace and requests it manages. Other clients, lifecycle actions, retries outside the app, and provider-side request or transfer accounting can still incur charges.
- Check whether sleeping instances can run cron, or use an approved scheduler that runs the CLI with private credentials and no public admin endpoint. Queued mail and cleanup resume from MySQL after restart. Smoke-test provider behavior with separate staging credentials before enabling it.
