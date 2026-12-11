# Architecture

React routes use a same-origin JSON API. Express routes delegate to controllers and a MySQL promise pool. CSRF checks bind writes to the configured origin and authenticated session. Separate local and integration databases share versioned migrations.
