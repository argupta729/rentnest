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
- `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_TLS=true`, and `DB_CA_FILE` (if using a private CA)
- `MAIL_ENABLED=true`, `CONTACT_RECIPIENT_EMAIL`, `MAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`
- `IMAGE_STORAGE_DRIVER=s3` (or `disabled`) plus `IMAGE_S3_*` settings if owner photo uploads are enabled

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
