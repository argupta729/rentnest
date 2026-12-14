# RentNest release checklist

The verified master baseline is `b91cfe0`. The five professional-release commits end at `67542ef`. Keep previous release refs and recovery branches. Never commit database backups, credentials, browser state or generated assets.

## Independent local checks

- Compare outgoing authorship and verify the referenced original contributors and lead developer in the README.
- Install with `npm ci --ignore-scripts`, then run `npm run lint`, `npm run build`, `npm test`, `npm run test:e2e`, and `npm audit --audit-level=moderate`.
- Check the root `npm run dev` command, the static production bundle and same-origin HTTPS, including authenticated browser network responses, console messages, accessibility, session cookies and browser storage.
- Compare fresh MySQL initialization and an isolated synthetic upgrade from migration 010 through 012. Validate Compose separately and confirm GitHub Actions syntax before publication.
- Scan the release tree and outgoing commits using redacted Gitleaks. Verify the configured support mailbox against commit snapshots, built assets and public responses without emitting its value.

The local audit passed 44 integration tests and 10 Chromium tests, including desktop and mobile axe checks. The isolated MySQL 8.4 run verified 12 fresh migrations, a record-preserving upgrade from migration 010, HTTPS readiness with a matching MySQL DNS certificate and a sanitized 503 when trust verification failed. Compose configuration and GitHub Actions syntax passed local validation. Docker Engine was unavailable. Provider checks used mocks or local fixtures, so live Turnstile, mail, object storage and hosted CI remain release gates.

## Before any public deployment

- Verify account-level hard caps or suspension for each service. Keep paid upgrades and uncapped integrations disabled pending approval. An alert tracks spend; it does not prevent spend. Confirm provider limits independently of the [application quotas](OPERATIONS.md).
- Set the exact HTTPS origin and verify the edge’s proxy trust and request size. Use a MySQL certificate with the private hostname in its SAN and run fresh and upgrade migrations with separate migration credentials.
- Test backups and rollback. Confirm historical secrets in prior Git history were never used on this host, or rotate them and invalidate affected sessions.
- Enable registration and contact only after staging verification with real Turnstile keys. Verify both positive and rejected challenges. Review the production domain’s CSP and hostname.
- Enable optional SMTP or Brevo HTTPS only after live staging verification and account spending checks. Schedule `npm run mail:process` and designate an operator for held or ambiguous deliveries.
- Enable private object storage only after account spending checks, bucket permissions, and lifecycle review. Verify live upload and recovery, and schedule `npm run images:clean`.
