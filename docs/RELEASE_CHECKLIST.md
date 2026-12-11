# RentNest release checklist

The verified baseline remains `f21fe81` on `rentnest/placement-mvp`. The additional product work is on `rentnest/product-refinement`.

## Verified locally

| Approved requirement | Evidence |
| --- | --- |
| Independent MySQL and reproducible setup | Docker Engine 29.9.3 and Compose v5.7.1 ran project `rentnest-qa-3308`, with MySQL 8.4.13 on loopback port 3308 and a dedicated volume. Both schemas applied four migrations. Repeated migrations and seeding left two synthetic accounts and four listings in the Docker development schema. Four foreign keys were verified. The workspace-local instance on 3307 stayed online. |
| Public catalogue | Docker-backed API and browser checks covered search, city and type filters, bounded pagination, detail, empty results, unavailable listings, and recovery from a failed request. |
| Authentication and authorization | Integration tests checked registration, normalized duplicate emails, role allowlists, invalid sessions, session restoration and expiry, CSRF and origin checks, rate limiting, and replay after logout. Browser tests exercised the signup, sign-in and sign-out flow. |
| Owner listing lifecycle | Browser and API checks covered create, edit, publish and unpublish. The API denied cross-owner reads and writes and preserved unpublished status when an edit omitted publication. |
| Tenant saved homes | Browser and API checks covered save, unsave, duplicate saves, separate tenant accounts, and hiding unpublished homes. The catalogue waits for saved state before offering its save controls. |
| Responsive pages and forms | Chrome reviewed 15 page states at both desktop and emulated mobile sizes, including both roles, protected-route redirects, the listing forms and missing routes. The suite checked headings, horizontal overflow, keyboard navigation and axe WCAG A/AA rules. |
| Release hygiene and attribution | Fresh installs, lint, build, 10 API tests, 5 Playwright tests, and the redacted release-tree Gitleaks scan passed. Both npm audits returned zero advisories. The README credits Divyanshi Tailor and Garima, links the original commit IDs, records confirmed reuse permission and documents the photo license. |

The browser run used a clean snapshot inside the workspace and separate API and frontend ports 5082 and 5184. A separate source snapshot avoids Vite's project lock while the regular demo is running. Playwright supports these alternate ports through `RENTNEST_E2E_API_PORT` and `RENTNEST_E2E_WEB_PORT`.

## Product refinement verification

- [x] Upgraded the existing Docker QA schemas and ran all six migrations on a fresh Docker MySQL instance. Repeatable seeding produced four synthetic property-feature rows and zero inquiries. MySQL reported seven foreign keys.
- [x] Applied the two additive migrations to the workspace-local database on port 3307. Existing account, listing, saved-home and session records compared identically before and after. The running demo passed readiness and the furnishing-filter smoke check.
- [x] Passed 13 real MySQL API tests, including filter combinations and sort order, private pagination, duplicate inquiry concurrency, cross-owner and cross-tenant denial, CSRF, and reply visibility after unpublishing.
- [x] Passed five Chrome tests and checked 20 page states on each of desktop and mobile. The real workflow exercised listing attributes, advanced filters, saves, an inquiry, an owner reply and tenant history. Axe checks included the inquiry and reply forms.
- [x] Verified lint, build, both zero-finding dependency audits, and a redacted scan of the release tree.

## Release gates

- [x] Verify the approved MVP against fresh Docker data, including the browser flow and permission boundaries.
- [x] Review the active tree for committed credentials and vendored packages. Keep the local and QA environment files outside Git.
- [ ] Confirm any hosted deployment that ever used the historical values has rotated them. RentNest commit `d7cef4a` contains the previous signing key. The team reference contains a signing fallback, populated configuration examples and SQL dump password hashes. The local key differs from those historical values. A generic history scan raised no findings, but targeted inspection confirmed these exposures. Hosted usage remains unverified.
- [ ] Obtain approval to push the reviewed branch to `argupta729/rentnest`. Verify the GitHub-hosted Linux workflow after publication.
- [ ] Obtain deployment approval. Provision production secrets and private, TLS-enabled MySQL with separate migration and runtime accounts. Have a backup and rollback build ready.
- [ ] On staging, verify HTTPS, secure cookie behavior, direct SPA links, readiness, the owner-to-tenant flow and rollback procedures. Check Safari or a physical mobile device before broad release if those are target environments.

Inquiries support one tenant message and one owner reply per property. Chromium results cover a desktop viewport and mobile emulation.
