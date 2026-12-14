# RentNest

RentNest is a rental catalogue and listing manager. Visitors search published homes by title, city or neighbourhood and filter by rent, bedrooms, property type and furnishing. Tenants save homes and send rental inquiries. Owners manage listings and photo galleries, see listing and inquiry counts, and reply through a private inbox. The public site includes About Us, FAQs, and a contact form that stores support submissions.

![RentNest homepage with rental search and city links](docs/screenshots/homepage.jpg)

## Screenshots

These views were captured from a running RentNest instance using synthetic listings, accounts, and messages.

<details>
<summary>Catalogue and property details</summary>

![Catalogue with search, filters, and four rental listings](docs/screenshots/catalogue.jpg)

![The Courtyard House listing with rent, furnishing, and amenities](docs/screenshots/property-details.jpg)

</details>

<details>
<summary>Tenant and owner dashboards</summary>

![Tenant dashboard with a saved home and a link to inquiry history](docs/screenshots/tenant-dashboard.jpg)

![Owner dashboard with publication controls and counts derived from listing and inquiry records](docs/screenshots/owner-dashboard.jpg)

</details>

<details>
<summary>Rental inquiry and reply</summary>

![Owner inbox with a viewing request and a reply form](docs/screenshots/owner-inquiry.jpg)

![Tenant inquiry history showing the original request and the owner's reply](docs/screenshots/tenant-inquiry.jpg)

</details>

<details>
<summary>About, support and public navigation</summary>

![About RentNest with the editorial introduction and links](docs/screenshots/enhancement-about.jpg)

![Home page and expanded footer with property and support links](docs/screenshots/enhancement-home-footer.jpg)

![Frequently asked questions grouped by tenant, owner and account topics](docs/screenshots/enhancement-faq.jpg)

![Contact form with support topics and message fields](docs/screenshots/enhancement-contact.jpg)

</details>

<details>
<summary>Listing photo editor and tenant gallery</summary>

![Owner form showing reordered gallery photos and cover controls](docs/screenshots/enhancement-owner-photos.jpg)

![Published listing with thumbnail navigation and a full-size viewing control](docs/screenshots/enhancement-gallery.jpg)

</details>

## Run locally

Install Node.js 24, npm and Docker with Compose. Use `http://127.0.0.1:5174` in the browser. The API binds to loopback on port 5002 and MySQL binds to loopback on 3307.

```sh
npm ci --ignore-scripts
npm ci --prefix rentnest-frontend --ignore-scripts
npm run setup
npm run dev
```

`npm run setup` creates an ignored `.env`, starts the project-scoped `rentnest-placement` MySQL 8.4 service, migrates `rentnest_db`, and adds synthetic listings. The Compose initializer creates `rentnest_test` in the same dedicated local server. Running setup again retains the local credentials and data. To reuse the workspace-local native MySQL instance, run `npm run env`, `npm run migrate`, `npm run seed`, and `npm run dev` with the native instance running on 3307.

### Demo

- Open **Find a home**, try the rent and furnishing filters, and sort by price.
- Sign in with `owner@rentnest.example` to manage listings and set furnishing and amenities.
- Sign in as `tenant@rentnest.example` in a separate browser session. Save a published listing and send an inquiry from its detail page. Reply from the owner's **Inquiry inbox**, then check the tenant's **Inquiry history**.

Both synthetic demo accounts use the generated `DEMO_PASSWORD` in the local `.env`. Read it locally when signing in. Use separate accounts for owner and tenant during testing. The seed command is disabled in production.

## Architecture

```mermaid
flowchart LR
    Browser["Browser · React + Vite"]
    API["Express · routes and controllers"]
    Session["Session, CSRF and role checks"]
    DB[("MySQL 8.4")]
    Browser -->|"Same-origin /api · session cookie"| API
    API --> Session
    API -->|"Parameterized queries"| DB
    Session -->|"Revocable session lookup"| DB
    API -->|"Normalized WebP"| Photos["Private storage · local or S3"]
    Operator["Support CLI"] -->|"Separate database role"| DB
```

```mermaid
erDiagram
    USERS ||--o{ PROPERTIES : owns
    USERS ||--o{ SAVED_PROPERTIES : saves
    PROPERTIES ||--o{ SAVED_PROPERTIES : appears_in
    USERS ||--o{ SESSIONS : authenticates
    PROPERTIES ||--o| PROPERTY_FEATURES : describes
    PROPERTIES ||--o{ INQUIRIES : receives
    PROPERTIES ||--o{ PROPERTY_IMAGES : has
    USERS ||--o{ INQUIRIES : sends
    USERS {
        int id PK
        varchar email UK
        enum role
    }
    PROPERTIES {
        int id PK
        int owner_id FK
        decimal rent
        boolean published
    }
    SAVED_PROPERTIES {
        int user_id PK,FK
        int property_id PK,FK
    }
    SESSIONS {
        char id PK
        int user_id FK
        timestamp expires_at
    }
    PROPERTY_FEATURES {
        int property_id PK,FK
        enum furnishing
        json amenities
    }
    PROPERTY_IMAGES {
        int id PK
        int property_id FK
        char storage_key UK
        varchar alt_text
        int display_order
    }
    CONTACT_SUBMISSIONS {
        bigint id PK
        char request_key UK
        varchar sender_name
        varchar email
        enum category
        enum status
    }
    PROPERTY_IMAGE_CLEANUP {
        char storage_key PK
        datetime delete_after
    }
    INQUIRIES {
        int id PK
        int property_id FK
        int tenant_id FK
        varchar message
        varchar reply
        timestamp replied_at
    }
```

Public reads use `GET /api/properties` and `GET /api/properties/:id`. The catalogue supports `q`, `city`, `property_type`, `min_rent`, `max_rent`, `bedrooms`, `furnishing`, `page` and `sort` (`newest`, `price_asc`, `price_desc`). Auth routes are under `/api/auth`.

Owners use `/api/properties/mine` and listing write routes. Tenants use `/api/properties/saved` and `/api/properties/saved/:id`. The saved-status lookup is scoped to the signed-in tenant and accepts up to 12 listing IDs. Private lists are paginated.

`GET /api/inquiries` returns only the signed-in owner's inbox or the signed-in tenant's history. A tenant can send one inquiry per published property via `POST /api/inquiries/property/:propertyId`. Its listing owner can send one reply via `POST /api/inquiries/:id/reply`. Unpublishing a property keeps existing inquiries available to their participants. Cookie-authenticated writes require the configured `Origin` and the per-session `X-CSRF-Token`.

Migrations `005` and `006` add the features and inquiry tables without replacing existing listing rows. Furnishing remains unspecified for older listings until an owner sets it. The inquiry table enforces unique property and tenant pairs and foreign keys to both records.

Migrations `007` through `009` add contact submissions, ordered gallery images and a durable image cleanup queue. A contact submission can be sent by a visitor and does not need a user record. Existing property image URLs remain a fallback. See [support and photograph operations](docs/ENHANCEMENT_OPERATIONS.md) for API contracts, upload limits, local and S3 storage, and the operator CLI.

## Security

- Passwords are hashed with bcrypt. Sessions use an HttpOnly cookie and can be revoked on logout. Production requires HTTPS, uses a Secure cookie, and verifies the MySQL TLS certificate.
- The API checks session, role, and listing ownership on protected actions. Tenant saves and inquiry history are scoped to the signed-in tenant. Owners can read and reply to inquiries for their own listings.
- Writes check the request origin and, for authenticated actions, the session's CSRF token. Login and write routes have rate limits, and SQL values are parameterized.
- Photographs require ownership before upload parsing. The server validates raster signatures and dimensions, re-encodes images and keeps draft photos private. Support submissions have no public read endpoint.

## Verification

```sh
npm run lint
npm run build
npm test
npx playwright install chromium
npm run test:e2e
npm audit --audit-level=moderate
npm audit --prefix rentnest-frontend --audit-level=moderate
```

Use `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e` with an installed Chrome browser. Playwright starts its own servers on 5002 and 5174 against `rentnest_test`. Use a separate checkout and alternate QA ports if your RentNest demo is already running. The tests use synthetic accounts and cover the owner and tenant flow, private inquiries, contact persistence, photo uploads, mobile navigation and keyboard access. CI installs from both lockfiles, creates a fresh database, and runs the API and browser suites plus a redacted scan of the release tree.

See the [release checklist](docs/RELEASE_CHECKLIST.md) for Docker QA evidence and remaining release gates.

## Production deployment

1. Provision a separate MySQL 8.4 database on private networking. Use a migration account for DDL and a runtime account with only the required data access. Avoid granting production access to `rentnest_test`.
2. Set `NODE_ENV=production`, the exact HTTPS `APP_ORIGIN`, and a new `JWT_SECRET` of at least 32 bytes. Set `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD`, and `DB_TLS=true`. Use `DB_CA_FILE` when the database uses a private CA. Store secrets in the deployment environment.
3. Install both dependency trees with `npm ci --ignore-scripts` and `npm ci --prefix rentnest-frontend --include=dev --ignore-scripts`. Run `npm run build`, then run `npm run migrate` with the migration account. Start the API with `npm start` using the runtime account. Express serves the built frontend and API from the same origin.
4. Put the app behind a trusted HTTPS reverse proxy. Bind to loopback if the proxy runs on the same host. Set `HOST=0.0.0.0` only when the hosting network requires it, with network controls that restrict direct access. Set `TRUST_PROXY_HOPS` to the exact trusted hop count and configure the edge to strip untrusted forwarded headers. Check `/api/ready` before directing traffic to a new deployment.
5. Set up a private object bucket to enable production uploads and schedule the image cleanup command. Provision separate support operator credentials only if you need the support CLI.
6. Smoke-test deep links, sign-in and listing writes over HTTPS. Back up MySQL before release. Keep the prior build available for rollback and plan any database restore separately.

The first RentNest commit contains a prior JWT signing secret. The local replacement was generated independently. If any hosted service still uses the old signing key or credentials from team configuration examples, rotate those values in the host and invalidate existing sessions. Treat older clones and history as potentially containing those values.

## Credits

RentNest began as a collaborative project. Divyanshi Tailor’s navigation, landing page and listing form work informed the adapted UI. Garima’s property catalogue, detail and dashboard work, API and schema informed the integrated workflows. See the original contributions at commits [4705be7](https://github.com/divyanshitailor/intern_nw/commit/4705be7), [2b535c6](https://github.com/divyanshitailor/intern_nw/commit/2b535c6), [3267e9e](https://github.com/divyanshitailor/intern_nw/commit/3267e9e), and [99b01af](https://github.com/divyanshitailor/intern_nw/commit/99b01af). The original histories remain intact. The project owner confirmed permission to adapt and publish the team code and assets in this repository on December 11, 2026.

The enhancement phase adapted the team reference’s public-page structure and photo-management ideas. RentNest uses its own persisted contact form, photo ordering and authorization.

The verified MVP baseline is `f21fe81`. The refinement in `566ceb5` added inquiries and replies, furnishing and amenities, advanced catalogue filters, paginated dashboards, and owner statistics backed by database records.

Local photos illustrate synthetic listings and are provided under the [Unsplash License](https://unsplash.com/license). Sources are [hero](https://images.unsplash.com/photo-1600607687939-ce8a6c25118c), [courtyard](https://images.unsplash.com/photo-1600210492486-724fe5c67fb0), [lightwell](https://images.unsplash.com/photo-1600566753190-17f0baa2a6c3), [studio](https://images.unsplash.com/photo-1616486338812-3dadae4b4ace), and [terrace](https://images.unsplash.com/photo-1600607687920-4e2a09cf159d).
