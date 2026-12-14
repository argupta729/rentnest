# Support and photograph operations

## Database upgrade

Back up `rentnest_db` and `rentnest_test` to protected storage before migrating. Keep the backup and any credentials outside Git. Restore and verify the backup in an isolated database. Run `npm run migrate` for the working database and, separately, `DB_NAME=rentnest_test npm run migrate`. The additive migrations are `007_contact_submissions.sql`, `008_property_images.sql`, and `009_image_cleanup.sql`. Existing property image URLs remain a fallback.

## Support queue

`POST /api/contact` accepts JSON with `name`, `email`, `subject`, `category`, and `message`. Send the configured browser `Origin` and a random UUIDv4 in `Idempotency-Key`. Allowed categories are `account`, `listing`, `inquiry`, `feedback`, and `other`. The response is `201` with a stored reference, or `200` with that same reference on an identical retry. Change the key when the message changes. Limits and the hidden website field help screen automated submissions. Contact is public and does not act on a signed-in account.

Provision a distinct database operator with `SELECT` and `UPDATE` on `contact_submissions`. The application account needs `INSERT` and `SELECT` on that table. Pass `CONTACT_OPERATOR_DB_USER` and `CONTACT_OPERATOR_DB_PASSWORD` in the operator's protected shell environment. Run these from a private terminal because the show command displays message content.

```sh
npm run support -- list
npm run support -- show 123
npm run support -- resolve 123
```

List returns the oldest 25 open items. Resolve records the resolution timestamp and leaves the message available to the operator. Respond using your organization's approved support channel. The application stores messages and does not send email.

## Gallery API and storage

- `GET /api/properties/image-settings` returns owner upload limits. `GET /api/properties/mine/:id` returns ordered images and `imageRevision`.
- `PUT /api/properties/mine/:id/images` accepts multipart `photos` and one JSON `manifest` field. The manifest contains the previous `revision` and an ordered `images` array. Existing entries are `{id, alt}`, new entries are `{file, alt}` with zero-based indexes into uploaded files. Position zero is the cover. An empty array removes the gallery and restores the legacy cover. An outdated revision returns `409`. The endpoint requires owner session, origin, CSRF and ownership.
- `GET /api/property-images/:key` resolves normalized WebP images. Published listing images are public. Draft images are restricted to their authenticated owner. The object-storage bucket stays private.
- `IMAGE_MAX_COUNT` caps the gallery at eight, `IMAGE_MAX_MIB` caps each file (default 4), and `IMAGE_MAX_DIMENSION` caps input width and height (default 5,000 pixels). The server accepts still JPEG, PNG, and WebP by signature and decode, removes source metadata and emits WebP up to 1,600 pixels per side. Configure the reverse proxy to allow the bounded multipart request, including overhead.
- Development defaults to local storage at `.rentnest-runtime/property-images`. Set `IMAGE_STORAGE_DIR` only for a private non-public directory. In production the default is disabled. Set `IMAGE_STORAGE_DRIVER=s3` with `IMAGE_S3_ENDPOINT`, `IMAGE_S3_BUCKET`, `IMAGE_S3_REGION`, `IMAGE_S3_ACCESS_KEY_ID`, and `IMAGE_S3_SECRET_ACCESS_KEY`. The endpoint must use HTTPS, and credentials stay on the server. Back up the bucket and database together. Copy associated objects if you change providers.
- Run `npm run images:clean` periodically when uploads are enabled. This retries up to 50 queued removals per invocation and skips keys referenced by a gallery. Failed staging and ambiguous commits leave durable cleanup records. Successful removal hides the image immediately from the API.

Cloudflare R2 Standard is a suitable candidate for a small deployment. Its published free tier includes 10 GB-month of storage and usage allowances for operations. Use region `auto` with a private R2 bucket. No account or bucket was provisioned for this phase. [R2 pricing](https://developers.cloudflare.com/r2/pricing/) · [R2 S3 API](https://developers.cloudflare.com/r2/get-started/s3/)
