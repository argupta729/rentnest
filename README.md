# RentNest

RentNest is a full-stack rental catalogue and listing management application built with React, Vite, Express, and MySQL-compatible storage. Visitors browse and filter published homes, tenants save shortlists and send rental inquiries, owners manage listings and photo galleries from a private dashboard, and visitors can reach support through a persisted Contact Us workflow backed by a durable email outbox.

**Live demo:** [https://rentnest-myhc.onrender.com](https://rentnest-myhc.onrender.com)

![RentNest homepage with rental search and city links](docs/screenshots/homepage.jpg)

## Key features

- **Public rental catalogue**: Search by title, city, or neighbourhood; filter by property type, monthly rent range, bedrooms, and furnishing; and sort by recency or price with bounded pagination.
- **Tenant workflow**: Create a tenant account, save and manage a shortlist of published homes, and send rental inquiries directly from property detail pages with reply tracking in Inquiry history.
- **Owner workflow**: Create, edit, publish, and unpublish listings; upload, label, reorder, and set cover photos (JPEG, PNG, or WebP converted to metadata-stripped WebP); and reply to tenant inquiries from the Inquiry inbox with counts derived from database records.
- **Contact Us support**: Public support form with field validation, Cloudflare Turnstile verification in production, idempotent submission handling, database persistence, a durable email outbox with bounded retries, and a private operator CLI.
- **Accessibility and security**: Keyboard-navigable layouts across desktop and mobile viewports, bcrypt password hashing, revocable `HttpOnly` cookie sessions (`__Host-rentnest` in production), CSRF and origin checks, parameterized SQL, Helmet CSP headers, database-backed daily quotas, and sanitized error responses.

## Technology stack

- **Frontend**: React 19, React Router 7, Vite 8
- **Backend**: Node.js 24, Express 5, Helmet, Multer, Sharp, Nodemailer, `aws4fetch`
- **Database**: MySQL 8.4 (local/CI) and TiDB Cloud Starter `v8.5.3-serverless` over TLS 1.3 (`mysql2/promise`)
- **Production integrations**: Render Web Service, Cloudflare Turnstile, Brevo HTTPS API, Supabase private S3-compatible object storage, GitHub Actions scheduled workers
- **Testing & QA**: Node test runner (`node --test`), Playwright (Chromium), `@axe-core/playwright`, ESLint, Gitleaks

## Production architecture overview

```mermaid
flowchart LR
    Browser["Browser · React + Vite"]
    Turnstile["Cloudflare Turnstile"]
    Render["Render Web Service · Express API + Static SPA"]
    Session["Session, CSRF & Quota Middleware"]
    DB[("TiDB Cloud Starter · rentnest_db (TLS 1.3)")]
    Photos["Supabase Private S3 · rentnest-photos"]
    MailWorker["GitHub Actions · mail-worker (dispatched ~15m)"]
    CleanWorker["GitHub Actions · image-cleanup-worker (dispatched ~6h)"]
    Scheduler["Cloudflare Workers · Cron Triggers"]
    Brevo["Brevo HTTPS API"]
    Operator["Private Support CLI"]

    Browser -->|"HTTPS same-origin /api · __Host-rentnest cookie"| Render
    Browser -->|"Bot challenge token"| Turnstile
    Render --> Session
    Render -->|"Server-side verification"| Turnstile
    Session -->|"Parameterized SQL + quotas"| DB
    Render -->|"SigV4 private GET/PUT"| Photos
    Scheduler -->|"workflow_dispatch (actions:write PAT)"| MailWorker
    Scheduler -->|"workflow_dispatch (actions:write PAT)"| CleanWorker
    MailWorker -->|"PK + eligibility CAS -> lock_token"| DB
    MailWorker -->|"HTML + plain-text"| Brevo
    CleanWorker -->|"Expired keys + SigV4 DELETE"| Photos
    CleanWorker -->|"Quota + cleanup records"| DB
    Operator -->|"Isolated DB account"| DB
```

For the database ER diagram, outbox retry lifecycle, and security design details, see [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Repository structure

```text
RentNest/
├── frontend/               # React + Vite SPA (components, pages, hooks, services, styles)
├── backend/                # Express API (config, controllers, middleware, routes, services)
├── database/
│   ├── migrations/         # Versioned SQL migrations (001 through 012)
│   ├── seeds/              # Synthetic demo accounts and sample listings
│   └── init-test.sql       # Docker Compose test schema bootstrap
├── tests/
│   ├── unit/               # Pagination, validator, mail, storage, and config unit tests
│   ├── integration/        # API, outbox, abuse controls, performance, and privacy tests
│   └── e2e/                # Playwright Chromium desktop, mobile, and axe suites
├── scripts/                # Dev runner, migrate, support CLI, mail & cleanup workers
├── docs/                   # Architecture, operations, deployment, audit, and screenshots
├── .github/workflows/      # CI verification and scheduled mail/image cleanup workers
├── .env.example            # Safe environment variable template
├── docker-compose.yml      # Local MySQL 8.4 service definition
└── package.json            # Root npm workspace scripts
```

## Screenshots

These screenshots were captured from a running RentNest instance using synthetic accounts, listings, and messages.

<details>
<summary>Catalogue and property details</summary>

![Catalogue with search, filters, and four rental listings](docs/screenshots/catalogue.jpg)

![The Courtyard House listing with rent, furnishing, and amenities](docs/screenshots/property-details.jpg)

![Published listing with thumbnail navigation and a full-size viewing control](docs/screenshots/enhancement-gallery.jpg)

</details>

<details>
<summary>Tenant and owner dashboards</summary>

![Tenant dashboard with a saved home and a link to inquiry history](docs/screenshots/tenant-dashboard.jpg)

![Owner dashboard with publication controls and counts derived from listing and inquiry records](docs/screenshots/owner-dashboard.jpg)

![Owner form showing reordered gallery photos and cover controls](docs/screenshots/enhancement-owner-photos.jpg)

</details>

<details>
<summary>Rental inquiry and reply</summary>

![Owner inbox with a viewing request and a reply form](docs/screenshots/owner-inquiry.jpg)

![Tenant inquiry history showing the original request and the owner's reply](docs/screenshots/tenant-inquiry.jpg)

</details>

<details>
<summary>About, FAQ, Contact Us, and footer</summary>

![About RentNest with the editorial introduction and links](docs/screenshots/enhancement-about.jpg)

![Home page and expanded footer with property and support links](docs/screenshots/enhancement-home-footer.jpg)

![Frequently asked questions grouped by tenant, owner and account topics](docs/screenshots/enhancement-faq.jpg)

![Contact form with support topics and message fields](docs/screenshots/enhancement-contact.jpg)

</details>

## Installation and local setup

Prerequisites: **Node.js 24**, **npm**, and **Docker with Compose** (or a local MySQL 8.4 instance on loopback port `3307`).

```sh
npm ci --ignore-scripts
npm run setup
npm run dev
```

`npm run setup` performs four steps:
1. Creates a local `.env` from [.env.example](.env.example) with randomly generated local credentials (`npm run env`).
2. Starts the MySQL 8.4 service on loopback `127.0.0.1:3307` (`npm run db:up`), creating `rentnest_db` and `rentnest_test`.
3. Applies all database migrations (`npm run migrate`).
4. Seeds synthetic demo accounts and listings (`npm run seed`, disabled in production).

Open `http://127.0.0.1:5174` in your browser. The Express API listens on `127.0.0.1:5002` and Vite proxies `/api` requests to it.

If you are using a local native MySQL 8.4 instance on port `3307` instead of Docker:

```sh
npm run env
npm run migrate
npm run seed
npm run dev
```

### Demo accounts

- **Owner**: `owner@rentnest.example`
- **Tenant**: `tenant@rentnest.example`
- **Password**: Read `DEMO_PASSWORD` from your local `.env` file.

## Environment configuration

Copy or generate `.env` from [.env.example](.env.example). Core settings include:

- **Application**: `NODE_ENV`, `HOST`, `PORT`, `APP_ORIGIN`, `JWT_SECRET`, `TRUST_PROXY_HOPS`
- **Database**: `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_TEST_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_TLS`, `DB_CA_FILE`, `DB_CONNECT_TIMEOUT_MS`
- **Contact Us email delivery**: `MAIL_ENABLED`, `MAIL_TRANSPORT`, `CONTACT_RECIPIENT_EMAIL`, `MAIL_FROM`, `BREVO_API_KEY`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`
- **Property image storage**: `IMAGE_STORAGE_DRIVER`, `IMAGE_STORAGE_DIR`, `IMAGE_MAX_COUNT`, `IMAGE_MAX_MIB`, `IMAGE_MAX_DIMENSION`, `IMAGE_S3_*`
- **Abuse & bot controls**: `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY`, `REGISTRATION_ENABLED`, `CONTACT_ENABLED`, `IMAGE_UPLOAD_ENABLED`, `MAINTENANCE_MODE`

Contact Us works with mail disabled. When enabled, `npm run mail:process` delivers notifications using SMTP or Brevo HTTPS within a shared daily attempt budget (`DAILY_EMAIL_LIMIT=30`). Public registration and contact forms require Turnstile in production. See [docs/OPERATIONS.md](docs/OPERATIONS.md) for setup, quotas, and emergency controls.

## Running checks and tests

```sh
npm run lint
npm run build
npm test
npx playwright install chromium
npm run test:e2e
npm audit --audit-level=moderate
npm run verify:tree
```

If an installed Chrome browser is already available locally, you can run `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e`. Integration and browser suites run exclusively against `rentnest_test`. Continuous integration in [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs secret scanning (Gitleaks), lint, build, `npm audit`, isolated MySQL integration tests, and Playwright Chromium accessibility checks.

### Operational commands

```sh
npm run mail:process                  # Process due Contact Us outbox notifications
npm run images:clean                  # Remove expired orphaned images from storage
npm run support -- list               # List open support submissions (operator DB role)
npm run support -- show 123           # Inspect submission and email delivery status
npm run support -- mail-status        # View pending/failed outbox items
npm run support -- retry-mail 123     # Re-queue a failed notification for delivery
npm run support -- resolve 123        # Mark an open submission as resolved
```

## Deployment and free-tier limitations

- **Render Web Service**: Build with `npm ci --include=dev --ignore-scripts && npm run build` (`vite` is a frontend devDependency needed even when `NODE_ENV=production`) and start with `npm start`. Free Render instances spin down after inactivity, causing cold-start latency on the first request and resetting per-process `express-rate-limit` counters; persistent `resource_quotas` and queued mail/cleanup state remain in `rentnest_db`.
- **Database**: Hosted on TiDB Cloud Starter (`v8.5.3-serverless`, AWS Singapore) with a `$0` monthly spending limit, TLS 1.3 verification, and separate migrator, least-privilege web runtime, support operator, mail worker, and image cleanup worker accounts. `SET GLOBAL tidb_enable_check_constraint = ON` is enabled before migrations.
- **Scheduled workers**: [`.github/workflows/mail-worker.yml`](.github/workflows/mail-worker.yml) and [`.github/workflows/image-cleanup-worker.yml`](.github/workflows/image-cleanup-worker.yml) run on `master` via `workflow_dispatch` using standard public-repo `ubuntu-latest` runners and dedicated worker database accounts over verified TLS, triggered by a **Cloudflare Workers Cron Trigger** (`7,22,37,52 * * * *` and `17 */6 * * *`) using a repository-scoped fine-grained GitHub PAT (`actions: write` only). Both workflows remain gated behind `PRODUCTION_WORKERS_ENABLED=true` and require matching `IMAGE_S3_*` settings; forks or private-only databases must adapt the repository/port/host settings or use a private scheduler. See [docs/OPERATIONS.md](docs/OPERATIONS.md) for PAT renewal and emergency shutdown steps.
- **Billing protection**: Application quotas cap RentNest operations (up to 30 email attempts/day, 150 image deletes/day, 128 MiB managed storage), but application quotas are not universal provider billing caps. Keep provider-level spending limits or free-tier suspension controls verified independently for Render, TiDB, Brevo, Supabase, and Cloudflare.

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md), [docs/OPERATIONS.md](docs/OPERATIONS.md), and [docs/RELEASE_CHECKLIST.md](docs/RELEASE_CHECKLIST.md) for detailed configuration steps and pre-release gates.

## Maintainer and contributions

**Aryan Gupta — Lead Developer & Project Maintainer**
- GitHub: [github.com/argupta729](https://github.com/argupta729)
- Responsibilities: Full-stack development, application architecture, MySQL/TiDB database integration, inquiry and gallery workflows, Contact Us email delivery, security hardening, automated testing, repository restructuring, and release engineering.

RentNest originated as a collaborative project before Aryan Gupta's independent full-stack redevelopment and integration. The project owner confirmed permission to adapt and publish the original team code and assets on December 11, 2026. Original team contributions are preserved in the referenced history:
- **Divyanshi Tailor** — original team contributor, including navigation, landing page, and listing interface contributions.
- **Garima** — original team contributor, including property workflows, catalogue, dashboard, API, and database contributions.
- Original reference commits: [4705be7](https://github.com/divyanshitailor/intern_nw/commit/4705be7), [2b535c6](https://github.com/divyanshitailor/intern_nw/commit/2b535c6), [3267e9e](https://github.com/divyanshitailor/intern_nw/commit/3267e9e), and [99b01af](https://github.com/divyanshitailor/intern_nw/commit/99b01af).

Sample listing photos in `frontend/public/homes/` are provided under the [Unsplash License](https://unsplash.com/license): [hero](https://images.unsplash.com/photo-1600607687939-ce8a6c25118c), [courtyard](https://images.unsplash.com/photo-1600210492486-724fe5c67fb0), [lightwell](https://images.unsplash.com/photo-1600566753190-17f0baa2a6c3), [studio](https://images.unsplash.com/photo-1616486338812-3dadae4b4ace), and [terrace](https://images.unsplash.com/photo-1600607687920-4e2a09cf159d).
