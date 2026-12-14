# RentNest

RentNest is a full-stack rental catalogue and listing management application built with React, Vite, Express, and MySQL. Visitors browse and filter published homes, tenants save shortlists and send rental inquiries, owners manage listings and photo galleries from a private dashboard, and visitors can reach support through a persisted Contact Us workflow with durable email notifications.

![RentNest homepage with rental search and city links](docs/screenshots/homepage.jpg)

## Key features

- **Public rental catalogue**: Search by title, city, or neighbourhood; filter by property type, monthly rent range, bedrooms, and furnishing; and sort by recency or price.
- **Tenant workflow**: Create a tenant account, save and manage a shortlist of published homes, and send rental inquiries directly from property detail pages with reply tracking in Inquiry history.
- **Owner workflow**: Create, edit, publish, and unpublish listings; upload, label, reorder, and set cover photos (JPEG, PNG, or WebP converted to stripped WebP); and reply to tenant inquiries from the Inquiry inbox with counts derived from database records.
- **Contact Us support**: Public support form with field validation, idempotent submission handling, MySQL persistence, a durable email outbox with bounded retries, and a private operator CLI.
- **Accessibility and security**: Keyboard-navigable layouts across desktop and mobile viewports, bcrypt password hashing, revocable `HttpOnly` cookie sessions, CSRF and origin checks, parameterized SQL, Helmet CSP headers, and sanitized error responses.

## Technology stack

- **Frontend**: React 19, React Router 7, Vite 8
- **Backend**: Node.js 24, Express 5, Helmet, Multer, Sharp, Nodemailer
- **Database**: MySQL 8.4 (`mysql2/promise`)
- **Testing & QA**: Node test runner (`node --test`), Playwright (Chromium), `@axe-core/playwright`, ESLint

## Architecture overview

```mermaid
flowchart LR
    Browser["Browser · React + Vite"]
    API["Express API · Routes & Controllers"]
    Session["Session, CSRF & Role Middleware"]
    DB[("MySQL 8.4")]
    Outbox["Contact Email Outbox"]
    SMTP["Configurable SMTP Provider"]
    Photos["Private Storage · Local or S3"]
    Operator["Support CLI"]

    Browser -->|"Same-origin /api · HttpOnly cookie"| API
    API --> Session
    API -->|"Parameterized queries"| DB
    Session -->|"Revocable session lookup"| DB
    API -->|"Normalized WebP"| Photos
    API -->|"Transactional queue insert"| DB
    Outbox -->|"FOR UPDATE SKIP LOCKED"| DB
    Outbox -->|"HTML + plain-text"| SMTP
    Operator -->|"Separate DB role"| DB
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
│   ├── integration/        # API, Contact Us email outbox, and security/privacy tests
│   └── e2e/                # Playwright Chromium desktop, mobile, and axe suites
├── scripts/                # Setup, dev runner, migration, support CLI, and mail worker
├── docs/                   # Architecture, operations, deployment, and screenshots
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
- **Database**: `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_TEST_NAME`, `DB_USER`, `DB_PASSWORD`, `DB_TLS`, `DB_CA_FILE`
- **Contact Us email delivery**: `MAIL_ENABLED`, `CONTACT_RECIPIENT_EMAIL`, `MAIL_FROM`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`
- **Property image storage**: `IMAGE_STORAGE_DRIVER`, `IMAGE_STORAGE_DIR`, `IMAGE_MAX_COUNT`, `IMAGE_MAX_MIB`, `IMAGE_MAX_DIMENSION`, `IMAGE_S3_*`

Contact Us works with mail disabled. When enabled, the scheduled worker delivers notifications using SMTP or Brevo HTTPS within a shared daily attempt budget. Public registration and contact forms require Turnstile in production. See [operations](docs/OPERATIONS.md) for setup, quotas and emergency controls.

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

If an installed Chrome browser is already available locally, you can run `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e`. Integration and browser suites run exclusively against `rentnest_test`.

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

## Deployment prerequisites

See the [release checklist](docs/RELEASE_CHECKLIST.md) for local verification and open deployment gates.

Production deployment requires HTTPS (`APP_ORIGIN`), a `JWT_SECRET` of at least 32 bytes, private MySQL 8.4 with `DB_TLS=true`, a private S3-compatible bucket if image uploads are enabled, and optional SMTP or HTTPS email configuration. Never reuse historical credentials from initial commit `d7cef4a` or early team configuration examples in any deployed environment. See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the full production guide.

## Maintainer and contributions

**Aryan Gupta — Lead Developer & Project Maintainer**
- GitHub: [github.com/argupta729](https://github.com/argupta729)
- Responsibilities: Full-stack development, application architecture, MySQL database integration, inquiry and gallery workflows, Contact Us email delivery, security hardening, automated testing, repository restructuring, and release engineering.

RentNest originated as a collaborative project before Aryan Gupta's independent full-stack redevelopment and integration. The project owner confirmed permission to adapt and publish the original team code and assets on December 11, 2026. Original team contributions are preserved in the referenced history:
- **Divyanshi Tailor** — original team contributor, including navigation, landing page, and listing interface contributions.
- **Garima** — original team contributor, including property workflows, catalogue, dashboard, API, and database contributions.
- Original reference commits: [4705be7](https://github.com/divyanshitailor/intern_nw/commit/4705be7), [2b535c6](https://github.com/divyanshitailor/intern_nw/commit/2b535c6), [3267e9e](https://github.com/divyanshitailor/intern_nw/commit/3267e9e), and [99b01af](https://github.com/divyanshitailor/intern_nw/commit/99b01af).

Sample listing photos in `frontend/public/homes/` are provided under the [Unsplash License](https://unsplash.com/license): [hero](https://images.unsplash.com/photo-1600607687939-ce8a6c25118c), [courtyard](https://images.unsplash.com/photo-1600210492486-724fe5c67fb0), [lightwell](https://images.unsplash.com/photo-1600566753190-17f0baa2a6c3), [studio](https://images.unsplash.com/photo-1616486338812-3dadae4b4ace), and [terrace](https://images.unsplash.com/photo-1600607687920-4e2a09cf159d).
