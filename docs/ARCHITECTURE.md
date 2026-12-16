# RentNest Architecture

RentNest is a full-stack rental catalogue, inquiry, and listing management application built with React, Vite, Express, and MySQL 8.4.

## System overview

```mermaid
flowchart LR
    Browser["Browser · React + Vite"]
    API["Express API · Routes & Controllers"]
    Auth["Session, CSRF & Role Middleware"]
    DB[("MySQL 8.4 / TiDB")]
    Outbox["Contact Email Outbox Worker"]
    SMTP["Brevo HTTPS API / SMTP"]
    Photos["Private Image Storage · Local or S3"]
    Operator["Support CLI"]

    Browser -->|"Same-origin /api · HttpOnly cookie + CSRF"| API
    API --> Auth
    API -->|"Parameterized queries"| DB
    Auth -->|"Revocable session lookup"| DB
    API -->|"Normalized WebP"| Photos
    API -->|"Transactional outbox insert"| DB
    Outbox -->|"PK + eligibility CAS -> lock_token"| DB
    Outbox -->|"HTML + plain-text email"| SMTP
    Operator -->|"Separate DB role"| DB
```

## Repository structure

```text
RentNest/
├── frontend/
│   ├── public/              # Static favicon and synthetic sample home photos
│   └── src/
│       ├── components/      # Shared UI, navbar, footer, gallery, and photo editor
│       ├── hooks/           # Session context and resource fetching hooks
│       ├── pages/           # Public pages, dashboards, and forms
│       ├── services/        # Same-origin API client
│       ├── styles/          # Editorial ivory and forest-green stylesheet
│       └── utils/           # Currency formatting and listing constants
├── backend/
│   └── src/
│       ├── config/          # Environment, MySQL pool, image, and mail config
│       ├── controllers/     # Request handlers and allowlisted serializers
│       ├── middleware/      # Session, CSRF, origin, and role checks
│       ├── routes/          # Express route definitions and rate limiters
│       ├── services/        # Outbox, SMTP mailer, image storage, transactions
│       ├── utils/           # Pagination and positive-ID helpers
│       └── validators/      # Contact submission validation
├── database/
│   ├── migrations/          # Versioned SQL migrations (001 through 012)
│   ├── seeds/               # Synthetic demo accounts and sample listings
│   └── init-test.sql        # Docker Compose test schema bootstrap
├── tests/
│   ├── integration/         # API, email outbox, and security/privacy tests
│   └── e2e/                 # Playwright Chromium desktop, mobile, and axe tests
├── scripts/                 # Dev runner, migrate, support CLI, mail worker, checks
└── docs/                    # Architecture, operations, deployment, screenshots
```

## Database schema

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
    CONTACT_SUBMISSIONS ||--o| CONTACT_EMAIL_OUTBOX : queues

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
    CONTACT_SUBMISSIONS {
        bigint id PK
        char request_key UK
        varchar sender_name
        varchar email
        enum category
        enum status
    }
    CONTACT_EMAIL_OUTBOX {
        bigint id PK
        bigint submission_id UK,FK
        enum status
        int attempt_count
        datetime next_attempt_at
        datetime sent_at
        varchar last_error_code
    }
```

## Contact Us email outbox design

Contact Us submissions are distinct from tenant-to-owner rental inquiries (`/api/inquiries`):

1. `POST /api/contact` validates the configured `Origin`, IP rate limit, UUIDv4 `Idempotency-Key`, honeypot field, and single-line/body constraints (blocking CR/LF and ASCII control characters).
2. Within a single database transaction, the backend inserts the submission into `contact_submissions` and a matching `'pending'` row into `contact_email_outbox` (`submission_id` unique foreign key).
3. Duplicate retries with the same `Idempotency-Key` and payload hash return `200` (`{ received: true }`) without exposing sequential database IDs or creating duplicate outbox records or duplicate emails. Internal submission references remain in MySQL, the support CLI, and notification emails.
4. The scheduled worker selects candidate IDs matching the eligibility predicate (`pending` due or stale unstarted `processing`, below `max_attempts`), then runs an atomic per-row `UPDATE` matching `id` and that eligibility predicate to assign `status = 'processing'` and a unique `lock_token`. Later delivery-start, retry, and completion updates fence ownership with `WHERE id = ? AND lock_token = ?`. Public requests never call an email provider.
5. Before every provider request, the worker reserves an application-wide attempt and records the start. Accepted deliveries transition to `'sent'`. Definite transient failures use exponential backoff and stop by the fifth attempt. Unknown outcomes enter a terminal state for operator reconciliation.
6. Provider errors and recipient addresses stay on the server. An interrupted worker recovers unstarted claims, and previously started ambiguous deliveries require operator review.

## Security and privacy controls

- **Authentication**: Passwords hashed with bcrypt (`workFactor = 12`). Sessions use HS256 JWTs stored in `HttpOnly`, `SameSite=Lax` cookies (`__Host-rentnest` in production with `Secure=true`) backed by revocable records in `sessions`.
- **Browser session check**: `GET /api/auth/status` returns `{ authenticated: false }` with `200` on anonymous visits to avoid unnecessary `401` console noise, while `GET /api/auth/session` continues enforcing `401` for protected API checks.
- **Authorization & CSRF**: State-changing requests verify `Origin` against `APP_ORIGIN` and validate `X-CSRF-Token` via `crypto.timingSafeEqual`. Role (`owner` / `tenant`) and listing ownership are enforced server-side on every protected read and write.
- **Response & bundle hygiene**: Allowlisted serializers strip internal columns. Production Vite builds disable source maps (`sourcemap: false`). Express blocks dotfile segments (`/.env`, `/.git`), enforces Helmet CSP (`frame-ancestors 'none'`, `object-src 'none'`, `style-src 'self'`), attaches `X-Request-Id` correlation headers, and returns sanitized errors without stack traces.
- **Image upload pipeline**: Requires session, owner role, CSRF, and listing ownership before multipart parsing. Files are verified by byte signature and dimensions, stripped of metadata, and re-encoded as WebP under private storage keys.


## Resource and failure boundaries

The API layers per-process IP throttles with database-backed, application-wide UTC budgets. `resource_quotas` stores one row per resource. The worker reserves an email attempt and sets its delivery-start marker in the same transaction before invoking a provider. An ambiguous SMTP DATA result or HTTPS response stops retries and requires operator reconciliation. `managed_image_objects` accounts for encoded bytes before upload, including staging. Confirmation of deletion releases capacity. Read budgets charge the known size or a conservative legacy bound before object retrieval. MySQL or quota failure stops costly external operations. See [operations](OPERATIONS.md) for exact limits and switches.
