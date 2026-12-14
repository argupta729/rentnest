# Requirements

Visitors browse, filter and open listings. Owners register, sign in and manage only their own listings. Tenants save and remove published listings. Sessions restore on refresh and support logout. Release requires fresh MySQL migrations, API and browser checks, responsive UI and a clean dependency review.

Product refinement preserves the verified MVP at `f21fe81`. Visitors can combine filters for rent, bedrooms, furnishing and property type and sort by price or recency. Owners can maintain furnishing and amenity data. Tenants can send one inquiry per published home and see its reply. Owners can reply only to inquiries for their own homes. Listings, saved homes and inquiry lists paginate, and owner statistics reflect database records.

Final enhancements add About, FAQs, contact support and linked footer navigation. A contact receipt represents a stored submission, and only a database operator can list, read or resolve submissions. Owners upload, label, arrange and remove up to eight photographs. Visitors see the cover, and published listings expose a keyboard-accessible gallery with a legacy-image fallback. Production image persistence uses a private, configurable S3-compatible bucket.
