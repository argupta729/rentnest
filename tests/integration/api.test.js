const assert = require('node:assert/strict');
const { randomUUID } = require('node:crypto');
const { mkdtempSync, rmSync, readdirSync } = require('node:fs');
const path = require('node:path');
const sharp = require('sharp');
const { once } = require('node:events');
const { after, before, test } = require('node:test');
require('dotenv').config({ quiet: true });

process.env.NODE_ENV = 'test';
// The legacy suite shares one source address. Dedicated tests exercise production defaults.
process.env.API_LIMIT_PER_MINUTE = '300';
process.env.REGISTRATION_LIMIT_PER_IP = '20';
process.env.LOGIN_LIMIT_PER_IP = '20';
process.env.CONTACT_LIMIT_PER_IP = '8';
process.env.PROPERTIES_PER_OWNER = '40';
process.env.DAILY_PROPERTY_LIMIT = '100';
process.env.DAILY_INQUIRIES_PER_TENANT = '40';
process.env.DB_NAME = process.env.DB_TEST_NAME || 'rentnest_test';
if (process.env.DB_NAME !== 'rentnest_test') throw new Error('API tests require the RentNest test database');

const fs = require('node:fs');
const imageRoot = path.join(process.cwd(), '.rentnest-runtime');
fs.mkdirSync(imageRoot,{recursive:true});
process.env.IMAGE_STORAGE_DRIVER = 'local';
process.env.IMAGE_STORAGE_DIR = mkdtempSync(path.join(imageRoot, 'api-images-'));
const { storage } = require('../../backend/src/services/imageStorage');
const { maxBytes } = require('../../backend/src/config/imageConfig');
const app = require('../../backend/src/app');
const pool = require('../../backend/src/config/db');
const migrate = require('../../scripts/migrate');
const { origin } = require('../../backend/src/config/env');

const run = randomUUID();
const password = randomUUID();
const email = role => role + '.' + run + '@rentnest.example';
let server;
let url;
let owner;
let other;
let tenant;
let otherTenant;
let propertyId;
const createdAccounts = [];

const listing = {
    title: 'Integration Garden ' + run, description: 'A synthetic test listing.',
    rent: 32000.50, city: 'Pune', location: 'Koregaon Park',
    property_type: 'Apartment', bedrooms: 2, area_sqft: 980,
};

async function request(path, { method = 'GET', body, session, source = origin, csrf = session?.csrf, headers: extra = {} } = {}) {
    const multipart = body instanceof FormData;
    const headers = { ...extra };
    if (body !== undefined && !multipart) headers['Content-Type'] = 'application/json';
    if (method !== 'GET' && source !== null) headers.Origin = source;
    if (csrf) headers['X-CSRF-Token'] = csrf;
    if (session?.cookie) headers.Cookie = session.cookie;
    const response = await fetch(url + path, {
        method, headers, body: body === undefined || multipart ? body : JSON.stringify(body),
    });
    const data = response.headers.get('content-type')?.includes('json') ? await response.json() : null;
    return { status: response.status, data, cookie: response.headers.get('set-cookie'), headers: response.headers };
}

async function account(name, role) {
    const body = { name, email: email(name), password, role };
    assert.equal((await request('/auth/register', { method: 'POST', body })).status, 201);
    createdAccounts.push(body.email);
    const login = await request('/auth/login', { method: 'POST', body });
    assert.equal(login.status, 200);
    assert.match(login.cookie, /HttpOnly/i);
    assert.match(login.cookie, /SameSite=Lax/i);
    assert.equal(login.data.token, undefined);
    return { cookie: login.cookie.split(';')[0], csrf: login.data.csrfToken, user: login.data.user };
}

before(async () => {
    await migrate();
    await pool.query('DELETE FROM resource_quotas');
    server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    url = 'http://127.0.0.1:' + server.address().port + '/api';
});

after(async () => {
    if (server) await new Promise(resolve => server.close(resolve));
    try {
        if (createdAccounts.length) {
            await pool.query('DELETE p FROM properties p JOIN users u ON p.owner_id = u.id WHERE u.email IN (?)', [createdAccounts]);
            await pool.query('DELETE FROM users WHERE email IN (?)', [createdAccounts]);
        }
    } finally {
        await pool.execute('DELETE FROM contact_submissions WHERE email = ?', [email('support')]);
        await pool.query('DELETE FROM resource_quotas');
        await pool.end();
        rmSync(process.env.IMAGE_STORAGE_DIR, { recursive: true, force: true });
    }
});

test('readiness, validation and signup with role allowlist', async () => {
    assert.equal((await request('/health')).status, 200);
    assert.equal((await request('/ready')).status, 200);
    assert.equal((await request('/auth/register', { method: 'POST', body: { name: 'Invalid', email: email('bad'), password, role: 'admin' } })).status, 400);
    owner = await account('owner', 'owner');
    other = await account('other', 'owner');
    tenant = await account('tenant', 'tenant');
    otherTenant = await account('other-tenant', 'tenant');
    assert.equal((await request('/auth/register', { method: 'POST', body: { name: 'Duplicate', email: email('owner').toUpperCase(), password } })).status, 409);
});

test('authentication rejects invalid login and cross-origin writes and restores the cookie session', async () => {
    assert.equal((await request('/auth/login', { method: 'POST', source: 'https://example.test', body: { email: email('owner'), password } })).status, 403);
    assert.equal((await request('/auth/login', { method: 'POST', body: { email: email('owner'), password: 'incorrect' } })).status, 401);
    assert.equal((await request('/auth/session')).status, 401);
    const result = await request('/auth/session', { session: owner });
    assert.equal(result.data.user.id, owner.user.id);
    assert.equal(result.data.csrfToken, owner.csrf);
    assert.equal(result.headers.get('cache-control'), 'no-store');
    assert.equal(result.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(result.headers.get('access-control-allow-origin'), null);
    assert.equal((await request('/auth/session', { session: { cookie: 'rentnest_session=invalid' } })).status, 401);
});

test('account and session writes require an origin and the current session CSRF token', async () => {
    const creds = { email: email('owner'), password };
    assert.equal((await request('/auth/login', { method: 'POST', body: creds, source: null })).status, 403);
    assert.equal((await request('/auth/register', { method: 'POST', body: creds, source: null })).status, 403);
    assert.equal((await request('/auth/logout', { method: 'POST', session: owner, csrf: other.csrf })).status, 403);
    assert.equal((await request('/auth/logout', { method: 'POST', session: owner, source: 'https://example.test' })).status, 403);
    assert.equal((await request('/auth/session', { session: owner })).status, 200);
});

test('owner creates a listing with validated input and anonymous visitors can search and open it', async () => {
    assert.equal((await request('/properties', { method: 'POST', body: listing })).status, 401);
    assert.equal((await request('/properties', { method: 'POST', session: tenant, body: listing })).status, 403);
    assert.equal((await request('/properties', { method: 'POST', session: owner, csrf: '', body: listing })).status, 403);
    assert.equal((await request('/properties', { method: 'POST', session: owner, body: { ...listing, rent: -1 } })).status, 400);
    const created = await request('/properties', { method: 'POST', session: owner, body: { ...listing, owner_id: other.user.id } });
    assert.equal(created.status, 201);
    propertyId = created.data.id;
    const filtered = await request('/properties?city=Pune&property_type=Apartment&q=' + run);
    assert.deepEqual(filtered.data.data.map(row => row.id), [propertyId]);
    const details = (await request('/properties/' + propertyId)).data.property;
    assert.equal(details.title, listing.title);
    assert.equal(details.owner_id, undefined);
    assert.equal(details.published, undefined);
    assert.equal((await request('/properties?page=-1')).status, 400);
    assert.equal((await request('/properties?property_type=Castle')).status, 400);
    assert.equal((await request('/properties?page=1&page=2')).status, 400);
});

test('owner-only reads and changes enforce object ownership', async () => {
    const item = '/properties/' + propertyId;
    assert.equal((await request('/properties/mine', { session: tenant })).status, 403);
    assert.deepEqual((await request('/properties/mine', { session: other })).data.data, []);
    assert.equal((await request('/properties/mine/' + propertyId, { session: other })).status, 404);
    assert.equal((await request(item, { method: 'PUT', session: other, body: listing })).status, 404);
    assert.equal((await request(item + '/publication', { method: 'PATCH', session: other, body: { published: false } })).status, 404);
    assert.equal((await request(item, { method: 'PUT', session: owner, body: { ...listing, title: 'Updated ' + run } })).status, 204);
    assert.equal((await request('/properties/mine', { session: owner })).data.data[0].title, 'Updated ' + run);
});

test('tenant saves and removes listings and unpublished homes disappear from public and saved views', async () => {
    const save = '/properties/saved/' + propertyId;
    assert.equal((await request(save, { method: 'PUT', session: owner })).status, 403);
    assert.equal((await request(save, { method: 'PUT', session: tenant })).status, 204);
    assert.equal((await request(save, { method: 'PUT', session: tenant })).status, 204);
    assert.deepEqual((await request('/properties/saved', { session: tenant })).data.data.map(row => row.id), [propertyId]);
    assert.deepEqual((await request('/properties/saved', { session: otherTenant })).data.data, []);
    assert.equal((await request(save, { method: 'DELETE', session: otherTenant })).status, 204);
    assert.equal((await request('/properties/saved', { session: tenant })).data.data.length, 1);
    assert.equal((await request(save, { method: 'DELETE', session: tenant })).status, 204);
    assert.deepEqual((await request('/properties/saved', { session: tenant })).data.data, []);
    assert.equal((await request(save, { method: 'PUT', session: tenant })).status, 204);
    const publication = '/properties/' + propertyId + '/publication';
    assert.equal((await request(publication, { method: 'PATCH', session: owner, body: { published: false } })).status, 204);
    assert.equal((await request('/properties/' + propertyId)).status, 404);
    assert.equal((await request(save, { method: 'PUT', session: tenant })).status, 404);
    assert.deepEqual((await request('/properties/saved', { session: tenant })).data.data, []);
    assert.equal((await request('/properties/mine/' + propertyId, { session: owner })).data.property.published, 0);
    assert.equal((await request(publication, { method: 'PATCH', session: owner, body: { published: true } })).status, 204);
    assert.equal((await request('/properties/' + propertyId)).status, 200);
});

test('drafts stay private when edited and unsupported image URLs are rejected', async () => {
    const body = { ...listing, title: 'Draft ' + run, published: false };
    assert.equal((await request('/properties', { method: 'POST', session: owner, body: {
        ...body, image: 'http://example.test/home.jpg',
    } })).status, 400);
    const draft = await request('/properties', { method: 'POST', session: owner, body });
    assert.equal(draft.status, 201);
    const item = '/properties/' + draft.data.id;
    assert.equal((await request(item)).status, 404);
    assert.equal((await request(item, { method: 'PUT', session: owner, body: { ...listing, title: 'Draft edit ' + run } })).status, 204);
    assert.equal((await request(item)).status, 404);
    assert.equal((await request('/properties/mine/' + draft.data.id, { session: owner })).data.property.published, 0);
    assert.equal((await request(item + '/publication', { method: 'PATCH', session: owner, body: { published: 'yes' } })).status, 400);
    assert.equal((await request(item + '/publication', { method: 'PATCH', session: owner, body: { published: true } })).status, 204);
    assert.equal((await request(item)).data.property.title, 'Draft edit ' + run);
});

test('catalogue pagination is bounded, stable and retains the filter total', async () => {
    for (let index = 0; index < 13; index++) {
        const created = await request('/properties', { method: 'POST', session: owner, body: {
            ...listing, title: 'Page ' + run + ' ' + index,
        } });
        assert.equal(created.status, 201);
    }
    const catalogue = '/properties?q=Page%20' + run;
    const first = (await request(catalogue)).data;
    const second = (await request(catalogue + '&page=2')).data;
    const beyond = (await request(catalogue + '&page=3')).data;
    assert.equal(first.total, 13);
    assert.equal(first.count, 12);
    assert.equal(second.total, 13);
    assert.equal(second.count, 1);
    assert.ok(first.data.at(-1).id > second.data[0].id);
    assert.equal(beyond.total, 13);
    assert.deepEqual(beyond.data, []);
});

test('catalogue combines rent, bedroom and furnishing filters and sorts real prices', async () => {
    const fixtures = [
        { rent: 14000, bedrooms: 0, furnishing: 'Furnished', amenities: ['Balcony', 'Lift'] },
        { rent: 12000, bedrooms: 0, furnishing: 'Furnished', amenities: ['Parking'] },
        { rent: 16000, bedrooms: 2, furnishing: 'Unfurnished', amenities: [] },
    ];
    const items = [];
    for (const features of fixtures) {
        const created = await request('/properties', { method: 'POST', session: owner,
            body: { ...listing, ...features, title: 'Filter ' + run } });
        assert.equal(created.status, 201);
        items.push(created.data.id);
    }
    const term = '/properties?q=Filter%20' + run;
    const filters = term + '&min_rent=10000&max_rent=15000&bedrooms=0&furnishing=Furnished';
    assert.deepEqual((await request(filters + '&sort=price_asc')).data.data.map(row => row.id), [items[1], items[0]]);
    assert.deepEqual((await request(filters + '&sort=price_desc')).data.data.map(row => row.id), [items[0], items[1]]);
    assert.deepEqual((await request(term + '&sort=newest')).data.data.map(row => row.id), items.toReversed());
    for (const suffix of ['&min_rent=20000&max_rent=10000', '&bedrooms=-1', '&min_rent=1.005', '&sort=invalid', '&furnishing=unknown']) {
        assert.equal((await request(term + suffix)).status, 400);
    }
    const item = '/properties/' + items[0];
    assert.deepEqual((await request(item)).data.property.amenities, ['Balcony', 'Lift']);
    assert.equal((await request(item, { method: 'PUT', session: other, body: { ...listing, amenities: ['Gym'] } })).status, 404);
    assert.equal((await request(item, { method: 'PUT', session: owner, body: { ...listing, amenities: ['Unknown'] } })).status, 400);
    assert.equal((await request(item, { method: 'PUT', session: owner, body: { ...listing, furnishing: null } })).status, 204);
    const edited = (await request(item)).data.property;
    assert.deepEqual(edited.amenities, ['Balcony', 'Lift']);
    assert.equal(edited.furnishing, null);
    assert.equal((await request(item, { method: 'PUT', session: owner, body: { ...listing, furnishing: 'Semi-furnished' } })).status, 204);
    assert.equal((await request(item, { method: 'PUT', session: owner, body: { ...listing, amenities: ['Parking'] } })).status, 204);
    const partial = (await request(item)).data.property;
    assert.equal(partial.furnishing, 'Semi-furnished');
    assert.deepEqual(partial.amenities, ['Parking']);
});

test('inquiries can be sent and replied to only by the tenant and listing owner', async () => {
    const path = '/inquiries/property/' + propertyId;
    const message = 'Can I schedule a viewing for this home?';
    const reply = 'Yes, please suggest a suitable weekday.';
    assert.equal((await request('/inquiries')).status, 401);
    assert.equal((await request(path, { method: 'POST', session: owner, body: { message } })).status, 403);
    assert.equal((await request(path, { method: 'POST', session: tenant, csrf: otherTenant.csrf, body: { message } })).status, 403);
    assert.equal((await request(path, { method: 'POST', session: tenant, body: { message: 'Short' } })).status, 400);
    assert.equal((await request('/inquiries/property/invalid', { method: 'POST', session: tenant, body: { message } })).status, 404);
    const [first, second] = await Promise.all([
        request(path, { method: 'POST', session: tenant, body: { message } }),
        request(path, { method: 'POST', session: tenant, body: { message } }),
    ]);
    assert.deepEqual([first.status, second.status].sort(), [201, 409]);
    const inquiryId = (first.status === 201 ? first : second).data.id;
    const ownStatus = await request(path, { session: tenant });
    assert.equal(ownStatus.headers.get('cache-control'), 'no-store');
    assert.equal(ownStatus.data.inquiry.id, inquiryId);
    assert.equal((await request(path, { session: otherTenant })).data.inquiry, null);
    assert.deepEqual((await request('/inquiries', { session: other })).data.data, []);
    assert.deepEqual((await request('/inquiries', { session: otherTenant })).data.data, []);
    const inbox = await request('/inquiries', { session: owner });
    assert.equal(inbox.data.data[0].message, message);
    assert.equal(inbox.data.data[0].tenant_name, 'tenant');
    assert.equal((await request('/properties/mine', { session: owner })).data.stats.awaitingReply, 1);
    assert.equal((await request('/properties/mine', { session: other })).data.stats.awaitingReply, 0);
    const responsePath = '/inquiries/' + inquiryId + '/reply';
    assert.equal((await request(responsePath, { method: 'POST', session: other, body: { message: reply } })).status, 404);
    assert.equal((await request(responsePath, { method: 'POST', session: tenant, body: { message: reply } })).status, 403);
    assert.equal((await request(responsePath, { method: 'POST', session: owner, body: { message: 'Short' } })).status, 400);
    const publication = '/properties/' + propertyId + '/publication';
    assert.equal((await request(publication, { method: 'PATCH', session: owner, body: { published: false } })).status, 204);
    assert.equal((await request(path, { method: 'POST', session: otherTenant, body: { message } })).status, 404);
    assert.equal((await request(responsePath, { method: 'POST', session: owner, body: { message: reply } })).status, 204);
    assert.equal((await request(responsePath, { method: 'POST', session: owner, body: { message: reply } })).status, 409);
    const history = (await request('/inquiries', { session: tenant })).data.data[0];
    assert.equal(history.reply, reply);
    assert.ok(history.replied_at);
    assert.equal(history.published, 0);
    assert.equal(history.tenant_name, undefined);
    assert.equal((await request('/properties/mine', { session: owner })).data.stats.awaitingReply, 0);
});

test('private listing, saved home and inquiry pages are bounded and scoped', async () => {
    const first = (await request('/properties/mine', { session: owner })).data;
    const next = (await request('/properties/mine?page=2', { session: owner })).data;
    assert.equal(first.data.length, 12);
    assert.ok(next.data.length > 0);
    assert.equal(first.total, next.total);
    assert.equal(first.stats.total, first.total);
    assert.ok(first.stats.published < first.stats.total);
    const ids = [...first.data, ...next.data].filter(row => row.published).slice(0, 13).map(row => row.id);
    assert.equal(ids.length, 13);
    for (const id of ids) {
        assert.equal((await request('/properties/saved/' + id, { method: 'PUT', session: tenant })).status, 204);
        assert.equal((await request('/inquiries/property/' + id, {
            method: 'POST', session: tenant, body: { message: 'Could we schedule a viewing next week?' },
        })).status, 201);
    }
    assert.equal((await request('/properties/saved', { session: tenant })).data.data.length, 12);
    assert.equal((await request('/properties/saved?page=2', { session: tenant })).data.data.length, 1);
    assert.deepEqual((await request('/properties/saved-status?ids=' + ids.at(-1), { session: tenant })).data.ids, [ids.at(-1)]);
    assert.deepEqual((await request('/properties/saved-status?ids=' + ids.at(-1), { session: otherTenant })).data.ids, []);
    assert.equal((await request('/properties/saved-status?ids=' + ids.join(','), { session: tenant })).status, 400);
    assert.equal((await request('/inquiries', { session: owner })).data.data.length, 12);
    assert.equal((await request('/inquiries?page=2', { session: tenant })).data.data.length, 2);
    assert.equal((await request('/inquiries?page=0', { session: tenant })).status, 400);
});

const support = {
    name: 'Synthetic Support Sender', email: email('support'), subject: 'Listing question',
    category: 'listing', message: 'I have a question about the published listing.',
};
const contact = (body, key = randomUUID(), options = {}) =>
    request('/contact', { method: 'POST', body, headers: { 'Idempotency-Key': key }, ...options });

test('contact persists once, retries the same request and rejects idempotency collisions', async () => {
    const key = randomUUID();
    const saved = await contact(support, key);
    assert.equal(saved.status, 201);
    assert.deepEqual(saved.data, { received: true });
    const duplicate = await contact(support, key);
    assert.equal(duplicate.status, 200);
    assert.deepEqual(duplicate.data, { received: true });
    assert.equal((await contact({ ...support, subject: 'Another subject' }, key)).status, 409);
    const [rows] = await pool.execute('SELECT sender_name, status, message FROM contact_submissions WHERE email = ?', [support.email]);
    assert.deepEqual(rows, [{ sender_name: support.name, status: 'open', message: support.message }]);
});

test('contact rejects invalid fields, oversized input, spam and cross-origin requests', async () => {
    const bad = await contact({ ...support, email: 'bad', name: '' });
    assert.equal(bad.status, 400);
    assert.ok(bad.data.errors.email && bad.data.errors.name);
    assert.equal((await contact({ ...support, message: 'a'.repeat(20000) })).status, 413);
    assert.equal((await contact({ ...support, website: 'filled' })).status, 400);
    assert.equal((await contact(support, randomUUID(), { source: null })).status, 403);
});

test('no public, tenant or owner contact-message reading route exists', async () => {
    for (const session of [undefined, tenant, owner]) {
        assert.equal((await request('/contact', { session })).status, 404);
        assert.equal((await request('/contact/1', { session })).status, 404);
    }
});

test('contact is rate limited without creating invalid submissions', async () => {
    let response;
    for (let i = 0; i < 10; i++) {
        response = await contact({ message: '' });
        if (response.status === 429) break;
        assert.equal(response.status, 400);
    }
    assert.equal(response.status, 429);
    assert.ok(response.headers.has('retry-after'));
});

let imageListing;
let gallery;
let uploaded;
let jpeg;
let png;
function galleryBody(images, files = [], version = gallery.imageRevision) {
    const body = new FormData();
    body.append('manifest', JSON.stringify({ revision: version, images }));
    files.forEach((buf, index) => body.append('photos', new Blob([buf]), `synthetic-${index}.jpg`));
    return body;
}
const imagePath = () => '/properties/mine/' + imageListing + '/images';
const writeGallery = (body, session = owner) => request(imagePath(), { method: 'PUT', body, session });

test('public listings hide unapproved external image URLs without changing the stored owner value', async () => {
    const image = 'https://images.example.test/example.jpg';
    const created = await request('/properties', { method: 'POST', session: owner, body: { ...listing, image, published: true } });
    assert.equal(created.status, 201);
    const stored = await request('/properties/mine/' + created.data.id, { session: owner });
    assert.equal(stored.data.property.image, image);
    const result = await request('/properties/' + created.data.id);
    assert.equal(result.status, 200);
    assert.equal(result.data.property.image, null);
    assert.equal(result.headers.get('referrer-policy'), 'no-referrer');
});

test('image upload rejects anonymous, tenant and cross-owner requests', async () => {
    const created = await request('/properties', { method: 'POST', session: owner, body: { ...listing, image: '/homes/studio.jpg' } });
    assert.equal(created.status, 201);
    imageListing = created.data.id;
    gallery = created.data;
    jpeg = await sharp({ create: { width: 16, height: 16, channels: 3, background: 'green' } }).withMetadata().jpeg().toBuffer();
    png = await sharp({ create: { width: 16, height: 16, channels: 3, background: 'blue' } }).png().toBuffer();
    assert.equal((await request(imagePath(), { method: 'PUT', body: galleryBody([]) })).status, 401);
    assert.equal((await writeGallery(galleryBody([]), tenant)).status, 403);
    assert.equal((await writeGallery(galleryBody([]), other)).status, 404);
    assert.equal((await request(imagePath(), { method: 'PUT', body: galleryBody([]), session: owner, csrf: '' })).status, 403);
});

test('legacy cover remains available and multi-image upload serves sanitized WebP', async () => {
    const old = await request('/properties/' + imageListing);
    assert.equal(old.data.property.image, '/homes/studio.jpg');
    assert.deepEqual(old.data.property.images, []);
    const result = await writeGallery(galleryBody([{ file: 0, alt: 'Dining room' }, { file: 1, alt: 'Garden' }], [jpeg, png]));
    assert.equal(result.status, 200);
    uploaded = result.data;
    gallery = result.data;
    const visible = await request('/properties/' + imageListing);
    assert.equal(visible.data.property.image, gallery.images[0].url);
    assert.equal(visible.data.property.images.length, 2);
    const bytesResponse = await fetch(url + gallery.images[0].url.slice(4));
    assert.equal(bytesResponse.headers.get('content-type'), 'image/webp');
    const info = await sharp(Buffer.from(await bytesResponse.arrayBuffer())).metadata();
    assert.equal(info.format, 'webp');
    assert.equal(info.exif, undefined);
});

test('image moderation rejects fake types, oversized photos and too many files', async () => {
    assert.equal((await writeGallery(galleryBody([{ file: 0, alt: '' }], [Buffer.from('<svg />')]))).status, 415);
    assert.equal((await writeGallery(galleryBody([{ file: 0, alt: '' }], [Buffer.alloc(maxBytes + 1)]))).status, 413);
    const tooMany = Array.from({ length: 9 }, (_, file) => ({ file, alt: '' }));
    assert.equal((await writeGallery(galleryBody(tooMany, Array(9).fill(jpeg)))).status, 400);
    const tooWide = await sharp({ create: { width: 5001, height: 1, channels: 3, background: 'white' } }).png().toBuffer();
    assert.equal((await writeGallery(galleryBody([{ file: 0, alt: '' }], [tooWide]))).status, 400);
});

test('owners can change the cover, remove photos and preserve galleries during ordinary edits', async () => {
    const [first, second] = gallery.images;
    const ordered = await writeGallery(galleryBody([{ id: second.id, alt: 'Front garden' }, { id: first.id, alt: first.alt }]));
    assert.equal(ordered.status, 200);
    const stale = await writeGallery(galleryBody([], [], gallery.imageRevision));
    assert.equal(stale.status, 409);
    gallery = ordered.data;
    assert.equal((await request('/properties/' + imageListing)).data.property.image, second.url);
    const updated = await request('/properties/' + imageListing, { method: 'PUT', session: owner,
        body: { ...listing, title: 'Property description updated', image: '/homes/studio.jpg' } });
    assert.equal(updated.status, 204);
    assert.deepEqual((await request('/properties/' + imageListing)).data.property.images, gallery.images);
    const removed = await writeGallery(galleryBody([{ id: second.id, alt: 'Front garden' }]));
    assert.equal(removed.status, 200);
    gallery = removed.data;
    assert.equal((await fetch(url + first.url.slice(4))).status, 404);
});

test('storage failure preserves the previous gallery and deletes newly staged photos', async () => {
    const oldPut = storage.put;
    let calls = 0;
    const keys = readdirSync(process.env.IMAGE_STORAGE_DIR).sort();
    storage.put = async (key, bytes) => {
        if (++calls === 2) throw new Error('Synthetic storage outage');
        await oldPut(key, bytes);
    };
    try {
        assert.equal((await writeGallery(galleryBody([{ file: 0, alt: '' }, { file: 1, alt: '' }], [jpeg, png]))).status, 503);
        assert.deepEqual((await request('/properties/' + imageListing)).data.property.images, gallery.images);
        assert.deepEqual(readdirSync(process.env.IMAGE_STORAGE_DIR).sort(), keys);
    } finally {
        storage.put = oldPut;
    }
});

test('unpublished photos require property ownership and removing the gallery restores the legacy cover', async () => {
    const item = gallery.images[0];
    assert.equal(item.id, uploaded.images[1].id);
    const publication = '/properties/' + imageListing + '/publication';
    assert.equal((await request(publication, { method: 'PATCH', session: owner, body: { published: false } })).status, 204);
    assert.equal((await fetch(url + item.url.slice(4))).status, 401);
    assert.equal((await fetch(url + item.url.slice(4), { headers: { Cookie: other.cookie } })).status, 404);
    assert.equal((await fetch(url + item.url.slice(4), { headers: { Cookie: owner.cookie } })).status, 200);
    assert.equal((await writeGallery(galleryBody([]))).status, 200);
    assert.equal((await request(publication, { method: 'PATCH', session: owner, body: { published: true } })).status, 204);
    assert.equal((await request('/properties/' + imageListing)).data.property.image, '/homes/studio.jpg');
});

test('logout revokes the cookie and expired server sessions are rejected', async () => {
    const logout = await request('/auth/logout', { method: 'POST', session: tenant });
    assert.equal(logout.status, 204);
    assert.match(logout.cookie, /Expires=/);
    assert.equal((await request('/auth/session', { session: tenant })).status, 401);
    await pool.execute('UPDATE sessions SET expires_at = CURRENT_TIMESTAMP WHERE user_id = ?', [other.user.id]);
    assert.equal((await request('/auth/session', { session: other })).status, 401);
});

test('repeated invalid sign-in attempts reach the configured rate limit', async () => {
    let response;
    for (let attempt = 0; attempt <= 20; attempt++) {
        response = await request('/auth/login', { method: 'POST', body: {} });
        if (response.status === 429) break;
        assert.equal(response.status, 400);
    }
    assert.equal(response.status, 429);
    assert.ok(response.headers.has('retry-after'));
});
