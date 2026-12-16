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
- `DB_HOST` (DNS hostname on the certificate), `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_TLS=true`, `DB_CONNECT_TIMEOUT_MS=15000`, and `DB_CA_FILE` (if using a private CA)
- Leave `MAIL_ENABLED=false` unless the chosen mail account has a verified spending policy. Configure optional SMTP or Brevo HTTPS delivery in [operations](OPERATIONS.md).
- Leave the registration, contact and image flags off until ready. Enabled public forms require Turnstile, and uploads require private S3-compatible storage plus credentials and `IMAGE_UPLOAD_ENABLED=true`.

## Build and startup

```sh
npm ci --include=dev --ignore-scripts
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


## Candidate free-tier architecture and compatibility

### Application host: Render (Web Service)

- **Build command**: `npm ci --include=dev --ignore-scripts && npm run build` (`--include=dev` ensures `vite` is installed even when `NODE_ENV=production` is set during build)
- **Start command**: `npm start`
- **Network binding**: `HOST=0.0.0.0`, `PORT=10000` (or the platform-injected `PORT`), `TRUST_PROXY_HOPS=1`
- **Origin & domain**: Use Render's HTTPS origin (`https://rentnest-myhc.onrender.com` or your service `.onrender.com` domain) for `APP_ORIGIN` and Turnstile hostname verification; custom DNS can be added later by updating `APP_ORIGIN` and Turnstile hostnames together.
- **Operational constraints**: Render free web services spin down after inactivity (cold starts affect the first request). Free Render instances do not include free cron jobs, so `npm run mail:process` and `npm run images:clean` run via GitHub Actions `workflow_dispatch` workflows (`.github/workflows/mail-worker.yml` and `.github/workflows/image-cleanup-worker.yml`) triggered externally by Cloudflare Workers Cron Triggers (Free Plan) or private operator execution; queued outbox items and `resource_quotas` persist in TiDB/MySQL across restarts, while per-process `express-rate-limit` counters reset on sleep/restart.
  - Both GitHub Actions workflows only execute when their repository guard matches `argupta729/rentnest`, `refs/heads/master`, and `vars.PRODUCTION_WORKERS_ENABLED == 'true'`. Operators deploying a fork must adapt those `github.repository` guards or use an external scheduler.
  - Both workflows hardcode `DB_PORT: '4000'`, `DB_NAME: rentnest_db`, and `APP_ORIGIN: https://rentnest-myhc.onrender.com`; deployments using a different database port, schema name, or origin must update those `env` settings in both workflow files before enabling them.
  - GitHub-hosted runners connect directly to `DB_HOST` over verified TLS (`DB_TLS=true`) without a tunnel or VPN, so these workflows require a database reachable from GitHub-hosted runners (such as TiDB Cloud Starter's public TLS endpoint with `REQUIRE SSL`). For a private-VPC-only database, use an approved scheduler inside that private network or private operator execution rather than weakening firewall controls or disabling TLS.

### Database: Native MySQL 8.4 and TiDB Cloud Starter

- **Verified compatible targets**:
  - **MySQL 8.4** with TLS (`DB_TLS=true`), DNS hostname matching certificate SAN (`DB_HOST`), and separate migration and runtime accounts.
  - **TiDB Cloud Starter** (`v8.5.3-serverless`, TLSv1.3 verified) with a `$0` monthly spending cap and the following verified adjustments applied:
    1. Bounded safe-integer `LIMIT` / `OFFSET` formatting (`backend/src/utils/pagination.js`) replaces prepared-statement `LIMIT ? OFFSET ?` parameters that TiDB rejects with `ER_WRONG_ARGUMENTS` (`1210`), while all user search/filter parameters remain bound.
    2. Parameterized `ON DUPLICATE KEY UPDATE` (`propertyController.js`) replaces `VALUES (...) AS incoming`.
    3. Candidate lookup plus primary-key compare-and-swap with unique `lock_token` (`contactOutbox.js`) replaces `FOR UPDATE OF o SKIP LOCKED`.
    4. `DB_CONNECT_TIMEOUT_MS` (default `15000`, bounds `1000`–`30000`) accommodates serverless wakeups alongside pool keep-alive.
    5. Enable `SET GLOBAL tidb_enable_check_constraint = ON` **before** running `npm run migrate` on a fresh TiDB database so all `CHECK` constraints (`002`, `005`, `006`, `008`, `012`) are enforced (`ER_CHECK_CONSTRAINT_VIOLATED`) rather than skipped with warning `1105`.
- Keep separate accounts on `rentnest_db`: migrator (`rentnest_db.*` DDL/DML), least-privilege web runtime (`DB_USER`, table-scoped grants excluding `schema_migrations`, `DROP`, and `UPDATE`/`DELETE` on `contact_submissions`), support CLI (`SELECT, UPDATE` on `contact_submissions` and `contact_email_outbox` only), mail worker (`SELECT` on `contact_submissions`, `SELECT, UPDATE` on `contact_email_outbox`, `SELECT, INSERT, UPDATE` on `resource_quotas`), and image cleanup worker (`SELECT` on `property_images`, `SELECT, DELETE` on `property_image_cleanup` and `managed_image_objects`, `SELECT, INSERT, UPDATE` on `resource_quotas`). Keep staging (`rentnest_staging`) isolated from production (`rentnest_db`).

### Image storage, email, and bot protection

- **Image storage (Supabase private S3-compatible storage)**: Set `IMAGE_STORAGE_DRIVER=s3`, `IMAGE_S3_ENDPOINT=https://<project-ref>.storage.supabase.co/storage/v1/s3`, private `IMAGE_S3_BUCKET` (e.g. `rentnest-photos`), `IMAGE_S3_REGION` (e.g. `ap-northeast-1`), `IMAGE_S3_ACCESS_KEY_ID`, and `IMAGE_S3_SECRET_ACCESS_KEY`. Base-path S3 endpoints are supported in `imageStorage.js`. Configure the exact same `IMAGE_S3_ENDPOINT`, `IMAGE_S3_BUCKET`, and `IMAGE_S3_REGION` secrets in `.github/workflows/image-cleanup-worker.yml` as on the Render web service so cleanup cannot run against a mismatched bucket and remove database tracking rows for live objects. Keep bucket privacy enforced, monitor 7-day free-tier pause behavior, and verify spending caps.
- **Email (Brevo HTTPS transport)**: Set `MAIL_TRANSPORT=brevo`, `BREVO_API_KEY`, `MAIL_FROM`, `CONTACT_RECIPIENT_EMAIL`, and `MAIL_ENABLED=true` only after verifying Brevo sender authentication and free-tier daily cap (`300/day` provider limit vs `DAILY_EMAIL_LIMIT=30` app cap).
- **Bot protection (Cloudflare Turnstile)**: Production requires `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` whenever `REGISTRATION_ENABLED=true` or `CONTACT_ENABLED=true`.

## TLS and cost controls

- Use the provider’s private MySQL DNS name exactly as it appears in the certificate SAN and trust its issuing CA. Production refuses a missing TLS setting, a literal IP for TLS, or an invalid chain or hostname. The local readiness probe returns 503 when database verification fails. Do not work around it by disabling hostname or certificate checks.
- Use one exact public HTTPS origin, whether a platform subdomain such as a `runs-on.dev` address or a custom domain. Terminate HTTPS at a trusted edge with an exact proxy-hop count. Keep the app origin port private and strip untrusted forwarded headers. Cap request size, connection duration and request rate at the edge as well.
- Application quotas limit RentNest operations. Provider usage alerts only notify. A verified provider-level hard cap stops eligible charges. Confirm account-level controls across hosting, the database, backups, storage, operations, egress, observability, and email before enabling any integration. Choose resources that suspend or reject usage at their actual free-tier boundary. Leave uncapped billable integrations disabled until explicitly approved. No provider is assumed free for your account.
- Use the storage provider's private access controls and disable or account for bucket versioning, replication, logging, retained objects, and direct access. App accounting covers the namespace and requests it manages. Other clients, lifecycle actions, retries outside the app, and provider-side request or transfer accounting can still incur charges.
- Check whether sleeping instances can run cron, or use an approved scheduler that runs the CLI with private credentials and no public admin endpoint. Queued mail and cleanup resume from MySQL after restart. Smoke-test provider behavior with separate staging credentials before enabling it.
