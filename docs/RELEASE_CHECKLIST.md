# RentNest release checklist

The verified master baseline prior to final operations automation is `5581158`. Keep previous release refs and recovery branches. Never commit database backups, credentials, browser state or generated assets.

## Independent local checks

- Compare outgoing authorship and verify the referenced original contributors and lead developer in the README.
- Install with `npm ci --include=dev --ignore-scripts` (required in production build environments where `NODE_ENV=production` skips Vite otherwise), then run `npm run lint`, `npm run build`, `npm test`, `npm run test:e2e`, and `npm audit --audit-level=moderate`.
- Check the root `npm run dev` command, the static production bundle and same-origin HTTPS, including authenticated browser network responses, console messages, accessibility, session cookies and browser storage.
- Compare fresh MySQL/TiDB initialization and isolated synthetic upgrades across all 12 migrations (`001`–`012`). Validate Compose separately and run `actionlint` on GitHub Actions workflows before publication.
- Scan the release tree and outgoing commits using redacted Gitleaks. Verify the configured support mailbox against commit snapshots, built assets and public responses without emitting its value.

The test suite passes 50 unit/integration tests on MySQL 8.4 and 10 Chromium/axe E2E tests, plus verified TiDB Cloud Starter `v8.5.3-serverless` staging checks (`rentnest_staging`) with `tidb_enable_check_constraint = ON`. Live non-destructive verification against `https://rentnest-myhc.onrender.com` confirmed `/api/ready`, `/api/health`, `/api/public-config`, security headers, dotfile protection, zero console/page/server errors, zero source maps, and zero overflow across desktop and mobile. Live Turnstile, Brevo `mail:process`, and Supabase `images:clean` worker execution remain governed by explicit authorization and GitHub Actions secret configuration.

## Before any public deployment

- Verify account-level hard caps or suspension for each service. Keep paid upgrades and uncapped integrations disabled pending approval. An alert tracks spend; it does not prevent spend. Confirm provider limits independently of the [application quotas](OPERATIONS.md).
- Set the exact HTTPS origin and verify the edge’s proxy trust and request size. Use a MySQL certificate with the private hostname in its SAN and run fresh and upgrade migrations with separate migration credentials.
- Test backups and rollback. Confirm historical secrets in prior Git history were never used on this host, or rotate them and invalidate affected sessions.
- Enable registration and contact only after staging verification with real Turnstile keys. Verify both positive and rejected challenges. Review the production domain’s CSP and hostname.
- Enable optional SMTP or Brevo HTTPS only after live staging verification and account spending checks. Schedule `npm run mail:process` and designate an operator for held or ambiguous deliveries.
- Enable private object storage only after account spending checks, bucket permissions, and lifecycle review. Verify live upload and recovery, and schedule `npm run images:clean`.
