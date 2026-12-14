# Architecture

React routes use a same-origin JSON API. Express routes delegate to controllers and a MySQL promise pool. CSRF checks bind writes to the configured origin and authenticated session. Separate local and integration databases share versioned migrations.

Contact writes validate the configured origin, apply an IP rate limit, and use a random idempotency key. MySQL stores the request and state. A separate database operator runs the support CLI, with no application route to read submissions.

Gallery updates check session, owner, CSRF and listing ownership before parsing multipart data. The application validates byte signatures and dimensions, then re-encodes still images as WebP. MySQL stores order and private storage keys. A revision check prevents lost updates. A durable cleanup queue tracks staged files and files removed after a commit. Local files stay under the ignored runtime directory. Production can enable the private S3-compatible adapter.
