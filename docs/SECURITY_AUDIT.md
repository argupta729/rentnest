# RentNest Security Audit and Verification Summary

- **Audit Date**: December 15, 2026
- **Branch / Baseline**: `rentnest/deployment-readiness` from verified `master` (`a81e9958f427277314818729f1cd4554c09c5e86`)
- **Scope**: Application security, privacy hygiene, financial abuse protections, 15-category software testing, and free-tier deployment readiness.

## Summary of Fixes Applied

1. **Removed sequential Contact Us support reference from public responses** (`backend/src/controllers/contactController.js`, `frontend/src/pages/Contact.jsx`): Public `POST /api/contact` responses now return `{ received: true }` (`201` on creation, `200` on idempotent retry) without exposing sequential `contact_submissions.id` values or delivery metadata. Internal IDs remain stored in MySQL and used by `scripts/support.js` and notification emails.
2. **Hardened auth email control-character bounds** (`backend/src/controllers/authController.js`): Enforced `email.length <= 254` and rejected ASCII control characters (`\x00-\x1f\x7f`) prior to regex evaluation in `credentials()`.
3. **Production HTML `Cache-Control: no-cache`** (`backend/src/app.js`): Configured production static serving and SPA fallback to prevent stale HTML caching while allowing Vite-hashed assets to cache cleanly.
4. **Expanded automated test coverage**: Added `tests/unit/core.test.js`, `tests/integration/performance.test.js`, and boundary/NUL-byte checks in `tests/integration/securityPrivacy.test.js`.

## 30-Category Security Audit Matrix

| # | Category | Applicability | Status | Primary Controls & Evidence |
| --- | --- | --- | --- | --- |
| 1 | Broken Access Control | Applicable | Passed | `requireSession`, `requireRole('owner'\|'tenant')`, and ownership SQL predicates (`middleware/session.js`, `propertyRoutes.js`, `inquiryRoutes.js`, `imageRoutes.js`). |
| 2 | IDOR / BOLA | Applicable | Passed | `owner_id = ?`, `tenant_id = ?`, `user_id = ?` scoped in `propertyController.js`, `inquiryController.js`, and `imageController.js`; draft images return `404` to non-owners. |
| 3 | Exposed API Keys | Applicable | Passed | Secrets loaded server-side (`env.js`, `mailConfig.js`, `abuseConfig.js`); `/api/public-config` returns only non-secret flags and `turnstileSiteKey`; Gitleaks and bundle scan clean. |
| 4 | Price Manipulation | Applicable | Passed | `validRent()` enforces `/^\d{1,8}(\.\d{1,2})?$/` and `>= 1`; `typeof body.rent === 'number'`; DB `CHECK (rent > 0)`. |
| 5 | Negative Quantity Exploit | Applicable | Passed | Integer bounds on `bedrooms` (`0..30`), `area_sqft` (`1..1000000`), `page` (`1..10000`), positive IDs (`1..4294967295`), and `CHECK (bytes BETWEEN 1 AND 4194304)`. |
| 6 | Fake Payment | Not Applicable | Not Applicable | RentNest has no payment gateway or checkout workflow. |
| 7 | Coupon and Reward Abuse | Not Applicable | Not Applicable | RentNest has no coupons, referrals, or reward balances. |
| 8 | Privilege Escalation | Applicable | Passed | Registration role allowlist `['tenant', 'owner']` (`authController.js`); `support.js` requires a separate DB operator role; no self-service admin role exists. |
| 9 | Authentication & OTP Bypass | Applicable (Auth) / N/A (OTP) | Fixed | Bcrypt work factor 12 + dummy hash timing equalization; added NUL/control-char check before email regex (`authController.js`). No OTP feature exists. |
| 10 | Prompt Injection | Not Applicable | Not Applicable | RentNest has no LLM or AI prompt execution paths. |
| 11 | Cross-Site Scripting (XSS) | Applicable | Passed | React JSX auto-escaping; zero `dangerouslySetInnerHTML`/`innerHTML` sinks; strict Helmet CSP (`script-src 'self'`, `object-src 'none'`); HTML email escaping (`escapeHtml`). |
| 12 | Malicious File Upload | Applicable | Passed | Owner/CSRF/quota checks before `multer`; magic-byte JPEG/PNG/WebP verification, `sharp` pixel/page bounds, metadata strip & WebP re-encode, `nosniff`. |
| 13 | Environment Variable Exposure | Applicable | Passed | `.env` gitignored; `/.env` and dotfiles return `404` (`app.js`); `frontend/vite.config.js` disables source maps; bundle scan verifies zero secrets. |
| 14 | SQL / NoSQL Injection | Applicable (SQL) | Passed | Parameterized `pool.execute` / `db.execute` queries, `multipleStatements: false`, `sortOrders` allowlist (`propertyController.js`). No NoSQL used. |
| 15 | JWT Vulnerabilities | Applicable | Passed | HS256 pinned (`algorithms: ['HS256']`), `>= 32`-byte secret enforced (`env.js`), `issuer`, `audience`, `exp`, and revocable `jti` checked against MySQL `sessions`. |
| 16 | Rate Limit Bypass & DoS | Applicable | Passed | Per-IP `express-rate-limit`, `16kb` JSON cap (`inflate: false`), `active >= 3` multipart concurrency cap, HTTP timeouts (`server.js`), MySQL `resource_quotas` (`quotas.js`). |
| 17 | Row-Level Security Bypass | Applicable (MySQL) | Passed | MySQL does not use Postgres RLS; row isolation is enforced via server-side parameterized ownership predicates and least-privilege DB role separation. |
| 18 | Predictable Security Tokens | Applicable | Passed | `randomUUID()` for session `jti` / storage keys / lock tokens; `randomBytes(32)` for CSRF tokens; `timingSafeEqual` CSRF comparison (`session.js`). |
| 19 | Cross-Site Request Forgery | Applicable | Passed | `sameOrigin` checks `Origin === APP_ORIGIN`; authenticated writes require `X-CSRF-Token` verified with `timingSafeEqual`; `SameSite=Lax` cookies. |
| 20 | CORS Misconfiguration | Applicable | Passed | Same-origin architecture with no `cors()` middleware; `Access-Control-Allow-Origin` is never emitted (`api.test.js`). |
| 21 | Server-Side Request Forgery | Applicable | Passed | Outbound URLs strictly bounded: Brevo fixed URL (`mailService.js`), Turnstile fixed URL (`challenge.js`), S3 HTTPS-only validated endpoint (`imageStorage.js`), `redirect: 'error'`. |
| 22 | Insecure Session Management | Applicable | Passed | `HttpOnly`, `SameSite=Lax`, production `__Host-rentnest` with `Secure=true`, 8-hour DB-backed expiry, immediate revocation on logout. |
| 23 | OAuth / SSO Vulnerabilities | Not Applicable | Not Applicable | RentNest uses first-party email/password authentication only. |
| 24 | Prototype Pollution | Applicable | Passed | Allowlisted property/contact/auth fields; zero dynamic bracket property assignment on untrusted keys (`__proto__`/`constructor` checked). |
| 25 | ReDoS | Applicable | Passed | Bounded input lengths (`16kb` JSON, field max lengths); non-backtracking regexes across validators, controllers, and mail parser. |
| 26 | WebSocket Hijacking | Not Applicable | Not Applicable | RentNest uses HTTP/JSON only with no WebSocket server. |
| 27 | Server-Side Template Injection | Applicable (Email) | Passed | No runtime template engine; HTML notification uses explicit JS template literals with `escapeHtml()` on every field. |
| 28 | Dependency Vulnerabilities | Applicable | Passed | `npm audit --audit-level=moderate` reports `0` vulnerabilities across all workspace dependencies. |
| 29 | Mass Assignment | Applicable | Passed | Explicit destructuring/allowlists in `authController`, `propertyController`, `inquiryController`, and `contactController`; `owner_id` always derived from `req.user.id`. |
| 30 | Security Misconfiguration | Applicable | Fixed | Fail-closed production flags (`DB_TLS`, Turnstile, S3/disabled storage); fixed Contact Us sequential `id` response exposure and production HTML `no-cache` headers. |

## Remaining Limitations & Deployment Gates

- Live external integrations (Brevo HTTPS, Gmail SMTP, Cloudflare Turnstile, Supabase S3, and hosted Render/MySQL 8.4 TLS) were verified using mocks/local fixtures and are intentionally disabled (`false`/`disabled`) pending provider billing hard-cap verification.
- Local MySQL uses an auto-generated server certificate that fails `verifyIdentity: true` for DNS `localhost`; production requires a CA-signed MySQL certificate matching `DB_HOST`.
- Local Playwright coverage ran on Google Chrome (`159.0.8154.59`); bundled Chromium headless shell, Firefox, and WebKit were not installed in the local browser cache.
