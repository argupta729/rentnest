# RentNest Operations

This guide covers database upgrades, the Contact Us support CLI, email outbox processing, and listing photograph storage.

## Database backup and migrations

Back up `rentnest_db` and `rentnest_test` to protected storage outside Git before applying migrations. Restore and verify backups in an isolated schema before upgrading production.

```sh
npm run migrate
DB_NAME=rentnest_test npm run migrate
```

Migrations are stored in `database/migrations/` (`001` through `012`) and tracked by SHA-256 checksum in `schema_migrations`. Migration `010_contact_email_outbox.sql` adds `contact_email_outbox` without retroactively queuing or emailing pre-existing `contact_submissions` rows.

## Contact Us support queue and email delivery

### Database permissions

- Application runtime account (`DB_USER`): `SELECT, INSERT` on `contact_submissions` and `SELECT, INSERT, UPDATE` on `contact_email_outbox`.
- Support operator account (`CONTACT_OPERATOR_DB_USER`): distinct MySQL/TiDB account with `SELECT, UPDATE` on `contact_submissions` and `contact_email_outbox`. Never share credentials with `DB_USER`.
- Mail worker account (`MAIL_DB_USER`): distinct MySQL/TiDB account with `SELECT` on `contact_submissions`, `SELECT, UPDATE` on `contact_email_outbox`, and `SELECT, INSERT, UPDATE` on `resource_quotas` (zero access to `users`, `sessions`, `properties`, `inquiries`, or images).
- Image cleanup worker account (`IMAGE_DB_USER`): distinct MySQL/TiDB account with `SELECT` on `property_images`, `SELECT, DELETE` on `property_image_cleanup` and `managed_image_objects`, and `SELECT, INSERT, UPDATE` on `resource_quotas` (zero access to `users`, `sessions`, `contact_submissions`, or `properties`).

### Support operator CLI

Run operator commands from a private terminal because `show` prints message contents:

```sh
npm run support -- list
npm run support -- show 123
npm run support -- resolve 123
npm run support -- mail-status
npm run support -- retry-mail 123
```

- `list`: shows the oldest 25 open submissions with email delivery status and sanitized error classification.
- `show ID`: prints the submission details and outbox delivery metadata (`status`, attempt counts, timestamps, `last_error_code`).
- `resolve ID`: marks an open submission as `resolved`.
- `mail-status`: lists up to 25 pending, processing, or failed outbox items.
- `retry-mail ID`: resets a `failed` or `pending` outbox item to `pending` with `attempt_count = 0` so it is picked up on the next worker run. The command refuses ambiguous deliveries. Reconcile these privately with the recipient or provider before any manual resend.

### Processing pending email notifications

Schedule the outbox worker to process new submissions and due retries. The public request commits both records and returns `201` / `200` with `{ received: true }` (omitting sequential database IDs from public responses while preserving them internally for MySQL, the support CLI, and notification emails). It never calls the email provider:

```sh
npm run mail:process
```

The worker prints a sanitized JSON summary. For each candidate ID matching the eligibility predicate (`pending` due or stale unstarted `processing`, below `max_attempts`), it performs an atomic single-row `UPDATE` matching `id` and that eligibility predicate to assign `status = 'processing'` and a unique `lock_token`, then fences subsequent delivery-start, retry, and completion updates with `lock_token` (`WHERE id = ? AND lock_token = ?`). Each attempted delivery or retry consumes one application-wide UTC-day reservation before network I/O. Automatic retries stop if a send may already have been accepted (`DELIVERY_AMBIGUOUS`), while a stale claim that never started delivery can be reclaimed. Run one scheduled worker at a time to minimize database contention.

### Scheduled GitHub Actions workers (Cloudflare Cron-dispatched)

For free-tier deployments without platform cron jobs, two least-privilege GitHub Actions workflows run from the default branch (`master`) via `workflow_dispatch` with `concurrency` (`cancel-in-progress: false`), `timeout-minutes: 5`, and `npm ci --omit=dev --ignore-scripts`. Because native GitHub Actions `schedule` events are best-effort and can be delayed or dropped under load, an external **Cloudflare Workers Cron Trigger** (Free Plan, Cron-only Worker with no public HTTP route) dispatches both workflows via GitHub's `workflow_dispatch` REST API on `master`.

Both workflows remain disabled by repository guards (`github.repository == 'argupta729/rentnest'`, `refs/heads/master`, `vars.PRODUCTION_WORKERS_ENABLED == 'true'`, and `github.event_name == 'workflow_dispatch'`) until repository secrets are configured and production execution is intentionally enabled. They hardcode `DB_PORT: '4000'`, `DB_NAME: rentnest_db`, and `APP_ORIGIN: https://rentnest-myhc.onrender.com`, and require `DB_HOST` to be reachable from GitHub-hosted runners over verified TLS (`DB_TLS=true`); forks, different database ports/names, or private-VPC-only databases must adapt the workflow settings or use an internal/private scheduler:

- `.github/workflows/mail-worker.yml`: processes due Contact Us outbox items (`npm run mail:process`), dispatched every 15 minutes (`7,22,37,52 * * * *`) by Cloudflare Cron Triggers or manually via `workflow_dispatch`. Requires repository secrets `WORKER_JWT_SECRET` (an isolated 32+ byte worker secret separate from Render's session `JWT_SECRET`), `DB_HOST`, `MAIL_DB_USER`, `MAIL_DB_PASSWORD`, `BREVO_API_KEY`, `CONTACT_RECIPIENT_EMAIL`, and `MAIL_FROM`.
- `.github/workflows/image-cleanup-worker.yml`: cleans expired orphaned images (`npm run images:clean`), dispatched every 6 hours (`17 */6 * * *`) by Cloudflare Cron Triggers or manually via `workflow_dispatch`. Requires `WORKER_JWT_SECRET`, `DB_HOST`, `IMAGE_DB_USER`, `IMAGE_DB_PASSWORD`, `IMAGE_S3_ENDPOINT`, `IMAGE_S3_BUCKET`, `IMAGE_S3_REGION`, `IMAGE_S3_ACCESS_KEY_ID`, and `IMAGE_S3_SECRET_ACCESS_KEY` (the S3 endpoint, bucket, and region secrets must match the deployed Render application so cleanup cannot target a different bucket).

#### External scheduler & GitHub PAT renewal

- **Scheduler configuration**: The Cloudflare Worker uses `7,22,37,52 * * * *` (`mail-worker.yml`) and `17 */6 * * *` (`image-cleanup-worker.yml`) in UTC to `POST /repos/argupta729/rentnest/actions/workflows/<workflow>/dispatches` with `{"ref":"master"}`. Store the token only as an encrypted Cloudflare Worker secret.
- **GitHub PAT scope & renewal**: Use a fine-grained GitHub Personal Access Token scoped strictly to `argupta729/rentnest` with **`Actions: Read and write`** (`actions: write`) only. Before the token expires, generate a replacement fine-grained PAT with the same minimal scope, update the Cloudflare Worker secret, verify the next scheduled `workflow_dispatch` succeeds, and revoke the previous PAT.
- **Emergency worker shutdown**: To pause background workers immediately without code changes, set GitHub Repository Variable `PRODUCTION_WORKERS_ENABLED` to `false` (or delete it). You can also disable the Cloudflare Cron Triggers, revoke the fine-grained PAT, or set `MAINTENANCE_MODE=true` / `MAIL_ENABLED=false` on Render.

### Email configuration

Set email variables in the protected server environment (`.env` locally, never committed):

| Variable | Purpose |
| --- | --- |
| `MAIL_ENABLED` | Set `true` to enable worker delivery, or `false` to store submissions without sending |
| `CONTACT_RECIPIENT_EMAIL` | Protected server-side inbox that receives Contact Us notifications |
| `MAIL_FROM` | Authorized sender address or `RentNest Support <sender@domain>` |
| `MAIL_TRANSPORT` | `smtp` (default) or `brevo` for transactional HTTPS |
| `BREVO_API_KEY` | Protected server key for the HTTPS transport only |
| `SMTP_HOST` | SMTP relay hostname |
| `SMTP_PORT` | SMTP port (`587` for STARTTLS, `465` for implicit TLS) |
| `SMTP_SECURE` | `true` for port 465, `false` for STARTTLS on 587 |
| `SMTP_USER` | SMTP authentication username |
| `SMTP_PASSWORD` | SMTP authentication password / app password |

For Gmail SMTP (`smtp.gmail.com`, port `587`, `SMTP_SECURE=false` or port `465`, `SMTP_SECURE=true`), enable 2-Step Verification on the sending Google account and generate a dedicated App Password for `SMTP_PASSWORD`, or use an authorized transactional SMTP relay (such as Postmark, Amazon SES, or Brevo) matching your `MAIL_FROM` domain.

## Property photo gallery and cleanup

- `GET /api/properties/image-settings`: returns owner upload bounds (`enabled`, `maxImages`, `maxBytes`).
- `PUT /api/properties/mine/:id/images`: multipart upload (`photos` + JSON `manifest` with `revision` and ordered `{id|file, alt}` items). Outdated revisions return `409`.
- `GET /api/property-images/:key`: serves normalized WebP images; draft listing images require the authenticated listing owner.
- Development defaults to local private storage in `.rentnest-runtime/property-images`. Production disables local disk storage and requires `IMAGE_STORAGE_DRIVER=s3` with HTTPS `IMAGE_S3_ENDPOINT`, `IMAGE_S3_BUCKET`, `IMAGE_S3_REGION`, `IMAGE_S3_ACCESS_KEY_ID`, and `IMAGE_S3_SECRET_ACCESS_KEY`.
- Public property responses use managed or bundled photos by default. For an approved legacy image host, set `LEGACY_IMAGE_ORIGIN` to one exact HTTPS origin. Public results exclude query strings and unapproved image URLs. Existing stored legacy fields remain available to their owners.
- Schedule `npm run images:clean` periodically when uploads are enabled to delete orphaned keys recorded in `property_image_cleanup` (up to 50 due keys per run).


## Abuse prevention and emergency controls

| Scope | Default | Environment variable |
| --- | --- | --- |
| API per IP | 60/minute | `API_LIMIT_PER_MINUTE` |
| Login per IP | 5/15 minutes | `LOGIN_LIMIT_PER_IP` |
| Registration and contact per IP | 3/hour each | `REGISTRATION_LIMIT_PER_IP`, `CONTACT_LIMIT_PER_IP` |
| Daily account, login and support attempts | 25, 300, 20 | `DAILY_REGISTRATION_LIMIT`, `DAILY_LOGIN_LIMIT`, `DAILY_CONTACT_LIMIT` |
| New listings across the app | 25/day | `DAILY_PROPERTY_LIMIT` |
| Listings per owner, including drafts | 10 | `PROPERTIES_PER_OWNER` |
| Inquiries per tenant | 10/day | `DAILY_INQUIRIES_PER_TENANT` |
| Inquiries across the app | 75/day | `DAILY_INQUIRY_LIMIT` |
| Email attempts including retries | 30/day | `DAILY_EMAIL_LIMIT` |
| Gallery requests and uploaded input | 30/day and 64 MiB/day | `DAILY_IMAGE_UPLOAD_ATTEMPTS`, `DAILY_IMAGE_INPUT_LIMIT_MB` |
| Managed photo objects including reserved and pending deletion | 128 MiB | `TOTAL_STORAGE_LIMIT_MB` |
| Managed photo reads and reserved egress | 500/day and 128 MiB/day | `DAILY_IMAGE_READ_LIMIT`, `DAILY_IMAGE_READ_LIMIT_MB` |
| Managed photo delete attempts | 150/day | `DAILY_IMAGE_DELETE_LIMIT` |

The eight-photo and 4 MiB per-input caps can be lowered. IP throttles are per process. Shared quotas use one MySQL row per resource and reset on a UTC day boundary, including across process restarts. Returned 429 responses carry `Retry-After`. Some attempts count even when validation, challenges or network requests fail. Resource-control database errors stop the operation before a provider call. Newly managed objects reserve their encoded bytes before storage writes. Old managed keys without metadata are charged 8 MiB each. Pending deletion consumes capacity until storage confirms deletion. Existing photos and account data remain accessible under the corresponding read controls.

Set `REGISTRATION_ENABLED`, `CONTACT_ENABLED`, `MAIL_ENABLED`, or `IMAGE_UPLOAD_ENABLED` to `false` and restart affected processes to pause those operations. Production forms and image changes default to paused. `MAINTENANCE_MODE=true` pauses writes and mail while leaving browsing, sign-in, sign-out and scheduled image cleanup available. Keep environment settings consistent on every instance. Use separate operational access for data retention and reconciliation. Limit message retention, archive or remove unused accounts and listings under an approved retention policy, and clean storage via the tracked application paths.

Turnstile is required for enabled production registration and contact. Configure `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET_KEY` server-side in the same environment as the exact `APP_ORIGIN`. Only the site key reaches browsers via `/api/public-config`. Restrict site keys to the intended hostname. The server verifies action, hostname and Turnstile’s one-time result. The CSP permits `https://challenges.cloudflare.com` for scripts and frames only when configured. If verification is unavailable, the forms fail closed. Login uses IP and shared daily limits independently.
